// Golden cross (50/200) engine - rules are frozen in ma_cross_spec.md (written 2026-10-08 before any run).
// Daily bars are built from 1-minute bars (trading day = 17:00 New York to 17:00 New York). Used by ma_selftest.js and ma_run.js.
'use strict';
const E = require('./rsi2_protocol.js');
const { mulberry32 } = require('./hourly_lib.js');
const A = require('./control_audit_lib.js');

// ---- market configurations (costs as in the ES and gold tests) ----
const MARKETS = {
  ES: { id: 'ES', name: 'ES futures', unit: 'usd', pv: 50, comm: 5.76, slip: 0.25, rollCost: 5.76 + 2 * 0.25 * 50,
        periods: [['DEV', '2020-01-01', '2023-12-31'], ['VAL', '2024-01-01', '2025-03-31'], ['HOLDOUT', '2025-04-01', '2099-12-31']] },
  XAU: { id: 'XAU', name: 'XAUUSD spot', unit: 'pct', cost: 0.30, finance: 0.03,
         periods: [['DEV', '2004-01-01', '2012-12-31'], ['VAL', '2013-01-01', '2019-12-31'], ['HOLDOUT', '2020-01-01', '2099-12-31']] },
};
const VARIANTS = [
  { id: 'GC-L-SMA', avg: 'SMA', ls: false }, { id: 'GC-LS-SMA', avg: 'SMA', ls: true },
  { id: 'GC-L-EMA', avg: 'EMA', ls: false }, { id: 'GC-LS-EMA', avg: 'EMA', ls: true },
];
const FAST = 50, SLOW = 200, MINBARS = 30, MIN_TRADES_FOR_VERDICT = 30;

// ---- daily bars ----
const dayKey = open => Math.floor((open + 420) / 1440); // open = bar open time in minutes (New York clock); 17:00 opens the next day
const keyDate = k => new Date(k * 86400000).toISOString().slice(0, 10);
const minuteDate = (M, j) => keyDate(dayKey(M.t[j] - 1));
function buildDaily(M, minBars = MINBARS) {
  const D = { date: [], key: [], c: [], i0: [], i1: [], nm: [], dropped: 0, droppedDates: [] };
  let i = 0;
  while (i < M.n) {
    const k = dayKey(M.t[i] - 1); let j = i;
    while (j + 1 < M.n && dayKey(M.t[j + 1] - 1) === k) j++;
    if (j - i + 1 >= minBars) { D.key.push(k); D.date.push(keyDate(k)); D.c.push(M.c[j]); D.i0.push(i); D.i1.push(j); D.nm.push(j - i + 1); }
    else { D.dropped++; D.droppedDates.push(keyDate(k)); }
    i = j + 1;
  }
  D.n = D.c.length; return D;
}

// ---- averages ----
function sma(a, p) { const n = a.length, r = new Float64Array(n).fill(NaN); let s = 0; for (let i = 0; i < n; i++) { s += a[i]; if (i >= p) s -= a[i - p]; if (i >= p - 1) r[i] = s / p; } return r; }
function ema(a, p) { const n = a.length, r = new Float64Array(n).fill(NaN); if (n < p) return r; let s = 0; for (let i = 0; i < p; i++) s += a[i]; r[p - 1] = s / p; const al = 2 / (p + 1); for (let i = p; i < n; i++) r[i] = al * a[i] + (1 - al) * r[i - 1]; return r; }
function averages(D, avg, fast = FAST, slow = SLOW) { const f = avg === 'EMA' ? ema : sma; return { fast: f(D.c, fast), slow: f(D.c, slow) }; }

// ---- cross events: +1 golden, -1 death, evaluated on the close of day d ----
function crossEvents(fast, slow) {
  const n = fast.length, ev = new Int8Array(n); let d0 = -1, equal = 0;
  for (let d = 0; d < n; d++) if (isFinite(fast[d]) && isFinite(slow[d])) { d0 = d; break; }
  if (d0 < 0) return { ev, d0: -1, equal: 0 };
  for (let d = d0; d < n; d++) if (fast[d] === slow[d]) equal++;
  for (let d = d0 + 1; d < n; d++) {
    if (fast[d] > slow[d] && fast[d - 1] <= slow[d - 1]) ev[d] = 1;
    else if (fast[d] < slow[d] && fast[d - 1] >= slow[d - 1]) ev[d] = -1;
  }
  return { ev, d0, equal };
}

// ---- futures roll dates: second Thursday of March, June, September, December ----
const ROLLS = (() => { const out = []; for (let y = 2018; y <= 2028; y++) for (const m of [2, 5, 8, 11]) { let c = 0; for (let d = 1; d <= 31; d++) { const dt = new Date(Date.UTC(y, m, d)); if (dt.getUTCMonth() !== m) break; if (dt.getUTCDay() === 4 && ++c === 2) { out.push(dt.toISOString().slice(0, 10)); break; } } } return out; })();
const rollsHeld = (entryDate, exitDate, inclusive) => ROLLS.filter(r => r >= entryDate && (inclusive ? r <= exitDate : r < exitDate)).length;

