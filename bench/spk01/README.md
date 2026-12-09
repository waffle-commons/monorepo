# SPK-01 — what a request's deferred tasks cost (`[SPK-01]` `[ASYNC-01]`, D11)

The maintainer's verdict on the Fiber deferral runner (2026-12-05) is **go, measured**: a GATE-RESULT record from VMs
before runtime-final (Tuesday 22 December 2026), on the workspace production image, with host 2 driven from generator
G (`Roadmap_Beta8.md` `[SPK-01]`). With no figure by then, the verdict returns to the maintainer. This folder is that
measurement: the subject's stack, the harness, and the template of the record.

> **The image must include runtime `dadc622` (umbrella `ea898eb` or later).** Before it, the deferred tasks ran before
> FrankenPHP sent the response: the client waited for them, and a gate run would only have measured that (found on
> 2026-12-09 by this harness's first check).

## Files

| File | What it is |
|---|---|
| `spk01.py` | The harness: `serve-start` / `serve-stop` on host 2, `drive` on G, `local` on one machine, `analyze` anywhere. Standard library only; it shares the soak harness's helpers. |
| `docker-compose.spk01.yml` | The subject: the workspace production image (one replica, `APP_ENV=bench`), PostgreSQL and Redis, on fixed CPU sets, published on host 2's private address. |
| `../k6/scenarios/spk01-deferral.js` | The load: the steps below, each its own k6 scenario, the plan written into the summary. |
| `GATE-RESULT.template.md` | The record to fill: copied to `async/benchmarks/SPK-01-GATE-RESULT.md` after the run. |
| `../tests/test_spk01.py` | The harness's tests (stdlib, no Docker): `python3 -m unittest discover -s bench/tests`. |

## What a run does

The route is `GET /bench/defer?mode=deferred|inline|none&tasks=N&rounds=R&work=W`
(`workspace/app/Controller/BenchDeferralController.php`). `deferred` queues N tasks that run after the response, each
chaining W SHA-256 hashes and deferring the next one until R rounds; `inline` does the same N × R × W hashes before
answering; `none` answers without work.

| Group | Load | Steps |
|---|---|---|
| overhead | `--rate` rps, open model | none · 16 tasks · 64 tasks · 8 tasks × 8 rounds, work 0 |
| saturation | `--vus` virtual users, closed model | none · 64 tasks, work 0 |
| latency | `--rate` rps, open model | none · deferred · inline, for light (4 × 500 hashes) and heavy (16 × 2 500) |
| capacity | `--vus` virtual users, closed model | the same |

Each group runs `--repeats` times; odd repeats reverse the order of the modes. At the defaults (`--rate 100`, `--vus
32`, 60 s steps, 10 s rests, 3 repeats, 30 s warm-up) a run lasts about 64 minutes.

While k6 runs on G, host 2 samples the replica's cgroup CPU counter once a second, on the host. `analyze` turns each
step into CPU per request (5 s trimmed at each end), fits CPU per request against the task count (the runner's own
cost per task at low load, with its 95 % bound), reads the same cost from the saturation steps in CPU and in worker
time (with every worker busy, a request holds a worker `workers / rps` seconds), compares the median latencies of the
three modes, and checks the thresholds.

## Thresholds (fixed 2026-12-09, before the first run)

`THRESHOLDS` and `VALIDITY` in `spk01.py`, written out in the template:

- **T1:** at the 64-task steps, no failed request; in the subject's log, no warning or error of the runner.
- **T2:** heavy profile, every repeat: the deferred median exceeds `none`'s by at most 10 % of what inline adds.
- **T3:** the cost per deferred task, 95 % upper bound, at most 50 µs: its CPU at low load (the overhead steps'
  line), then its CPU and the time it holds its worker with every worker busy (64 tasks against none, over the
  repeats).
- **Validity:** open-model steps hold the rate (≥ 99 %, no dropped iteration) below 80 % of the subject's CPUs;
  in the closed-model steps the subject's workers set the pace (at least two virtual users per worker, the virtual
  users waiting on the subject at least 90 % of the time), whatever its CPUs do; no gap over 5 s in the samples. A run
  that fails one is measured again.
- **Method amendment (2026-12-09, after the laptop's two function checks, before any measurement):** the saturation
  steps, T3's terms with every worker busy, and the closed-model rule above, which first required 90 % of the CPUs.
  On the laptop a deferred task looked several times costlier under load than at low load, and held its worker
  several times longer than it used the CPU: the low-load line alone could have passed T3, and the CPU rule would
  have voided the run that shows it. The bound is unchanged: the gate is only stricter.

The light profile's latency share is reported, not gated: its work (about a millisecond) is within the jitter.

## On the VMs (host 2 + G)

The machines, their setup, the code and the image: `bench/VM-SETUP.md`, *Run a*. Then, on G:

```sh
# One command drives the run, in tmux. <h2> is host 2's private address.
tmux new -s spk01
~/waffle-commons/bench/spk01/spk01.py drive --run-dir ~/spk01-runs/spk01-$(date -u +%Y%m%d-%H%M) \
  --ssh bench@<h2> --bind <h2> --remote-umbrella /home/bench/waffle-commons \
  --remote-run-dir /home/bench/spk01-runs/<the same run id> --image waffle-workspace:prod \
  --app-cpus 0-3 --data-cpus 4-5 --workers 8
~/waffle-commons/bench/spk01/spk01.py analyze --run-dir ~/spk01-runs/<run id>
```

`drive` starts the subject on host 2 (`serve-start`), records G, runs k6, always stops the subject (`serve-stop`: the
logs, the runner's lines, `down`), and copies host 2's run back into `subject/`, without its `env/`. A run directory
is never reused, on either machine.

Before trusting a run, read its `analysis-*.md`: the issues column must be empty. If the open-model steps run the
subject above 80 % (a slower host), lower `--rate` and measure again; if the capacity steps stay under 90 %, the
generator is the limit: raise `--vus`.

## After the run

1. Copy `GATE-RESULT.template.md` to `async/benchmarks/SPK-01-GATE-RESULT.md` and fill it from `analysis-*.md`,
   `subject/host.json` and `generator.json`. Keep every series, invalidated ones included, with the reason.
2. The sizing rule goes into the async README and `documentation/` (`reference/async.md`, the how-to).
3. The verdict is recorded in `Roadmap_Beta8.md` `[SPK-01]`, dated, with the record's path.
4. Archive the run (without `subject/env/`, which holds the stack's secrets when `local` wrote it) in
   `project_system/Audits/Beta8/spk01/<run id>/`, then delete the VMs (`bench/VM-SETUP.md` §7).

## A function check on one machine

```sh
bench/spk01/spk01.py local --run-dir <a new folder outside the checkout> --image waffle-workspace:prod \
  --app-cpus 6-9 --data-cpus 10 --rate 20 --vus 16 --step 10s --rest 4s --warmup 10s --repeats 1
```

The generator shares the subject's machine, so nothing it prints is a figure: `analyze` marks it a function check and
gives no verdict. On Docker Desktop the sampler reads the counters through `docker exec` (the cgroups live in its VM).
