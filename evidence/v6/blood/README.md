# Blood benchmark history

Use [the runner guide](../../../scripts/blood-benchmark/README.md) and `npm run benchmark:blood` to add a dated run. Preserve earlier evidence. The runner fetches the latest official release and also builds the original pinned compiler if it differs.

- [December 29, 07:04 UTC](2026-12-29T07-04-17-335Z-v0.0.26/review.md) is the reference run for this change. All preflight checks passed. Blood remains an experiment.
- [06:58 UTC](2026-12-29T06-58-34-155Z-v0.0.26/summary.md) introduced paired deltas before the final Clouvider body limit. The numerical experiment was unchanged.
- [06:48 UTC](2026-12-29T06-48-12-090Z-v0.0.26/summary.md) was the first end-to-end runner check. A background transport test was active. Treat it as a functional check.
- [Prototype](prototype.json.gz) predates the versioned runner. It used a 16-interval Quick kernel. Do not compare its times with the current workload.
