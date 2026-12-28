<!--
  The template of async/benchmarks/SPK-01-GATE-RESULT.md (bench/spk01/README.md, "After the run").
  Copy it there, fill every <…> from the run's analysis-*.md and its records, and delete this comment.
  The thresholds and the method below were fixed on 2026-12-09, before the first run: never edit them to fit a result;
  a change is a dated amendment, written before the run it applies to.
-->
# SPK-01 — Fiber-Based Deferred Task Runner — Benchmark Gate Result

**Status:** <✅ Gate passed → `async` ships in v1 at its full Definition of Done | ❌ Gate failed → the verdict returns
to the maintainer (`Roadmap_Beta8.md` `[SPK-01]`)>.
**Date:** <YYYY-MM-DD> · **Run:** `<run id>` · **Umbrella:** `<commit>` (the image's clean export) · **PHP:** <8.5.x> ·
**FrankenPHP:** <1.14.x>
**Subject (the client VM):** <provider, instance type>, <CPU model>, <vCPU> vCPU, <RAM> GB, <kernel>, Docker
<version>. The workspace production image `<image>` (`<image id>`), one replica, `<workers>` workers, PostgreSQL and
Redis beside it, no CPU set and no container limit, `MAX_REQUESTS` = `<value>` (above the run's total), connection
tracker off.
**Generator:** <instance type>, <vCPU> vCPU, k6 <version> native, on the same private network.

## The gate

`Roadmap_Beta8.md` `[SPK-01]` `[ASYNC-01]`: land, with the load-test report's throughput budget enforced, or cut. The
maintainer's verdict of 2026-12-05 is **go, measured** (D11): this record, from VMs, before the beta8 tag (January
2027, re-planned 2026-12-16). The budget is the runner's existing task count: `DeferredTaskRunner::DEFAULT_BUDGET` = 64 tasks per
request across at most `MAX_ROUNDS` = 8 drain rounds (`contracts/BC-POLICY.md` §8.3). No new limit enters the code:
the measured cost per task and a sizing rule go into the async README and the documentation.

## What was measured

The workspace's `/bench/defer` route (`APP_ENV=bench` only): `mode=deferred` queues N `CpuBoundTask`s that run after
the response (each chains a SHA-256 W times, and defers the next one until R rounds); `mode=inline` does the same
N × R × W hashes before answering; `mode=none` answers without work. k6 (`bench/k6/scenarios/spk01-deferral.js`) runs
on the generator; `bench/spk01/spk01.py` samples the replica's cgroup CPU counter once a second on the client VM.

| Group | Load | Steps | Gives |
|---|---|---|---|
| overhead | <RATE> rps, open model | none · 16 tasks · 64 tasks · 8 tasks × 8 rounds, work 0 | the runner's own CPU cost per deferred task at low load (a line over the task count) |
| saturation | <VUS> VUs, closed model | none · 64 tasks, work 0 | the same cost with every worker busy, in CPU and in worker time |
| latency | <RATE> rps, open model | none · deferred · inline, light (4 × 500 hashes) and heavy (16 × 2 500) | how much of the work stays on the response |
| capacity | <VUS> VUs, closed model | the same | the throughput each mode sustains |

<REPEATS> repeats of every group, odd repeats in reverse order; <STEP> steps, <REST> between them, 5 s trimmed at
each end of a step for its CPU figure.

## Thresholds (fixed 2026-12-09, before the first run)

- **T1, the budget holds at its bound:** at the 64-task steps (64 × 1 and 8 × 8), no failed request, and no warning or
  error of the runner in the subject's log for the whole run.
- **T2, the work leaves the response:** for the heavy profile, in every repeat, the deferred median latency exceeds the
  `none` median by at most 10 % of what the inline work adds to it.
- **T3, the runner's own cost:** the 95 % upper bound of the cost per deferred task (work 0) is at most 50 µs: its
  CPU at low load (the overhead steps' line), then its CPU and the time it holds its worker with every worker busy
  (the saturation steps, over the repeats). The whole budget then adds at most 3.2 ms of CPU, and holds a worker at
  most 3.2 ms longer, per request.
- **Validity (not thresholds):** every open-model step holds its offered rate (≥ 99 %, no dropped iteration) at under
  80 % of the subject's CPUs; in every closed-model step the subject's workers set the pace (at least two virtual
  users per worker, the virtual users waiting on the subject at least 90 % of the time), whatever its CPUs do; no gap
  over 5 s in the CPU samples. A run that fails one is measured again, never quoted.
- **Method amendment (2026-12-09, after the laptop's two function checks, before any measurement run):** the
  saturation steps, T3's terms with every worker busy, and the closed-model rule, which first required 90 % of the
  CPUs. On the laptop a deferred task looked several times costlier under load than at low load, and held its worker
  several times longer than it used the CPU: the low-load line alone could have passed T3, and the CPU rule would
  have voided the run that shows it. The bound is unchanged: the amendment only makes the gate stricter.

## Before the run: the runtime fix it depends on

On 2026-12-09, SPK-01's check on the laptop found that the deferred work did not leave the response: FrankenPHP sends
a response when the request's handler returns, and the runtime ran the deferred tasks inside the handler. A request
deferring about half a second of work answered in about half a second, as the inline mode did. runtime `dadc622` calls
`frankenphp_finish_request()` between emit and terminate; the measured image includes it (umbrella `ea898eb` or later).

## Results

### T1 — the budget at its bound: <met | not met>

<the failed counts of the 64-task steps; the runner lines from end.json; the log counts>

### T2 — the work leaves the response: <met | not met>

| Repeat | none med (ms) | deferred med (ms) | inline med (ms) | share left on the response |
|---|---|---|---|---|
| <1> | <…> | <…> | <…> | <…> |

The light profile, reported, not gated (its work is within the latency's jitter): <shares>.

### T3 — the runner's own cost: <met | not met>

<At low load, CPU per request against the task count: base <a> µs, <c> µs per deferred task, 95 % bound [<lo>, <hi>]
over <n> steps. With every worker busy: CPU <c_sat> µs per task, 95 % bound [<lo>, <hi>], and worker time <w> µs,
95 % bound [<lo>, <hi>], over <n> repeats. Each drain round past the first: <…> µs. With work, deferral adds <…> µs
per task over inline (a cross-check of c).>

### Capacity

<per profile and repeat: none, deferred and inline rps; deferred/inline. Deferral moves the work off the response, not
off the worker: the deferred and inline capacities are expected to match.>

## The sizing rule (for the async README and the documentation)

<A worker spends about <a> µs of CPU per request here, plus, for each deferred task, the task's own run time and
<c> µs of runner CPU at low load, <c_sat> µs with every worker busy (95 % bounds <hi>, <hi_sat> µs), and holds its
worker <w> µs longer than the task's own run (95 % bound <hi_w> µs): size the CPUs on the first, the workers on the
second. A deferred task leaves the response's latency, not the worker's CPU:
size the workers for rate × (request + Σ tasks). The budget caps one request at 64 tasks, so at most 64 × (task +
<c> µs) of work follows one response; work longer than a few milliseconds a request belongs in `waffle-commons/queue`.>

## Verdict

<**proceed**: T1, T2 and T3 are met on a valid run; `async` keeps its full Definition of Done (coverage floor 100.00 %,
igor 0 KO), and the sizing rule above goes into the async README and docs. | **returns to the maintainer**: <which
threshold, by how much>.>

## Invalidated series (kept, not used)

<none | each run, why it was invalidated, where it is kept>

## Data

<`project_system/Audits/Beta8/spk01/<run id>/` (gitignored, local): the k6 summary and log, the generator's record,
the client's run without its env/ (run.json, host.json, cpu.csv, logs/, end.json), and analysis-*.{json,md}.>
