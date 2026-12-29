# SpeedQX Blood benchmark

2026-12-29T06-48-12-090Z · macos arm64 · Apple M6

30 archived browser traces with synthetic latency. All outputs passed numerical parity. Each row has 10 cold trials, 30 warm calls and 10 batched kernel averages. Times in ms. A zero means below timer resolution.

v0.0.26.wasm · 4395 B · 2107 B gzip

| Browser | Work | Runtime | Cold p50 / p95 | Warm p50 / p95 | Kernel p50 / p95 | Memory bytes¹ |
|---|---|---|---:|---:|---:|---:|
| chromium 153.0.8010.12 | quick | main | 1.77000 / 2.67000 | 0.01000 / 0.01000 | 0.00032 / 0.00036 | — |
| chromium 153.0.8010.12 | quick | worker | 2.50750 / 6.13500 | 0.02000 / 0.03500 | 0.00030 / 0.00035 | — |
| chromium 153.0.8010.12 | quick | v0.0.26 | 2.45750 / 4.51000 | 0.01500 / 0.03000 | 0.00019 / 0.00030 | 1114112 |
| chromium 153.0.8010.12 | deep | main | 1.74500 / 2.09500 | 0.05000 / 0.06500 | 0.00223 / 0.00249 | — |
| chromium 153.0.8010.12 | deep | worker | 2.51000 / 3.94500 | 0.07000 / 0.11000 | 0.00214 / 0.00250 | — |
| chromium 153.0.8010.12 | deep | v0.0.26 | 2.68250 / 3.23500 | 0.02000 / 0.03500 | 0.00136 / 0.00147 | 1114112 |
| chromium 153.0.8010.12 | resampling | main | 3.15000 / 3.35500 | 0.46500 / 0.76000 | 0.47083 / 0.48000 | — |
| chromium 153.0.8010.12 | resampling | worker | 3.95000 / 5.15000 | 0.52000 / 0.75000 | 0.46167 / 0.53333 | — |
| chromium 153.0.8010.12 | resampling | v0.0.26 | 2.84250 / 3.35000 | 0.15500 / 0.25000 | 0.12833 / 0.14000 | 1114112 |
| firefox 155.0 | quick | main | 1.32000 / 10.02000 | 0.02000 / 0.04000 | 0.00039 / 0.00066 | — |
| firefox 155.0 | quick | worker | 5.03000 / 22.26000 | 0.08000 / 0.16000 | 0.00039 / 0.00074 | — |
| firefox 155.0 | quick | v0.0.26 | 5.37000 / 11.46000 | 0.06000 / 0.18000 | 0.00020 / 0.00040 | 1114112 |
| firefox 155.0 | deep | main | 1.60000 / 2.34000 | 0.02000 / 0.06000 | 0.00269 / 0.00299 | — |
| firefox 155.0 | deep | worker | 4.48000 / 6.88000 | 0.08000 / 0.20000 | 0.00265 / 0.00292 | — |
| firefox 155.0 | deep | v0.0.26 | 5.31000 / 7.22000 | 0.08000 / 0.14000 | 0.00138 / 0.00140 | 1114112 |
| firefox 155.0 | resampling | main | 2.25000 / 3.84000 | 0.55000 / 1.36000 | 0.37000 / 1.22000 | — |
| firefox 155.0 | resampling | worker | 6.36000 / 20.54000 | 0.65000 / 1.64000 | 0.39667 / 1.04000 | — |
| firefox 155.0 | resampling | v0.0.26 | 6.60000 / 11.14000 | 0.24000 / 1.08000 | 0.13667 / 0.34667 | 1114112 |
| webkit 26.6 | quick | main | 1.02000 / 2.26000 | 0.02000 / 0.02000 | 0.00055 / 0.00087 | — |
| webkit 26.6 | quick | worker | 3.69000 / 5.18000 | 0.08000 / 0.10000 | 0.00053 / 0.00068 | — |
| webkit 26.6 | quick | v0.0.26 | 3.51000 / 5.04000 | 0.06000 / 0.08000 | 0.00022 / 0.00025 | 1114112 |
| webkit 26.6 | deep | main | 1.08000 / 2.44000 | 0.03000 / 0.04000 | 0.00418 / 0.00444 | — |
| webkit 26.6 | deep | worker | 3.33000 / 3.72000 | 0.08000 / 0.12000 | 0.00414 / 0.00447 | — |
| webkit 26.6 | deep | v0.0.26 | 3.07000 / 4.24000 | 0.06000 / 0.10000 | 0.00161 / 0.00171 | 1114112 |
| webkit 26.6 | resampling | main | 2.67000 / 2.98000 | 1.04000 / 1.14000 | 0.79667 / 0.86667 | — |
| webkit 26.6 | resampling | worker | 4.44000 / 5.30000 | 1.13000 / 1.38000 | 0.82000 / 0.90667 | — |
| webkit 26.6 | resampling | v0.0.26 | 3.32000 / 5.44000 | 0.22000 / 0.48000 | 0.14000 / 0.16667 | 1114112 |

¹ WebAssembly linear memory only. JavaScript heap and browser process memory are outside this measure.

Compare worker against worker for the language effect. Compare against main for total adoption cost. The resampling case is experimental. This benchmark cannot establish network accuracy or an end-user improvement.
