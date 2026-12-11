// Compares the outputs of your runs with the result files published with the articles (rsi2/published/).
// Text is compared line by line. Only two things may differ: the time stamp of the run and the seconds the control took.
// Then it prints the key numbers of your runs next to the published ones: trades, net per trade, the control, gates and verdict.
// Usage, from the repository folder, after the self-tests and the runs: node tools/compare_results.js
'use strict';
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'rsi2'), PUB = path.join(DIR, 'published');
const norm = s => s.replace(/Run \d{4}-\d\d-\d\dT[\d:.]+Z/g, 'Run <time>').replace(/ runs, \d+ s\)/g, ' runs, <seconds> s)').replace(/loaded in \d+ s/g, 'loaded in <seconds> s');
const TESTS = [['SPY', 'rsy', ['RS2-10', 'RS2-5']], ['QQQ', 'rqq', ['RQ2-10', 'RQ2-5']], ['DAX', 'rdx', ['RD2-10', 'RD2-5']]];
let same = 0, diff = 0, missing = 0;
function compare(mineRel, pubName, optional) {
  const a = path.join(DIR, mineRel), b = path.join(PUB, pubName);
  if (!fs.existsSync(a)) {
    if (optional) console.log(`  skipped    rsi2/${mineRel} (optional, see README.md)`);
    else { missing++; console.log(`  not found  rsi2/${mineRel} (run that step first)`); }
    return;
  }
  const x = norm(fs.readFileSync(a, 'utf8')).split(/\r?\n/), y = norm(fs.readFileSync(b, 'utf8')).split(/\r?\n/);
  let k = 0; while (k < x.length && k < y.length && x[k] === y[k]) k++;
  if (k === x.length && k === y.length) { same++; console.log(`  same       rsi2/${mineRel}`); return; }
  diff++;
  const show = l => l === undefined ? '(end of file)' : l.length > 150 ? l.slice(0, 150) + '...' : l;
  console.log(`  DIFFERENT  rsi2/${mineRel}, first at line ${k + 1}\n             yours:     ${show(x[k])}\n             published: ${show(y[k])}`);
}
console.log('Your outputs against rsi2/published/:');
for (const [, p, vs] of TESTS) {
  compare(`${p}_selftest_result.txt`, `${p}_selftest_result.txt`);
  for (const f of [`${p}_results.txt`, `${p}_summary.json`, ...vs.map(v => `${p}_trades_${v}.csv`)]) compare(`${p}_out/${f}`, f);
}
compare('rdx_out/rdx_datacheck.txt', 'rdx_datacheck.txt', true);
// the key numbers, from your summary files
const pct = v => (v >= 0 ? '+' : '') + v.toFixed(3) + '%';
const key = s => [String(s.n), pct(s.avg), pct(s.control.median), s.control.percentile.toFixed(1), `${s.gatesPassed}/6`, s.verdict];
console.log('\nKey numbers of your runs (net of 0.04% a round trip; the published value follows only where it differs):');
const W = [7, 8, 7, 10, 12, 11, 6, 9], row = cells => ('  ' + cells.map((x, i) => x.padEnd(W[i])).join(' ')).trimEnd();
console.log(row(['market', 'version', 'trades', 'net/trade', 'random dips', 'percentile', 'gates', 'verdict']));
for (const [name, p, vs] of TESTS) {
  const f = path.join(DIR, `${p}_out`, `${p}_summary.json`);
  if (!fs.existsSync(f)) { console.log(row([name, '(not run yet)'])); continue; }
  const S = JSON.parse(fs.readFileSync(f, 'utf8')).summary, P = JSON.parse(fs.readFileSync(path.join(PUB, `${p}_summary.json`), 'utf8')).summary;
  for (const v of vs) {
    const a = key(S[v]), b = key(P[v]);
    console.log(row([name, v, ...a.map((x, i) => x === b[i] ? x : `${x} [${b[i]}]`)]));
  }
}
console.log(`\n${same} file(s) the same, ${diff} different, ${missing} not found.` + (diff || missing ? '' : ' Your runs reproduce the published results.'));
process.exit(diff || missing ? 1 : 0);
