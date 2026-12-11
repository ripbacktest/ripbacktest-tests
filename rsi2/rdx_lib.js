// The RSI(2) strategy on the DAX (rdx_spec.md, frozen 2026-11-12): the SPY engine rsy_lib.js unchanged, with a DAX loader.
// The loader reads data_gdaxi/gdaxi_daily.csv (extracted by rdx_parse.js from the Yahoo ^GDAXI file downloaded on 2026-11-12) and keeps the
// days up to 2026-10-20 (the last day of the SPY test). The DAX is a performance index: dividends are already in the closes, so d = 0.
// No euro money-market series is used: the interest while out of the market is 0 (rate = 0). The development period starts in 1988.
// GAPS: the two missing weekdays the data check could not explain (rule 3); a trade with a gap date strictly between its entry and exit
// dates is "open across a gap".
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./rsy_lib.js');
const END = '2026-10-20', FIRST = '1987-12-30', OPEN_FROM = '1994-01-01';
const VARIANTS = [{ id: 'RD2-10', th: 10 }, { id: 'RD2-5', th: 5 }];
const PERIODS = [['DEV', '1988-01-01', '2005-12-31'], ['VAL', '2006-01-01', '2015-12-31'], ['HOLDOUT', '2016-01-01', '2026-12-31']];
const GAPS = ['1988-12-30', '1989-12-29'];
function loadData(dir = path.join(__dirname, 'data_gdaxi')) {
  const rows = fs.readFileSync(path.join(dir, 'gdaxi_daily.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(l => l.split(',')).filter(r => r[0] <= END);
  const date = rows.map(r => r[0]), o = rows.map(r => +r[1]), c = rows.map(r => +r[4]);
  if (date[0] !== FIRST) throw new Error('the data does not start on ' + FIRST);
  if (date[date.length - 1] !== END) throw new Error('the data does not reach ' + END);
  if (c.some(x => !(x > 0)) || o.some(x => !(x > 0))) throw new Error('a missing or non-positive price');
  for (let i = 1; i < date.length; i++) if (date[i] <= date[i - 1]) throw new Error('dates not increasing at ' + date[i]);
  return { date, o, c, d: date.map(() => 0), rate: date.map(() => 0), N: date.length };
}
const acrossGap = t => GAPS.some(g => t.entry < g && g < t.exit);
module.exports = { ...T, END, FIRST, OPEN_FROM, VARIANTS, PERIODS, GAPS, acrossGap, loadData };
