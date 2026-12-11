// Self-test of the RSI(2) QQQ test (rqq_spec.md, frozen 2026-11-07). Must pass before rqq_run.js prints any result.
// The engine is the SPY one (rsy_lib.js), whose own self-test (hand-worked days, mutations) must still pass; this file checks the QQQ loader and
// the engine against the independent re-implementation on QQQ. Writes rqq_selftest_result.txt; the last line is PASSED or FAILED.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const T = require('./rqq_lib.js'), REF = require('./rsy_ref.js');
const out = [], say = s => { console.log(s); out.push(s); }; let fails = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); if (!ok) fails++; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
// ---- 1. the SPY engine's own self-test still passes
let spyOk = false; try { execFileSync(process.execPath, [path.join(__dirname, 'rsy_selftest.js')], { stdio: 'pipe' }); spyOk = /\nPASSED/.test(fs.readFileSync(path.join(__dirname, 'rsy_selftest_result.txt'), 'utf8')); } catch (e) { spyOk = false; }
check('the SPY engine self-test (rsy_selftest.js) still passes', spyOk);
// ---- 2. the loader
const M = T.loadData(), raw = fs.readFileSync(path.join(__dirname, 'data_qqq', 'qqq_daily.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
const kept = raw.filter(r => r[0] <= T.END), adj = kept.map(r => +r[5]);
say(`QQQ: ${M.N} days ${M.date[0]} .. ${M.date[M.N - 1]} (file ${raw.length} days to ${raw[raw.length - 1][0]}); dividends ${M.d.filter(x => x > 0).length}`);
check('loader: first day 1999-03-10, last day 2026-10-20, every file row up to it', M.date[0] === '1999-03-10' && M.date[M.N - 1] === '2026-10-20' && M.N === kept.length && kept.every((r, i) => r[0] === M.date[i] && +r[4] === M.c[i] && +r[1] === M.o[i]));
let g = 1; for (let i = 1; i < M.N; i++) g *= (M.c[i] + M.d[i]) / M.c[i - 1];
check('loader: total return with dividends equals Yahoo adjusted close over the kept days (within 0.05%)', Math.abs(g / (adj[adj.length - 1] / adj[0]) - 1) < 0.0005, `x${g.toFixed(4)} vs x${(adj[adj.length - 1] / adj[0]).toFixed(4)}`);
check('loader: no daily move above 20% (the 2000 split is adjusted)', M.c.every((c, i) => i === 0 || Math.abs(c / M.c[i - 1] - 1) < 0.2));
check('loader: T-bill rate on every day', M.rate.every(isFinite));
// ---- 3. engine against the independent re-implementation on QQQ
const days = M.date.map((date, i) => ({ date, close: M.c[i], div: M.d[i] })), P = T.prepare(M);
const RI = REF.indicators(days); let bad = 0; for (let i = 249; i < M.N; i++) if (!near(RI.rsi[i], P.rsi[i]) || !near(RI.ma200[i], P.s200[i]) || !near(RI.ma5[i], P.s5[i])) bad++;
check('indicators equal to the reference from day 249', bad === 0, `${bad} days differ`);
const same = (a, b) => a.length === b.length && a.every((t, n) => t.entry === b[n].entry && t.exit === b[n].exit && near(t.pnl, b[n].pnl) && !!t.open === !!b[n].open);
for (const v of T.VARIANTS) {
  const tr = T.simulate(M, P, v), rf = REF.trades(days, v.th);
  check(`${v.id} engine = independent reference, trade by trade`, same(tr, rf), `${tr.length} vs ${rf.length} trades`);
  const set = new Set(tr.map(t => t.j));
  check(`${v.id} control machinery with the real entries reproduces the real trades`, same(T.simulate(M, P, v, i => set.has(i)), tr));
  const pool = T.controlRun(M, P, v, 1, 1);
  check(`${v.id} control entries only above SMA200 and below SMA5, while flat`, pool.length > 0 && pool.every((t, n) => T.inState(M, P, t.j) && (n === 0 || t.j > pool[n - 1].k)));
  const ctl = T.runControls(M, P, v, tr, 20);
  check(`${v.id} control calibrated to the real trade count (20 runs)`, Math.abs(ctl.meanTrades - tr.length) / tr.length < 0.04, `${ctl.meanTrades.toFixed(1)} vs ${tr.length}`);
}
const tm = T.simulate(M, T.prepare(M, { exitLen: 6 }), { th: 10 });
check('mutation detected on QQQ: exit average of 6 days', !same(tm, REF.trades(days, 10)));
say(fails ? `\nFAILED (${fails} check(s))` : '\nPASSED');
fs.writeFileSync(path.join(__dirname, 'rqq_selftest_result.txt'), out.join('\n') + '\n');
process.exit(fails ? 1 : 0);
