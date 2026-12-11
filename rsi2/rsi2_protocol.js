// ESH1 RSI(2) pullback - RIP Backtest protocol v1.0 run. Rules: see rsi2_spec.md (frozen before this was run).
// Usage: node rsi2_protocol.js ../ES_1min.csv [--runs=500] [--out=./rsi2_out]
const fs = require('fs');
const path = require('path');

const TICK = 0.25, PV = 50, COMM = 5.76, SLIP = 0.25;
const PERIODS = [['DEV', '2020-01-01', '2023-12-31'], ['VAL', '2024-01-01', '2025-03-31'], ['HOLDOUT', '2025-04-01', '2099-12-31']];
const TREND = 200, EXITMA = 5, RSIP = 2, ATRP = 14, LONG_BELOW = 10, SHORT_ABOVE = 90, STOPX = 3, MAXBARS = 24;
const ENTRY_FROM = 10 * 60, ENTRY_TO = 16 * 60;

// ---------- data ----------
function loadMinutes(file) {
  const text = fs.readFileSync(file, 'utf8');
  let n = 0; for (let i = text.indexOf('\n') + 1; i < text.length; i = text.indexOf('\n', i) + 1 || text.length) n++;
  const t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n);
  let k = 0, start = text.indexOf('\n') + 1;
  while (start < text.length) {
    let end = text.indexOf('\n', start); if (end < 0) end = text.length;
    const line = text.slice(start, end); start = end + 1;
    if (line.length < 20) continue;
    const p = line.split(',');
    t[k] = Date.UTC(+p[0].slice(0, 4), +p[0].slice(5, 7) - 1, +p[0].slice(8, 10), +p[0].slice(11, 13), +p[0].slice(14, 16)) / 60000;
    o[k] = +p[1]; h[k] = +p[2]; l[k] = +p[3]; c[k] = +p[4]; k++;
  }
  return { t: t.subarray(0, k), o: o.subarray(0, k), h: h.subarray(0, k), l: l.subarray(0, k), c: c.subarray(0, k), n: k };
}
function dataGaps(M) {
  const gaps = [];
  for (let i = 1; i < M.n; i++) {
    const d = M.t[i] - M.t[i - 1];
    if (d > 1) {
      const prevMod = M.t[i - 1] % 1440, nextMod = M.t[i] % 1440;
      const normalBreak = prevMod === 1020 && nextMod === 1081; // 17:00 close -> 18:01 first bar
      if (!normalBreak) gaps.push({ from: iso(M.t[i - 1]), to: iso(M.t[i]), minutes: d });
    }
  }
  return gaps;
}
const iso = tm => new Date(tm * 60000).toISOString().slice(0, 16).replace('T', ' ');
const dateOf = tm => new Date(tm * 60000).toISOString().slice(0, 10);

function hourly(M) {
  const B = { closeT: [], o: [], h: [], l: [], c: [], i0: [], i1: [] };
  let key = -1, cur = null;
  for (let i = 0; i < M.n; i++) {
    const kk = Math.ceil(M.t[i] / 60);
    if (kk !== key) {
      if (cur) push(B, cur);
      key = kk; cur = { closeT: kk * 60, o: M.o[i], h: M.h[i], l: M.l[i], c: M.c[i], i0: i, i1: i };
    } else { cur.h = Math.max(cur.h, M.h[i]); cur.l = Math.min(cur.l, M.l[i]); cur.c = M.c[i]; cur.i1 = i; }
  }
  if (cur) push(B, cur);
  B.n = B.c.length;
  return B;
}
function push(B, b) { for (const k of Object.keys(b)) B[k].push(b[k]); }

