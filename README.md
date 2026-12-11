# RIP Backtest: tests you can rerun

Code, frozen specifications and result files of backtests published on [ripbacktest.com](https://ripbacktest.com). Every test there follows the same protocol. The rules, the cost, the periods and the pass/fail gates are written down and frozen before anything is computed. The result is compared with a matched random-entry control, and the test is run once. Most strategies fail; those results are published too.

This first set is **Connors' RSI(2) rule on daily bars**. It was run on SPY, then repeated with the same rules on QQQ and on the DAX:

> Buy at the close when the close is above its 200-day simple moving average and the 2-period RSI is below 10 (versions "-10") or below 5 (versions "-5"). Sell at the close of the first later day that closes above its 5-day average. No stop. Long only, one position at a time. Cost: 0.04% of the price per round trip.

Everything runs with Node.js, with no packages. The Yahoo Finance price files are not included. [Get the data](#get-the-data) shows how to save the same files and how to check that yours match ours.

## Results

All figures are net of the 0.04% cost, with fills at the close. They come from the files in [`rsi2/published/`](rsi2/published). "Random dips" is the median of the 500 control runs, and "percentile" is the share of those runs that the real version beat.

| Market | Version | Trades | Net per trade | Random dips | Percentile | Gates | Verdict | Gates failed |
|---|---|--:|--:|--:|--:|:-:|---|---|
| SPY | RS2-10 | 257 | +0.616% | +0.316% | 100.0 | 6/6 | **Survivor** | none |
| SPY | RS2-5 | 126 | +0.754% | +0.333% | 100.0 | 5/6 | Buried | 2 (38 / 39 / 49 trades) |
| QQQ | RQ2-10 | 213 | +0.492% | +0.346% | 93.2 | 3/6 | Buried | 2 (36 trades in 2000-2005), 3 (t 2.32), 4 |
| QQQ | RQ2-5 | 111 | +0.675% | +0.384% | 97.4 | 5/6 | Buried | 2 (17 / 46 / 48 trades) |
| DAX | RD2-10 | 270 | +0.154% | +0.168% | 45.0 | 3/6 | Buried | 1 (validation PF 0.87), 3 (t 1.80), 4 |
| DAX | RD2-5 | 138 | +0.352% | +0.182% | 87.6 | 3/6 | Buried | 2 (63 / 39 / 36 trades), 3 (t 1.90), 4 |

By period (trades, net per trade, profit factor, t). Periods are by entry date; the holdout ends on 20 Oct 2026.

| Version | Development | Validation 2006-2015 | Holdout 2016-2026 |
|---|---|---|---|
| SPY RS2-10 (signals from Jan 1994) | 92, +0.942%, PF 5.97, t 6.74 | 71, +0.304%, PF 1.63, t 1.37 | 94, +0.532%, PF 2.61, t 3.79 |
| SPY RS2-5 | 38, +1.195%, PF 11.04, t 4.87 | 39, +0.531%, PF 2.18, t 1.53 | 49, +0.589%, PF 2.49, t 2.66 |
| QQQ RQ2-10 (signals from Mar 2000) | 36, +0.658%, PF 2.47, t 2.32 | 86, +0.424%, PF 1.82, t 2.08 | 91, +0.490%, PF 2.00, t 2.79 |
| QQQ RQ2-5 | 17, +1.513%, PF 14.11, t 3.23 | 46, +0.443%, PF 1.71, t 1.44 | 48, +0.601%, PF 2.63, t 2.65 |
| DAX RD2-10 (signals from Dec 1988) | 119, +0.322%, PF 1.58, t 1.80 | 75, -0.131%, PF 0.87, t -0.36 | 76, +0.170%, PF 1.30, t 0.78 |
| DAX RD2-5 | 63, +0.468%, PF 1.90, t 1.90 | 39, +0.272%, PF 1.34, t 0.54 | 36, +0.236%, PF 1.44, t 0.74 |

The whole strategy against buy-and-hold, for the "-10" versions. Drawdowns are at daily closes, open losses included.

| Market, start | Strategy | Per year | Largest drawdown | Days invested | Buy and hold | Per year | Largest drawdown |
|---|--:|--:|--:|--:|--:|--:|--:|
| SPY, 24 Jan 1994, T-bill interest while out | x9.76 | 7.2% | -14.8% | 10.5% | x29.06 | 10.8% | -55.2% |
| QQQ, 3 Mar 2000, T-bill interest while out | x4.34 | 5.7% | -15.3% | 11.8% | x7.68 | 8.0% | -83.0% |
| DAX, 27 Dec 1988, no interest while out | x1.40 | 0.9% | -28.5% | 11.2% | x18.85 | 8.1% | -72.7% |

In short:
- **SPY.** The rule picked better dips than chance: it beat all 500 random-dip runs. But it was invested about a tenth of the time, so it grew far less than holding SPY.
- **QQQ.** The rule pointed the same way, more weakly, and passed 3 of 6 gates.
- **DAX.** The rule lost money in 2006-2015, and random dips did about as well.

Filling at the next open instead of the close is reported as a check, not as a gate. For SPY RS2-10 it gave +0.543% a trade, and +0.399% in the holdout.

## Method

- **Frozen specification.** Each test's rules, cost, periods, gates and control are in its spec: [`rsy_spec.md`](rsi2/rsy_spec.md) (SPY), [`rqq_spec.md`](rsi2/rqq_spec.md) (QQQ) and [`rdx_spec.md`](rsi2/rdx_spec.md) (DAX). Each spec was frozen before any indicator was computed on that market. The log at the end of each spec gives the SHA-256 of the frozen text and every later step. QQQ and the DAX use the SPY rules unchanged; only the data loader differs.
- **Six gates, all required:**
  1. profit factor of at least 1.2 in validation;
  2. at least 50 trades in each of the three periods;
  3. t of at least 2.5 in development;
  4. above the 95th percentile of the 500 control runs;
  5. still positive without the 10 best trades;
  6. holdout net positive.

  A version that passes all six is a Survivor; one that fails any gate is Buried; one with fewer than 30 trades is Inconclusive. "Buried" means a convincing edge was not shown; it is not proof that there is none.
- **Matched random-entry control.**
  - Each control run enters at random on days in the signal's state without the RSI condition: the close is above its 200-day average and below its 5-day average, and no position is open.
  - Every such day has the same probability of an entry. It is calibrated so that the average number of trades matches the real version.
  - The exit, the cost and the fills are the same as for the rule.
  - There are 500 runs, with seeds 1000 to 1499.

  The control asks whether RSI(2) picks better dips than any dip in an uptrend. That is a harder bar than "better than zero".
- **The holdout was already used.**
  - On SPY, five earlier tests on the site had used the same file, so the 2016-2026 holdout is not unseen data. Gate 6 is kept, but flagged.
  - The QQQ and DAX holdouts are marked as partly used.
  - The specs said so before the runs.
- **Self-test first, then one run.**
  - Each `*_selftest.js` checks hand-worked cases.
  - It compares the engine, trade by trade, with an independent re-implementation (`rsy_ref.js`).
  - It checks the control's pool and its calibration.
  - It checks that deliberate rule changes (mutations) are caught.

  Each `*_run.js` refuses to start unless its spec is frozen and its self-test passed on the current code. Each test was run once, and `rsi2/published/` holds the outputs of that run.
- **Definitions.**
  - A trade's return includes dividends (SPY and QQQ; the DAX is a performance index, so its dividends are already in the closes).
  - Net per trade is the average of (gross % - 0.04).
  - PF is the sum of the winning net trades divided by the sum of the losing ones.
  - t is the mean divided by (standard deviation / sqrt(n)) of the net trade returns.

## Made with an AI

The specifications, the code and the runs in this repository are made with an AI (Claude, by Anthropic), under the fixed protocol above:
- the spec is frozen before any result;
- the self-test passes before the run;
- each test is run once;
- every published number is read from the result files.

The independent re-implementations used by the self-tests were written by the same AI, not by an independent person. That is why the code is here: none of it has to be taken on trust. Rerun it, and if you find a mistake, open an issue.

## Files

Every file in `rsi2/` is a byte-identical copy of a file linked from the articles on ripbacktest.com, except the three short README files in the data folders. `sma200_lib.js`, `spy_parse.js` and the T-bill file were first published with the site's 200-day moving average test on SPY.

| File | What it is |
|---|---|
| `rsi2/rsy_spec.md` | SPY specification, frozen 6 Nov 2026. In this published copy, the name and figures of a commercial site are removed in two marked places, so its text no longer matches the frozen SHA-256 in its log. A note at the end says so. |
| `rsi2/rqq_spec.md` | QQQ specification, frozen 7 Nov 2026 |
| `rsi2/rdx_spec.md` | DAX specification, frozen 12 Nov 2026, with the data check done before the freeze |
| `rsi2/rsy_lib.js` | The engine: SMA, RSI(2), entries, exits, trade returns with dividends, next-open fills, equity, the control |
| `rsi2/rsy_ref.js` | Independent re-implementation, used only by the self-tests |
| `rsi2/rsy_selftest.js`, `rsi2/rsy_run.js` | SPY self-test and run |
| `rsi2/rqq_lib.js` | QQQ loader on the unchanged engine (days up to 20 Oct 2026; T-bill rate from `data_spy`) |
| `rsi2/rqq_selftest.js`, `rsi2/rqq_run.js` | QQQ self-test and run |
| `rsi2/rdx_lib.js` | DAX loader on the unchanged engine (dividends already in the index, no interest while out, two gap days) |
| `rsi2/rdx_selftest.js`, `rsi2/rdx_run.js` | DAX self-test and run |
| `rsi2/spy_parse.js`, `rsi2/qqq_parse.js` | Extract the daily prices and the dividends from a saved Yahoo Finance history page |
| `rsi2/rdx_parse.js` | Extracts the DAX daily bars from a Yahoo chart file (JSON) |
| `rsi2/rdx_datacheck.js`, `rsi2/dax_data.js` | The DAX data check run before the freeze. It is optional, and its last section needs HistData 1-minute DAX files, which are not included. |
| `rsi2/sma200_lib.js` | SPY loader (prices, dividends, T-bill rate) and the equity-curve code |
| `rsi2/control_audit_lib.js`, `rsi2/hourly_lib.js`, `rsi2/ma_lib.js`, `rsi2/gh_lib.js`, `rsi2/rsi2_protocol.js` | Shared helpers from earlier tests on the site: random numbers, control calibration, percentiles, the t statistic, the Wilson interval. They also hold those tests' own code, which is not used here. They are kept unchanged so that every file matches its published copy. |
| `rsi2/data_spy/dtb3_fred_raw.csv` | 3-month Treasury bill rate, FRED series DTB3 (Board of Governors of the Federal Reserve System), downloaded 21 Oct 2026, unchanged |
| `rsi2/published/` | The published outputs: self-test reports, results text, summaries (JSON), every trade (CSV) and the DAX data check |
| `tools/check_data.js` | Checks your data files against ours |
| `tools/compare_results.js` | Compares your outputs with `rsi2/published/` |

## Get the data

You need Node.js and a web browser. We tested with Node.js 24.19.0 on Windows 10; we did not test other versions. No npm packages are needed.

The three Yahoo Finance files are not in this repository. Save them under these names, in folders that already exist.

**1. SPY: `rsi2/data_spy/spy_yahoo.html`**
1. Open https://finance.yahoo.com/quote/SPY/history/?period1=728317800&period2=1792573884. It is the address of the page we saved on 21 Oct 2026, with daily prices from 29 Jan 1993 to 20 Oct 2026.
2. Check that the table runs from Oct 20, 2026 down to Jan 29, 1993. Then save the page (Ctrl+S) as `spy_yahoo.html`.
3. In the `rsi2` folder, run `node spy_parse.js`. It writes `spy_daily.csv` and `spy_dividends.csv`. With our page it prints `prices 8489 days 1993-01-29 .. 2026-10-20; dividends 136 1993-03-19 .. 2026-09-18; other rows 0`.

**2. QQQ: `rsi2/data_qqq/qqq_yahoo.html`**
1. Open https://finance.yahoo.com/quote/QQQ/history/?period1=921076200&period2=1794039280. It is the page we saved on 7 Nov 2026, from 10 Mar 1999 to 6 Nov 2026. The test stops on 20 Oct 2026.
2. Save it as `qqq_yahoo.html`.
3. Run `node qqq_parse.js`. With our page it prints `prices 6960 days 1999-03-10 .. 2026-11-06; dividends 90 2003-12-24 .. 2026-09-21; splits 1: ...`.

**3. DAX: `rsi2/data_gdaxi/gdaxi_yahoo_chart_raw.json`**
1. Open https://query1.finance.yahoo.com/v8/finance/chart/%5EGDAXI?period1=567820800&period2=1794441600&interval=1d&includeAdjustedClose=true.
   - This asks Yahoo's chart service for the same days as our download of 12 Nov 2026: daily ^GDAXI bars from 30 Dec 1987 to 11 Nov 2026.
   - We did not keep the exact address of our own request.
2. The browser shows raw JSON. Save it unchanged as `gdaxi_yahoo_chart_raw.json`. In Firefox, choose "Raw Data", then "Save".
3. Run `node rdx_parse.js`. With our file it prints `stamps 9998; rows with a close 9830; rows with a null close 168`.

Then, from the repository folder, run `node tools/check_data.js`. For each file it reports two things:
- whether the whole file is identical to ours;
- whether the fields the tests read (date, open, close, dividends) are identical up to 20 Oct 2026.

Only the second one matters:
- A page saved on another day is never identical as a whole, because it holds ads and session data.
- For QQQ and the DAX, a download with more recent rows is fine.
- If Yahoo has revised a price since we saved ours, the script names the years that differ. Your results will then differ a little from ours.

Our files (SHA-256):

| File | SHA-256 | Contents |
|---|---|---|
| `spy_yahoo.html` | `18cc4bee4d719c131a208d3b89655592313c388569883008e2675f4968ebd18f` | The page saved on 21 Oct 2026 |
| `spy_daily.csv` | `8de2b35662134fe5c522a81d7ef767eb839196a0fb4a7e8f1589e138bb386224` | 8,489 days, 1993-01-29 to 2026-10-20 |
| `spy_dividends.csv` | `f6a7857257bbd23c31a32cd5ec0082251219b30296b23bb698777bda371a8b51` | 136 dividends |
| `dtb3_fred_raw.csv` (included) | `0ba63bf126e01aa6d6f0d54dde125e9d7b6125d835b26f2608c95b3f7d943892` | 1954-01-04 to 2026-10-19 |
| `qqq_yahoo.html` | `ee8f48e0210be8a63072890d615b8f295a708b3abf3844696129063a4354e89c` | The page saved on 7 Nov 2026 |
| `qqq_daily.csv` | `68244051c0376c0f99530c16f2d5cebe9c585570288c3c7e38dea7f9a45479c7` | 6,960 days, 1999-03-10 to 2026-11-06 (6,947 up to 2026-10-20) |
| `qqq_dividends.csv` | `e58bb84d11bb3f843ca7008af109a5617ad6a267889db195d48b194283ab5065` | 90 dividends, from 2003 |
| `gdaxi_yahoo_chart_raw.json` | `40f254b8edb459f6b7006c20583a1b7396cedff1708ec50aeab15cfb8a8ac242` | 976,761 bytes, 9,998 daily stamps |
| `gdaxi_daily.csv` | `2181396d23d284dfa224209cbe0d7a2262f6f5008ad5f7995e45059801cd967c` | 9,830 days, 1987-12-30 to 2026-11-11 (9,814 up to 2026-10-20) |

## Run

Run the steps from the `rsi2` folder, in this order. The QQQ and DAX runs read the SPY and QQQ trade files to count the entry days they share.

```
node rsy_selftest.js
node rsy_run.js
node rqq_selftest.js
node rqq_run.js
node rdx_selftest.js
node rdx_run.js
```

Each step takes about a second:
- Each self-test prints its checks and ends with `PASSED`. The QQQ and DAX self-tests also rerun the SPY one.
- Each run prints its results and writes its files to `rsy_out/`, `rqq_out/` or `rdx_out/`.

For RS2-10, the SPY run should print:

```
=== RS2-10: buy at the close when close > SMA200 and RSI(2) < 10; sell at the first close above SMA5 ===
  DEV      n=  92 net 86.69 %  avg 0.942 %  PF 5.97 t 6.74
  VAL      n=  71 net 21.62 %  avg 0.304 %  PF 1.63 t 1.37
  HOLDOUT  n=  94 net 50.00 %  avg 0.532 %  PF 2.61 t 3.79
  ALL      n=257 net 158.31 % avg 0.616 % (gross 0.656 %); PF 2.91 t 6.45; with 0.10% cost avg 0.556 %
  ...
  control (random entries on dips in an uptrend: close > SMA200 and < SMA5; p 1.324e-1; 500 runs, 0 s): mean trades 252.97, median avg 0.316 %, 5-95% 0.206 .. 0.432 %; real avg 0.616 % at percentile 100.00
  [PASS] 1 PF >= 1.2 in validation: VAL PF 1.63
  [PASS] 2 >= 50 trades in each period: 92 / 71 / 94
  [PASS] 3 t >= 2.5 on development: DEV t 6.74
  [PASS] 4 above 95th pct of the control: percentile 100.00
  [PASS] 5 positive without top-10 trades: 124.98 %
  [PASS] 6 holdout net positive (flagged used): HOLDOUT net 50.00 % PF 2.61
  VERDICT Survivor (6/6 gates)
```

Then compare everything with the published files. From the repository folder:

```
node tools/compare_results.js
```

With data files identical to ours, it prints:

```
Your outputs against rsi2/published/:
  same       rsi2/rsy_selftest_result.txt
  same       rsi2/rsy_out/rsy_results.txt
  same       rsi2/rsy_out/rsy_summary.json
  same       rsi2/rsy_out/rsy_trades_RS2-10.csv
  same       rsi2/rsy_out/rsy_trades_RS2-5.csv
  same       rsi2/rqq_selftest_result.txt
  same       rsi2/rqq_out/rqq_results.txt
  same       rsi2/rqq_out/rqq_summary.json
  same       rsi2/rqq_out/rqq_trades_RQ2-10.csv
  same       rsi2/rqq_out/rqq_trades_RQ2-5.csv
  same       rsi2/rdx_selftest_result.txt
  same       rsi2/rdx_out/rdx_results.txt
  same       rsi2/rdx_out/rdx_summary.json
  same       rsi2/rdx_out/rdx_trades_RD2-10.csv
  same       rsi2/rdx_out/rdx_trades_RD2-5.csv
  skipped    rsi2/rdx_out/rdx_datacheck.txt (optional, see README.md)

Key numbers of your runs (net of 0.04% a round trip; the published value follows only where it differs):
  market  version  trades  net/trade  random dips  percentile  gates  verdict
  SPY     RS2-10   257     +0.616%    +0.316%      100.0       6/6    Survivor
  SPY     RS2-5    126     +0.754%    +0.333%      100.0       5/6    Buried
  QQQ     RQ2-10   213     +0.492%    +0.346%      93.2        3/6    Buried
  QQQ     RQ2-5    111     +0.675%    +0.384%      97.4        5/6    Buried
  DAX     RD2-10   270     +0.154%    +0.168%      45.0        3/6    Buried
  DAX     RD2-5    138     +0.352%    +0.182%      87.6        3/6    Buried

15 file(s) the same, 0 different, 0 not found. Your runs reproduce the published results.
```

Only two things may differ between runs: the time stamp of the run, and the seconds the control took. The comparison ignores both.

Each run script also takes two options:
- `--runs=N` sets the number of control runs (the published runs used 500);
- `--out=DIR` sets the output folder.

**Optional DAX data check.** `node rdx_datacheck.js` reruns the DAX data check:
- Its sections 1 to 5 use only the Yahoo file and match `published/rdx_datacheck.txt`.
- Section 6 compares the closes with HistData's 1-minute GRX/EUR quotes, which are not included. It looks for them in `data_dax/histdata_csv` next to `rsi2`, or in the folder named by the `DAX_DIR` variable. Without them it stops with an error.

## Limits

- Only one version passed, on one market, and its holdout had already been used. This is a record of what the rule did in the past, after costs. It is not advice.
- 0.04% a round trip is cheap for the years before 2001, when US prices still moved in fractions. At 0.10%, SPY RS2-10 makes +0.556% a trade.
- Fills at the close assume you trade at the closing price. Next-open fills are reported as a check.
- The rule has no stop. The worst open loss of a SPY RS2-10 trade was -14.04%, for the trade entered on 27 Jul 2011 and closed on 11 Aug 2011.

## The articles

- [RSI(2) on SPY](https://ripbacktest.com/posts/rsi-2-strategy-spy/)
- [RSI(2) on QQQ](https://ripbacktest.com/posts/rsi-2-strategy-qqq/)
- [RSI(2) on the DAX](https://ripbacktest.com/posts/rsi-2-strategy-dax/)
- [The three side by side](https://ripbacktest.com/posts/rsi-2-strategy-spy-qqq-dax/)
- [The protocol](https://ripbacktest.com/protocol/), the same for every test on the site

## License

The code, the specifications and the result files are © 2026 RIP Backtest. They are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), as on the site. You may reuse, change and share them, commercially or not. Credit "RIP Backtest" and link to the article the file comes from. Market data is not covered; see [LICENSE.md](LICENSE.md).
