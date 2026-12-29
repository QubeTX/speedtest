# Blood 0.0.26 evaluation

**Keep TypeScript for SpeedQX scoring.** The latest public compiler and the pinned baseline were the same release. This run measures the effect of changing language and execution location. It cannot isolate a between-version improvement until another compiler is available.

The [release](https://github.com/anomalyco/blood/releases/tag/v0.0.26), [changelog](https://github.com/anomalyco/blood/blob/dev/releases/v0.0.26.md) and bundled migration notes describe more f64 support, compiler and store changes, pattern-matching changes and stricter foreign interfaces. This package built with the exported compute function unchanged. The release is pre-alpha. The worker loads one 4,395-byte module with 1,114,112 bytes of linear memory. No new browser networking capability was needed. Switchblade was useful as an example of [alternating comparisons](https://github.com/anomalyco/switchblade/blob/dev/scripts/bench-check.sh). Its native application speed is not a browser benchmark.

## Findings on the Apple M6

- All 36 preflight tests and 1,080 individual timed results passed. The [full report](summary.md) includes medians, p95 and matched differences. The three archived runs use the same Blood version. Use this final one as the starting point for future comparisons.
- Across Quick and Deep, matched worker kernel medians saved roughly 0.13–2.59 microseconds against TypeScript workers. Against main-thread TypeScript the cold Blood path added roughly 1.32–3.38 milliseconds including worker startup. Warm end-to-end differences went in both directions.
- For 512 resamples, the Blood worker saved 0.24–0.89 ms per warm call against the TypeScript worker. This is an experimental calculation. It did not improve the chosen estimator enough to justify adding it to the site.
- Timings exclude acquisition and UI work. A single Mac cannot qualify battery impact, memory pressure, physical Android or iOS behavior. Recheck once real workloads justify the additional runtime.

The [metadata](metadata.json) identifies compiler and source hashes, [upstream manifest](release-notes.md) lists release sources, and [raw results](raw.json.gz) retain each trial.
