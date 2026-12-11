// Self-test of the RSI(2) DAX test (rdx_spec.md, frozen 2026-11-12). Must pass before rdx_run.js prints any result.
// The engine is the SPY one (rsy_lib.js), whose own self-test (hand-worked days, mutations) must still pass; this file checks the DAX loader
// against an independent re-read of the raw Yahoo file, and the engine against the independent re-implementation rsy_ref.js fed from that
// re-read. Writes rdx_selftest_result.txt; the last line is PASSED or FAILED. Prints trade counts only.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const T = require('./rdx_lib.js'), REF = require('./rsy_ref.js');
const out = [], say = s => { console.log(s); out.push(s); }; let fails = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); if (!ok) fails++; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
// ---- 1. the SPY engine's own self-test still passes
let spyOk = false; try { execFileSync(process.execPath, [path.join(__dirname, 'rsy_selftest.js')], { stdio: 'pipe' }); spyOk = /\nPASSED/.test(fs.readFileSync(path.join(__dirname, 'rsy_selftest_result.txt'), 'utf8')); } catch (e) { spyOk = false; }
check('the SPY engine self-test (rsy_selftest.js) still passes', spyOk);
// ---- 2. the loader against an independent re-read of the raw Yahoo file (own date conversion, own null handling)
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'data_gdaxi', 'gdaxi_yahoo_chart_raw.json'), 'utf8')).chart.result[0];
const qt = raw.indicators.quote[0], indep = [];
for (let i = 0; i < raw.timestamp.length; i++) {
  if (qt.close[i] === null || qt.close[i] === undefined) continue;
  const date = new Date(raw.timestamp[i] * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  if (date > '2026-10-20') continue;
  indep.push({ date, close: qt.close[i], open: qt.open[i], div: 0 });
}
const M = T.loadData();
say(`DAX: ${M.N} days ${M.date[0]} .. ${M.date[M.N - 1]}; independent re-read ${indep.length} days`);
check('loader = independent re-read of the raw file: same days, closes and opens, up to 2026-10-20', M.N === indep.length && indep.every((r, i) => r.date === M.date[i] && r.close === M.c[i] && r.open === M.o[i]));
check('loader: 9,814 days from 1987-12-30 to 2026-10-20', M.N === 9814 && M.date[0] === '1987-12-30' && M.date[M.N - 1] === '2026-10-20');
check('loader: no dividend added (performance index) and no interest while out', M.d.every(x => x === 0) && M.rate.every(x => x === 0));
check('loader: the development period starts in 1988, the other boundaries are those of SPY', T.PERIODS[0][1] === '1988-01-01' && T.PERIODS[0][2] === '2005-12-31' && T.PERIODS[1][1] === '2006-01-01' && T.PERIODS[2][1] === '2016-01-01');
check('loader: the gap days of the data check are not in the data', T.GAPS.every(g => !M.date.includes(g)));
check('signals start on the 250th day, 1988-12-27', M.date[T.WARM] === '1988-12-27');
// ---- 3. engine against the independent re-implementation, fed from the independent re-read
const P = T.prepare(M), RI = REF.indicators(indep);
let bad = 0; for (let i = 249; i < M.N; i++) if (!near(RI.rsi[i], P.rsi[i]) || !near(RI.ma200[i], P.s200[i]) || !near(RI.ma5[i], P.s5[i])) bad++;
check('indicators equal to the reference from day 249', bad === 0, `${bad} days differ`);
const same = (a, b) => a.length === b.length && a.every((t, n) => t.entry === b[n].entry && t.exit === b[n].exit && near(t.pnl, b[n].pnl) && !!t.open === !!b[n].open);
for (const v of T.VARIANTS) {
  const tr = T.simulate(M, P, v), rf = REF.trades(indep, v.th);
  check(`${v.id} engine = independent reference, trade by trade`, same(tr, rf), `${tr.length} vs ${rf.length} trades`);
  check(`${v.id} no trade before day 249, none entered on its own exit day`, tr.every((t, n) => t.j >= 249 && (n === 0 || t.j > tr[n - 1].k)));
  const set = new Set(tr.map(t => t.j));
  check(`${v.id} control machinery with the real entries reproduces the real trades`, same(T.simulate(M, P, v, i => set.has(i)), tr));
  const pool = T.controlRun(M, P, v, 1, 1);
  check(`${v.id} control entries only above SMA200 and below SMA5, while flat`, pool.length > 0 && pool.every((t, n) => T.inState(M, P, t.j) && (n === 0 || t.j > pool[n - 1].k)));
  const ctl = T.runControls(M, P, v, tr, 20);
  check(`${v.id} control calibrated to the real trade count (20 runs)`, Math.abs(ctl.meanTrades - tr.length) / tr.length < 0.05, `${ctl.meanTrades.toFixed(1)} vs ${tr.length}`);
  const g = tr.filter(T.acrossGap).length;
  check(`${v.id} rule 3: trades open across a gap found by date`, g === tr.filter(t => T.GAPS.some(x => t.entry < x && x < t.exit)).length, `${g} trade(s)`);
}
// ---- 4. mutations must be detected against the reference
const ref10 = REF.trades(indep, 10);
check('mutation detected: exit average of 6 days', !same(T.simulate(M, T.prepare(M, { exitLen: 6 }), { th: 10 }), ref10));
check('mutation detected: threshold 15', !same(T.simulate(M, P, { th: 15 }), ref10));
const nextClose = T.simulate(M, P, { th: 10 }, i => i > T.WARM && T.isSignal(M, P, { th: 10 }, i - 1));
check('mutation detected: entry at the next close', !same(nextClose, ref10));
check('mutation detected: a dividend-adjusted loader (1% added on one day inside a trade)', (() => { const M2 = { ...M, d: M.d.slice() }; const t0 = T.simulate(M, P, { th: 10 })[5]; M2.d[t0.j + 1] = M.c[t0.j + 1] * 0.01; return !same(T.simulate(M2, P, { th: 10 }), ref10); })());
say(fails ? `\nFAILED (${fails} check(s))` : '\nPASSED');
fs.writeFileSync(path.join(__dirname, 'rdx_selftest_result.txt'), out.join('\n') + '\n');
process.exit(fails ? 1 : 0);
