# SpeedQX Blood benchmark

2026-12-29T06-58-34-155Z · macos arm64 · Apple M6

30 archived browser traces with synthetic latency. All outputs passed numerical parity. Each row has 10 cold trials, 30 warm calls and 10 batched kernel averages. Times in ms. A zero means below timer resolution.

v0.0.26.wasm · 4395 B · 2107 B gzip

| Browser | Work | Runtime | Cold p50 / p95 | Warm p50 / p95 | Kernel p50 / p95 | Memory bytes¹ |
|---|---|---|---:|---:|---:|---:|
| chromium 153.0.8010.12 | quick | main | 1.85250 / 4.47000 | 0.01000 / 0.01500 | 0.00032 / 0.00047 | — |
| chromium 153.0.8010.12 | quick | worker | 2.48500 / 6.54000 | 0.02000 / 0.03500 | 0.00031 / 0.00037 | — |
| chromium 153.0.8010.12 | quick | v0.0.26 | 2.44750 / 4.92500 | 0.01500 / 0.03000 | 0.00018 / 0.00028 | 1114112 |
| chromium 153.0.8010.12 | deep | main | 1.75750 / 2.12000 | 0.05000 / 0.06500 | 0.00225 / 0.00380 | — |
| chromium 153.0.8010.12 | deep | worker | 2.66000 / 4.32000 | 0.08500 / 0.10500 | 0.00212 / 0.00410 | — |
| chromium 153.0.8010.12 | deep | v0.0.26 | 2.48750 / 3.31500 | 0.02000 / 0.03500 | 0.00139 / 0.00246 | 1114112 |
| chromium 153.0.8010.12 | resampling | main | 3.06000 / 3.63000 | 0.47000 / 0.75000 | 0.46583 / 0.48000 | — |
| chromium 153.0.8010.12 | resampling | worker | 3.66750 / 4.97000 | 0.50500 / 0.68000 | 0.46333 / 0.51167 | — |
| chromium 153.0.8010.12 | resampling | v0.0.26 | 2.72250 / 3.21500 | 0.15250 / 0.25500 | 0.12833 / 0.14167 | 1114112 |
| firefox 155.0 | quick | main | 0.97000 / 3.72000 | 0.02000 / 0.04000 | 0.00037 / 0.00045 | — |
| firefox 155.0 | quick | worker | 4.28000 / 8.86000 | 0.06000 / 0.10000 | 0.00038 / 0.00041 | — |
| firefox 155.0 | quick | v0.0.26 | 4.34000 / 10.56000 | 0.06000 / 0.14000 | 0.00019 / 0.00021 | 1114112 |
| firefox 155.0 | deep | main | 1.14000 / 2.02000 | 0.02000 / 0.04000 | 0.00277 / 0.00297 | — |
| firefox 155.0 | deep | worker | 4.55000 / 5.84000 | 0.06000 / 0.10000 | 0.00271 / 0.00291 | — |
| firefox 155.0 | deep | v0.0.26 | 4.46000 / 6.00000 | 0.06000 / 0.08000 | 0.00137 / 0.00152 | 1114112 |
| firefox 155.0 | resampling | main | 2.03000 / 4.24000 | 0.39000 / 0.80000 | 0.37000 / 0.46667 | — |
| firefox 155.0 | resampling | worker | 4.98000 / 7.82000 | 0.44000 / 0.86000 | 0.36667 / 0.45333 | — |
| firefox 155.0 | resampling | v0.0.26 | 4.46000 / 6.24000 | 0.20000 / 0.38000 | 0.13333 / 0.24667 | 1114112 |
| webkit 26.6 | quick | main | 1.05000 / 3.20000 | 0.02000 / 0.02000 | 0.00053 / 0.00085 | — |
| webkit 26.6 | quick | worker | 2.91000 / 5.20000 | 0.06000 / 0.12000 | 0.00052 / 0.00065 | — |
| webkit 26.6 | quick | v0.0.26 | 3.14000 / 4.88000 | 0.06000 / 0.08000 | 0.00022 / 0.00028 | 1114112 |
| webkit 26.6 | deep | main | 1.05000 / 2.00000 | 0.02000 / 0.04000 | 0.00413 / 0.00428 | — |
| webkit 26.6 | deep | worker | 3.04000 / 3.72000 | 0.08000 / 0.12000 | 0.00405 / 0.00439 | — |
| webkit 26.6 | deep | v0.0.26 | 3.11000 / 3.82000 | 0.06000 / 0.10000 | 0.00157 / 0.00187 | 1114112 |
| webkit 26.6 | resampling | main | 2.63000 / 5.40000 | 1.04000 / 1.10000 | 0.78000 / 0.85333 | — |
| webkit 26.6 | resampling | worker | 4.64000 / 18.36000 | 1.10000 / 1.94000 | 0.76667 / 0.86667 | — |
| webkit 26.6 | resampling | v0.0.26 | 3.47000 / 9.00000 | 0.23000 / 0.58000 | 0.14000 / 0.16667 | 1114112 |

¹ WebAssembly linear memory only. JavaScript heap and browser process memory are outside this measure.

Compare worker against worker for the language effect. Compare against main for total adoption cost. The resampling case is experimental. This benchmark cannot establish network accuracy or an end-user improvement.

## Matched trials

Median candidate minus reference in milliseconds. Negative values mean less time for Blood. Each difference uses the same browser context, inputs and repetition. Below-resolution warm measurements may tie.

| Browser | Work | Reference | Cold | Warm | Kernel |
|---|---|---|---:|---:|---:|
| chromium | quick | main | 1.08500 | 0.00750 | -0.00013 |
| chromium | quick | worker | -0.18000 | -0.00500 | -0.00013 |
| chromium | deep | main | 1.39000 | -0.03250 | -0.00085 |
| chromium | deep | worker | -0.21250 | -0.06250 | -0.00073 |
| chromium | resampling | main | 0.15250 | -0.31250 | -0.33667 |
| chromium | resampling | worker | -1.04000 | -0.33750 | -0.33417 |
| firefox | quick | main | 3.37000 | 0.06000 | -0.00018 |
| firefox | quick | worker | -0.28000 | 0.00000 | -0.00019 |
| firefox | deep | main | 3.11000 | 0.05000 | -0.00137 |
| firefox | deep | worker | 0.08000 | 0.00000 | -0.00131 |
| firefox | resampling | main | 2.72000 | -0.20000 | -0.23667 |
| firefox | resampling | worker | -0.72000 | -0.24000 | -0.23333 |
| webkit | quick | main | 1.92000 | 0.04000 | -0.00030 |
| webkit | quick | worker | -0.06000 | 0.00000 | -0.00032 |
| webkit | deep | main | 1.90000 | 0.03000 | -0.00244 |
| webkit | deep | worker | -0.24000 | -0.02000 | -0.00238 |
| webkit | resampling | main | 1.10000 | -0.70000 | -0.64000 |
| webkit | resampling | worker | -1.36000 | -0.87000 | -0.63000 |
