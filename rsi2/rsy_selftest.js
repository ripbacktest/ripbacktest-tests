// Self-test of the RSI(2) SPY test (rsy_spec.md, frozen 2026-11-06). Must pass before rsy_run.js prints any result.
// Writes rsy_selftest_result.txt; the last line is PASSED or FAILED. Usage: node rsy_selftest.js
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./rsy_lib.js'), REF = require('./rsy_ref.js'), S2 = require('./sma200_lib.js');
const out = [], say = s => { console.log(s); out.push(s); }; let fails = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); if (!ok) fails++; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// ---- 1. hand-worked days (values worked by hand in the comments)
// closes 10, 12, ..., 68 (days 0-29, +2 a day), then 66, 57, 58, 61, 63, 65, 67 (days 30-36); a dividend of 0.50 on day 33; opens = previous close + 0.25
const C = []; for (let i = 0; i < 30; i++) C.push(10 + 2 * i); C.push(66, 57, 58, 61, 63, 65, 67);
const day0 = Date.parse('2000-01-03T00:00:00Z');
const mk = cs => ({ date: cs.map((_, i) => new Date(day0 + i * 864e5).toISOString().slice(0, 10)), o: cs.map((c, i) => i ? cs[i - 1] + 0.25 : c), c: cs.slice(), d: cs.map((_, i) => i === 33 ? 0.5 : 0), rate: cs.map(() => 5), N: cs.length });
const Mh = mk(C), Ph = T.prepare(Mh, { trendLen: 20, warm: 20 }), v10 = { th: 10 }, v5 = { th: 5 };
// SMA20 at day 31: days 12-29 sum (34 + 68) x 18 / 2 = 918, plus 66 + 57 -> 1041 / 20 = 52.05; SMA5 at days 32, 33, 34: 315/5 = 63, 310/5 = 62, 305/5 = 61
check('hand: SMA(20) and SMA(5)', near(Ph.s200[31], 52.05) && near(Ph.s5[32], 63) && near(Ph.s5[33], 62) && near(Ph.s5[34], 61) && isNaN(Ph.s200[18]) && isNaN(Ph.s5[3]));
// RSI(2): rising days give gain 2, loss 0 -> 100; day 30 (-2): gain (2+0)/2 = 1, loss (0+2)/2 = 1 -> 50; day 31 (-9): gain 0.5, loss (1+9)/2 = 5 -> 100 - 100/1.1 = 9.0909
check('hand: RSI(2) (100 on rising days, 50 after one loss, 9.09 after the big drop)', near(Ph.rsi[29], 100) && near(Ph.rsi[30], 50) && near(Ph.rsi[31], 100 - 100 / 1.1) && isNaN(Ph.rsi[1]), [29, 30, 31].map(i => Ph.rsi[i].toFixed(4)).join(' '));
const fr = T.rsi([10, 11, 10, 10, 9, 8.5]);   // gains/losses: +1, -1, 0, -1, -0.5; seed (1+0)/2, (0+1)/2 -> 50; then 0.25/0.25 -> 50; 0.125/0.625 -> 16.667; 0.0625/0.5625 -> 10
check('hand: RSI(2) on a mixed series (a flat day, then exactly 10)', near(fr[2], 50) && near(fr[3], 50) && near(fr[4], 100 - 100 / 1.2) && near(fr[5], 10, 1e-12), Array.from(fr).slice(2).map(x => x.toFixed(4)).join(' '));
const t10 = T.simulate(Mh, Ph, v10), t5 = T.simulate(Mh, Ph, v5);
// entry at the close of day 31 (57 > 52.05, RSI 9.09 < 10); 58 < 63 and 61 < 62 stay; 63 > 61 exits at the close of day 34
const G = (58 / 57) * (61.5 / 58) * (63 / 61);
check('hand: RS2-10 enters day 31 and exits day 34 (first close above SMA5)', t10.length === 1 && t10[0].j === 31 && t10[0].k === 34 && !t10[0].open, JSON.stringify(t10.map(t => [t.j, t.k])));
check('hand: the dividend inside the trade, and the cost', near(t10[0].gross, 100 * (G - 1)) && near(t10[0].pnl, 100 * (G - 1) - 0.04), t10[0].gross.toFixed(6));
check('hand: RS2-5 does not enter at RSI 9.09 (and RSI exactly 10 is not below 10)', t5.length === 0 && !(fr[5] < 10));
const Mt = mk(C.slice(0, 33)), tt = T.simulate(Mt, T.prepare(Mt, { trendLen: 20, warm: 20 }), v10);
check('hand: a trade open at the end of the data closes at the last close, flagged', tt.length === 1 && tt[0].open && tt[0].k === 32 && near(tt[0].gross, 100 * (58 / 57 - 1)));
const ta = T.simulate(Mh, Ph, v10, () => true);
check('hand: after an exit on day k the next entry is considered from day k + 1', ta.length > 1 && ta.every((t, n) => n === 0 || t.j === ta[n - 1].k + 1), JSON.stringify(ta.map(t => [t.j, t.k])));
const to = T.simulate(Mh, Ph, v10, undefined, 'open'), Go = (58 / 57.25) * (61.5 / 58) * (63 / 61) * (63.25 / 63);
check('hand: next-open fills (bought at the open of day 32, sold at the open of day 35)', to.length === 1 && near(to[0].gross, 100 * (Go - 1)) && to[0].exit === Mh.date[35], to.length ? to[0].gross.toFixed(6) : 'none');
const EQ = T.equity(Mh, t10, 20), tb = 1 + 5 / 100 / 360, half = 1 - 0.04 / 200;
check('hand: equity with T-bill interest while out and half the cost at entry and exit', near(EQ.eq[36], Math.pow(tb, 13) * half * half * G, 1e-12) && near(EQ.bh[36], Mh.c.slice(21, 37).reduce((g, c, n) => g * (c + Mh.d[21 + n]) / Mh.c[20 + n], 1), 1e-12));

