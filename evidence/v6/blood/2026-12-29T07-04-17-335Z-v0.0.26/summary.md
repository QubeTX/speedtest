# SpeedQX Blood benchmark

2026-12-29T07-04-17-335Z · macos arm64 · Apple M6

30 archived browser traces with synthetic latency. All outputs passed numerical parity. Each row has 10 cold trials, 30 warm calls and 10 batched kernel averages. Times in ms. A zero means below timer resolution.

v0.0.26.wasm · 4395 B · 2107 B gzip

| Browser | Work | Runtime | Cold p50 / p95 | Warm p50 / p95 | Kernel p50 / p95 | Memory bytes¹ |
|---|---|---|---:|---:|---:|---:|
| chromium 153.0.8010.12 | quick | main | 1.73250 / 4.59500 | 0.01000 / 0.01500 | 0.00032 / 0.00047 | — |
| chromium 153.0.8010.12 | quick | worker | 2.48500 / 6.42000 | 0.02000 / 0.03500 | 0.00031 / 0.00034 | — |
| chromium 153.0.8010.12 | quick | v0.0.26 | 2.38750 / 5.34000 | 0.01500 / 0.03000 | 0.00018 / 0.00028 | 1114112 |
| chromium 153.0.8010.12 | deep | main | 1.72000 / 2.16500 | 0.05000 / 0.06000 | 0.00220 / 0.00245 | — |
| chromium 153.0.8010.12 | deep | worker | 2.45250 / 4.18500 | 0.07500 / 0.10000 | 0.00226 / 0.00239 | — |
| chromium 153.0.8010.12 | deep | v0.0.26 | 2.53250 / 3.05500 | 0.02000 / 0.03500 | 0.00134 / 0.00145 | 1114112 |
| chromium 153.0.8010.12 | resampling | main | 3.05250 / 5.85500 | 0.47000 / 0.71500 | 0.46583 / 0.48000 | — |
| chromium 153.0.8010.12 | resampling | worker | 3.73750 / 4.94500 | 0.51250 / 0.69500 | 0.45417 / 0.56167 | — |
| chromium 153.0.8010.12 | resampling | v0.0.26 | 2.77000 / 3.27500 | 0.15000 / 0.27500 | 0.12667 / 0.13000 | 1114112 |
| firefox 155.0 | quick | main | 0.94000 / 2.50000 | 0.02000 / 0.04000 | 0.00040 / 0.00045 | — |
| firefox 155.0 | quick | worker | 4.26000 / 10.36000 | 0.06000 / 0.10000 | 0.00037 / 0.00039 | — |
| firefox 155.0 | quick | v0.0.26 | 4.42000 / 7.52000 | 0.06000 / 0.08000 | 0.00020 / 0.00021 | 1114112 |
| firefox 155.0 | deep | main | 0.83000 / 2.42000 | 0.02000 / 0.04000 | 0.00269 / 0.00297 | — |
| firefox 155.0 | deep | worker | 4.92000 / 6.04000 | 0.06000 / 0.10000 | 0.00264 / 0.00301 | — |
| firefox 155.0 | deep | v0.0.26 | 4.05000 / 6.08000 | 0.06000 / 0.10000 | 0.00137 / 0.00145 | 1114112 |
| firefox 155.0 | resampling | main | 1.44000 / 4.32000 | 0.38000 / 0.76000 | 0.38333 / 0.50667 | — |
| firefox 155.0 | resampling | worker | 5.53000 / 6.58000 | 0.44000 / 0.78000 | 0.38000 / 0.46000 | — |
| firefox 155.0 | resampling | v0.0.26 | 4.34000 / 6.52000 | 0.20000 / 0.34000 | 0.13333 / 0.14000 | 1114112 |
| webkit 26.6 | quick | main | 0.96000 / 2.28000 | 0.02000 / 0.04000 | 0.00052 / 0.00085 | — |
| webkit 26.6 | quick | worker | 3.05000 / 5.00000 | 0.08000 / 0.10000 | 0.00053 / 0.00064 | — |
| webkit 26.6 | quick | v0.0.26 | 3.37000 / 4.84000 | 0.06000 / 0.10000 | 0.00021 / 0.00025 | 1114112 |
| webkit 26.6 | deep | main | 1.28000 / 2.34000 | 0.02000 / 0.04000 | 0.00409 / 0.00431 | — |
| webkit 26.6 | deep | worker | 2.88000 / 3.64000 | 0.08000 / 0.12000 | 0.00416 / 0.00457 | — |
| webkit 26.6 | deep | v0.0.26 | 2.97000 / 4.10000 | 0.06000 / 0.10000 | 0.00156 / 0.00165 | 1114112 |
| webkit 26.6 | resampling | main | 2.66000 / 3.20000 | 1.04000 / 1.08000 | 0.77000 / 0.82000 | — |
| webkit 26.6 | resampling | worker | 4.36000 / 5.38000 | 1.12000 / 1.36000 | 0.76667 / 0.87333 | — |
| webkit 26.6 | resampling | v0.0.26 | 3.32000 / 4.42000 | 0.24000 / 0.46000 | 0.14000 / 0.14000 | 1114112 |

¹ WebAssembly linear memory only. JavaScript heap and browser process memory are outside this measure.

Compare worker against worker for the language effect. Compare against main for total adoption cost. The resampling case is experimental. This benchmark cannot establish network accuracy or an end-user improvement.

## Matched trials

Median candidate minus reference in milliseconds. Negative values mean less time for Blood. Each difference uses the same browser context, inputs and repetition. Below-resolution warm measurements may tie.

| Browser | Work | Reference | Cold | Warm | Kernel |
|---|---|---|---:|---:|---:|
| chromium | quick | main | 1.32250 | 0.00500 | -0.00014 |
| chromium | quick | worker | -0.15250 | -0.00500 | -0.00013 |
| chromium | deep | main | 1.31750 | -0.02500 | -0.00086 |
| chromium | deep | worker | -0.14500 | -0.05000 | -0.00083 |
| chromium | resampling | main | 0.18250 | -0.31500 | -0.33917 |
| chromium | resampling | worker | -1.02250 | -0.34250 | -0.32667 |
| firefox | quick | main | 3.38000 | 0.04000 | -0.00020 |
| firefox | quick | worker | -0.31000 | 0.00000 | -0.00018 |
| firefox | deep | main | 3.19000 | 0.05000 | -0.00131 |
| firefox | deep | worker | -0.56000 | 0.00000 | -0.00132 |
| firefox | resampling | main | 2.95000 | -0.20000 | -0.25000 |
| firefox | resampling | worker | -1.21000 | -0.24000 | -0.24667 |
| webkit | quick | main | 2.41000 | 0.04000 | -0.00030 |
| webkit | quick | worker | 0.08000 | -0.02000 | -0.00031 |
| webkit | deep | main | 1.93000 | 0.04000 | -0.00256 |
| webkit | deep | worker | -0.05000 | -0.02000 | -0.00259 |
| webkit | resampling | main | 0.93000 | -0.72000 | -0.63667 |
| webkit | resampling | worker | -1.10000 | -0.89000 | -0.63333 |