function indicators(B) {
  const n = B.n, sma = (p) => { const a = new Float64Array(n).fill(NaN); let s = 0; for (let i = 0; i < n; i++) { s += B.c[i]; if (i >= p) s -= B.c[i - p]; if (i >= p - 1) a[i] = s / p; } return a; };
  const rsi = new Float64Array(n).fill(50), atr = new Float64Array(n).fill(NaN);
  let au = 0, ad = 0, at = 0;
  for (let i = 0; i < n; i++) {
    const tr = i === 0 ? B.h[i] - B.l[i] : Math.max(B.h[i] - B.l[i], Math.abs(B.h[i] - B.c[i - 1]), Math.abs(B.l[i] - B.c[i - 1]));
    at = i < ATRP ? (at * i + tr) / (i + 1) : ((ATRP - 1) * at + tr) / ATRP; atr[i] = at;
    if (i === 0) continue;
    const up = Math.max(B.c[i] - B.c[i - 1], 0), dn = Math.max(B.c[i - 1] - B.c[i], 0);
    if (i + 1 < RSIP) { au = (au * i + up) / (i + 1); ad = (ad * i + dn) / (i + 1); }
    else { au = ((RSIP - 1) * au + up) / RSIP; ad = ((RSIP - 1) * ad + dn) / RSIP; }
    rsi[i] = ad === 0 ? (au === 0 ? 50 : 100) : 100 - 100 / (1 + au / ad);
  }
  return { sma200: sma(TREND), sma5: sma(EXITMA), rsi, atr };
}

// ---------- simulation (shared exits; entryFn decides entries) ----------
function simulate(M, B, I, entryFn) {
  const trades = [], START = TREND;
  let pos = 0, entryPx = 0, rawEntry = 0, stopPx = 0, k0 = -1, m0 = -1, entryT = 0;
  const close = (dir, rawExit, fillExit, exitT, reason) => {
    const pts = dir * (fillExit - entryPx), gp = dir * (rawExit - rawEntry);
    trades.push({ date: dateOf(entryT), exitDate: dateOf(exitT), dir, entry: entryPx, exit: fillExit, pts, gross: gp * PV, pnl: pts * PV - COMM, reason });
  };
  for (let k = START; k < B.n; k++) {
    const mod = B.closeT[k] % 1440, dow = new Date(B.closeT[k] * 60000).getUTCDay();
    const fridayClose = dow === 5 && mod >= 16 * 60;
    if (pos !== 0) {
      // stop check on 1-minute bars of this hourly bar (from the entry minute onwards)
      const from = k === k0 + 1 ? m0 : Math.max(B.i0[k], m0);
      let stopped = false;
      for (let j = from; j <= B.i1[k]; j++) {
        if (pos > 0 ? M.l[j] <= stopPx : M.h[j] >= stopPx) {
          const raw = pos > 0 ? Math.min(M.o[j], stopPx) : Math.max(M.o[j], stopPx);
          close(pos, raw, pos > 0 ? raw - SLIP : raw + SLIP, M.t[j], 'stop');
          pos = 0; stopped = true; break;
        }
      }
      if (!stopped) {
        const reverted = pos > 0 ? B.c[k] > I.sma5[k] : B.c[k] < I.sma5[k];
        const reason = fridayClose ? 'weekend' : (k - (k0 + 1) >= MAXBARS) ? 'time' : reverted ? 'sma5' : null;
        if (reason) {
          const j = B.i1[k] + 1;
          if (j < M.n) { const raw = M.o[j]; close(pos, raw, pos > 0 ? raw - SLIP : raw + SLIP, M.t[j], reason); }
          pos = 0;
        }
        continue; // no new entry on a bar that started in a position
      }
    }
    if (mod < ENTRY_FROM || mod > ENTRY_TO || fridayClose || isNaN(I.sma200[k])) continue;
    const dir = entryFn(k);
    if (!dir) continue;
    const j = B.i1[k] + 1; if (j >= M.n) break;
    rawEntry = M.o[j]; entryPx = rawEntry + dir * SLIP; entryT = M.t[j];
    const ticks = Math.max(1, Math.round(STOPX * I.atr[k] / TICK));
    stopPx = entryPx - dir * ticks * TICK; pos = dir; k0 = k; m0 = j;
  }
  return trades;
}
const realEntry = (B, I, allowShorts) => k => {
  if (B.c[k] > I.sma200[k] && I.rsi[k] < LONG_BELOW) return 1;
  if (allowShorts && B.c[k] < I.sma200[k] && I.rsi[k] > SHORT_ABOVE) return -1;
  return 0;
};

