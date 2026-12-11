// Golden cross (50/200) on 1-hour bars with and without a stop and targets - rules are frozen in gh_cross_spec.md (written 2026-10-08 before any run).
// Entries only on a cross; exits: stop (1 R), target (1/2/3 R), opposite cross; positions are held over weekends. R = 1.5 x ATR(14) of the 1-hour bars at the signal bar.
'use strict';
const E = require('./rsi2_protocol.js');
const ML = require('./ma_lib.js');
const { A, mulberry32 } = ML;

const FAST = 50, SLOW = 200, RMULT = 1.5, MIN_TRADES_FOR_VERDICT = 30;
const MARKETS = {
  ES: { id: 'ES', name: 'ES futures', unit: 'usd', pv: 50, comm: 5.76, slip: 0.25, rollCost: 5.76 + 2 * 0.25 * 50,
        periods: [['DEV', '2020-01-01', '2023-12-31'], ['VAL', '2024-01-01', '2025-03-31'], ['HOLDOUT', '2025-04-01', '2099-12-31']] },
  XAU: { id: 'XAU', name: 'XAUUSD spot', unit: 'oz', pv: 1, cost: 0.30, slip: 0, finance: 0.03,
         periods: [['DEV', '2004-01-01', '2012-12-31'], ['VAL', '2013-01-01', '2019-12-31'], ['HOLDOUT', '2020-01-01', '2099-12-31']] },
};
MARKETS.EUR = { id: 'EUR', name: 'EUR/USD spot', unit: 'fx', pip: 0.0001, comm: 0.7 * 0.0001, slip: 0.15 * 0.0001, periods: MARKETS.XAU.periods }; // the FX study's cost model: 0.15 pip adverse per fill + 0.7 pip commission per round trip, about 1.0 pip
const RULES = [['N', false, null], ['S', true, null], ['T1', true, 1], ['T2', true, 2], ['T3', true, 3], ['T123', true, 'thirds']];
const VARIANTS = ['L', 'LS'].flatMap(mode => RULES.map(([r, stop, tp]) => ({ id: `GH-${mode}-${r}`, mode, ls: mode === 'LS', rule: r, stop, tp })));

// ---- bars, averages, R, events
// bars of len minutes, built like E.hourly: a bar closes at a multiple of len (New York clock) and holds the 1-minute bars with close times in (close - len, close]; for len = 60 identical to E.hourly
function barsOf(M, len) {
  const B = { closeT: [], o: [], h: [], l: [], c: [], i0: [], i1: [] }; let key = -1, cur = null;
  const push = b => { for (const k of Object.keys(b)) B[k].push(b[k]); };
  for (let i = 0; i < M.n; i++) { const kk = Math.ceil(M.t[i] / len); if (kk !== key) { if (cur) push(cur); key = kk; cur = { closeT: kk * len, o: M.o[i], h: M.h[i], l: M.l[i], c: M.c[i], i0: i, i1: i }; } else { cur.h = Math.max(cur.h, M.h[i]); cur.l = Math.min(cur.l, M.l[i]); cur.c = M.c[i]; cur.i1 = i; } }
  if (cur) push(cur); B.n = B.c.length; return B;
}
function prepare(M, o = {}) {
  const B = o.barMin ? barsOf(M, o.barMin) : E.hourly(M), ind = E.indicators(B), f = o.fast || FAST, s = o.slow || SLOW; // o.barMin: bars of another length in minutes (the gold EMA test uses 15); default unchanged
  const ma = o.ma || ML.sma, fast = ma(B.c, f), slow = ma(B.c, s), X = crossEventsEps(fast, slow); // o.ma: another average (the EMA test passes ML.ema); default unchanged
  const R = new Float64Array(B.n); for (let k = 0; k < B.n; k++) R[k] = o.R != null ? o.R : RMULT * ind.atr[k];
  return { B, fast, slow, ev: X.ev, d0: X.d0, equal: X.equal, R, events: eventList(X.ev) };
}
// Cross events as in the specification (golden: fast > slow and previously fast <= slow; death the reverse), with differences below EPS treated as exact ties.
// Prices have at most 5 decimals, so a real difference between the two averages is at least about 5e-8; floating-point noise is about 1e-14. EPS = 1e-10 separates the two.
const EPS = 1e-10;
function crossEventsEps(fast, slow) {
  const n = fast.length, ev = new Int8Array(n); let d0 = -1, equal = 0;
  for (let k = 0; k < n; k++) if (isFinite(fast[k]) && isFinite(slow[k])) { d0 = k; break; }
  if (d0 < 0) return { ev, d0: -1, equal: 0 };
  for (let k = d0; k < n; k++) if (Math.abs(fast[k] - slow[k]) <= EPS) equal++;
  for (let k = d0 + 1; k < n; k++) {
    const up = fast[k] - slow[k] > EPS, down = slow[k] - fast[k] > EPS;
    if (up && fast[k - 1] - slow[k - 1] <= EPS) ev[k] = 1; else if (down && slow[k - 1] - fast[k - 1] <= EPS) ev[k] = -1;
  }
  return { ev, d0, equal };
}
function eventList(ev) { const out = []; for (let k = 0; k < ev.length; k++) if (ev[k]) out.push([k, ev[k]]); return out; }

