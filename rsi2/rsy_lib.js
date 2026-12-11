// The RSI(2) strategy on SPY, daily closes (Connors' rules): the engine of rsy_spec.md (frozen 2026-11-06).
// Readings of the specification fixed here, before any result:
//  - day i is a row of spy_daily.csv; indicators use the raw closes; SMA(n)[i] is the mean of closes i-n+1 .. i (NaN before);
//  - RSI(2): change x[i] = c[i] - c[i-1]; gains and losses seeded at i = 2 with the plain mean of the changes of days 1 and 2, then
//    avg[i] = (avg[i-1] + x[i]) / 2 (Wilder with period 2); RSI = 100 - 100 / (1 + gain / loss), 100 if loss = 0 and gain > 0, 50 if both 0;
//  - signals from day index 249 (the 250th day); entry at the close of day i if flat, close > SMA200 and RSI(2) < threshold (strict);
//  - exit at the close of the first day k > i with close > SMA5 (strict); the next entry is considered from day k + 1;
//  - growth of a trade bought at the close of j and sold at the close of k: product of (c[i] + d[i]) / c[i-1] for i = j+1 .. k;
//    a trade still open at the end closes at the last close (flagged open);
//  - next-open fills (descriptive): the same signals, bought at the open of j+1 and sold at the open of k+1 (sma200_lib.growth), or at the
//    last close if k+1 does not exist; a signal on the last day has no fill and is skipped;
//  - control: on each day from 249 while flat with close > SMA200 and close < SMA5, enter with probability p (one draw per such day,
//    mulberry32(seed)); p calibrated by control_audit_lib.calibrate to the real trade count; same exit and costs; seeds 1000 + run.
// opts (self-test only): { trendLen, exitLen, rsiPeriod, warm }
'use strict';
const S2 = require('./sma200_lib.js'), { A, E, ML } = S2;
const COST = 0.04, WARM = 249;
const PERIODS = [['DEV', '1993-01-01', '2005-12-31'], ['VAL', '2006-01-01', '2015-12-31'], ['HOLDOUT', '2016-01-01', '2026-12-31']];
const VARIANTS = [{ id: 'RS2-10', th: 10 }, { id: 'RS2-5', th: 5 }];
const loadData = S2.loadData;
function sma(c, n) { const out = new Float64Array(c.length).fill(NaN); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) out[i] = s / n; } return out; }
function rsi(c, p = 2) {
  const out = new Float64Array(c.length).fill(NaN); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const x = c[i] - c[i - 1], up = Math.max(x, 0), dn = Math.max(-x, 0);
    if (i < p) { g += up; l += dn; continue; }
    if (i === p) { g = (g + up) / p; l = (l + dn) / p; } else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p; }
    out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}
function prepare(M, o = {}) { return { s200: sma(M.c, o.trendLen || 200), s5: sma(M.c, o.exitLen || 5), rsi: rsi(M.c, o.rsiPeriod || 2), warm: o.warm != null ? o.warm : WARM }; }
function growthClose(M, j, k) { let g = 1; for (let i = j + 1; i <= k; i++) g *= (M.c[i] + M.d[i]) / M.c[i - 1]; return g; }
function book(M, j, k, open, mode) {
  let g, exitDate;
  if (mode === 'open') { if (open || k + 1 >= M.N) { g = S2.growth(M, j + 1, M.N); exitDate = M.date[M.N - 1]; } else { g = S2.growth(M, j + 1, k + 1); exitDate = M.date[k + 1]; } }
  else { g = growthClose(M, j, k); exitDate = M.date[k]; }
  const gross = 100 * (g - 1);
  return { dir: 1, j, k, date: M.date[j], entry: M.date[j], exit: exitDate, days: k - j, gross, pnl: gross - COST, ...(open ? { open: true } : {}) };
}
const isSignal = (M, P, v, i) => M.c[i] > P.s200[i] && P.rsi[i] < v.th;
const inState = (M, P, i) => M.c[i] > P.s200[i] && M.c[i] < P.s5[i];
// trades; enter(i) decides the entries (default: the real signal); mode 'close' (the rule) or 'open' (next-open fills)
function simulate(M, P, v, enter = i => isSignal(M, P, v, i), mode = 'close') {
  const out = [];
  for (let i = P.warm; i < M.N; i++) {
    if (!enter(i)) continue;
    if (mode === 'open' && i + 1 >= M.N) break;
    let k = i + 1; while (k < M.N && !(M.c[k] > P.s5[k])) k++;
    if (k >= M.N) { out.push(book(M, i, M.N - 1, true, mode)); break; }
    out.push(book(M, i, k, false, mode)); i = k;   // the loop's i++ makes the next candidate k + 1
  }
  return out;
}
function controlRun(M, P, v, p, seed) { const rnd = A.L.mulberry32(seed); return simulate(M, P, v, i => inState(M, P, i) && rnd() < p); }
const avg = tr => tr.length ? tr.reduce((s, t) => s + t.pnl, 0) / tr.length : NaN;
function runControls(M, P, v, real, RUNS) {
  const run = (p, seed) => controlRun(M, P, v, p, seed), p = A.calibrate(run, real.length), avgs = [], n = [];
  for (let r = 0; r < RUNS; r++) { const tr = run(p, 1000 + r); n.push(tr.length); if (tr.length) avgs.push(avg(tr)); }
  return { runs: RUNS, p, usable: avgs.length, meanTrades: n.reduce((a, b) => a + b, 0) / RUNS, median: A.quant(avgs, 0.5), p5: A.quant(avgs, 0.05), p95: A.quant(avgs, 0.95), values: avgs };
}
// strategy equity from the close of day S (T-bill interest while out; half the cost at each entry and exit close) and buy-and-hold
function equity(M, trades, S = WARM) {
  const inAt = new Int8Array(M.N), entry = new Set(), exit = new Set(), half = 1 - COST / 200;
  for (const t of trades) { for (let i = t.j; i < t.k; i++) inAt[i] = 1; if (t.open) inAt[t.k] = 1; entry.add(t.j); if (!t.open) exit.add(t.k); }
  const eq = new Float64Array(M.N).fill(NaN), bh = new Float64Array(M.N).fill(NaN); eq[S] = entry.has(S) ? half : 1; bh[S] = 1;
  for (let i = S + 1; i < M.N; i++) {
    bh[i] = bh[i - 1] * (M.c[i] + M.d[i]) / M.c[i - 1];
    let e = eq[i - 1];
    if (inAt[i - 1]) e *= (M.c[i] + M.d[i]) / M.c[i - 1]; else e *= 1 + M.rate[i - 1] / 100 / 360 * S2.calDays(M.date[i - 1], M.date[i]);
    if (entry.has(i)) e *= half; if (exit.has(i)) e *= half;
    eq[i] = e;
  }
  return { eq, bh, inAt, S };
}
module.exports = { A, E, ML, COST, WARM, PERIODS, VARIANTS, loadData, sma, rsi, prepare, growthClose, book, isSignal, inState, simulate, controlRun, runControls, avg, equity, curveStats: S2.curveStats };