// ---- 2-5. real data
const M = T.loadData(), P = T.prepare(M), days = REF.load();
say(`real data: ${M.N} days, ${M.date[0]} .. ${M.date[M.N - 1]}; signals from ${M.date[T.WARM]}`);
check('real: the reference reads the same days and closes', days.length === M.N && days.every((d, i) => d.date === M.date[i] && d.close === M.c[i] && d.div === M.d[i]));
const RI = REF.indicators(days); let bad = 0; for (let i = 249; i < M.N; i++) if (!near(RI.rsi[i], P.rsi[i], 1e-9) || !near(RI.ma200[i], P.s200[i], 1e-9) || !near(RI.ma5[i], P.s5[i], 1e-9)) bad++;
check('real: indicators equal to the reference from day 249', bad === 0, `${bad} days differ`);
const same = (a, b) => a.length === b.length && a.every((t, n) => t.entry === b[n].entry && t.exit === b[n].exit && near(t.pnl, b[n].pnl, 1e-9) && !!t.open === !!b[n].open);
const real = {};
for (const v of T.VARIANTS) {
  const tr = T.simulate(M, P, v), rf = REF.trades(days, v.th); real[v.id] = tr;
  check(`real: ${v.id} engine = independent reference, trade by trade`, same(tr, rf), `${tr.length} vs ${rf.length} trades`);
  check(`real: ${v.id} no trade before day 249, none on its own exit day`, tr.every((t, n) => t.j >= T.WARM && (n === 0 || t.j > tr[n - 1].k)));
  const set = new Set(tr.map(t => t.j));
  check(`real: ${v.id} the control machinery with the real entries reproduces the real trades`, same(T.simulate(M, P, v, i => set.has(i)), tr));
  const pool = T.controlRun(M, P, v, 1, 1);
  check(`real: ${v.id} control entries only on days above SMA200 and below SMA5, while flat`, pool.length > 0 && pool.every((t, n) => T.inState(M, P, t.j) && (n === 0 || t.j > pool[n - 1].k)));
  const ctl = T.runControls(M, P, v, tr, 20);
  check(`real: ${v.id} control calibrated to the real trade count (20 runs)`, Math.abs(ctl.meanTrades - tr.length) / tr.length < 0.03, `${ctl.meanTrades.toFixed(1)} vs ${tr.length}`);
}
// ---- 6. mutation check: each deliberate change must break the match with the reference
const ref10 = REF.trades(days, 10);
for (const [name, o, vv, mode] of [['threshold 11', {}, { th: 11 }, 'close'], ['exit average of 6 days', { exitLen: 6 }, { th: 10 }, 'close'], ['RSI smoothing of 3', { rsiPeriod: 3 }, { th: 10 }, 'close'], ['fills at the next open', {}, { th: 10 }, 'open']]) {
  const tm = T.simulate(M, T.prepare(M, o), vv, undefined, mode);
  check(`mutation detected: ${name}`, !same(tm, ref10), `${tm.length} trades vs ${ref10.length}`);
}
say(fails ? `\nFAILED (${fails} check(s))` : '\nPASSED');
fs.writeFileSync(path.join(__dirname, 'rsy_selftest_result.txt'), out.join('\n') + '\n');
process.exit(fails ? 1 : 0);
