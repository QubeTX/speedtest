# SpeedQX

## Check the scheduler with Blood

Run `npm run test:blood` after changes to data limits, base passes, fallback providers or measurement eligibility. The [model check](scripts/blood-check/README.md) replays the real scheduler with synthetic receivers. It runs separately in CI and uses a pinned test compiler. Ordinary `npm test` runs the replay without installing Blood. The performance benchmark below is a separate command.

## Run the Blood benchmark

When asked to **run the Blood benchmark**, follow [the benchmark guide](scripts/blood-benchmark/README.md) and run `npm run benchmark:blood` from the repository root. Use Node 24 and `npm ci` first if dependencies are missing or stale. The command checks the latest official Blood release, installs verified tools in isolation and compares the pinned baseline and current release with TypeScript in three browser engines.

Review the release notes, changelog and migration guide for relevant changes. Check numerical parity and cold, warm and computation timings for Quick, Deep and resampling. Preserve the new dated [evidence](evidence/v6/blood), report failures and state whether an actual production change is justified. Keep prior runs, the baseline pin and system tools intact. Benchmarking alone does not authorize a product migration or deployment.

## Measurement changes

Read [the candidate method](docs/METHODOLOGY-v6.md) and keep v5 reports reproducible. Run `npm test`, `npm run build` and `npm audit --audit-level=high` before handing off changes. Keep routine tests on loopback or recorded inputs. Live M-Lab measurements require explicit consent to publication of the IP address and results.