// ---------- statistics ----------
function stats(trades) {
  const x = trades.map(t => t.pnl), n = x.length;
  if (n < 2) return { n, net: x.reduce((a, b) => a + b, 0), pf: NaN, t: NaN, win: NaN, avg: NaN, dd: 0, gross: 0 };
  const net = x.reduce((a, b) => a + b, 0), mean = net / n;
  const sd = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const gp = x.filter(v => v > 0).reduce((a, b) => a + b, 0), gl = -x.filter(v => v < 0).reduce((a, b) => a + b, 0);
  let eq = 0, peak = 0, dd = 0; for (const v of x) { eq += v; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); }
  return { n, net, pf: gl > 0 ? gp / gl : Infinity, t: sd > 0 ? mean / (sd / Math.sqrt(n)) : 0, win: x.filter(v => v > 0).length / n, avg: mean, dd, gross: trades.reduce((a, t) => a + t.gross, 0) };
}
const f0 = v => Math.round(v).toLocaleString('en-US');
const fmt = s => `n=${String(s.n).padStart(4)} net ${f0(s.net).padStart(8)} $ (gross ${f0(s.gross).padStart(8)}) PF ${isFinite(s.pf) ? s.pf.toFixed(2) : ' -- '} t ${isFinite(s.t) ? s.t.toFixed(2).padStart(5) : '  -- '} win ${isFinite(s.win) ? (s.win * 100).toFixed(0) : '--'}% avg ${isFinite(s.avg) ? Math.round(s.avg) : '--'} $ maxDD ${f0(s.dd)} $`;
const inP = (t, a, b) => t.date >= a && t.date <= b;

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pct = (arr, v) => arr.filter(x => x < v).length / arr.length * 100;
const quant = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };

function underwaterDays(trades) {
  let eq = 0, peak = 0, peakDate = trades.length ? trades[0].exitDate : null, worst = 0;
  for (const t of trades) { eq += t.pnl; if (eq >= peak) { peak = eq; peakDate = t.exitDate; } else { worst = Math.max(worst, (Date.parse(t.exitDate) - Date.parse(peakDate)) / 864e5); } }
  return worst;
}
function monthEnds(trades, months) { // cumulative net at each month end
  let eq = 0, i = 0; const out = [];
  for (const m of months) { while (i < trades.length && trades[i].exitDate.slice(0, 7) <= m) { eq += trades[i].pnl; i++; } out.push(eq); }
  return out;
}

