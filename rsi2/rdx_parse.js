// Extracts the DAX daily bars from the Yahoo chart-service file downloaded on 2026-11-12 (rdx_spec.md, draft 1) into gdaxi_daily.csv.
// Usage: node rdx_parse.js [raw json] [out csv]. Dates are the Frankfurt calendar date of each Yahoo time stamp (Europe/Berlin).
// Rows whose close is null are written to gdaxi_null_rows.csv and left out of the daily file; nothing else is changed or filled.
'use strict';
const fs = require('fs'), path = require('path');
const RAW = process.argv[2] || path.join(__dirname, 'data_gdaxi', 'gdaxi_yahoo_chart_raw.json');
const OUT = process.argv[3] || path.join(__dirname, 'data_gdaxi', 'gdaxi_daily.csv');
const j = JSON.parse(fs.readFileSync(RAW, 'utf8')), r = j.chart.result[0], q = r.indicators.quote[0], adj = (r.indicators.adjclose || [{}])[0].adjclose || [];
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const parts = ts => Object.fromEntries(fmt.formatToParts(new Date(ts * 1000)).map(p => [p.type, p.value]));
const rows = [], nulls = [], hours = {};
r.timestamp.forEach((ts, i) => {
  const p = parts(ts), date = `${p.year}-${p.month}-${p.day}`, hm = `${p.hour}:${p.minute}`;
  hours[hm] = (hours[hm] || 0) + 1;
  const v = [q.open[i], q.high[i], q.low[i], q.close[i], adj[i], q.volume[i]];
  if (q.close[i] == null) { nulls.push([date, hm, ...v].join(',')); return; }
  rows.push([date, ...v.map(x => x == null ? '' : x)].join(','));
});
fs.writeFileSync(OUT, 'date,open,high,low,close,adj_close,volume\n' + rows.join('\n') + '\n');
fs.writeFileSync(path.join(path.dirname(OUT), 'gdaxi_null_rows.csv'), 'date,frankfurt_time,open,high,low,close,adj_close,volume\n' + nulls.join('\n') + (nulls.length ? '\n' : ''));
console.log(`meta: ${r.meta.symbol} ${r.meta.currency} ${r.meta.exchangeName} tz ${r.meta.exchangeTimezoneName} firstTradeDate ${new Date(r.meta.firstTradeDate * 1000).toISOString()}`);
console.log(`stamps ${r.timestamp.length}; rows with a close ${rows.length}; rows with a null close ${nulls.length}`);
console.log(`first ${rows[0].split(',')[0]} last ${rows[rows.length - 1].split(',')[0]}`);
console.log('Frankfurt clock time of the stamps (count):', Object.entries(hours).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, n]) => `${h} ${n}`).join(', '));
