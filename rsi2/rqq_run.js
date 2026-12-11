// The RSI(2) strategy on QQQ (Connors' rules, replicated from SPY): the run described in rqq_spec.md (frozen 2026-11-07). Written from rsy_run.js.
// Refuses to run unless the spec is frozen and rqq_selftest.js passed on the current code. Usage: node rqq_run.js [--runs=500] [--out=./rqq_out]
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./rqq_lib.js'), { A, E, ML } = T;
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const RUNS = +arg('runs', 500), OUT = path.resolve(__dirname, arg('out', './rqq_out'));
if (!/\*\*frozen 2026-11-07/.test(fs.readFileSync(path.join(__dirname, 'rqq_spec.md'), 'utf8'))) { console.error('rqq_spec.md is not frozen.'); process.exit(1); }
const stFile = path.join(__dirname, 'rqq_selftest_result.txt');
if (!fs.existsSync(stFile) || !/\nPASSED/.test(fs.readFileSync(stFile, 'utf8')) || fs.statSync(stFile).mtimeMs < Math.max(...['rqq_lib.js', 'rsy_lib.js', 'rsy_ref.js', 'rqq_run.js', 'rqq_selftest.js'].map(f => fs.statSync(path.join(__dirname, f)).mtimeMs))) { console.error('The self-test has not passed on the current code. Run rqq_selftest.js first.'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const log = [], say = s => { console.log(s); log.push(s); };
const f2 = v => v != null && isFinite(v) ? v.toFixed(2) : '--', f3 = v => v != null && isFinite(v) ? v.toFixed(3) : '--', pc = v => (v * 100).toFixed(1) + '%';
const inP = (t, a, b) => t.date >= a && t.date <= b, TBAR = 2.5, EXTRA = 0.06;
const gateList = (S, pct, n10) => [['1 PF >= 1.2 in validation', S[1].pf >= 1.2, `VAL PF ${f2(S[1].pf)}`], ['2 >= 50 trades in each period', S.every(x => x.n >= 50), S.map(x => x.n).join(' / ')], [`3 t >= ${TBAR.toFixed(1)} on development`, S[0].t >= TBAR, `DEV t ${f2(S[0].t)}`], ['4 above 95th pct of the control', pct >= 95, `percentile ${f2(pct)}`], ['5 positive without top-10 trades', n10 > 0, `${f2(n10)} %`], ['6 holdout net positive (partly used)', S[2].net > 0, `HOLDOUT net ${f2(S[2].net)} % PF ${f2(S[2].pf)}`]];
const verdictOf = (n, g) => n < 30 ? 'Inconclusive' : g.every(x => x[1]) ? 'Survivor' : 'Buried';
say(`RSI(2) on QQQ, daily closes, Connors' rules replicated from SPY (spec rqq_spec.md). Run ${new Date().toISOString()}; ${RUNS} control runs per variant. Results in net % per trade, 0.04% cost per round trip, fills at the close.`);
const M = T.loadData(), P = T.prepare(M);
say(`data: ${M.N} days, ${M.date[0]} .. ${M.date[M.N - 1]}; signals from ${M.date[T.WARM]}; ${M.d.filter(x => x > 0).length} dividends`);
const spyEntries = new Set(fs.readFileSync(path.join(__dirname, 'rsy_out', 'rsy_trades_RS2-10.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(l => l.split(',')[0]));
const gates = {}, summary = {}, curves = {};
const BH = (() => { const e = T.equity(M, [], T.WARM); return T.curveStats(M, e.bh, T.WARM, null); })();
for (const v of T.VARIANTS) {
  const tr = T.simulate(M, P, v), n = tr.length, avg = T.avg(tr);
  for (const t of tr) { let w = 0; for (let i = t.j + 1; i <= t.k; i++) w = Math.min(w, 100 * (T.growthClose(M, t.j, i) - 1)); t.mae = w; }
  const Pst = T.PERIODS.map(([, a, b]) => E.stats(tr.filter(t => inP(t, a, b)))), all = E.stats(tr);
  const t0 = Date.now(), ctl = T.runControls(M, P, v, tr, RUNS), pct = A.pct(ctl.values, avg);
  const wins = tr.filter(t => t.pnl > 0).length, wil = ML.wilson(wins, n);
  const sorted = [...tr].sort((x, y) => y.pnl - x.pnl), net10 = sorted.slice(10).reduce((s, t) => s + t.pnl, 0), net20 = sorted.slice(20).reduce((s, t) => s + t.pnl, 0), top10 = sorted.slice(0, 10).reduce((s, t) => s + t.pnl, 0);
  const days = tr.map(t => t.days).sort((a, b) => a - b), medDays = days[Math.floor(days.length / 2)], maxDays = days[days.length - 1], worst = [...tr].sort((x, y) => x.mae - y.mae)[0];
  const byYear = {}; for (const t of tr) { const y = t.date.slice(0, 4); byYear[y] = byYear[y] || { n: 0, r: 0 }; byYear[y].n++; byYear[y].r += t.pnl; }
  const opn = T.simulate(M, P, v, undefined, 'open'), opnAll = E.stats(opn), opnP = T.PERIODS.map(([, a, b]) => E.stats(opn.filter(t => inP(t, a, b))));
  const EQ = T.equity(M, tr, T.WARM), cs = T.curveStats(M, EQ.eq, T.WARM, EQ.inAt);
  const step = 5, curve = { dates: [], eq: [], bh: [] }; for (let i = T.WARM; i < M.N; i += step) { curve.dates.push(M.date[i]); curve.eq.push(+EQ.eq[i].toFixed(5)); curve.bh.push(+EQ.bh[i].toFixed(5)); }
  curve.dates.push(M.date[M.N - 1]); curve.eq.push(+EQ.eq[M.N - 1].toFixed(5)); curve.bh.push(+EQ.bh[M.N - 1].toFixed(5)); curves[v.id] = curve;
  const shared = tr.filter(t => spyEntries.has(t.entry)).length;
  say(`\n=== ${v.id}: buy at the close when close > SMA200 and RSI(2) < ${v.th}; sell at the first close above SMA5 ===`);
  T.PERIODS.forEach(([nm], i) => say(`  ${nm.padEnd(8)} n=${String(Pst[i].n).padStart(4)} net ${f2(Pst[i].net)} %  avg ${f3(Pst[i].avg)} %  PF ${f2(Pst[i].pf)} t ${f2(Pst[i].t)}`));
  say(`  ALL      n=${n} net ${f2(all.net)} % avg ${f3(avg)} % (gross ${f3(all.gross / n)} %); PF ${f2(all.pf)} t ${f2(all.t)}; with 0.10% cost avg ${f3(avg - EXTRA)} %`);
  say(`  win rate ${wins}/${n} = ${pc(wins / n)} (95% Wilson ${pc(wil[0])}-${pc(wil[1])}); trading days held median ${medDays} max ${maxDays}; open at the end: ${tr.filter(t => t.open).length}`);
  say(`  the 10 best trades ${f2(top10)} %; net without the 10 best ${f2(net10)} %, without the 20 best ${f2(net20)} %`);
  say(`  worst open loss at a close (open positions included): ${f2(worst.mae)} % (trade entered ${worst.entry}, exited ${worst.exit})`);
  say(`  next-open fills (descriptive): n=${opnAll.n} avg ${f3(opnAll.avg)} % PF ${f2(opnAll.pf)} t ${f2(opnAll.t)}; by period avg ${opnP.map(p => f3(p.avg)).join(' / ')} %`);
  say(`  whole strategy from ${cs.start} with T-bill interest while out: growth x${f2(cs.growth)} (${pc(cs.cagr)} a year), max drawdown ${pc(cs.maxDD)} (${cs.ddFrom} to ${cs.ddTo}), volatility ${pc(cs.volAnn)}, invested ${pc(cs.invested)} of days; buy and hold x${f2(BH.growth)} (${pc(BH.cagr)} a year), max drawdown ${pc(BH.maxDD)}, volatility ${pc(BH.volAnn)}`);
  say(`  crashes (strategy / buy and hold): ${cs.crash.map((c, i) => `${c.name} ${pc(c.ret)} / ${pc(BH.crash[i].ret)}`).join('; ')}`);
  say(`  entry days shared with SPY RS2-10: ${shared} of ${n}`);
  say(`  by year (n, net %): ${Object.keys(byYear).sort().map(y => `${y} ${byYear[y].n} ${f2(byYear[y].r)}`).join(' | ')}`);
  say(`  control (random entries on dips in an uptrend: close > SMA200 and < SMA5; p ${ctl.p.toExponential(3)}; ${RUNS} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s): mean trades ${f2(ctl.meanTrades)}, median avg ${f3(ctl.median)} %, 5-95% ${f3(ctl.p5)} .. ${f3(ctl.p95)} %; real avg ${f3(avg)} % at percentile ${f2(pct)}`);
  const g = gateList(Pst, pct, net10), verdict = verdictOf(n, g); gates[v.id] = g;
  g.forEach(([l, ok, d]) => say(`  [${ok ? 'PASS' : 'FAIL'}] ${l}: ${d}`)); say(`  VERDICT ${verdict} (${g.filter(x => x[1]).length}/6 gates)`);
  summary[v.id] = { n, avg, all, P: Pst, win: wins / n, wilson: wil, top10, net10, net20, medDays, maxDays, worstMae: worst.mae, worstTrade: { entry: worst.entry, exit: worst.exit }, avg010: avg - EXTRA, nextOpen: { all: opnAll, P: opnP }, curve: cs, byYear, sharedWithSpy: shared, control: { ...ctl, values: undefined, percentile: pct }, verdict, gatesPassed: g.filter(x => x[1]).length };
  fs.writeFileSync(path.join(OUT, `rqq_trades_${v.id}.csv`), 'entry_close,exit_close,trading_days,gross_pct,net_pct,worst_open_pct,open_at_end\n' + tr.map(t => [t.entry, t.exit, t.days, t.gross.toFixed(4), t.pnl.toFixed(4), t.mae.toFixed(3), t.open ? 'yes' : 'no'].join(',')).join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, `rqq_control_${v.id}.json`), JSON.stringify(ctl.values));
}
say(`\nbuy and hold from ${BH.start}: x${f2(BH.growth)}, ${pc(BH.cagr)} a year, max drawdown ${pc(BH.maxDD)} (${BH.ddFrom} to ${BH.ddTo})`);
fs.writeFileSync(path.join(OUT, 'rqq_gates.json'), JSON.stringify(gates, null, 1)); fs.writeFileSync(path.join(OUT, 'rqq_summary.json'), JSON.stringify({ buyHold: BH, summary }, null, 1)); fs.writeFileSync(path.join(OUT, 'rqq_curves.json'), JSON.stringify(curves));
fs.writeFileSync(path.join(OUT, 'rqq_results.txt'), log.join('\n') + '\n');
