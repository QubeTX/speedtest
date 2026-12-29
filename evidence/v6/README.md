# Browser candidate evidence

Collected on one Apple Silicon Mac. These results qualify specific implementation choices. They do not establish an advantage over a public speed test, an accuracy guarantee for consumer devices, or accuracy under packet loss.

## Loaded latency probes · December 29, 2026

[48 local HTTP transfers](probe-impact.jsonl) tested whether concurrent latency requests alone could reproduce a large throughput drop. Run `node scripts/validate-v6-probes.mjs` to collect a new JSONL sample. Each browser ran ten-second transfers in off, on, on, off order for each direction and pace. Chromium, WebKit and Firefox ran concurrently with independent pacers. Each active arm used the normal two staggered probes and a simulated 117 ms idle baseline. Both servers added 117 ms per request.

| Pace and direction | Mean Mbps without probes | Mean Mbps with probes |
| --- | ---: | ---: |
| 3 Mbps download | 2.996 | 2.994 |
| 120 Mbps download | 104.078 | 104.126 |
| 3 Mbps upload | 2.990 | 2.991 |
| 120 Mbps upload | 68.988 | 68.740 |

The pooled mean changed by under 0.1% for downloads and under 0.4% for uploads. The faster pacer is a ceiling. Request startup, the limited credit buffer, and the upload acknowledgment rule affect throughput. This comparison isolates the presence of probes in this fixture. It cannot exclude effects specific to an ISP, public server, radio or WebSocket path.

## Delayed upload

The v5 sizing rule starts at 1 KiB. When replies take longer than the target request interval, the next request can remain at that size. A test can then count successful bytes perfectly while sending far too few. The v6 rule uses the observed time floor **only to size requests**. Two requests remain the default. High-delay HTTP uploads with a warmed baseline use four staggered requests with smaller target durations.

| Added application wait | Trials | Median measured Mbps | Median receiver Mbps | Median absolute mismatch | p90 absolute mismatch |
| --- | ---: | ---: | ---: | ---: | ---: |
| 150 ms | 16 | 19.848 | 19.788 | 0.38% | 1.34% |
| 300 ms | 16 | 19.571 | 19.671 | 1.25% | 2.18% |

Each row pools ten Chromium trials and three each on Firefox and WebKit. [Read the summary](staggered/summary.json) or recompute it with `node scripts/summarize-v6.mjs`. The fixture delays reading the body before pacing it at 20 Mbps. This is application delay on loopback. It does not emulate propagation, loss or retransmission. Align completion counts with the server's received payload during the same post-warm-up interval. The discrepancy includes partial requests at window boundaries and small differences between JS clocks. For downloads the fixture records writes, which cannot independently verify exact receiver timing.

The [first comparison](transport-chromium.json.gz) and corresponding Firefox and WebKit archives contain seven paired v5 and v6 cases each. They cover steady, asymmetric, delayed, bursty and stalled paths. [Repeated pairs](repeat/) used no initial delay information. At 300 ms the six v5 runs stayed near 0.053 Mbps. The early two-lane candidate reached a median 17.125 Mbps. [One, two and four lanes](lanes/) on Chromium suggested that more concurrency could help. [Ten alternating two- versus four-lane trials](delayed/) then exposed errors from simultaneous large completions. The final [staggered trials](staggered/) used an actual small timing request and forced four lanes to isolate that configuration. The engine selects four above the threshold, verified independently in unit tests. The server never passes its configured delay to the estimator. A final [paired Chrome-engine check](paired/summary.json) let the engine select concurrency automatically after a timing probe. The v5 run achieved 0.0532 Mbps and v6 achieved 18.9991 Mbps against 18.8844 Mbps received, with four lanes selected.

These are development observations, including runs from different revisions during tuning. Some independent loopback servers and browser jobs ran concurrently. The paired controls on each server ran one at a time. No external bandwidth is needed for this fixture. Do not interpret the fine timing differences as confidence intervals or evidence from independent machines.

## Choosing the composite