// ---- futures roll times (17:00 New York on the second Thursday of Mar/Jun/Sep/Dec), in the same minute scale as M.t
const ROLL_T = ML.ROLLS.map(r => Date.parse(r + 'T17:00:00Z') / 60000);
const rollsHeld = (entryT, exitT, list = ROLL_T) => list.filter(rt => entryT < rt && exitT > rt).length; // list: a market with another roll cycle (GC) passes mk.rollT; default unchanged

// ---- one simulation. events = [[bar, +1|-1], ...] (signal at the close of that bar).
function simulate(M, B, mk, R, events, ls, stopOn, tpMult, trackMae) {
  const trades = []; let pos = null; const SL = mk.slip;
  const finish = (j1, rawExit, reason, open) => {
    const dir = pos.dir, fillOut = rawExit - dir * SL, pts = dir * (fillOut - pos.fill), entryT = M.t[pos.j0], exitT = M.t[j1];
    const t = { dir, j0: pos.j0, j1, k0: pos.k0, entryPx: pos.fill, exitPx: fillOut, rawIn: pos.raw, rawOut: rawExit, reason, open: !!open, entryT, exitT, Rpts: pos.R, date: E.dateOf(entryT), exitDate: E.dateOf(exitT), hours: (exitT - entryT) / 60 };
    if (mk.unit === 'usd') { t.rolls = rollsHeld(entryT, exitT, mk.rollT); t.usd = pts * mk.pv - mk.comm - t.rolls * mk.rollCost; t.netPts = t.usd / mk.pv; }
    else if (mk.unit === 'fx') { t.netPts = pts - mk.comm; t.usd = t.netPts / mk.pip; }
    else { t.netPts = pts - mk.cost; t.usd = t.netPts; t.finR = mk.finance * ((exitT - entryT) / 1440) / 365 * pos.raw / pos.R; }
    t.pnl = t.netPts / pos.R; t.gross = dir * (rawExit - pos.raw) / pos.R; t.mae = pos.mae / pos.R;
    if (mk.unit === 'oz') t.pnlFin = t.pnl - t.finR;
    trades.push(t); pos = null;
  };
  const scan = to => {
    if (!pos) return;
    if (pos.stop === null && pos.tp === null && !trackMae) { pos.sc = to + 1; return; }
    const dir = pos.dir;
    for (let j = pos.sc; j <= to; j++) {
      if (trackMae) { const adv = dir > 0 ? pos.fill - M.l[j] : M.h[j] - pos.fill; if (adv > pos.mae) pos.mae = adv; }
      if (pos.stop !== null && (dir > 0 ? M.l[j] <= pos.stop : M.h[j] >= pos.stop)) { finish(j, dir > 0 ? Math.min(M.o[j], pos.stop) : Math.max(M.o[j], pos.stop), 'stop'); return; }
      if (pos.tp !== null && (dir > 0 ? M.h[j] >= pos.tp : M.l[j] <= pos.tp)) { finish(j, dir > 0 ? Math.max(pos.tp, M.o[j]) : Math.min(pos.tp, M.o[j]), 'target'); return; }
    }
    pos.sc = to + 1;
  };
  for (const [k, e] of events) {
    scan(B.i1[k]); const j = B.i1[k] + 1; if (j >= M.n) break;
    if (pos && pos.dir !== e) finish(j, M.o[j], 'signal');
    if (!pos && (e > 0 || ls) && R[k] > 0) { const raw = M.o[j], fill = raw + e * SL; pos = { dir: e, j0: j, k0: k, raw, fill, R: R[k], stop: stopOn ? fill - e * R[k] : null, tp: tpMult ? fill + e * tpMult * R[k] : null, sc: j, mae: 0 }; }
  }
  if (pos) { scan(M.n - 1); if (pos) finish(M.n - 1, M.c[M.n - 1], 'open', true); }
  return trades;
}

