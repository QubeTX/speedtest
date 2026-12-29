# SpeedQX browser method 6.2

The recorded [6.1 guide](../src/services/v6/archive/guide-6.1.json), [6.0 guide](../src/services/v6/archive/guide-6.0.json) and [v5 method](../METHODOLOGY.md) remain available. The question this test answers is how quickly this device can move application payload across the measured paths. A busy network, browser limitations, a slow route or an underpowered device can reduce the result. There is no direct measurement of access-line capacity.

## What a result means

| Main reading | Calculation | Minimum evidence |
| --- | --- | --- |
| Download and upload | For each network, sum eligible base payload bytes and elapsed milliseconds across passes. Divide bytes by milliseconds and multiply by 0.008 for decimal Mbps. Apply the Quick correction below when eligible, then average across distinct networks separately for each direction. | Four usable seconds and two intervals per transfer after warm-up, with evidence from every stream. |
| Ping | Average the median idle HTTP round-trip time of each qualifying reference. | Five successful idle requests per reference. |
| Jitter | For each reference calculate its interpolated idle p95 minus median, then average the differences. | Twenty successful idle requests per reference. |

No source has a fixed preference. A 600 Mbps path and a 930 Mbps path produce 765 Mbps. Repeating the faster path cannot give it an extra vote. A fully observed stall still consumes time. An absent or invalid rate is null. Keep a measured zero. Do not replace a missing result with a legacy zero.

Quick compares the eligible pass rates for each direction after each transfer. If the lowest rate is less than 80% of the highest, recheck **every contributing network in that direction**, slower first. This includes a measured stall. Keep each network’s single vote. Complete the first round of disputed rechecks before attempting third passes on disputed routes, then use any remaining budget for ordinary fastest-speed checks. A successful repeat on one path cannot settle another path.

When that threshold is crossed, mark the direction provisional until every network’s rate has support from a second complete pass on the same route within 20% or the median correction below. Incomplete samples, different machines, timeouts and rate limits cannot verify a vote. Report any unresolved network in Advanced and label the composite in exports. If both paths verify at different speeds, keep both and show the spread. This qualification is separate from the stricter 10% fastest-repeatable rule.

Quick normally uses the base pass. If it obtains one complete base pass followed by two complete checks on the same route, compare each pair using the larger rate as the denominator. When both checks differ from the first pass by **more than 20%** and differ from each other by **at most 20%**, use the median of those three rates as that network’s single vote. This applies equally to a slow start or a fast start. A single check, a different route, an interrupted pass or three widely separated rates cannot trigger the correction. Deep keeps its pooled base rates. The 20% threshold uses the same definition as the existing network disagreement warning. It is a reporting rule, not a confidence interval.

Results flag spreads over 20% within a route or between network contributions. Advanced and exports identify any median and its inputs. Base totals (intervals, time and bytes) remain base-only for comparison with 6.0. Method 6.0 always used pooled base rates.

Advanced shows source shares, route, direction, pass, exclusions, trace samples and the fastest repeatable speed. Two separate positive passes on the same route must differ by at most 10% of the larger. Keep the lower speed. If a third pass was necessary, keep the median only if a pair agrees. A high single spike cannot qualify. Each direction can have its own winner. The 10% confirmation rule remains independent of the Quick correction. A confirmed rate can be lower than the composite when only a slower path repeated.

Geographic differences must stay out of jitter. Stable 10 and 50 ms paths give 30 ms ping and zero jitter. Loaded response time and change from idle use only matched reference medians, separately by direction. The load probes begin after ramp-up. HTTP failures are reported separately. HTTP RTT includes browser scheduling and server work. TCP minimum RTT and UDP loss are different measurements. No UDP packet-loss estimate is derived here.

## Collection and timing

Use a monotonic clock, approximately 500 ms between cumulative payload observations and a two-second warm-up. Use actual elapsed time. Exclude boundary intervals that straddle warm-up or touch invalid observations. Reject counter resets, corrupt times, incomplete stream evidence, stale socket reports and failed transfers. Retain qualified partial readings after cancellation, time or data limits. Hiding the page, going offline or a detectable change in network type ends a run. Some network changes are invisible to browser APIs.

Two concurrent HTTP requests are the default. A warmed reference delay of at least 120 ms and sufficient remaining budget enable four staggered upload requests. Start those at 32 KiB, spaced by a quarter of observed delay up to 100 ms per lane. Other uploads start at 8 KiB. Bound the next request between 1 KiB and 8 MB, at most doubling the preceding body. Clouvider has a tighter 4 MiB POST limit. The Atlanta endpoint accepted 4 MiB and failed at 8 MB in a local Chrome check. For sizing only, subtract the smaller of the observed baseline, fastest request and 600 ms from the preceding elapsed time. Target a payload transfer lasting 1.35 times that floor for four lanes or three times for two lanes, clamped to 250–1,000 ms. Confirmed rates always include the actual elapsed time.

