// Checks the market data files you saved against the ones used for the published runs. We do not republish the Yahoo Finance files, so
// this is how you can tell whether your copies hold the same prices as ours.
// For each file it prints whether the whole file is identical to ours (SHA-256) and whether the fields the tests read are identical up to
// 2026-10-20, the last day of the three tests. The second check is the one that matters: a page saved on another day can differ in the
// volume, the adjusted close or the rows after 2026-10-20 and still give exactly the published results. When the fields differ, it names
// the years that differ (one fingerprint per calendar year, so no price can be read back from this file).
// Usage, from the repository folder: node tools/check_data.js          (--print lists the values of your files as JSON)
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DIR = path.join(__dirname, '..', 'rsi2'), END = '2026-10-20';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// the fields the tests read, one line per row dated up to END: prices -> date, open, close; dividends -> ex-date, amount
const LINE = { prices: r => `${r[0]},${+r[1]},${+r[4]}`, dividends: r => `${r[0]},${+r[1]}` };
const WHAT = { prices: 'date, open, close', dividends: 'ex-date, amount' };
// Our files. kind: raw = the saved page or download (informative only), ours = a file included in this repository, prices / dividends =
// files the tests read; wholeFile: the SPY loader reads the whole file (no cut), so its files must end on END.
const EXPECTED = {
 'data_spy/spy_yahoo.html': { kind: 'raw', sha256: '18cc4bee4d719c131a208d3b89655592313c388569883008e2675f4968ebd18f' },
 'data_spy/spy_daily.csv': { kind: 'prices', wholeFile: true, sha256: '8de2b35662134fe5c522a81d7ef767eb839196a0fb4a7e8f1589e138bb386224', rows: 8489, first: '1993-01-29', last: '2026-10-20',
   fields: '071b76aafaae1ef2cc8ddf5ff80800d32c3ba66a8b693bac8eb46020ef3a82d4', years: {
     1993: 'f175d892a6f2', 1994: 'f4f7961bb96a', 1995: '3764b6990e6b', 1996: '8c7e04b93b86', 1997: '7b4010178cbd', 1998: '6268b3c4b3d2',
     1999: 'ce8cb645a306', 2000: '4149df983b4e', 2001: '9ca48496a466', 2002: '69f33d258a5c', 2003: 'e19c7d35ed84', 2004: 'b4371363df15',
     2005: 'c22195d00685', 2006: 'eec45f988e4b', 2007: '89518319bf68', 2008: '63bf037e21bf', 2009: '800fd36f04bd', 2010: 'e9d7e3edabd8',
     2011: '0387f3305d81', 2012: '98e3e77f68f4', 2013: '83ff961d7ea2', 2014: 'cdf369ecf1b5', 2015: '4837c3a870ee', 2016: '3de992f23c70',
     2017: '3afc85ccf7db', 2018: 'fad3cc159dd9', 2019: '99fda0906f20', 2020: 'c24d0cf1b5d9', 2021: 'bf311e1612f4', 2022: 'a7ae2f2dd96c',
     2023: '1d377b5c0422', 2024: '88ad052a64a6', 2025: '4c0f86ef819f', 2026: '14b6fc1b63c0'
   } },
 'data_spy/spy_dividends.csv': { kind: 'dividends', wholeFile: true, sha256: 'f6a7857257bbd23c31a32cd5ec0082251219b30296b23bb698777bda371a8b51', rows: 136, first: '1993-03-19', last: '2026-09-18',
   fields: 'd13fa4716478e61cce939ee52f62487b64ada97572840ea6bcc92874238269ca', years: {
     1993: '2cd0eeca005d', 1994: '846f2eea06e1', 1995: 'c45986f17ca3', 1996: '933baa101e45', 1997: '4c274c80025e', 1998: '5bf922d87a7c',
     1999: 'af5404ba84bd', 2000: '4c7085bf517d', 2001: 'ae433097fa3c', 2002: '627954183ff9', 2003: '975f51fe200c', 2004: 'f5ee3f22f068',
     2005: 'e72089617c56', 2006: '7c6a3cbf5232', 2007: 'edc168ff12ba', 2008: 'ffd70c458af7', 2009: '29d009824399', 2010: '43910294b390',
     2011: 'eba366661b2c', 2012: '8bd9907e2599', 2013: '42d2bbd6dfd3', 2014: '36ce61a2c789', 2015: '8c1044db52ca', 2016: '04d21418120f',
     2017: '589d0be40e5e', 2018: '9c7e5ca6f039', 2019: '9757d463311d', 2020: '5338db16c809', 2021: '99d2b4ba3ebe', 2022: '719e9aae0798',
     2023: '5f2b2aae6dd7', 2024: '3b54abab7edd', 2025: '38c9188fb86d', 2026: '0c58b37ef013'
   } },
 'data_spy/dtb3_fred_raw.csv': { kind: 'ours', sha256: '0ba63bf126e01aa6d6f0d54dde125e9d7b6125d835b26f2608c95b3f7d943892' },
 'data_qqq/qqq_yahoo.html': { kind: 'raw', sha256: 'ee8f48e0210be8a63072890d615b8f295a708b3abf3844696129063a4354e89c' },
 'data_qqq/qqq_daily.csv': { kind: 'prices', sha256: '68244051c0376c0f99530c16f2d5cebe9c585570288c3c7e38dea7f9a45479c7', rows: 6947, first: '1999-03-10', last: '2026-10-20',
   fields: '48de04150958782cfe35dd619c19ee59aaedae56da5359beca0a390bc7ea22af', years: {
     1999: '862ed9289e10', 2000: '95ac55102a42', 2001: '54c8d704a89e', 2002: '4bd16bd7cbd8', 2003: '4b822bbb5f5f', 2004: '347432601a76',
     2005: 'c9a918e533c3', 2006: '248404384a29', 2007: 'e4393a69490a', 2008: 'a6542b142ab9', 2009: 'c103e71d2498', 2010: '2d674c04783b',
     2011: 'f2194d16056f', 2012: '183b66a344da', 2013: '6621e1a21f1d', 2014: '87812a8e2c53', 2015: '443a74df79dd', 2016: 'bc20569cf64c',
     2017: '814f27603777', 2018: '44dec4fb1746', 2019: '3e3d671167fd', 2020: '465d747e6bea', 2021: '9e608d8d2dbe', 2022: '23580a663923',
     2023: '284c4f76a748', 2024: 'c5fcc7cd3761', 2025: 'e5aeb9bf3445', 2026: 'd463db37bd3f'
   } },
 'data_qqq/qqq_dividends.csv': { kind: 'dividends', sha256: 'e58bb84d11bb3f843ca7008af109a5617ad6a267889db195d48b194283ab5065', rows: 90, first: '2003-12-24', last: '2026-09-21',
   fields: 'de3d71431bc09479985dde3a8e91b334b6e0fe17dfa08c50f581d857b83a0a62', years: {
     2003: '68f4ddddbf42', 2004: 'a371db70fb42', 2005: 'ecce086fcc1b', 2006: '5dbc4b406d2c', 2007: '5b09426bb09c', 2008: '8a6fbe4a3921',
     2009: '176d4ac84e21', 2010: 'dfd9bf3b88ca', 2011: '8228f502950f', 2012: '9239eb59d9a0', 2013: '5949a7e6f0d0', 2014: 'a27153b59298',
     2015: '73a9ff1c0ddc', 2016: '617b06018815', 2017: '3637c1242d4d', 2018: '9739c90ae3f0', 2019: '88a8cc436f24', 2020: '98c6077fcacb',
     2021: '604a50f448ae', 2022: '45dea9ea1690', 2023: '0b39e921a25c', 2024: '9783a0ca425a', 2025: '24adadc6073a', 2026: '937af4658fab'
   } },
 'data_gdaxi/gdaxi_yahoo_chart_raw.json': { kind: 'raw', sha256: '40f254b8edb459f6b7006c20583a1b7396cedff1708ec50aeab15cfb8a8ac242' },
 'data_gdaxi/gdaxi_daily.csv': { kind: 'prices', sha256: '2181396d23d284dfa224209cbe0d7a2262f6f5008ad5f7995e45059801cd967c', rows: 9814, first: '1987-12-30', last: '2026-10-20',
   fields: '07adece7f806fa6ad799b2079d369a416cf2c64b9d88dcc3871a4c2b48866825', years: {
     1987: '15d0d035f8a1', 1988: '2c5c23ac4924', 1989: '7b6439111428', 1990: '06ffcb71af21', 1991: '1111972d6d25', 1992: 'e52025f17486',
     1993: '9ccab7ebdefb', 1994: 'e6687e802d8a', 1995: 'ecec8364890a', 1996: 'b35721b1eb79', 1997: '4a3dfa34a006', 1998: '6c39b2b72ce2',
     1999: '29beb586322a', 2000: 'def6d31ae300', 2001: '0210931b2fb6', 2002: '217d6d99ad6d', 2003: '01bc3e13075d', 2004: '763f1b9a3bb5',
     2005: '5db99b4005d7', 2006: 'b68d738a42d0', 2007: '37acfb4e3109', 2008: 'cb916314efaf', 2009: 'dba8a48cb0d6', 2010: '63179898112c',
     2011: 'aca425f385ea', 2012: '6f7749e6ae83', 2013: '549cc20b7a07', 2014: '03c4797724db', 2015: '581bf7f3ad23', 2016: 'f08edf888350',
     2017: 'c43422cc626d', 2018: 'd9aa19f11164', 2019: '1cf99e6c2069', 2020: '4c4e0d6b939b', 2021: '07d36a5cad7c', 2022: 'd3e0d6c0d1e9',
     2023: '49d79de3bb43', 2024: 'a080190b4293', 2025: '1ee3509c9541', 2026: '6265679b335b'
   } },
};
const fmt = n => n.toLocaleString('en-US');
let bad = 0;
const mine = {}, out = [], say = s => out.push(s);
for (const [rel, e] of Object.entries(EXPECTED)) {
  const f = path.join(DIR, rel);
  say(`\nrsi2/${rel}`);
  if (!fs.existsSync(f)) {
    say(`  missing${e.kind === 'raw' ? ' (only needed to make the file below)' : ' - see "Get the data" in README.md'}`);
    if (e.kind !== 'raw') bad++;
    continue;
  }
  const buf = fs.readFileSync(f), whole = sha(buf), same = whole === e.sha256;
  if (e.kind === 'raw' || e.kind === 'ours') {
    mine[rel] = { sha256: whole };
    say(`  whole file: ${same ? 'identical to ours' : 'differs from ours'}${!same && e.kind === 'raw' ? ' (normal for a page or file saved on another day: only the extracted file matters)' : ''}`);
    if (!same && e.kind === 'ours') { bad++; say('  this file is part of the repository: restore the original copy'); }
    continue;
  }
  const all = buf.toString('utf8').trim().split(/\r?\n/).slice(1).map(l => l.split(',')), R = all.filter(r => r[0] <= END);
  const lines = R.map(LINE[e.kind]), years = {};
  for (const l of lines) (years[l.slice(0, 4)] = years[l.slice(0, 4)] || []).push(l);
  const yfp = Object.fromEntries(Object.entries(years).map(([y, a]) => [y, sha(a.join('\n') + '\n').slice(0, 12)]));
  const fields = sha(lines.join('\n') + '\n'), later = all.length - R.length;
  mine[rel] = { kind: e.kind, sha256: whole, rows: R.length, first: R.length ? R[0][0] : '', last: R.length ? R[R.length - 1][0] : '', rowsAfterEnd: later, fields, years: yfp };
  say(`  whole file: ${same ? 'identical to ours' : 'differs from ours'}`);
  const okFields = fields === e.fields;
  say(`  fields the tests read (${WHAT[e.kind]}) up to ${END}: ${okFields ? 'identical' : 'DIFFERENT'} (${fmt(R.length)} rows${R.length ? `, ${R[0][0]} .. ${R[R.length - 1][0]}` : ''}; ours ${fmt(e.rows)} rows, ${e.first} .. ${e.last})`);
  if (!okFields) {
    bad++;
    const ys = [...new Set([...Object.keys(yfp), ...Object.keys(e.years)])].sort(), diff = ys.filter(y => yfp[y] !== e.years[y]);
    say(`  years that differ: ${diff.join(', ') || 'none (a difference in the row order or count)'} -> your results will differ from the published ones`);
  }
  if (e.wholeFile && later > 0) { bad++; say(`  ${later} row(s) after ${END}: the SPY test reads the whole file, so save the page with the address given in README.md (it ends on ${END})`); }
}
if (process.argv.includes('--print')) console.log(JSON.stringify(mine, null, 1));
else {
  console.log(`Data check against the files of the published runs (fields up to ${END}).` + out.join('\n'));
  console.log(bad ? `\n${bad} problem(s) above.` : '\nAll data files match ours: the runs should reproduce the published numbers.');
}
process.exit(bad ? 1 : 0);
