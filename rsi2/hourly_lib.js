// Shared engine for hourly ES strategies with optional signal exits, fixed stop/target and time limit.
// Used by bb_protocol.js (Bollinger) and round2_rsi2.js. Costs and conventions are those of rsi2_protocol.js.
'use strict';
const fs = require('fs'), path = require('path');
const E = require('./rsi2_protocol.js');
const { stats, iso, dateOf } = E;
const TICK = 0.25, PV = 50, COMM = 5.76, SLIP = 0.25;
const PERIODS = [['DEV', '2020-01-01', '2023-12-31'], ['VAL', '2024-01-01', '2025-03-31'], ['HOLDOUT', '2025-04-01', '2099-12-31']];

// cfg: { entryFn(k)->dir, eligible(k)->bool, sl(k,dir,entryPx)->price|null, tp(k,dir,entryPx)->price|null,
//        signalExit(k,pos)->bool, maxBars (0=none), start }
function genSim(M, B, cfg) {
  const trades = []; let pos = 0, entryPx = 0, rawEntry = 0, stopPx = null, tpPx = null, k0 = -1, m0 = -1, entryT = 0, mae = 0;
  const close = (rawExit, fillExit, exitT, reason, k) => {
    const pts = pos * (fillExit - entryPx);
    trades.push({ date: dateOf(entryT), exitDate: dateOf(exitT), dir: pos, entry: entryPx, exit: fillExit, pts, gross: pos * (rawExit - rawEntry) * PV, pnl: pts * PV - COMM, reason, bars: k - k0, mae });
  };
  for (let k = cfg.start || 200; k < B.n; k++) {
    const mod = B.closeT[k] % 1440, dow = new Date(B.closeT[k] * 60000).getUTCDay(), fridayClose = dow === 5 && mod >= 960;
    if (pos !== 0) {
      const from = k === k0 + 1 ? m0 : Math.max(B.i0[k], m0); let done = false;
      for (let j = from; j <= B.i1[k]; j++) {
        const adv = pos > 0 ? entryPx - M.l[j] : M.h[j] - entryPx; if (adv > mae) mae = adv;
        if (stopPx !== null && (pos > 0 ? M.l[j] <= stopPx : M.h[j] >= stopPx)) { const raw = pos > 0 ? Math.min(M.o[j], stopPx) : Math.max(M.o[j], stopPx); close(raw, pos > 0 ? raw - SLIP : raw + SLIP, M.t[j], 'stop', k); pos = 0; done = true; break; }
        if (tpPx !== null && (pos > 0 ? M.h[j] >= tpPx : M.l[j] <= tpPx)) { const raw = pos > 0 ? Math.max(tpPx, M.o[j]) : Math.min(tpPx, M.o[j]); close(raw, pos > 0 ? raw - SLIP : raw + SLIP, M.t[j], 'target', k); pos = 0; done = true; break; }
      }
      if (!done) {
        const reason = fridayClose ? 'weekend' : (cfg.maxBars && k - (k0 + 1) >= cfg.maxBars) ? 'time' : (cfg.signalExit && cfg.signalExit(k, pos)) ? 'signal' : null;
        if (reason) { const j = B.i1[k] + 1; if (j < M.n) { const raw = M.o[j]; close(raw, pos > 0 ? raw - SLIP : raw + SLIP, M.t[j], reason, k); } pos = 0; }
        continue;
      }
    }
    if (fridayClose || !cfg.eligible(k)) continue;
    const dir = cfg.entryFn(k); if (!dir) continue;
    const j = B.i1[k] + 1; if (j >= M.n) break;
    rawEntry = M.o[j]; entryPx = rawEntry + dir * SLIP; entryT = M.t[j];
    stopPx = cfg.sl ? cfg.sl(k, dir, entryPx) : null; tpPx = cfg.tp ? cfg.tp(k, dir, entryPx) : null;
    pos = dir; k0 = k; m0 = j; mae = 0;
  }
  return trades;
}

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const quant = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };
const pct = (arr, v) => arr.filter(x => x < v).length / arr.length * 100;
const f0 = v => Math.round(v).toLocaleString('en-US');
const fmt = s => `n=${String(s.n).padStart(4)} net ${f0(s.net).padStart(8)} $ (gross ${f0(s.gross).padStart(8)}) PF ${isFinite(s.pf) ? s.pf.toFixed(2) : ' -- '} t ${isFinite(s.t) ? s.t.toFixed(2).padStart(5) : '  -- '} win ${isFinite(s.win) ? (s.win * 100).toFixed(0) : '--'}% avg ${isFinite(s.avg) ? Math.round(s.avg) : '--'} $ maxDD ${f0(s.dd)} $`;
const inP = (t, a, b) => t.date >= a && t.date <= b;
function underwater(trades) { let eq = 0, peak = 0, pd = trades.length ? trades[0].exitDate : null, w = 0; for (const t of trades) { eq += t.pnl; if (eq >= peak) { peak = eq; pd = t.exitDate; } else w = Math.max(w, (Date.parse(t.exitDate) - Date.parse(pd)) / 864e5); } return w; }
function monthEnds(trades, months) { let eq = 0, i = 0; return months.map(m => { while (i < trades.length && trades[i].exitDate.slice(0, 7) <= m) { eq += trades[i].pnl; i++; } return eq; }); }
function monthsFor(M) { const d1 = new Date(M.t[M.n - 1] * 60000), out = []; for (let y = 2020, m = 1; y < d1.getUTCFullYear() || (y === d1.getUTCFullYear() && m <= d1.getUTCMonth() + 1); m === 12 ? (y++, m = 1) : m++) out.push(`${y}-${String(m).padStart(2, '0')}`); return out; }

