---
name: ecoshield
description: "EcoShield Gateway (own repo, the v1 dogfood): alpha GATE-02, FinOps benchmark GATE-03, RC1 soak"
when_to_use: >-
  EcoShield, the gateway, contributions/ecoshield-gateway, GATE-02 / GATE-03, RC-04/05, the FinOps
  benchmark, the gateway soak, Strangler Fig, moving the gateway onto a new framework release,
  French gateway docs, any claim about the gateway's performance.
---

## What I do
I carry the dogfooding project that decides v1 adoption. EcoShield Gateway is a FinOps API gateway
placed in front of a legacy PHP monolith, following the Strangler Fig pattern: some routes are served
natively from the resident worker, everything else is proxied, and a PSR-16 "shield" cache absorbs
repeat reads. Success indicator #4 of `Roadmap_v1_Master.md` is this gateway running the full
Strangler-Fig scenario on RC1 for ≥4 weeks without a critical incident. See `[[soak-endurance]]`,
`[[benchmark-gate]]`, `[[resilience-net]]`, `[[security-audit]]`.

## When to use
"EcoShield", "the gateway", "GATE-02 / GATE-03", "FinOps benchmark", "gateway soak", "Strangler Fig",
moving the gateway onto a new framework release, any claim about the gateway's performance.

## Where it lives — an application, not a component
- Its own repository `waffle-commons/ecoshield-gateway`, checked out at
  `contributions/ecoshield-gateway/`. The umbrella gitignores it: never a submodule, never in
  `RELEASE_INCLUDE`, never covered by `wfl check:all` or `wfl igor`. Run its gates from its own directory.
- Published on Packagist and tagged `0.1.0` (POC), `0.1.1` (measurement correction) and `0.2.0` (alpha,
  November 2026). It is a released artefact: change it only when the request names it (`AGENTS.md` §6).
- It consumes **released** framework versions from Packagist (`waffle-commons/*: ^0.1.0-beta7` today).
  Framework work lands and ships first; only then does the gateway move.

## Conventions (non-negotiable)
- **Public Waffle APIs only.** A needed private reach-through is a **framework design bug**: record it in
  the framework roadmap and fix it there, never work around it in the gateway. The beta6 POC needed none.
- **French documentation, English code.** README, CHANGELOG, `BENCHMARK_RESULTS.md`, bench reports and
  release notes are French — they are written for the Attineos catalogue. Identifiers, code comments and
  technical messages stay English.
- **Independent versioning.** The version describes the gateway, never the framework: `0.2.0` alpha
  (built on `0.1.0-beta7`) → `0.3.0` beta (on `0.1.0-beta8`) → `1.0.0` after the RC1 soak. The gateway
  build that soaks on `1.0.0-RC1` gets whatever version the maintainer chooses; the ladder fixes only those
  three steps. Each CHANGELOG entry names the framework version it was built and verified on; release
  headings are month-precision (`## [0.2.0] — 2026-10`).
- **Measurable claims only.** Every figure in README, CHANGELOG or offer text comes from a published run
  with its method and scope: slope + crossover, never a bare RAM percentage (the "~80 % RAM" claim was
  withdrawn); latency with its concurrency and rate. No warranty wording (`garantit` contradicts the MIT
  disclaimer), no invented statistic, no unmeasured environmental claim.
- **Production is the default compose.** Only the gateway publishes a port; the monolith is reachable
  only through it (an exposed upstream makes the shield bypassable). `docker-compose.dev.yml` (bind
  mounts), `docker-compose.perf.yml` (bounded measurement stack, `APP_ENV=bench` loads `config/app_bench.yaml`:
  limiter and the strangled route's Shield off), `docker-compose.symfony.yml` (the real Symfony 5.4 monolith,
  after perf) and `docker-compose.lab.yml` (the Strangler-Fig lab: Symfony legacy + PostgreSQL, unbounded) are
  overrides.
- **Diagnostics closed by default.** `/__ecoshield/memory` answers only when `ECOSHIELD_DIAGNOSTICS` is
  set: a gateway's heap footprint tells an attacker how their requests affect it.
- **Proxy invariants from the POC, regression-tested:** hop-by-hop headers stripped in both directions,
  including the fields named by `Connection`; `Host` recomputed; `X-Forwarded-*` appended, never trusted;
  ambiguous framing rejected (request smuggling); 502 without internal topology; the body stream passed
  **by reference** — one `(string)` cast would load the payload into worker memory, and a test asserts
  the same stream instance.

