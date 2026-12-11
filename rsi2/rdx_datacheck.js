// Data check of the DAX daily series (rdx_spec.md, draft 1, section "Data check"), run after the download and before the freeze.
// It computes no indicator and no return of the rule: only dates, counts, daily changes of the index and the cross-check with HistData.
// Usage: node rdx_datacheck.js [csv]. Writes rdx_out/rdx_datacheck.txt and rdx_out/rdx_datacheck.json.
'use strict';
const fs = require('fs'), path = require('path');
const DX = require('./dax_data.js');
const CSV = process.argv[2] || path.join(__dirname, 'data_gdaxi', 'gdaxi_daily.csv'), NULLS = path.join(path.dirname(CSV), 'gdaxi_null_rows.csv');
const END = '2026-10-20', OUT = path.join(__dirname, 'rdx_out');
fs.mkdirSync(OUT, { recursive: true });
const log = [], say = s => { console.log(s); log.push(s); }, res = {}; let fails = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'ok  ' : 'FLAG'} ${name}${detail ? ' - ' + detail : ''}`); if (!ok) fails++; };
const all = fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1).map(l => { const p = l.split(','); return { date: p[0], o: p[1] === '' ? NaN : +p[1], h: p[2] === '' ? NaN : +p[2], l: p[3] === '' ? NaN : +p[3], c: +p[4], adj: p[5] === '' ? NaN : +p[5], v: +p[6] }; });
const nullDates = fs.existsSync(NULLS) ? fs.readFileSync(NULLS, 'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean).map(l => l.split(',')[0]) : [];
const R = all.filter(r => r.date <= END), after = all.length - R.length;
const day = s => DX.dayOfDate(s), wd = s => new Date(day(s) * 864e5).getUTCDay();
say(`DAX daily (Yahoo ^GDAXI), file ${path.basename(CSV)}: ${all.length} rows ${all[0].date} .. ${all[all.length - 1].date}; ${nullDates.length} stamps with a null close left out by rdx_parse.js`);
// ---- 1. first and last day, the cut
say(`\n1. Dates and the cut`);
check('first day', true, R[0].date);
check(`the cut: last kept day is ${END}`, R[R.length - 1].date === END, `last kept ${R[R.length - 1].date}; ${R.length} days kept, ${after} later days not used`);
// ---- 2. calendar and values
say(`\n2. Order, weekends, values`);
const back = R.filter((r, i) => i > 0 && r.date <= R[i - 1].date).map(r => r.date);
check('dates strictly increasing (no duplicate or backward date)', back.length === 0, back.slice(0, 10).join(' '));
const wkend = R.filter(r => wd(r.date) === 0 || wd(r.date) === 6).map(r => r.date);
check('no Saturday or Sunday', wkend.length === 0, wkend.join(' '));
const badC = R.filter(r => !(isFinite(r.c) && r.c > 0)).map(r => r.date);
check('every close present and positive', badC.length === 0, badC.join(' '));
const adjDiff = R.filter(r => isFinite(r.adj) && Math.abs(r.adj - r.c) > 1e-9).length;
check('adjusted close equal to the close (an index: no adjustment)', adjDiff === 0, `${adjDiff} days differ`);
const ohlcBad = R.filter(r => isFinite(r.o) && isFinite(r.h) && isFinite(r.l) && (r.l > Math.min(r.o, r.c) + 1e-6 || r.h < Math.max(r.o, r.c) - 1e-6 || r.l > r.h + 1e-6)).map(r => r.date);
check('open, high, low consistent with the close where present', ohlcBad.length === 0, `${ohlcBad.length} days${ohlcBad.length ? ': ' + ohlcBad.slice(0, 15).join(' ') : ''}`);
const byYear = {};
for (const r of R) { const y = r.date.slice(0, 4); const b = byYear[y] = byYear[y] || { n: 0, flat: 0, noOpen: 0 }; b.n++; if (!isFinite(r.o)) b.noOpen++; else if (r.o === r.c && r.h === r.l) b.flat++; }
const realOpenYear = Object.keys(byYear).sort().find(y => (byYear[y].flat + byYear[y].noOpen) / byYear[y].n < 0.05);
say(`  bars with open = high = low = close (no intraday prices) or no open, by year: ${Object.keys(byYear).sort().filter(y => byYear[y].flat + byYear[y].noOpen).map(y => `${y} ${byYear[y].flat + byYear[y].noOpen}/${byYear[y].n}`).join(', ')}`);
say(`  first year with real opens on at least 95% of days: ${realOpenYear}`);
res.realOpenYear = realOpenYear;
// ---- 3. trading days per year and missing weekdays
say(`\n3. Trading days per year; missing weekdays classified`);
const have = new Set(R.map(r => r.date)), nullSet = new Set(nullDates);
function holiday(s) {
  const d = day(s), y = +s.slice(0, 4), md = s.slice(5), ea = DX.easter(y);
  if (['01-01', '05-01', '12-24', '12-25', '12-26', '12-31'].includes(md) || d === ea - 2 || d === ea + 1) return 'Xetra holiday (current list)';
  if (d === ea + 39) return 'older holiday: Ascension'; if (d === ea + 50) return 'older holiday: Whit Monday'; if (d === ea + 60) return 'older holiday: Corpus Christi';
  if (md === '10-03' && y >= 1990) return 'older holiday: German Unity Day (3 October)';
  if (md === '06-17' && y <= 1990) return 'older holiday: 17 June (until 1990)';
  if (y <= 1994 && md >= '11-16' && md <= '11-22' && wd(s) === 3) return 'older holiday: Day of Prayer and Repentance (until 1994)';
  return null;
}
const miss = [], tradedOnHoliday = [];
for (let d = day(R[0].date); d <= day(R[R.length - 1].date); d++) {
  const s = DX.dateOf(d); if (wd(s) === 0 || wd(s) === 6) continue;
  const h = holiday(s);
  if (!have.has(s)) miss.push({ date: s, class: h || 'GAP', nullStamp: nullSet.has(s) });
  else if (h) tradedOnHoliday.push(`${s} (${h})`);
}
const yrs = Object.keys(byYear).sort(), full = yrs.filter(y => y > R[0].date.slice(0, 4) && y < END.slice(0, 4));
const cls = {}; for (const m of miss) cls[m.class] = (cls[m.class] || 0) + 1;
say(`  days per year: ${yrs.map(y => `${y} ${byYear[y].n}`).join(', ')}`);
const odd = full.filter(y => byYear[y].n < 240 || byYear[y].n > 258);
check('every full year has 240 to 258 trading days', odd.length === 0, odd.map(y => `${y} ${byYear[y].n}`).join(', '));
say(`  missing weekdays (${miss.length}, of which ${miss.filter(m => m.nullStamp).length} appear in Yahoo as stamps with a null close): ${Object.entries(cls).map(([k, n]) => `${k} ${n}`).join('; ')}`);
const gaps = miss.filter(m => m.class === 'GAP');
check('missing weekdays that are no known holiday (gaps)', gaps.length === 0, `${gaps.length}${gaps.length ? ': ' + gaps.map(g => g.date).join(' ') : ''}`);
say(`  days present on a date that is a holiday in the lists above (${tradedOnHoliday.length}): ${tradedOnHoliday.join(', ')}`);
const longGaps = R.filter((r, i) => i > 0 && day(r.date) - day(R[i - 1].date) > 4).map((r, i) => `${R[R.indexOf(r) - 1].date} -> ${r.date}`);
say(`  calendar jumps of more than 4 days between two rows: ${longGaps.length ? longGaps.join(', ') : 'none'}`);
res.gaps = gaps.map(g => g.date); res.missing = miss; res.daysPerYear = Object.fromEntries(yrs.map(y => [y, byYear[y].n]));
// ---- 4. stale quotes
say(`\n4. Stale quotes`);
const stale = []; for (let i = 0; i < R.length;) { let k = i; while (k + 1 < R.length && R[k + 1].c === R[i].c) k++; if (k - i + 1 >= 3) stale.push(`${R[i].date}..${R[k].date} (${k - i + 1} days at ${R[i].c})`); i = k + 1; }
const pairs = R.filter((r, i) => i > 0 && r.c === R[i - 1].c).length;
check('no run of 3 or more identical closes', stale.length === 0, stale.join('; '));
say(`  pairs of consecutive identical closes: ${pairs}`);
res.stale = stale;
// ---- 5. large moves
say(`\n5. Daily moves above 8% (close to close, consecutive rows)`);
const big = []; for (let i = 1; i < R.length; i++) { const x = R[i].c / R[i - 1].c - 1; if (Math.abs(x) > 0.08) big.push({ date: R[i].date, prev: R[i - 1].date, pct: +(100 * x).toFixed(2) }); }
for (const b of big) say(`  ${b.date} ${b.pct > 0 ? '+' : ''}${b.pct}% (from ${b.prev})`);
const maxAbs = Math.max(...R.slice(1).map((r, i) => Math.abs(r.c / R[i].c - 1)));
check('no daily move above 15%', maxAbs <= 0.15, `largest ${(100 * maxAbs).toFixed(2)}%`);
res.bigMoves = big;
// ---- 6. cross-check with the HistData file
say(`\n6. Cross-check against the HistData DAX 1-minute file (last cash-session minute, up to 17:29 Frankfurt)`);
const t0 = Date.now(), M = DX.load(), hd = new Map();
for (let i = 0; i < M.n; i++) { const d = Math.floor(M.t[i] / 1440), tod = M.t[i] - d * 1440; if (DX.closedReason(d)) continue; hd.set(DX.dateOf(d), { c: M.c[i], tod }); }
const common = R.filter(r => hd.has(r.date) && hd.get(r.date).tod >= 17 * 60 + 20), diffs = common.map(r => ({ date: r.date, y: r.c, h: hd.get(r.date).c, d: 100 * (hd.get(r.date).c / r.c - 1) }));
const abs = diffs.map(x => Math.abs(x.d)).sort((a, b) => a - b), q = p => abs[Math.min(abs.length - 1, Math.floor(p * abs.length))];
const ri = new Map(R.map((r, i) => [r.date, i])), chY = [], chH = [];
for (let k = 1; k < diffs.length; k++) { const a = diffs[k - 1], b = diffs[k]; if (ri.get(b.date) - ri.get(a.date) !== 1) continue; chY.push(b.y / a.y - 1); chH.push(b.h / a.h - 1); }
const mean = a => a.reduce((s, x) => s + x, 0) / a.length, corr = (a, b) => { const ma = mean(a), mb = mean(b); let sab = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return sab / Math.sqrt(sa * sb); };
const inRange = R.filter(r => r.date >= DX.START && r.date <= END && !DX.closedReason(day(r.date))).length;
const over1 = diffs.filter(x => Math.abs(x.d) > 1);
say(`  HistData loaded in ${((Date.now() - t0) / 1000).toFixed(0)} s; Yahoo days in the HistData range that HistData may hold: ${inRange}; days with a HistData last minute at 17:20 or later: ${common.length}`);
say(`  level difference HistData / Yahoo: median |d| ${q(0.5).toFixed(3)}%, 95th pct ${q(0.95).toFixed(3)}%, max ${abs[abs.length - 1].toFixed(3)}%; mean d ${mean(diffs.map(x => x.d)).toFixed(3)}%`);
say(`  correlation of daily changes on ${chY.length} consecutive common days: ${corr(chY, chH).toFixed(4)}`);
check('no common day differs by more than 1%', over1.length === 0, `${over1.length}${over1.length ? ': ' + over1.slice(0, 20).map(x => `${x.date} ${x.d.toFixed(2)}%`).join(', ') : ''}`);
res.cross = { common: common.length, inRange, medianAbs: q(0.5), p95Abs: q(0.95), maxAbs: abs[abs.length - 1], corr: corr(chY, chH), over1: over1.map(x => ({ date: x.date, d: +x.d.toFixed(3) })) };
// ---- 7. clock
say(`\n7. Clock: not applicable (a daily series with dates only, not an MT4 file); Yahoo stamps are 09:00 Frankfurt, used only for the date.`);
say(`\n${fails ? fails + ' check(s) flagged, to be read by hand before the freeze' : 'all checks ok'}`);
fs.writeFileSync(path.join(OUT, 'rdx_datacheck.txt'), log.join('\n') + '\n'); fs.writeFileSync(path.join(OUT, 'rdx_datacheck.json'), JSON.stringify(res, null, 1));