[The replay](math.json) checks all 30 archived v5 browser traces for numerical parity, assuming their lanes qualified because historical records lack that field. It then compares five merges using the same inputs and eligibility. Six illustrative three-path groups use measured uploads and independent server receipts. The target is the arithmetic mean of the achieved rates across participating paths. This target favors equal shares by design. The older capacity calculation addresses a different question.

| Merge | Median absolute error against that target |
| --- | ---: |
| One vote per eligible network | 0.87% |
| Regularized random effects | 1.58% |
| Legacy consensus | 1.98% |
| Median | 13.75% |
| Legacy capacity | 19.43% |

The experimental weighting model resamples complete passes and four-interval circular blocks 512 times using seed 4127. It adds between-path variance, normalizes, shrinks halfway toward equal shares and caps the largest final weight at 70% by redistributing excess. Missing variance or fewer than three networks returns equal shares. Neither this model nor the old provider priors enter production. Synthetic 100/100/40, 80/80/32 and recovery inputs produced 80, 64 and 80 Mbps. This is an arithmetic check of a 20% step. It is not an independent field trial.

## Integrated UI checks

The redesigned interface at `a09a178` and v6 engine at `619b6d7` were combined locally. [The integrated browser records](integration/browser.json) contain three Quick runs and one Deep run. Both HTTP fixture sources contributed in both directions, with four composite readings, source weights, pass scrubbing, latency, copied v6 diagnostics, reset and stop checked. On the same Mac all four completed with no page errors. The fixture blocks external destinations and uses no live M-Lab data.

[The motion smoke check](integration/animation-impact-browser.json) uses the same deck, live phase and metrics in both arms. The system motion preference is the only deliberate change. Both start with the tape halfway wound to allow either direction of travel. Actual SVG rotor transforms must change only in the animated arm. This is one pair per direction at normal CPU speed, with concurrent browser checks, so it verifies the harness and does not establish a performance bound. The full motion study remains separate. Serve the Vite development build at port 5175 and use `SQX_METHOD=6 PAIRS=4 node scripts/validate-animation-impact.mjs` to repeat. Default output is `.bench.local/motion-v6`. Set `CHANNEL=chrome` to use installed Chrome, `SQX_OUT` for a different output directory, or `SQX_METHOD=5` to measure the v5 collector with the same UI.

## Pre-integration browser checks

[Browser records](browser.json) include Quick in Chromium, Firefox and WebKit and Deep in Chromium. The local fixture uses 20/20 and 40/5 Mbps paths, two response-time references, no M-Lab, and blocked external endpoints. The expected composites are about 30/12.5 Mbps and 24 ms idle response time. Checks cover four headline readings, report export, keyboard interaction, mobile-width layout, desktop fit, reset and cancellation. These are browser engines on the Mac. They do not stand in for physical phones or the final combined UI.

The [motion comparison](animation-impact-browser.json) alternates motion on and off in two matched pairs for each direction at normal and fourfold CPU throttling. Absolute median differences in fixture delivery were under 0.3% in all four groups. Recheck the final UI. A throttled CPU is only a scheduling stress test.

## Public-path pilot

The following observations came from ordinary browser interfaces during one session. No independently calibrated reference bracketed them. The routes, protocols, durations and speed definitions differ. Missing values stay unavailable. The published site's claims and ISP subscription speed are not reference measurements.