// T123: a third at 1 R, a third at 2 R, a third at 3 R, stop 1 R, no break-even: the exact average of T1, T2 and T3 on the same entries
function combineThirds(t1, t2, t3) {
  if (t1.length !== t2.length || t1.length !== t3.length) throw new Error('T1, T2, T3 have different trade counts');
  return t1.map((a, i) => {
    const b = t2[i], c = t3[i]; if (a.j0 !== b.j0 || a.j0 !== c.j0 || a.dir !== b.dir || a.dir !== c.dir) throw new Error('T1, T2, T3 entries differ');
    const lots = [a, b, c], avg = k => (a[k] + b[k] + c[k]) / 3, last = lots.reduce((x, y) => y.exitT > x.exitT ? y : x, a);
    const t = { dir: a.dir, j0: a.j0, j1: last.j1, k0: a.k0, entryPx: a.entryPx, exitPx: last.exitPx, rawIn: a.rawIn, rawOut: last.rawOut, reason: 'thirds', lotReasons: lots.map(x => x.reason), open: lots.some(x => x.open), entryT: a.entryT, exitT: last.exitT, Rpts: a.Rpts, date: a.date, exitDate: last.exitDate, hours: last.hours,
      pnl: avg('pnl'), gross: avg('gross'), usd: avg('usd'), netPts: avg('netPts'), mae: Math.max(a.mae, b.mae, c.mae) };
    if (a.rolls != null) t.rolls = avg('rolls'); if (a.finR != null) { t.finR = avg('finR'); t.pnlFin = avg('pnlFin'); }
    return t;
  });
}
// all twelve variants of one market from the same events
function runAll(M, P, mk, events, trackMae) { // only the variants listed in VARIANTS are simulated (all twelve unless a study narrows the list in place)
  const out = {}, want = new Set(VARIANTS.map(v => v.id));
  for (const mode of ['L', 'LS']) {
    const ls = mode === 'LS', thirds = want.has(`GH-${mode}-T123`);
    for (const [rule, stop, tp] of RULES) if (rule !== 'T123' && (want.has(`GH-${mode}-${rule}`) || (thirds && ['T1', 'T2', 'T3'].includes(rule)))) out[`GH-${mode}-${rule}`] = simulate(M, P.B, mk, P.R, events, ls, stop, tp, trackMae);
    if (thirds) out[`GH-${mode}-T123`] = combineThirds(out[`GH-${mode}-T1`], out[`GH-${mode}-T2`], out[`GH-${mode}-T3`]);
  }
  for (const k of Object.keys(out)) if (!want.has(k)) delete out[k];
  return out;
}

// ---- matched control: the real state series, circularly shifted (same shifts for every variant of a market)
// state: +1 fast above slow, -1 below; on a bar where the two are exactly equal the previous state is kept, so the state series flips on the same bar as the cross rule (>= / <=) fires
function stateOfCarry(fast, slow, d0) { const s = new Int8Array(fast.length); let prev = 0; for (let k = d0; k < fast.length; k++) { const v = fast[k] - slow[k] > EPS ? 1 : slow[k] - fast[k] > EPS ? -1 : prev; s[k] = v || -1; prev = s[k]; } return s; }
const avgPnl = tr => tr.length ? tr.reduce((a, t) => a + t.pnl, 0) / tr.length : NaN;
function runControls(M, P, mk, realAvg, RUNS) {
  const state = P.state || stateOfCarry(P.fast, P.slow, P.d0), m = P.B.n - P.d0, minShift = Math.ceil(0.05 * m), avgs = {}, counts = {}; // a signal other than the cross (the Coppock test) passes its own state series in P.state
  for (const v of VARIANTS) { avgs[v.id] = []; counts[v.id] = []; }
  for (let r = 0; r < RUNS; r++) {
    const rnd = mulberry32(1000 + r), shift = A.randomShift(m, rnd, minShift), events = eventList(ML.shiftedEvents(state, P.d0, P.B.n, shift)), res = runAll(M, P, mk, events, false);
    for (const v of VARIANTS) { const tr = res[v.id]; counts[v.id].push(tr.length); const a = avgPnl(tr); if (isFinite(a)) avgs[v.id].push(a); }
  }
  const out = {};
  for (const v of VARIANTS) { const a = avgs[v.id]; out[v.id] = { runs: RUNS, usable: a.length, meanTrades: counts[v.id].reduce((x, y) => x + y, 0) / RUNS, median: a.length ? A.quant(a, 0.5) : NaN, p5: a.length ? A.quant(a, 0.05) : NaN, p95: a.length ? A.quant(a, 0.95) : NaN, percentile: a.length && isFinite(realAvg[v.id]) ? A.pct(a, realAvg[v.id]) : NaN }; }
  return out;
}
const inP = (t, a, b) => t.date >= a && t.date <= b;
module.exports = { barsOf, crossEventsEps, stateOfCarry, E, ML, A, MARKETS, VARIANTS, RULES, FAST, SLOW, RMULT, MIN_TRADES_FOR_VERDICT, prepare, eventList, simulate, combineThirds, runAll, runControls, avgPnl, rollsHeld, ROLL_T, inP, mulberry32 };