## Maturity ladder
| Step | Framework | Gateway | What must be true |
|---|---|---|---|
| `[GATE-01]` POC | beta6 | 0.1.x | ✅ shipped: proxy, rescue and shield on public APIs; igor 0 KO; 100 % coverage |
| `[GATE-02]` alpha | beta7 | 0.2.0 | ✅ shipped (`0.2.0`, November 2026): the Strangler route served natively with cache **and the beta7 rate limiter** `[NET-01]`; the catch-all proxy **over the resilient client** `[NET-02/03]` (bounded timeouts, idempotency-aware retries, breaker); a reproducible legacy lab. **Beta7 stretch tier:** in scope since 2026-10-21 (nothing cut), built last on the finished NET items. |
| `[GATE-03]` beta | beta8 | 0.3.0 | the FinOps benchmark in its own repo: k6 **≥1000 rps**, Scenario A (legacy PHP-FPM direct) vs Scenario B (through the gateway), plus the same legacy with its PostgreSQL connection kept open (`LEGACY_DB_PERSISTENT=1`, then `perf-run.sh compare`; it informs, it does not gate) — RAM ceiling, latency, breaking point. The report is a v1 launch asset and the proof for indicator #2 (slope + measured RAM factor + crossover). |
| `[RC-04]` soak | RC1 | RC1 build | ≥4 weeks continuous, production-like traffic, chaos injections — `[[soak-endurance]]` |
| `[RC-05]` | RC1 | RC1 build | the FinOps benchmark re-run **on the RC bits**; launch numbers come from the RC, not a beta |
| `1.0.0` | 1.0.0 | 1.0.0 | once the soak passes |