// ---- trades from events ----
function genTrades(D, M, mk, ev, ls) {
  const trades = []; let pos = null;
  const closePos = (j, rawExit, open) => {
    const dir = pos.dir, rawEntry = pos.raw, exitDate = minuteDate(M, open ? M.n - 1 : j), entryDate = pos.date;
    const days = Math.round((Date.parse(exitDate) - Date.parse(entryDate)) / 864e5);
    const last = open ? M.n - 1 : j - 1; let adv = 0;
    for (let q = pos.j; q <= last; q++) { const a = dir > 0 ? rawEntry - M.l[q] : M.h[q] - rawEntry; if (a > adv) adv = a; }
    const t = { dir, date: entryDate, exitDate, days, entryPx: rawEntry, exitPx: rawExit, open: !!open, j0: pos.j, j1: j };
    if (mk.unit === 'usd') {
      const rolls = rollsHeld(entryDate, exitDate, !!open), fillIn = rawEntry + dir * mk.slip, fillOut = rawExit - dir * mk.slip;
      t.pts = dir * (fillOut - fillIn); t.rolls = rolls;
      t.pnl = t.pts * mk.pv - mk.comm - rolls * mk.rollCost; t.gross = dir * (rawExit - rawEntry) * mk.pv; t.usd = t.pnl;
      t.pctApprox = t.pnl / (rawEntry * mk.pv) * 100; t.mae = adv * mk.pv;
    } else {
      const grossPts = dir * (rawExit - rawEntry), netPts = grossPts - mk.cost;
      t.pts = netPts; t.pnl = netPts / rawEntry * 100; t.gross = grossPts / rawEntry * 100; t.usd = netPts; t.mae = adv / rawEntry * 100;
      t.fin = mk.finance * days / 365 * 100; t.pnlFin = t.pnl - t.fin;
    }
    trades.push(t); pos = null;
  };
  const openPos = (dir, j) => { pos = { dir, j, raw: M.o[j], date: minuteDate(M, j) }; };
  for (let d = 0; d < D.n; d++) {
    const e = ev[d]; if (!e) continue;
    const j = D.i1[d] + 1; if (j >= M.n) break;
    if (e > 0) { if (pos && pos.dir < 0) closePos(j, M.o[j], false); if (!pos) openPos(1, j); }
    else { if (pos && pos.dir > 0) closePos(j, M.o[j], false); if (!pos && ls) openPos(-1, j); }
  }
  if (pos) closePos(M.n - 1, M.c[M.n - 1], true);
  return trades;
}

// ---- matched control: the real state series, circularly shifted ----
const stateOf = (fast, slow, d0) => { const s = new Int8Array(fast.length); for (let d = d0; d < fast.length; d++) s[d] = fast[d] > slow[d] ? 1 : -1; return s; };
function shiftedEvents(state, d0, n, shift) {
  const m = n - d0, ev = new Int8Array(n); let prev = state[d0 + shift % m];
  for (let k = 1; k < m; k++) { const s = state[d0 + (k + shift) % m]; if (s !== prev) ev[d0 + k] = s; prev = s; }
  return ev;
}
const avgPnl = tr => tr.length ? tr.reduce((a, t) => a + t.pnl, 0) / tr.length : NaN;
function runControl(D, M, mk, state, d0, ls, realAvg, RUNS) {
  const m = D.n - d0, minShift = Math.ceil(0.05 * m), avgs = [], counts = [];
  for (let r = 0; r < RUNS; r++) {
    const rnd = mulberry32(1000 + r), shift = A.randomShift(m, rnd, minShift), tr = genTrades(D, M, mk, shiftedEvents(state, d0, D.n, shift), ls);
    counts.push(tr.length); const a = avgPnl(tr); if (isFinite(a)) avgs.push(a);
  }
  return { runs: RUNS, usable: avgs.length, meanTrades: counts.reduce((a, b) => a + b, 0) / RUNS, median: avgs.length ? A.quant(avgs, 0.5) : NaN, p5: avgs.length ? A.quant(avgs, 0.05) : NaN, p95: avgs.length ? A.quant(avgs, 0.95) : NaN, percentile: avgs.length ? A.pct(avgs, realAvg) : NaN };
}

// ---- statistics helpers ----
function wilson(w, n, z = 1.96) { if (!n) return [NaN, NaN]; const p = w / n, den = 1 + z * z / n, c = (p + z * z / (2 * n)) / den, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den; return [c - h, c + h]; }
const inP = (t, a, b) => t.date >= a && t.date <= b;

module.exports = { E, A, MARKETS, VARIANTS, FAST, SLOW, MINBARS, MIN_TRADES_FOR_VERDICT, dayKey, keyDate, minuteDate, buildDaily, sma, ema, averages, crossEvents, ROLLS, rollsHeld, genTrades, stateOf, shiftedEvents, avgPnl, runControl, wilson, inP, mulberry32 };