// Full protocol analysis of one variant. randCfg(p, seed) must return a genSim cfg with random entries.
function analyze(id, title, M, B, realCfg, randCfg, opts) {
  const { say, outDir, RUNS, tGate, prefix, months, equityOut, gatesOut, summary } = opts;
  const real = opts.sims ? opts.sims.real() : genSim(M, B, realCfg), P = PERIODS.map(([n, a, b]) => stats(real.filter(t => inP(t, a, b)))), all = stats(real);
  say(`\n=== ${id}: ${title} ===`);
  PERIODS.forEach(([n], i) => say(`  ${n.padEnd(8)} ${fmt(P[i])}`));
  say(`  ALL      ${fmt(all)}`);
  const longs = real.filter(t => t.dir > 0), shorts = real.filter(t => t.dir < 0);
  say(`  longs    ${fmt(stats(longs))}`); if (shorts.length) say(`  shorts   ${fmt(stats(shorts))}`);
  const years = [...new Set(real.map(t => t.date.slice(0, 4)))];
  say('  by year: ' + years.map(y => { const s = stats(real.filter(t => t.date.startsWith(y))); return `${y} n${s.n} PF ${isFinite(s.pf) ? s.pf.toFixed(2) : '--'} ${f0(s.net)}`; }).join(' | '));
  const reasons = {}; for (const t of real) reasons[t.reason] = (reasons[t.reason] || 0) + 1;
  let eqc = 0, pkc = 0, openDD = 0, worstMae = 0; for (const t of real) { openDD = Math.min(openDD, eqc - t.mae * PV - pkc); worstMae = Math.max(worstMae, t.mae * PV); eqc += t.pnl; pkc = Math.max(pkc, eqc); }
  say('  drawdown on closed trades ' + f0(all.dd) + ' $; approx. drawdown INCLUDING open losses ' + f0(openDD) + ' $; worst single open loss ' + f0(-worstMae) + ' $');
  say(`  exits: ${JSON.stringify(reasons)}; avg bars held ${(real.reduce((a, t) => a + t.bars, 0) / Math.max(1, real.length)).toFixed(1)}; costs/trade ~ ${((all.gross - all.net) / Math.max(1, all.n)).toFixed(1)} $; longest time under water ${Math.round(underwater(real))} days`);
  fs.writeFileSync(path.join(outDir, `${prefix}_trades_${id}.csv`), 'entry_date,exit_date,dir,entry,exit,points,gross_usd,net_usd,exit_reason,bars_held\n' + real.map(t => [t.date, t.exitDate, t.dir > 0 ? 'long' : 'short', t.entry, t.exit, t.pts, t.gross.toFixed(2), t.pnl.toFixed(2), t.reason, t.bars].join(',')).join('\n'));
  let lo = 1e-5, hi = 0.6, p = 0.02;
  for (let it = 0; it < 12; it++) { p = (lo + hi) / 2; const n = [1, 2].map(s => (opts.sims ? opts.sims.rand(p, 900 + s) : genSim(M, B, randCfg(p, 900 + s))).length).reduce((a, b) => a + b, 0) / 2; if (n > all.n) hi = p; else lo = p; }
  const avgs = [], nets = [], counts = [], eqRuns = [];
  for (let r = 0; r < RUNS; r++) { const tr = opts.sims ? opts.sims.rand(p, 1000 + r) : genSim(M, B, randCfg(p, 1000 + r)), s = stats(tr); avgs.push(s.avg); nets.push(s.net); counts.push(s.n); eqRuns.push(monthEnds(tr, months)); }
  const ok = avgs.filter(isFinite), pctAvg = pct(ok, all.avg);
  equityOut.strategies[id] = monthEnds(real, months);
  equityOut.bands[id] = { lo: months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.05)), med: months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.5)), hi: months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.95)) };
  const net10 = [...real].sort((a, b) => b.pnl - a.pnl).slice(10).reduce((a, t) => a + t.pnl, 0);
  const rnd = mulberry32(7), xs = real.map(t => t.pnl), bs = []; for (let b = 0; b < 3000; b++) { let s = 0; for (let i = 0; i < xs.length; i++) s += xs[Math.floor(rnd() * xs.length)]; bs.push(s / xs.length); }
  say(`  Random control: p=${p.toFixed(5)}; ${RUNS} runs; trade count mean ${(counts.reduce((a, b) => a + b, 0) / RUNS).toFixed(0)} (real ${all.n}); avg net $/trade random median ${quant(ok, 0.5).toFixed(1)}, 5th ${quant(ok, 0.05).toFixed(1)}, 95th ${quant(ok, 0.95).toFixed(1)}; real ${all.avg.toFixed(1)} -> percentile ${pctAvg.toFixed(1)}`);
  say(`  Bootstrap 95% CI mean $/trade: [${quant(bs, 0.025).toFixed(1)}, ${quant(bs, 0.975).toFixed(1)}], P(mean<=0) = ${(bs.filter(x => x <= 0).length / bs.length * 100).toFixed(1)}%; net without 10 best trades ${f0(net10)} $`);
  const g = [
    ['1 PF >= 1.2 in validation', P[1].pf >= 1.2, `VAL PF ${isFinite(P[1].pf) ? P[1].pf.toFixed(2) : '--'}`],
    ['2 >= 50 trades in each period', P.every(x => x.n >= 50), P.map(x => x.n).join(' / ')],
    [`3 t >= ${tGate.toFixed(1)} on development`, P[0].t >= tGate, `DEV t ${isFinite(P[0].t) ? P[0].t.toFixed(2) : '--'}`],
    ['4 above 95th pct of random runs', pctAvg >= 95, `percentile ${pctAvg.toFixed(1)}`],
    ['5 positive without top-10 trades', net10 > 0, `${f0(net10)} $`],
    ['6 holdout net positive (flagged used)', P[2].net > 0, `HOLDOUT net ${f0(P[2].net)} $ PF ${isFinite(P[2].pf) ? P[2].pf.toFixed(2) : '--'}`],
  ];
  gatesOut[id] = g; for (const [l, okk, d] of g) say(`  [${okk ? 'PASS' : 'FAIL'}] ${l}: ${d}`);
  say(`  -> ${id}: ${g.every(x => x[1]) ? 'passes every gate' : g.filter(x => !x[1]).length + ' gate(s) failed'}`);
  summary[id] = { title, all, P, pctAvg, net10, ci: [quant(bs, 0.025), quant(bs, 0.975)], pLE0: bs.filter(x => x <= 0).length / bs.length, gross: all.gross, costPer: (all.gross - all.net) / Math.max(1, all.n), underwater: underwater(real), openDD, worstOpenLoss: -worstMae, randMedianAvg: quant(ok, 0.5), randMedianNet: quant(nets, 0.5), rand95Net: quant(nets, 0.95), longs: stats(longs), shorts: stats(shorts), reasons, years: Object.fromEntries(years.map(y => [y, stats(real.filter(t => t.date.startsWith(y)))])) };
  return real;
}
module.exports = { E, genSim, analyze, mulberry32, quant, pct, f0, fmt, monthsFor, monthEnds, PERIODS, stats, SLIP, TICK, PV, COMM };
