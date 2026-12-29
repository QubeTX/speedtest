# SpeedQX scheduler model check

Run `npm ci` and `npm run test:blood` from the repository root with Node 24, Git, curl, tar and Clang on Apple Silicon macOS or Linux x64/arm64. The separate `blood-scheduler` CI job runs on pull requests and pushes to main. No speed test traffic, public measurement submission or site deployment is involved.

## What it checks

A download can use three quarters of the remaining budget when an upload still needs a chance. An upload can use half when a download still needs one. As soon as the other direction has a qualifying reading or no further eligible base pass, the current pass can use the whole remainder. Unused capacity after an early network failure is allowed.

1. [Vitest](../../src/services/__tests__/budget-v6.test.ts) runs the real [v6 scheduler](../../src/services/v6/engine.ts), allowance accounting and score eligibility. Discovery, probes, network transfers and delays are simulated. The replay records grants before spending and remaining bytes at the next decision. Repeated prefixes must agree.
2. Each budget starts with 16 combinations of Quick or Deep, both provider orders, simulated M-Lab consent on or off and Clouvider discovery success or failure. Each pass can qualify with 4,096 bytes, exhaust its grant before warm-up, or receive HTTP 429 without transferring data. Quick branches at every base decision, including fallback. Deep allows up to two fast or rate-limited outcomes in any positions, with the other passes qualifying. Confirmations and diagnostics spend no data here.
3. [Blood](budget.blood) uses [verify.spec and try_explore](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/verify) to traverse those decisions. It tracks remaining bytes and which directions have qualified. It follows a low-cost successful continuation to see whether another opposite base pass is reachable. Independent integer calculations check grants, rounding and accounting. This also means the model cannot discover a missing route if the scheduler never schedules it. Keep the provider coverage and HTTP regression tests.
4. The runner requires a complete proof with all recorded states and transitions. It then cuts the last upload allowance in half in a copy in memory. The checker must reject that exact violation. Failure paths use 0 for a qualifying pass, 1 for fast exhaustion and 2 for rate limiting.

The proof applies to these finite trees only. The check does not measure real throughput, verify browser transport, explore every possible ordering of cancellations, or prove correctness for all byte limits. A passing check gives no accuracy ranking against another product.

## Evidence from December 29, 2026

On the Apple M6, each of 250,000,000 and 250,000,003 bytes produced 6,190 states, 6,174 transitions and a maximum depth of 18 on the corrected scheduler. Changes to provider plans may change these counts. The runner compares counts to the generated trees.

| Local experiment | Result |
| --- | --- |
| Pre-fix engine from `e32e92c` with the new replay | Rejected after a single fast Cloudflare download. The only upload was granted 31,250,000 of 62,500,000 available bytes. |
| Corrected engine from `3b7aa5b` | Both budgets passed. The negative control failed as expected. |
| Omit the possible Quick fallback from the remaining jobs | Ordinary tests passed. After a rate limit and a fast download, Blood flagged 62,500,000 bytes granted to MSAK upload instead of 31,250,000. |
| Round the reservation down instead of up | Ordinary tests passed. After four fast passes, Blood flagged 2,929,688 bytes granted to Clouvider download instead of 2,929,687. |

The last two rows were deliberate faults in isolated copies. To repeat, use a disposable copy with dependencies installed. Replace just the engine with `git show e32e92c:src/services/v6/engine.ts` for the historical check. For the other trials start from the corrected engine each time and remove `.concat(fallback)` from the call to `transfer` or replace the reservation's `Math.ceil` with `Math.floor`. Compare `npm test` and `npm run test:blood`. Keep these edits out of the working branch.

## Toolchain

The first run caches the [Blood 0.0.26 release](https://github.com/anomalyco/blood/releases/tag/v0.0.26) archive (about 140 MB) and locked verify package under ignored `.bench.local`. The runner checks the archive SHA-256, checks that fetching the dependency preserves the lock, builds offline in a temporary directory, and removes it on exit. A compiler problem or incomplete exploration fails the command. No global install or production runtime is required.

For an upgrade review the new release, update the compiler pin and platform hashes in [check.mjs](check.mjs), the manifest and dependency lock together, then rerun the passing and deliberately broken cases. The [performance benchmark](../blood-benchmark/README.md) independently tests the latest compiler.
