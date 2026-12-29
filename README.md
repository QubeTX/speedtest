# SpeedQX

A responsive cassette instrument for network measurement, built with React and TypeScript. Live at [speedqx.com](https://speedqx.com).

The graphite and silver instruments follow the system theme by default. Positive transfer intervals move the tape, while a measured zero stops it. The live screen shows the stage and pass. Advanced opens a separate inspector for recorded samples. Settings has a data limit dial. The example on the Method page uses fixed data and runs locally.

## Browser measurement

The website selects [method v6](docs/METHODOLOGY-v6.md). One download, one upload, one ping and one jitter reading summarize the eligible paths tested on this device. Inspect Advanced for contributing networks, shares, verified repeats, missing readings and response times under load. Declining M-Lab prevents discovery as well as transfers.

Quick targets about a minute and has limits of 90 seconds and 5 GB. Deep repeats in reverse order, checks unstable paths and has limits of ten minutes and 20 GB. Smaller payload budgets, interrupted runs and unavailable networks can leave readings incomplete. The limits exclude protocol overhead. See [local evidence and outstanding checks](evidence/v6/README.md).

The browser factory accepts `VITE_SQX_METHOD=5` at build time to revert to the established method. The v6 browser record and guide are separate from the pinned native and Rust contracts.

## Established v5 method

SpeedQX measures sustained application throughput on the device and paths tested. Methodology v5 uses monotonic byte counters, a fixed two-second warm-up, and the median of qualifying Cloudflare and M-Lab MSAK primary estimates. NDT7 remains a separate single-stream comparison. A repeatable ceiling needs two non-overlapping three-second windows within 10%; it does not describe the ISP's physical line capacity.

Quick is the default, capped at 90 seconds and 5 GB of payload budget. Deep repeats the primary comparison with longer transfers, adds supplementary results, and is capped at five minutes and 20 GB. Both can use a smaller byte ceiling. M-Lab requires explicit consent to publication of measurement results and IP addresses. Without consent, the headline is labeled single-source. HTTP ping is the median idle RTT to the common Cloudflare reference; download-loaded and upload-loaded latency and HTTP failures are separate details. No nominal 95% accuracy claim or UDP loss estimate is inferred.

Stop preserves valid partial results. Background and detected network transitions stop comparable collection. The result shows confirmed payload, conservative budget usage, elapsed time, source evidence and chronological traces. The cassette spins only when transfer bytes arrive; startup uses a probe indicator. Reduced motion is supported.

The [methodology](METHODOLOGY.md) defines the versioned result contract. [Historical v4 documentation](docs/METHODOLOGY-v4.md) preserves older result meanings. [Validation evidence](evidence/v5) distinguishes deterministic replay, paced loopback acquisition, browser rendering and remaining device acceptance.

## Check the scheduler with Blood

Run `npm run test:blood` after changes to data limits, base passes, fallback providers or measurement eligibility. The [model check](scripts/blood-check/README.md) replays the real scheduler with synthetic receivers. It runs separately in CI and uses a pinned test compiler. Ordinary `npm test` runs the replay without installing Blood. The performance benchmark below is a separate command.

## Run the Blood benchmark

When asked to **run the Blood benchmark**, follow [the benchmark guide](scripts/blood-benchmark/README.md) and run `npm run benchmark:blood` from the repository root. Use Node 24 and `npm ci` first if dependencies are missing or stale. The command checks the latest official Blood release, installs verified tools in isolation and compares the pinned baseline and current release with TypeScript in three browser engines.

Review the release notes, changelog and migration guide for relevant changes. Check numerical parity and cold, warm and computation timings for Quick, Deep and resampling. Preserve the new dated [evidence](evidence/v6/blood), report failures and state whether an actual production change is justified. Keep prior runs, the baseline pin and system tools intact. Benchmarking alone does not authorize a product migration or deployment.

## Development

```sh
npm ci
npm test
npm run build
npm run dev
```

Vercel builds the production site from `main`. GitHub Actions validates tests, the production bundle and high-severity dependency advisories. Existing edge functions under `api/` provide provider discovery and the historical TURN credential endpoint; v5 adds no measurement servers.

## Shared v5 engine

- `src/services/measurement-contract-v5.json`: profiles, units and protocol limits.
- `src/services/measurement-v5.ts`: counter interpretation, sustained estimates, repeatable windows and primary aggregation.
- `src/services/acquisition-v5.ts`: bounded HTTP and receiver-accounted M-Lab WebSockets.
- `src/services/engine-v5.ts`: schedule, reference latency, consent, lifecycle and result assembly.
- `src/services/methodology-guide-v5.json`: shared product explanation text.
- `src/components/mechanism/`: shared vector cassette and area-conserving geometry.

The Expo app generates a pinned copy with SHA-256 verification. Rust implements the same contract independently and replays complete traces against this engine. Legacy v4 providers and statistics remain as historical/reference code; the product factory selects v5.

## Validation tools

Run `npm run validate:math` to replay frozen records and compare merge methods. Use `npm run test:field` for the comparison organizer. With the matching Playwright browsers installed, `npm run validate:ui` and `npm run validate:transport` exercise local fixtures. See the [method guide](docs/METHODOLOGY-v6.md) for the release checks.

`npm exec vite-node scripts/validate-v5.ts` compares TypeScript with the Rust `v5-replay` example. `scripts/validate-transport.mjs` drives the production HTTP adapter against an independently paced loopback fixture; it never deploys a server. `scripts/validate-app-lifecycle.mjs` checks the Expo browser's live engine through stop/restart during latency, download and upload. See their evidence and limitations before making accuracy claims.

Built by [QubeTX](https://qubetx.com), a department of ES Development LLC.