| Site | Down Mbps | Up Mbps | Observed limitation |
| --- | ---: | ---: | --- |
| SpeedQX candidate | 275.21 | 236.15 | Two HTTP networks on the final Quick run |
| [Ookla](https://www.speedtest.net/) | 359.25 | 333.35 | Single completed Chrome test, idle ping 9 ms |
| [FAST.com](https://fast.com/) | 400 | — | Download completed. The expanded test did not open. |
| [Cloudflare](https://speed.cloudflare.com/) | — | — | Start was disabled in this browser session |
| [Xfinity](https://speedtest.xfinity.com/) | — | — | HTTP 403 |
| [TestMy](https://testmy.net/download) | — | — | HTTP 403 with browser challenge |

[Initial 500 MB cap](live/2026-12-29T06-50-28-090Z-chromium.json) left only one qualifying speed network. [First larger run](live/2026-12-29T07-02-33-089Z-chrome.json) exposed a Clouvider POST failure. On the Atlanta endpoint, test bodies of 0.5, 1, 2 and 4 MiB completed and 8 MB failed. Clouvider now has a 4 MiB POST ceiling. [Final Chrome run](live/2026-12-29T07-04-16-932Z-chrome.json) used 1.806 GB of its 2 GB budget in 61.9 seconds. Cloudflare and Clouvider measured 344.11 and 206.31 Mbps down, and 234.02 and 238.28 Mbps up. The fastest confirmed downloads and uploads came from different networks.

The final idle HTTP ping was 32.88 ms. Jitter was unusually high at 239.36 ms. The two within-path p95 minus median differences were 471.86 and 6.87 ms. Keep this discrepancy visible. Investigate reference stability, browser scheduling and the small-sample tail before drawing gaming conclusions. Other work was active on the Mac during this pilot. No M-Lab publication was authorized or performed.

## Repeat the checks

Use Node 24 and `npm ci`. Install the project's matching Playwright browsers. Keep generated runs in an ignored folder until reviewed.

```sh
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.bench.local/pw"
npx playwright install chromium firefox webkit
npm test
npm run test:field
npm run validate:math
npm run validate:ui
npm run validate:transport
SQX_OUT=.bench.local/staggered PROBE=1 CASES=long:upload,latency:upload LANES=4 REPEATS=10 BROWSERS=chromium npm run validate:transport
node scripts/summarize-v6.mjs .bench.local/staggered
npm audit --audit-level=high
VITE_SQX_METHOD=5 npm run build
npm run build
```

Default paired acquisition probes the endpoint and lets v6 choose concurrency. Set PROBE=0 for the cold-start control. LANES=1,2,4 compares forced counts on v6 instead of the paired baseline. The original synchronized four-lane study predates staggering. Retain it as historical evidence. To repeat the component comparison, serve Vite at 127.0.0.1 port 5175 and run `SQX_METHOD=6 PAIRS=2 node scripts/validate-animation-impact.mjs`. The live check is separate and deliberately opt-in. With authorization, `SPEEDQX_LIVE=1 BROWSER_ENGINE=chrome node scripts/validate-v6-live.mjs` contacts Cloudflare and Clouvider with a default 500 MB payload ceiling plus overhead. No public tests run in CI.

See [the Blood procedure](../../scripts/blood-benchmark/README.md) and [archived compiler runs](blood/). The measured WebAssembly library remains isolated from the website.

## Validation remaining before claims

Run receiver-ingress Linux netem in the isolated workflow. Repeat held-out controlled tests with loss, long queues, very slow and gigabit links. Require a median mismatch no greater than 2% and p90 no greater than 5% on stable receiver counts. Separately calibrate path utilization to within 5%, median paired repeat differences to within 5%, and idle timing error within 2 ms or 10%, whichever is larger. Require the direction of an imposed 20% change to be detected on the next run in at least 90% of trials. Verify recovery. Recheck motion with a median effect below 2%.

Use `node scripts/compare-v6-field.mjs > .bench.local/field.json` to generate the seven-day twice-daily pilot. Use anonymous device and connection IDs. Assign holdout groups before collecting. Cover physical Android and iPhone models, cellular and Wi-Fi, desktops, real Safari, Firefox, Chrome and Windows Edge. In each block, measure an independent calibrated reference before and after the listed tests. Execute one test at a time, allow load to settle and repeat in reverse order. Use decimal Mbps and milliseconds. Leave unsupported or noncomparable readings null. Respect site permissions and data budgets.

Run `node scripts/compare-v6-field.mjs .bench.local/field.json` on completed observations. It reports omissions, drift, bias, median and p90 absolute errors and repeat differences on matched observations. A reference shift above 5% removes that throughput block from steady analysis while retaining the issue. It also separates device, connection, profile and holdout status. Size the final study from pilot variance. A superiority claim needs independent held-out data, paired intervals grouped by device, network and day, no material regressions in completion or weaker devices and simultaneous improvement in error and repeatability. This session did not complete those trials.