Count HTTP downloads as the browser reads the body. Validate lengths, status and available range headers, reject redirects and exposed content encodings other than identity. For range responses with hidden Content-Range require 206 and the exact declared and received length. A successful bounded response to a supported POST counts as completion. A success status alone cannot establish exact server receipt time. [HTTP/2 permits a response before all request data arrives](https://www.rfc-editor.org/rfc/rfc9113.html#section-8.1). HTTP/2 and HTTP/3 can multiplex concurrent requests on one connection. Treat lane count as application concurrency.

On [M-Lab MSAK](https://www.measurementlab.net/tests/msak/) and [NDT7](https://www.measurementlab.net/tests/ndt/) uploads use application byte reports per socket, never the browser send queue. Check counts against the offered bytes and validate the ordering of reported times. [MSAK elapsed time](https://github.com/m-lab/msak/blob/main/pkg/throughput1/model/measurement.go) belongs to the measurement, while NDT7 supplies it in AppInfo. A 1.8 second freshness limit protects against silent streams. Socket downloads count received binary data. Discard signed discovery URLs from the record. Require explicit publication consent before any M-Lab contact and honor rate limits. A live M-Lab trial requires consent to public measurement results and IP addresses.

## Schedule

| Profile | Base schedule | Additional checks | Safety limits |
| --- | --- | --- | --- |
| Quick | About 40–60 seconds on ordinary paths. Up to 20 warmed idle samples per reference, 10 seconds per network and direction. Cloudflare plus MSAK with consent, otherwise Clouvider when available. | Try the already probed alternate on a missing direction. Retry one transient HTTP failure per still-missing direction. Recheck both networks on a disagreement, otherwise the fastest usable route per direction. Checks take eight seconds each. Allow a third pass per network and direction after a disagreement or transient failure. | 90 seconds, 5 GB |
| Deep | Usually a few minutes. Up to 40 idle samples per reference. Two 12-second transfers per eligible network and direction, reversing network order for round two. | A third pass on unstable or incomplete pairs. NDT7 is a separate single-stream diagnostic with consent. | 600 seconds, 20 GB |

The HTTP references are Cloudflare and LibreSpeed on Clouvider. Deep can add CacheFly, Vultr and a validated Netflix endpoint for downloads. These paths can disagree or fail browser access checks. Netflix and Cloudflare measurements can overlap public comparison sites. Any contacted service can see the client's public IP. Supplemental service availability and permission to sustain traffic need review before release.

Idle probes can replace up to three missed replies inside the original time window. Three initial failures stop probing that reference. A run that finishes with no qualifying readings is reported as failed.

During base passes, reserve 25% of the remaining budget for upload or 50% for download only while that direction lacks a qualifying reading and has another eligible base pass, including a possible Quick fallback. Upload bytes count against the cap at dispatch and toward the measured counter after confirmation. The last allocation can finish within its transfer deadline. Budgets cover synthetic payload. In-flight frames, request overhead, probes and third-party diagnostics can add network usage. A limit too small to support the warm-up and measurement can produce a partial result.

## Implementation and integration

The [contract](../src/services/v6/contract.json) supplies limits. [Acquisition](../src/services/v6/collect.ts), [probes](../src/services/v6/probes.ts), [orchestration](../src/services/v6/engine.ts) and [scoring](../src/services/v6/score.ts) are independently testable. The [guide](../src/services/v6/guide.json) and [export](../src/services/v6/report.ts) describe the same method.

Read result.v6 first. Its download and upload each have sustainedMbps, ceilingMbps, fastest and contributors. latency holds ping, jitter, references and matched changes under download and upload. Jobs carry optional traceIndex, startedMs, endedMs and exclusion reason. Live step.pass is per provider and direction. step.index is global and one-based. step.count can grow. Update the live estimate every sample from the last two seconds of contiguous counters, weighting by elapsed time and prorating the oldest interval. Require at least half a sample period. Show warm-up, use Mbps for live Auto, and keep the original intervals for Advanced. Display source, direction, elapsedMs, confirmedBytes and budgetBytes. Reset a live series at each job boundary. A missing interval is not evidence of a stall.

Rebuild with `VITE_SQX_METHOD=5 npm run build` for rollback. Preserve archived v5 guides and reports. The app and CLI require separate contract qualification. The local combined candidate uses the redesigned views with the v6 engine. Physical-device trials, packet impairment and release review remain separate. See [evidence and rerun instructions](../evidence/v6/README.md).