// ---------- main ----------
function main() {
  const file = process.argv[2], RUNS = +(process.argv.find(a => a.startsWith('--runs=')) || '--runs=500').split('=')[1];
  const outDir = (process.argv.find(a => a.startsWith('--out=')) || '--out=./rsi2_out').split('=')[1];
  fs.mkdirSync(outDir, { recursive: true });
  const log = []; const say = s => { console.log(s); log.push(s); };
  const M = loadMinutes(file), B = hourly(M), I = indicators(B);
  say(`RIP Backtest protocol v1.0 - ESH1 RSI(2) pullback. Run ${new Date().toISOString()}`);
  say(`${M.n} 1-min bars ${iso(M.t[0])} .. ${iso(M.t[M.n - 1])}; ${B.n} hourly bars`);
  const gaps = dataGaps(M);
  say(`Data gaps (not the daily 17:00-18:00 break): ${gaps.length}` + (gaps.length ? '; largest: ' + gaps.sort((a, b) => b.minutes - a.minutes).slice(0, 6).map(g => `${g.from}->${g.to} (${Math.round(g.minutes / 60)}h)`).join('; ') : ''));

  const result = {};
  for (const [name, allowShorts] of [['A', true], ['B', false]]) {
    const trades = simulate(M, B, I, realEntry(B, I, allowShorts));
    result[name] = trades;
    say(`\n=== Variant ${name} (${allowShorts ? 'long + short' : 'long only'}) ===`);
    for (const [pn, a, b] of PERIODS) say(`  ${pn.padEnd(8)} ${fmt(stats(trades.filter(t => inP(t, a, b))))}`);
    say(`  ALL      ${fmt(stats(trades))}`);
    const longs = trades.filter(t => t.dir > 0), shorts = trades.filter(t => t.dir < 0);
    say(`  longs    ${fmt(stats(longs))}`); if (shorts.length) say(`  shorts   ${fmt(stats(shorts))}`);
    const years = [...new Set(trades.map(t => t.date.slice(0, 4)))];
    say('  by year: ' + years.map(y => { const s = stats(trades.filter(t => t.date.startsWith(y))); return `${y} n${s.n} PF ${isFinite(s.pf) ? s.pf.toFixed(2) : '--'} ${f0(s.net)}`; }).join(' | '));
    const reasons = {}; for (const t of trades) reasons[t.reason] = (reasons[t.reason] || 0) + 1;
    say('  exits: ' + JSON.stringify(reasons));
    say(`  longest time under water: ${Math.round(underwaterDays(trades))} days`);
    // legacy NinjaTrader windows for comparison
    for (const [pn, a, b] of [['Apr25-Mar26', '2025-04-01', '2026-03-31'], ['Apr-Sep26', '2026-04-01', '2026-09-30'], ['2020-01..2024-12-02', '2020-01-01', '2024-12-02']])
      say(`  [legacy window ${pn}] ${fmt(stats(trades.filter(t => inP(t, a, b))))}`);
    fs.writeFileSync(path.join(outDir, `rsi2_trades_${name}.csv`), 'entry_date,exit_date,dir,entry,exit,points,gross_usd,net_usd,exit_reason\n' +
      trades.map(t => [t.date, t.exitDate, t.dir > 0 ? 'long' : 'short', t.entry, t.exit, t.pts, t.gross.toFixed(2), t.pnl.toFixed(2), t.reason].join(',')).join('\n'));
  }

  // ---------- gates ----------
  const gateRows = {};
  const months = []; { const d0 = new Date(M.t[0] * 60000), d1 = new Date(M.t[M.n - 1] * 60000); for (let y = 2020, m = 1; y < d1.getUTCFullYear() || (y === d1.getUTCFullYear() && m <= d1.getUTCMonth() + 1); m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`); }
  const equityOut = { months, strategies: {}, bands: {} };
  for (const [name, allowShorts] of [['A', true], ['B', false]]) {
    const trades = result[name], dev = stats(trades.filter(t => inP(t, ...PERIODS[0].slice(1)))), val = stats(trades.filter(t => inP(t, ...PERIODS[1].slice(1)))), hold = stats(trades.filter(t => inP(t, ...PERIODS[2].slice(1))));
    const all = stats(trades);
    // random-entry control: calibrate per-eligible-bar probability to match the real trade count
    const eligible = k => { const mod = B.closeT[k] % 1440, dow = new Date(B.closeT[k] * 60000).getUTCDay(); return !(mod < ENTRY_FROM || mod > ENTRY_TO || (dow === 5 && mod >= 960)); };
    const runRandom = (p, seed) => { const rnd = mulberry32(seed); return simulate(M, B, I, k => { if (!eligible(k) || rnd() > p) return 0; return allowShorts ? (rnd() < 0.5 ? 1 : -1) : 1; }); };
    let lo = 0.0005, hi = 0.2, p = 0.01;
    for (let it = 0; it < 14; it++) { p = (lo + hi) / 2; const avgN = [1, 2, 3].map(s => runRandom(p, 900 + s).length).reduce((a, b) => a + b, 0) / 3; if (avgN > all.n) hi = p; else lo = p; }
    const avgs = [], nets = [], counts = [], eqRuns = [];
    for (let r = 0; r < RUNS; r++) { const tr = runRandom(p, 1000 + r), s = stats(tr); avgs.push(s.avg); nets.push(s.net); counts.push(s.n); eqRuns.push(monthEnds(tr, months)); }
    const pctAvg = pct(avgs.filter(isFinite), all.avg);
    const bandLo = months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.05)), bandHi = months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.95)), bandMed = months.map((_, i) => quant(eqRuns.map(e => e[i]), 0.5));
    equityOut.strategies[name] = monthEnds(trades, months); equityOut.bands[name] = { lo: bandLo, med: bandMed, hi: bandHi };
    // fragility: remove 10 best trades
    const sorted = [...trades].sort((a, b) => b.pnl - a.pnl), rest = sorted.slice(10), net10 = rest.reduce((a, t) => a + t.pnl, 0);
    // bootstrap CI of mean per trade
    const rnd = mulberry32(7), xs = trades.map(t => t.pnl), bs = []; for (let b = 0; b < 5000; b++) { let s = 0; for (let i = 0; i < xs.length; i++) s += xs[Math.floor(rnd() * xs.length)]; bs.push(s / xs.length); }
    say(`\n=== Gates, variant ${name} ===`);
    say(`  Random-entry control: p=${p.toFixed(4)} per eligible bar; ${RUNS} runs; trade count mean ${(counts.reduce((a, b) => a + b, 0) / RUNS).toFixed(0)} (real ${all.n}); avg net $/trade random median ${quant(avgs.filter(isFinite), 0.5).toFixed(1)}, 5th ${quant(avgs.filter(isFinite), 0.05).toFixed(1)}, 95th ${quant(avgs.filter(isFinite), 0.95).toFixed(1)}; real ${all.avg.toFixed(1)} -> percentile ${pctAvg.toFixed(1)}`);
    say(`  Total net random median ${f0(quant(nets, 0.5))} $, 95th ${f0(quant(nets, 0.95))} $; real ${f0(all.net)} $`);
    say(`  Bootstrap 95% CI mean $/trade: [${quant(bs, 0.025).toFixed(1)}, ${quant(bs, 0.975).toFixed(1)}], P(mean<=0) = ${(bs.filter(v => v <= 0).length / bs.length * 100).toFixed(1)}%`);
    say(`  Net after removing the 10 best trades: ${f0(net10)} $ (full ${f0(all.net)} $)`);
    const g = [
      ['1 PF >= 1.2 in validation', val.pf >= 1.2, `VAL PF ${isFinite(val.pf) ? val.pf.toFixed(2) : '--'}`],
      ['2 >= 50 trades in each period', dev.n >= 50 && val.n >= 50 && hold.n >= 50, `DEV ${dev.n} / VAL ${val.n} / HOLDOUT ${hold.n}`],
      ['3 t >= 2.0 on development', dev.t >= 2, `DEV t ${isFinite(dev.t) ? dev.t.toFixed(2) : '--'}`],
      ['4 above 95th pct of random entries', pctAvg >= 95, `percentile ${pctAvg.toFixed(1)}`],
      ['5 positive without top-10 trades', net10 > 0, `${f0(net10)} $`],
      ['6 holdout net positive (flagged used)', hold.net > 0, `HOLDOUT net ${f0(hold.net)} $ PF ${isFinite(hold.pf) ? hold.pf.toFixed(2) : '--'}`],
    ];
    gateRows[name] = g;
    for (const [lbl, ok, d] of g) say(`  [${ok ? 'PASS' : 'FAIL'}] ${lbl}: ${d}`);
    say(`  -> variant ${name}: ${g.every(x => x[1]) ? 'passes every gate' : g.filter(x => !x[1]).length + ' gate(s) failed'}`);
  }
  fs.writeFileSync(path.join(outDir, 'rsi2_equity.json'), JSON.stringify(equityOut));
  fs.writeFileSync(path.join(outDir, 'rsi2_results.txt'), log.join('\n') + '\n');
  fs.writeFileSync(path.join(outDir, 'rsi2_gates.json'), JSON.stringify(gateRows, null, 1));
}
if (require.main === module) main();
module.exports = { loadMinutes, hourly, indicators, simulate, realEntry, stats, dataGaps, iso, dateOf };
