// Extracts the QQQ daily table from the Yahoo Finance history page saved by the owner on 2026-11-07 (data_qqq/qqq_yahoo.html, "Historical
// Prices", Daily, Max) into data_qqq/qqq_daily.csv (date, open, high, low, close, adj_close, volume) and data_qqq/qqq_dividends.csv
// (date, dividend). Written from spy_parse.js. Close is adjusted for splits; Adj Close also for dividends (Yahoo's own definitions).
// Split rows (QQQ split 2:1 in March 2000) are listed, not written. The price files are for our runs only and are not republished.
'use strict';
const fs = require('fs'), path = require('path');
const D = path.join(__dirname, 'data_qqq'), html = fs.readFileSync(path.join(D, 'qqq_yahoo.html'), 'utf8');
const body = html.slice(html.indexOf('<tbody'), html.indexOf('</tbody>'));
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const iso = s => { const m = /^(\w{3}) (\d{1,2}), (\d{4})$/.exec(s.trim()); if (!m) throw new Error('date ' + s); return `${m[3]}-${String(MON[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };
const num = s => +s.replace(/,/g, '');
const px = [], div = [], split = [], other = [];
for (const tr of body.split('</tr>')) {
  const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  if (!cells.length) continue;
  if (cells.length === 7) px.push([iso(cells[0]), ...cells.slice(1, 6).map(num), num(cells[6])]);
  else if (/Stock Split/i.test(cells.join(' '))) split.push(cells.join(' | '));   // checked first: its tooltip text also says "Dividends"
  else if (/Dividend/.test(cells.join(' '))) div.push([iso(cells[0]), +/([\d.]+)\s*Dividend/.exec(cells.join(' '))[1]]);
  else other.push(cells.join(' | '));
}
px.sort((a, b) => a[0] < b[0] ? -1 : 1); div.sort((a, b) => a[0] < b[0] ? -1 : 1);
for (let i = 1; i < px.length; i++) if (px[i][0] === px[i - 1][0]) throw new Error('duplicate date ' + px[i][0]);
fs.writeFileSync(path.join(D, 'qqq_daily.csv'), 'date,open,high,low,close,adj_close,volume\n' + px.map(r => r.join(',')).join('\n') + '\n');
fs.writeFileSync(path.join(D, 'qqq_dividends.csv'), 'date,dividend\n' + div.map(r => r.join(',')).join('\n') + '\n');
console.log(`prices ${px.length} days ${px[0][0]} .. ${px[px.length - 1][0]}; dividends ${div.length} ${div[0] && div[0][0]} .. ${div.length && div[div.length - 1][0]}; splits ${split.length}${split.length ? ': ' + split.join(' || ') : ''}; other rows ${other.length}${other.length ? ': ' + other.slice(0, 5).join(' || ') : ''}`);
