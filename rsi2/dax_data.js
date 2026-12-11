// DAX 1-minute bars from the HistData GRX/EUR files (orbd_spec.md, frozen 2026-11-07), on the Frankfurt clock, with the Xetra holidays.
// Readings fixed here, before any result:
//  - stamps mark the start of the minute; until 2018-12-31 they are New York local time (US daylight-saving rules, hand-written below);
//    from 2019-01-01 Frankfurt time = stamp + 6 hours (the clock check of 7 Nov 2026, see the specification and data_manifest.md);
//  - rows are sorted by Frankfurt time; of a stamp that occurs twice the first row in file order is kept;
//  - only the cash-session minutes 09:00 to 17:29 of weekdays from 2011-01-03 to 2026-10-30 are kept (all the strategy uses);
//  - Xetra is closed on 1 January, Good Friday, Easter Monday, 1 May and 24, 25, 26 and 31 December; the weekdays of 2019 when the US and
//    European clocks differ (11-29 March, 28 October-1 November) are not traded (clock unclear);
//  - DATA ERROR (found 2026-11-07 after the first runs): from 2020-06-15 to 2023-12-01 the files hold Euro Stoxx 50 prices, not DAX; those days
//    are not used at all (reason "not DAX"), as if the file had no data for them.
// Times are minutes since the epoch on the Frankfurt wall clock, written as if UTC (as the New York clock is everywhere else on the site).
'use strict';
const fs = require('fs'), path = require('path');
const DIR = process.env.DAX_DIR || path.join(__dirname, '..', 'data_dax', 'histdata_csv');
const NOT_DAX = [Date.UTC(2020, 5, 15) / 864e5, Date.UTC(2023, 11, 1) / 864e5];   // the stretch of Euro Stoxx 50 prices
const START = '2011-01-03', END = '2026-10-30', ERA = Date.UTC(2019, 0, 1) / 60000, OPEN = 540, CLOSE = 1049;   // 09:00 and 17:29
const nthSun = (y, mo, k) => { let c = 0; for (let d = 1; d <= 31; d++) { const x = new Date(Date.UTC(y, mo, d)); if (x.getUTCMonth() !== mo) break; if (x.getUTCDay() === 0 && ++c === k) return d; } };
const lastSun = (y, mo) => { let r; for (let d = 1; d <= 31; d++) { const x = new Date(Date.UTC(y, mo, d)); if (x.getUTCMonth() !== mo) break; if (x.getUTCDay() === 0) r = d; } return r; };
const yearOf = m => new Date(m * 60000).getUTCFullYear();
// New York wall time (minutes) -> UTC minutes: summer time from the 2nd Sunday of March 02:00 to the 1st Sunday of November 02:00 (wall clock)
function nyWallToUtc(w) { const y = yearOf(w), on = Date.UTC(y, 2, nthSun(y, 2, 2), 2) / 60000, off = Date.UTC(y, 10, nthSun(y, 10, 1), 2) / 60000; return w + (w >= on && w < off ? 240 : 300); }
// UTC minutes -> Frankfurt wall time: summer time from the last Sunday of March 01:00 UTC to the last Sunday of October 01:00 UTC
function utcToFrankfurt(u) { const y = yearOf(u), on = Date.UTC(y, 2, lastSun(y, 2), 1) / 60000, off = Date.UTC(y, 9, lastSun(y, 9), 1) / 60000; return u + (u >= on && u < off ? 120 : 60); }
const stampToFrankfurt = w => w < ERA ? utcToFrankfurt(nyWallToUtc(w)) : w + 360;
const usDstAt = u => { const y = yearOf(u), on = Date.UTC(y, 2, nthSun(y, 2, 2), 7) / 60000, off = Date.UTC(y, 10, nthSun(y, 10, 1), 6) / 60000; return u >= on && u < off; };
const euDstAt = u => { const y = yearOf(u), on = Date.UTC(y, 2, lastSun(y, 2), 1) / 60000, off = Date.UTC(y, 9, lastSun(y, 9), 1) / 60000; return u >= on && u < off; };
const dateOf = day => new Date(day * 864e5).toISOString().slice(0, 10), dayOfDate = s => Date.parse(s + 'T00:00:00Z') / 864e5;
// Easter Sunday (anonymous Gregorian algorithm)
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, da) / 864e5; }
function closedReason(day) {
  const wd = new Date(day * 864e5).getUTCDay(); if (wd === 0 || wd === 6) return 'weekend';
  const s = dateOf(day), md = s.slice(5), y = +s.slice(0, 4), ea = easter(y);
  if (['01-01', '05-01', '12-24', '12-25', '12-26', '12-31'].includes(md) || day === ea - 2 || day === ea + 1) return 'Xetra holiday';
  if (y === 2019 && usDstAt(day * 1440 + 720) !== euDstAt(day * 1440 + 720)) return 'clock unclear (2019)';
  if (day >= NOT_DAX[0] && day <= NOT_DAX[1]) return 'not DAX (Euro Stoxx 50 prices)';
  return null;
}
// all cash-session minutes, sorted, first row of a repeated stamp kept
function load(dir = DIR) {
  const files = fs.readdirSync(dir).filter(f => /^DAT_ASCII_GRXEUR_M1_\d+\.csv$/.test(f)).sort();
  const lo = dayOfDate(START) * 1440, hi = dayOfDate(END) * 1440 + 1440, T = [], O = [], H = [], Lw = [], C = [], seen = new Set(); let rows = 0, dups = 0;
  for (const f of files) for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
    if (!line) continue; const p = line.split(';'); if (p.length < 6) continue; rows++;
    const s = p[0], w = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13)) / 60000;
    if (seen.has(w)) { dups++; continue; } seen.add(w);
    const t = stampToFrankfurt(w), tod = ((t % 1440) + 1440) % 1440; if (t < lo || t >= hi || tod < OPEN || tod > CLOSE) continue;
    T.push(t); O.push(+p[1]); H.push(+p[2]); Lw.push(+p[3]); C.push(+p[4]);
  }
  const idx = Array.from(T.keys()).sort((a, b) => T[a] - T[b] || a - b), F = a => Float64Array.from(idx.map(i => a[i]));
  return { t: F(T), o: F(O), h: F(H), l: F(Lw), c: F(C), n: T.length, rows, dups, files };
}
// every weekday from START to END: its bars, whether its range is complete, or why it is not traded
function buildDays(M) {
  const out = [], first = new Map(); for (let i = M.n - 1; i >= 0; i--) first.set(Math.floor(M.t[i] / 1440), i);
  for (let day = dayOfDate(START); day <= dayOfDate(END); day++) {
    const why = closedReason(day); if (why === 'weekend') continue; const date = dateOf(day);
    if (why) { out.push({ day, date, ok: false, why }); continue; }
    let i0 = first.get(day); if (i0 === undefined) { out.push({ day, date, ok: false, why: 'no data' }); continue; }
    let i1 = i0; while (i1 + 1 < M.n && Math.floor(M.t[i1 + 1] / 1440) === day) i1++;
    let n = 0, hi = -Infinity, lo = Infinity, k = i0; for (; k <= i1 && M.t[k] < day * 1440 + OPEN + 15; k++) { n++; hi = Math.max(hi, M.h[k]); lo = Math.min(lo, M.l[k]); }
    if (n < 15) { out.push({ day, date, ok: false, why: 'incomplete opening range', i0, i1 }); continue; }
    out.push({ day, date, ok: true, why: null, i0, i1, iTrade: k, hi, lo });
  }
  return out;
}
module.exports = { DIR, NOT_DAX, START, END, ERA, OPEN, CLOSE, nyWallToUtc, utcToFrankfurt, stampToFrankfurt, usDstAt, euDstAt, easter, closedReason, dateOf, dayOfDate, load, buildDays };
