// The 200-day moving average rule on SPY, daily bars: the engine of sma200_spec.md (frozen 2026-10-21).
// Data: data_spy/spy_daily.csv and spy_dividends.csv (spy_parse.js, from the Yahoo history page saved by the owner), data_spy/dtb3_fred_raw.csv.
// Readings of the specification fixed here, before any result:
//  - day i has open, close and the dividend whose ex-date is day i (0 if none); a holder at the close of day i-1 receives it, so the gross
//    growth of a trade bought at the open of day j and sold at the open of day k > j is
//      c[j]/o[j] x prod_{i=j+1..k-1} (c[i]+d[i])/c[i-1] x (o[k]+d[k])/c[k-1]   (a trade closed at the end of the data: ... x (c[N-1]+d[N-1])/c[N-2]);
//    gross % = 100 x (growth - 1); net % = gross % - 0.04 (the round-trip cost in % of the price);
//  - D200: SMA over closes i-199..i (exists from i = 199); a signal at the close of day i is executed at the open of day i+1; a signal on the
//    last day of the data is not executed; a close equal to the SMA changes nothing;
//  - M10: a month-end is a day whose next day is in another calendar month (the last day of the data is not a month-end, since the data stops
//    mid-month); the SMA is over the last 10 month-end closes (exists from the 10th month-end); above: be in, below: be out, equal: no change;
//  - the equity curves (strategy with cash interest, and buy-and-hold) start at the close of the first D200 signal day (i = 199), the first day
//    both rules exist; a position M10 already holds then is held from that close; equity in cash grows by DTB3 / 100 / 360 per calendar day
//    from one close to the next (the rate of the earlier day, blanks filled with the previous value); a day on which a trade is entered earns
//    the cash interval up to that day and then c/o; a day on which a trade is exited earns (o+d)/c_prev; each fill pays half the cost;
//  - the control moves every real trade by one circular offset s of whole trading days (entry index (j + s) mod N, same length in days); a moved
//    trade that would end beyond the last day, or start before day 1, or overlap the previous kept one is dropped.
'use strict';
const fs = require('fs'), path = require('path');
const A = require('./control_audit_lib.js'), { E, ML } = require('./gh_lib.js');
const COST = 0.04, D_LEN = 200, M_LEN = 10;
const PERIODS = [['DEV', '1993-01-01', '2005-12-31'], ['VAL', '2006-01-01', '2015-12-31'], ['HOLDOUT', '2016-01-01', '2026-12-31']];
const VARIANTS = [{ id: 'SMA-D200', kind: 'D', n: D_LEN }, { id: 'SMA-M10', kind: 'M', n: M_LEN }];
const CRASHES = [['2000-02 dot-com', '2000-03-24', '2002-10-09'], ['2008-09 financial crisis', '2007-10-09', '2009-03-09'], ['2020 Covid', '2020-02-19', '2020-03-23'], ['2022 rate hikes', '2022-01-03', '2022-10-12']];
function loadData(dir = path.join(__dirname, 'data_spy')) {
  const rows = fs.readFileSync(path.join(dir, 'spy_daily.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const dv = new Map(fs.readFileSync(path.join(dir, 'spy_dividends.csv'), 'utf8').trim().split('\n').slice(1).map(l => { const [a, b] = l.split(','); return [a, +b]; }));
  const tb = fs.readFileSync(path.join(dir, 'dtb3_fred_raw.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const date = rows.map(r => r[0]), o = rows.map(r => +r[1]), c = rows.map(r => +r[4]), d = date.map(x => dv.get(x) || 0);
  for (const k of dv.keys()) if (!date.includes(k)) throw new Error('dividend on a non-trading day ' + k);
  // T-bill rate in force on each trading day: the latest non-blank DTB3 value dated on or before it
  const rate = []; let k = 0, last = NaN;
  for (const x of date) { while (k < tb.length && tb[k][0] <= x) { if (tb[k][1] !== '' && tb[k][1] !== '.') last = +tb[k][1]; k++; } rate.push(last); }
  if (rate.some(v => !isFinite(v))) throw new Error('missing T-bill rate');
  return { date, o, c, d, rate, N: date.length };
}
const calDays = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
// desired position after the close of each day: 1 in, 0 out, -1 no signal (before the rule exists or no change)
function targets(M, v) {
  const t = new Int8Array(M.N).fill(-1);
  if (v.kind === 'D') { let s = 0; for (let i = 0; i < M.N; i++) { s += M.c[i]; if (i >= v.n) s -= M.c[i - v.n]; if (i >= v.n - 1) { const m = s / v.n; t[i] = M.c[i] > m ? 1 : M.c[i] < m ? 0 : -1; } } }
  else { const me = []; for (let i = 0; i + 1 < M.N; i++) if (M.date[i].slice(0, 7) !== M.date[i + 1].slice(0, 7)) { me.push(i); if (me.length >= v.n) { const m = me.slice(-v.n).reduce((a, j) => a + M.c[j], 0) / v.n; t[i] = M.c[i] > m ? 1 : M.c[i] < m ? 0 : -1; } } }
  return t;
}
function growth(M, j, k) {   // gross growth of a trade bought at the open of j and sold at the open of k (k = N: closed at the last close)
  let g = M.c[j] / M.o[j];
  for (let i = j + 1; i < Math.min(k, M.N); i++) g *= (M.c[i] + M.d[i]) / M.c[i - 1];
  if (k < M.N) g *= (M.o[k] + M.d[k]) / M.c[k - 1];
  return g;
}
function book(M, j, k) { const g = growth(M, j, k), gross = 100 * (g - 1); return { dir: 1, j, k, date: M.date[j], entry: M.date[j], exit: k < M.N ? M.date[k] : M.date[M.N - 1] + ' (end of data, close)', days: (k < M.N ? k : M.N - 1) - j, gross, pnl: gross - COST }; }
function simulate(M, v) {
  const t = targets(M, v), out = []; let pos = 0, j = -1;
  for (let i = 0; i + 1 < M.N; i++) {
    if (pos === 0 && t[i] === 1) { pos = 1; j = i + 1; }
    else if (pos === 1 && t[i] === 0) { out.push(book(M, j, i + 1)); pos = 0; }
  }
  if (pos === 1) out.push({ ...book(M, j, M.N), open: true });
  return out;
}
// equity curves from the close of day S: strategy (with cash interest) and buy-and-hold total return; returns daily arrays
function equity(M, trades, S = D_LEN - 1) {
  const inAt = new Int8Array(M.N), entryDay = new Set(), exitDay = new Set();   // inAt[i] = invested at the close of day i
  for (const tr of trades) { for (let i = tr.j; i < Math.min(tr.k, M.N); i++) inAt[i] = 1; entryDay.add(tr.j); if (tr.k < M.N) exitDay.add(tr.k); }
  const eq = new Float64Array(M.N).fill(NaN), bh = new Float64Array(M.N).fill(NaN); eq[S] = 1; bh[S] = 1; const half = 1 - COST / 200;
  for (let i = S + 1; i < M.N; i++) {
    bh[i] = bh[i - 1] * (M.c[i] + M.d[i]) / M.c[i - 1];
    let e = eq[i - 1];
    if (inAt[i - 1]) { if (exitDay.has(i)) { e *= (M.o[i] + M.d[i]) / M.c[i - 1] * half; if (entryDay.has(i)) e *= M.c[i] / M.o[i] * half; } else e *= (M.c[i] + M.d[i]) / M.c[i - 1]; }
    else { e *= 1 + M.rate[i - 1] / 100 / 360 * calDays(M.date[i - 1], M.date[i]); if (entryDay.has(i)) e *= M.c[i] / M.o[i] * half; }
    eq[i] = e;
  }
  return { eq, bh, inAt, S };
}
function curveStats(M, x, S, inAt) {
  const yrs = calDays(M.date[S], M.date[M.N - 1]) / 365.25, cagr = Math.pow(x[M.N - 1] / x[S], 1 / yrs) - 1;
  let peak = x[S], dd = 0, ddPeak = S, ddPeakAt = S, ddTrough = S; for (let i = S; i < M.N; i++) { if (x[i] > peak) { peak = x[i]; ddPeak = i; } const d = x[i] / peak - 1; if (d < dd) { dd = d; ddTrough = i; ddPeakAt = ddPeak; } }
  const years = {}; let prevEnd = S; for (let i = S + 1; i < M.N; i++) if (i === M.N - 1 || M.date[i].slice(0, 4) !== M.date[i + 1].slice(0, 4)) { years[M.date[i].slice(0, 4)] = x[i] / x[prevEnd] - 1; prevEnd = i; }
  const crash = CRASHES.map(([nm, a, b]) => { const ia = M.date.findIndex(d => d >= a), ib = M.date.findIndex(d => d >= b); return { name: nm, from: a, to: b, ret: x[ib] / x[ia] - 1 }; });
  const daily = []; for (let i = S + 1; i < M.N; i++) daily.push(x[i] / x[i - 1] - 1); const mu = daily.reduce((a, b) => a + b, 0) / daily.length, sd = Math.sqrt(daily.reduce((a, b) => a + (b - mu) ** 2, 0) / (daily.length - 1));
  const invested = inAt ? (() => { let n = 0; for (let i = S; i < M.N; i++) n += inAt[i]; return n / (M.N - S); })() : 1;
  return { start: M.date[S], end: M.date[M.N - 1], growth: x[M.N - 1] / x[S], cagr, maxDD: dd, ddFrom: M.date[ddPeakAt], ddTo: M.date[ddTrough], years, crash, volAnn: sd * Math.sqrt(252), invested };
}
const avg = tr => tr.length ? tr.reduce((s, t) => s + t.pnl, 0) / tr.length : NaN;
function controlTrades(M, real, s) {
  const out = []; let busy = -1;
  for (const t of real.map(t => ({ j: ((t.j + s) % M.N + M.N) % M.N, L: Math.min(t.k, M.N) - t.j })).sort((a, b) => a.j - b.j)) {
    const k = t.j + t.L; if (t.j < 1 || k >= M.N || t.j <= busy) continue;
    out.push(book(M, t.j, k)); busy = k;
  }
  return out;
}
function runControls(M, real, RUNS) {
  const minShift = Math.ceil(0.05 * M.N), a = [], n = [];
  for (let r = 0; r < RUNS; r++) { const rnd = A.L.mulberry32(1000 + r), s = A.randomShift(M.N, rnd, minShift), res = controlTrades(M, real, s); n.push(res.length); if (res.length) a.push(avg(res)); }
  return { runs: RUNS, usable: a.length, meanTrades: n.reduce((x, y) => x + y, 0) / RUNS, median: A.quant(a, 0.5), p5: A.quant(a, 0.05), p95: A.quant(a, 0.95), values: a };
}
module.exports = { A, E, ML, COST, D_LEN, M_LEN, PERIODS, VARIANTS, CRASHES, loadData, calDays, targets, growth, book, simulate, equity, curveStats, controlTrades, runControls, avg };
