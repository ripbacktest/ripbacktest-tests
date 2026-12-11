// The RSI(2) strategy on QQQ (rqq_spec.md, frozen 2026-11-07): the SPY engine rsy_lib.js unchanged, with a QQQ loader.
// The loader reads data_qqq/qqq_daily.csv and qqq_dividends.csv (extracted by qqq_parse.js from the Yahoo page the owner saved on 2026-11-07),
// keeps the days up to 2026-10-20 (the last day of the SPY test), and takes the T-bill rate from the FRED file of the SPY tests.
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./rsy_lib.js');
const END = '2026-10-20';
const VARIANTS = [{ id: 'RQ2-10', th: 10 }, { id: 'RQ2-5', th: 5 }];
function loadData(dir = path.join(__dirname, 'data_qqq'), tdir = path.join(__dirname, 'data_spy')) {
  const rows = fs.readFileSync(path.join(dir, 'qqq_daily.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(',')).filter(r => r[0] <= END);
  const dv = new Map(fs.readFileSync(path.join(dir, 'qqq_dividends.csv'), 'utf8').trim().split('\n').slice(1).map(l => { const [a, b] = l.split(','); return [a, +b]; }).filter(([a]) => a <= END));
  const tb = fs.readFileSync(path.join(tdir, 'dtb3_fred_raw.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const date = rows.map(r => r[0]), o = rows.map(r => +r[1]), c = rows.map(r => +r[4]), d = date.map(x => dv.get(x) || 0);
  for (const k of dv.keys()) if (!date.includes(k)) throw new Error('dividend on a non-trading day ' + k);
  if (date[date.length - 1] !== END) throw new Error('the data does not reach ' + END);
  const rate = []; let k = 0, last = NaN;
  for (const x of date) { while (k < tb.length && tb[k][0] <= x) { if (tb[k][1] !== '' && tb[k][1] !== '.') last = +tb[k][1]; k++; } rate.push(last); }
  if (rate.some(v => !isFinite(v))) throw new Error('missing T-bill rate');
  return { date, o, c, d, rate, N: date.length };
}
module.exports = { ...T, END, VARIANTS, loadData };
