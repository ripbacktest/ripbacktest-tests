// Shared helpers for the control audit scripts (rsi2_, dc_, mc_, st_control_check.js). Added 2026-10-08.
// Each script re-runs a published strategy against random controls matched on the signal's state, and NEVER writes to the frozen engines' output files.
'use strict';
const L = require('./hourly_lib.js');
const pct = (arr, v) => arr.filter(x => x < v).length / arr.length * 100;
const quant = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };
// bisection (log scale) on a per-bar probability so that the mean trade count of the random runs matches the real count
function calibrate(runFn, target, seeds = 4, iters = 22) {
  let lo = Math.log(1e-5), hi = Math.log(1), p = 0.01;
  for (let it = 0; it < iters; it++) { p = Math.exp((lo + hi) / 2); const c = Array.from({ length: seeds }, (_, s) => runFn(p, 900 + s + 1).length).reduce((a, b) => a + b, 0) / seeds; if (c > target) hi = Math.log(p); else lo = Math.log(p); }
  return p;
}
// run RUNS random simulations; returns the summary used on the site
function control(runFn, p, realAvg, RUNS, stats) {
  const avgs = [], counts = [];
  for (let r = 0; r < RUNS; r++) { const tr = runFn(p, 1000 + r), s = stats(tr); avgs.push(s.avg); counts.push(s.n); }
  const ok = avgs.filter(isFinite);
  return { median: quant(ok, 0.5), p5: quant(ok, 0.05), p95: quant(ok, 0.95), percentile: pct(ok, realAvg), meanTrades: counts.reduce((a, b) => a + b, 0) / RUNS };
}
// circular shift of a per-bar series: value at bar k is taken from bar (k + s) mod n
const shifted = (arr, s) => { const n = arr.length; return k => arr[(k + s) % n]; };
function randomShift(n, rnd, minShift) { return minShift + Math.floor(rnd() * (n - 2 * minShift)); }
module.exports = { L, pct, quant, calibrate, control, shifted, randomShift };
