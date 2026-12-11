// Independent re-implementation of the RSI(2) SPY test (rsy_spec.md), written without rsy_lib.js or sma200_lib.js: its own CSV reading,
// moving averages from slices, RSI from explicit gain/loss lists, a day-by-day state machine and its own trade arithmetic.
// Used only by rsy_selftest.js, which requires it to match the engine trade by trade.
'use strict';
const fs = require('fs'), path = require('path');
function load(dir = path.join(__dirname, 'data_spy')) {
  const rows = fs.readFileSync(path.join(dir, 'spy_daily.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const div = {}; for (const l of fs.readFileSync(path.join(dir, 'spy_dividends.csv'), 'utf8').trim().split('\n').slice(1)) { const [d, v] = l.split(','); div[d] = +v; }
  return rows.map(r => ({ date: r[0], close: +r[4], div: div[r[0]] || 0 }));
}
function mean(a) { return a.reduce((s, x) => s + x, 0) / a.length; }
function indicators(days) {
  const closes = days.map(d => d.close), gains = [], losses = [], rsi = [], ma200 = [], ma5 = [];
  let ag = null, al = null;
  for (let i = 0; i < days.length; i++) {
    ma200.push(i >= 199 ? mean(closes.slice(i - 199, i + 1)) : null);
    ma5.push(i >= 4 ? mean(closes.slice(i - 4, i + 1)) : null);
    if (i === 0) { rsi.push(null); continue; }
    const ch = closes[i] - closes[i - 1]; gains.push(ch > 0 ? ch : 0); losses.push(ch < 0 ? -ch : 0);
    if (i < 2) { rsi.push(null); continue; }
    if (i === 2) { ag = (gains[0] + gains[1]) / 2; al = (losses[0] + losses[1]) / 2; } else { ag = (ag + gains[i - 1]) / 2; al = (al + losses[i - 1]) / 2; }
    rsi.push(al === 0 ? (ag === 0 ? 50 : 100) : 100 - 100 / (1 + ag / al));
  }
  return { rsi, ma200, ma5 };
}
function trades(days, threshold) {
  const { rsi, ma200, ma5 } = indicators(days), out = [];
  let state = 'flat', entryIdx = -1;
  for (let i = 249; i < days.length; i++) {
    if (state === 'long') {   // a day in the trade: only the exit is checked (so no entry on the exit day)
      if (days[i].close > ma5[i]) { out.push(close(days, entryIdx, i, false)); state = 'flat'; }
      continue;
    }
    if (ma200[i] !== null && days[i].close > ma200[i] && rsi[i] < threshold) { state = 'long'; entryIdx = i; }
  }
  if (state === 'long') out.push(close(days, entryIdx, days.length - 1, true));
  return out;
}
function close(days, a, b, open) {
  let value = 1; for (let i = a + 1; i <= b; i++) value = value * (days[i].close + days[i].div) / days[i - 1].close;
  return { entry: days[a].date, exit: days[b].date, gross: (value - 1) * 100, pnl: (value - 1) * 100 - 0.04, open };
}
module.exports = { load, indicators, trades };