## Carried into 0.2.0
From the 0.1.1 release notes and `BENCHMARK_RESULTS.md`:
- Done 2026-10-22: `MAX_REQUESTS` 10 000 000 in the perf stack (the 0.1.1 3 h window contained a worker
  recycle); the two demonstration routes stay (they are the bench's measured pairs), `/api/users/{id}` now
  behind the Shield.
- Moved to `[GATE-03]`: a per-step warm-up in the ladder (only the ladder numbers 0.3.0 publishes need it).

## Alpha state (`[GATE-02]`, shipped as `0.2.0`)
- Shipped 2026-11-05: built on the 15 Packagist `0.1.0-beta7` packages, gates and the lab re-run on the
  production image (archive `project_system/Audits/Beta7/gateway-0.2.0/`), PR #3 merged as `e351fc3`, tag
  `0.2.0`, GitHub pre-release, Packagist. It was first built on the LOCAL beta7 tree (branch `alpha/beta7`,
  deleted after the merge). Status, evidence and findings: `Roadmap_Beta7.md` `[GATE-02]`.
- Lab traps met that day: retry counts read nginx **access** lines only, one method per **fully** closed
  circuit (one success leaves it half-open); k6's summary JSON lands relative to the working directory;
  `perimeter-raw.sh` rewrites the tracked `bench/results/perf-perimeter-raw.txt` (restore it after a lab run).
- Until a framework release reaches Packagist, the gateway builds on it through `{gateway}/bin/framework-local.sh`
  (`VERSION=… install`, then `resync` after a framework change): copies in `var/framework-local/`,
  `composer.local.json` excluded from git. The compose's production image installs from `composer.lock`, so it
  cannot build on the unpublished version: run the lab with `-f docker-compose.dev.yml` last.
- **A measurement on an unpublished framework (D1 a, built 2026-12-11):** the Dockerfile's `builder-export` stage
  is `builder` with the `waffle-commons` packages from a clean export of the umbrella (path repositories in copy
  mode; Composer updates only them and their dependencies, the rest follows `composer.lock`).
  - Export from commits, never the working tree: `{umbrella}/bench/scripts/clean-export.py export --out <U>
    --only <each waffle-commons package of the gateway's composer.json> --gateway {gateway} --gateway-commit HEAD
    --gateway-out <G>`.
  - Build: `docker build -f <G>/docker/Dockerfile --target prod --build-arg APP_BUILDER=builder-export
    --build-context framework=<U>`, labelled with the umbrella and gateway SHAs from `<G>/EXPORT-MANIFEST.json`;
    then `clean-export.py check-image <image> --record <file>`.
  - Run: `GATEWAY_IMAGE=<image>`, with `-f docker-compose.export.yml` last (no build, no pull).
  - Keep the manifest and the check record with the results. The exact commands are in the gateway's
    `CONTRIBUTING.md`.
- After a framework wave (done for beta7 → `0.2.0`; the same for beta8 → `0.3.0`): drop `composer.local.*` and
  `var/framework-local/`, `composer update`, rerun the gates and the lab on the production image, stamp the
  CHANGELOG (`## [0.3.0] — <YYYY-MM>`). Then push, PR (merge commit), the tag and Packagist; the agent does
  them on the maintainer's request, the tag only with the cockpit `releaseTag` set to that version.
- `{gateway}/bench/legacy-symfony/app/` is tracked (no `vendor/`, `var/`, `.env`); `bootstrap.sh` installs it from its
  lock with digest-pinned PHP 8.3 and Composer images. Never read its `.env` (the cockpit guard refuses).

**Done on 2026-09-30:**
- **Toolchain in lockstep with the umbrella:** mago `^1.50`, igor-php `^0.9.7`, and the CI igor job
  pinned to 0.9.7 with the robust pin check (a cached binary is dropped, and the check is an exact
  version-line match). Actions: checkout v7, cache v6, TruffleHog pinned. The igor 0.9.7 audit gives
  12 OK / 0 KO / 0 WARN after two fixes: `MAX_REQUESTS` read from the env registry, and a verified
  `#[WorkerSafe]` on `ResponseCache::store()`. Recorded in the gateway's CHANGELOG under
  `[Non publié]`.
- **Framework findings it surfaced, fixed in the framework** (`Roadmap_Beta7.md` `[CARRY-10]`, ships with
  beta7):
  - `ErrorHandlerMiddleware` now logs by rendered status — 5xx `critical` with the trace, 4xx `notice`
    without it;
  - `GlobalsFactory` no longer warns when workers race to create the upload root.
  The gateway gets both once it builds on `0.1.0-beta7`.

## Measuring it
The published harness uses a **native generator**: k6 on the host (never in a container on macOS),
CPU-bounded containers, a fixed arrival rate. The scripts find the gateway root themselves, so call
everything by absolute path (`{gateway}` is `{umbrella}/contributions/ecoshield-gateway`, `{umbrella}` the
absolute path of the umbrella checkout):
```bash
{gateway}/bench/legacy-symfony/bootstrap.sh     # the real Symfony 5.4 monolith, installed from its tracked lock
docker compose -f {gateway}/docker-compose.yml -f {gateway}/docker-compose.perf.yml -f {gateway}/docker-compose.symfony.yml up -d --build
{gateway}/bench/scripts/perf-run.sh full        # soak + ladder + memscale + perimeter (~55 min)
DURATION=3h caffeinate -i {gateway}/bench/scripts/perf-run.sh full   # publication-grade soak (~3 h 50)
```
Traps specific to this harness, all recorded in `BENCHMARK_RESULTS.md` §8:
- The legacy opens a PostgreSQL connection for every request, PHP-FPM's default, and that cost weighs heavily in
  the published ratios (÷5.2, ×10.5): quote them with that condition, never as what a tuned monolith cannot reach.
- Perimeter probes need a unique query, or the shield answers them from cache.
- Smuggling probes must target a **proxied** route; rescued routes never reach `ProxyController`.
- The warm-up must not write a summary that could pass for a measurement.
- k6 reports a sub-metric rate over the whole run: recompute it per step.
- A saturating subject (high latency, capped rate) is a result; a failing generator (fast subject, rate
  not held) is not. Latency tells them apart.
- Exclude `pm.max_children`-capped steps from the legacy slope, and only on a series that actually grew.
- Read the thread pool from Caddy's admin API (`docker exec ecoshield-gateway curl -s
  http://localhost:2019/frankenphp/threads`), never from the variables. On FrankenPHP 1.13.6, `num_threads`
  counts the regular threads and the workers come on top: 2 workers with `PHP_NUM_THREADS=4` run 6 threads,
  16 workers with the default 4 run 20 (measured 2026-12-11). The 0.1.1 campaign verified "4 threads /
  2 workers" on 1.12.2, where the pool included the workers.

Analyse soaks with `[[soak-endurance]]` and the `soak-analyst` agent.

## Gates, in the gateway repo
```bash
docker exec -w /waffle-commons/contributions/ecoshield-gateway waffle-dev composer mago    # zero output
docker exec -w /waffle-commons/contributions/ecoshield-gateway waffle-dev composer tests
docker exec -w /waffle-commons/contributions/ecoshield-gateway waffle-dev composer igor    # 0 KO
```
Its CI (`.github/workflows/main.yml`) runs the same mago steps and PHPUnit; every git, tag and Packagist
action is the maintainer's.
