---
title: "Waffle Ecosystem Roadmap: Release Train to v1.0 (Master)"
date_created: 2026-06-07
date_updated: 2026-12-16
type: project
status: 🏗️ wip
tags:
  - project
  - roadmap
  - waffle
  - release
aliases: []
---
# 🧇 WAFFLE-COMMONS — RELEASE TRAIN TO v1.0 (MASTER)

> **Status:** Active Master Plan — replaces the former `Roadmap_Cap_v1.md` (2026-01-20, deleted). The pre-v1 items of `Roadmap_Post_v1.md` have been absorbed into the train (see its absorption ledger).
> 
> **Post-BBL pivot (validated, July 2026):** stabilization, multi-engine security audits, Diátaxis documentation, the EcoShield-Gateway reverse-proxy POC, and scientific K6 benchmarking are pulled forward into **beta6**; the former beta6 production-surface work (OpenAPI, Serializer, Testing bridge, NET/QUEUE/OPS) shifts to **beta7**; and the API-freeze / consolidation release becomes **beta8**. The train is re-dated around the API Platform Conference (Lille · September 17–18, 2026). **Slipped one month on 2026-09-06:** beta6 still ships ahead of the conference (September 2026), but every downstream milestone moves back a month — beta7 October 2026, beta8 November 2026, RC1 December 2026, Gold January 2027. Re-dated three times since: on 2026-10-21 (beta7's one-week slip), on 2026-12-05 (the beta8 tag set to 29 December) and on 2026-12-16 (the beta8 validation re-planned into January); the train table below is current.
> 
> **Vision:** A **full, production-ready PHP ecosystem** for building secured APIs on FrankenPHP, Docker, and Kubernetes. Philosophy unchanged: **"Strict, Secure, Fast."**
> 
> **Validation project:** **EcoShield-Gateway** (replaces Sentinel) — the Strangler-Fig API gateway POC, developed in its own repository outside this monorepo (the POC record and its maturity ladder — POC at beta6 → alpha at beta7 → beta at beta8 → soak on RC1 — live in `Roadmap_Beta6.md` AXE 4). A gateway is the perfect dogfooding target: it exercises proxying, resilience, rate limiting, auth, observability, and worker-mode endurance — exactly the surface v1 must prove.

## 🚆 THE RELEASE TRAIN

| Release | Target | Theme | Roadmap |
|---|---|---|---|
| `0.1.0-beta4` | Late June 2026 (shipped) | Security & Stability — RC-readiness groundwork | `Roadmap_Beta4.md` |
| `0.1.0-beta5` | July 8, 2026 (shipped) | Runtime Power — AOT, Pooling, Telemetry, WebAuthn | `Roadmap_Beta5.md` |
| `0.1.0-beta6` | **September 2026** | **Stabilization & Audit** — multi-engine audits, Diátaxis docs, EcoShield POC, K6 benchmarking | `Roadmap_Beta6.md` |
| `0.1.0-beta7` | **November 2026** (tag targeted 5 November; re-dated 2026-10-21) | **Production Surface** — OpenAPI, Serializer, Testing bridge, NET/QUEUE/OPS | `Roadmap_Beta7.md` |
| `0.1.0-beta8` | **January 2027** (about Monday 18, after the measurement runs that start on Friday 8: set 2026-12-28, re-planned 2026-12-16; before that, tag **Tuesday 29 December**, set 2026-12-05; earlier ~3 December, re-dated 2026-10-21, then "not before ~8 December" at the 2026-11-20 kickoff) | **Consolidation & API Freeze** — last feature release | `Roadmap_Beta8.md` |
| `1.0.0-RC1` | **February 2027** (set 2026-12-28; before that late January 2027 at the earliest, re-planned 2026-12-16; before that ~7 January, re-dated 2026-12-05; earlier ~12 December, re-dated 2026-10-21) | Freeze certification + EcoShield-Gateway soak | `Roadmap_RC1.md` |
| `1.0.0-RC2` | contingency only | Critical blockers found in RC1 — never planned, only triggered | clause in `Roadmap_RC1.md` |
| `1.0.0` (Gold) | **March 2027 at the earliest** (re-planned 2026-12-16; before that late February, re-dated 2026-12-05; earlier late January, re-dated 2026-10-21) | Launch | `Roadmap_v1_Gold.md` |

> **Schedule guards (added 2026-09-08) — read these before re-committing to any date above.** Two milestones carry a written guard in their own roadmap, and both bind this table:
> - **beta7 · capacity** (`Roadmap_Beta7.md`) — the heaviest release of the train (four new repositories + eleven items) in its shortest window. The stretch tier is cut on first contact with the schedule, and unless `[API-01]`, `[API-02]` and `[TEST-01]` have code landed and green on their own gates by mid-October, the release splits rather than sliding into November (amended 2026-10-06: the empty scaffolds already cleared the first wording, "unscaffolded by mid-October"). **The November freeze is protected; beta7's scope is not.** *Superseded 2026-10-21:* the mid-October checkpoint was met (no split, 2026-10-17), and the maintainer then kept the stretch tier in scope and moved the beta7 tag to 5 November 2026. Per the corollary below, the maintainer re-dated the later rows by the same week on 2026-10-21: beta8 ~3 December (the freeze keeps its four weeks), RC1 ~12 December, soak to ~9 January, Gold late January 2027. **The freeze is still what is protected, not beta7's scope.**
> - **RC1 · schedule** (`Roadmap_RC1.md`) — the ≥4-week soak, not the tag, is the binding constraint. *Set 2026-12-28:* RC1's tag and soak start in February 2027. *Re-planned 2026-12-16:* the beta8 tag follows the January measurement runs, and the RC1 tag also waits for its soak's VM, so Gold is March 2027 at the earliest. *Re-dated 2026-12-05:* with the beta8 tag on Tuesday 29 December 2026, a late-February 2027 Gold needs the `1.0.0-RC1` tag by **~7 January 2027**, and the soak ends ~4 February; an RC2 restarts the clock (Gold about five weeks later, early April 2027). Before that, a January 2027 Gold needed the tag by ~December 12, 2026 (re-dated 2026-10-21 from ~December 5), with a soak over the year-end holidays to ~9 January and no slack. **The soak is never shortened to recover a date.**
>
> Corollary for this table: a slip at beta7 or beta8 moves every later row by the same amount — the rows above are re-dated together, never absorbed by compressing the freeze or the soak.

> **Version jump rationale:** the RC is tagged `1.0.0-RC1`, not `0.1.0-RC1`. SemVer pre-release ordering makes `0.1.0-RC1 < 0.1.0-beta4` ambiguous for Composer users, and the RC certifies the **v1 API**, so it must carry the v1 version. Branch naming follows the established scheme: `pre-release/0.1.0-beta6`, `pre-release/0.1.0-beta7`, `pre-release/0.1.0-beta8`, `pre-release/1.0.0-RC1`, then `release/1.0.0`.

## 🔬 GAP ANALYSIS — WHAT "FULL / PRODUCTION-READY" STILL REQUIRES

Inventory audit refreshed 2026-07-17 across the 26 live submodules (the beta5 additions — `async`, `telemetry`, `telemetry-otel` — are now live), cross-referenced with `Roadmap_Post_v1.md` (whose data/AOT/async/OIDC items have already been pulled forward and shipped):

| Capability | Current state | Closed by |
|---|---|---|
| Security hardening (SSRF, CSRF binding, CORS, traversal, timing) | beta4 scope | beta4 |
| AOT container/router, DB pooling, OTel/Prometheus, WebAuthn | beta5 scope | beta5 (shipped) |
| **Multi-engine security re-audit + zero-compromise remediation** | ⚠️ single-engine audits only (beta4/beta5) | **beta6** `[AUDIT-*]` / `[FIX-*]` |
| **Diátaxis documentation modernization** (full surface) | ⚠️ partial / uneven coverage | **beta6** `[DOC-01..03]` |
| **Scientific K6 benchmarking** (worker vs PHP-FPM, RAM factor) | ❌ claim asserted, never measured | **beta6** `[BENCH-*]` |
| **EcoShield-Gateway reverse-proxy POC** ($8\,\text{KiB}$ streaming) | ❌ absent | **beta6** `[GATE-01]` |
| Async deferral / reactive broadcast / WebAuthn | beta5 research spikes; beta8 verdicts of 2026-12-05: deferral and WebAuthn go, reactive broadcast no-go | beta8 `[SPK-01..03]`; reactive broadcast moved to the non-goals (1.1) |
| **Rate limiting / throttling** | ❌ absent (zero code) | **beta7** `[NET-01]` |
| **Resilient HTTP client** (timeout policy, retry/backoff, circuit breaker) | ❌ `http-client` is a single `Client.php` | **beta7** `[NET-02/03]` |
| **Background processing** (queue contracts + driver + worker) | ❌ absent; beta5 `[ASYNC-01]` explicitly disclaims this role | **beta7** `[QUEUE-*]` |
| **Health/readiness probes + graceful drain** (K8s) | ❌ only internal pool heal-on-lease | **beta7** `[OPS-01/02]` |
| **Schema migrations maturity** | ⚠️ `data/src/Migration/MigrationRunner.php` exists; no CLI, no versioned workflow | **beta7** `[OPS-03]` |
| **OpenAPI generation** from `#[Route]` + DTOs | ❌ absent | **beta7** `[API-01]` |
| **DTO serializer / content negotiation** | ⚠️ ad-hoc JSON in `http/`; `data/` Hydrator is DB-only | **beta7** `[API-02]` |
| **Testing bridge** (kernel test case, request simulation) | ❌ absent | **beta7** `[TEST-01]` |
| Dev profiler headers | ❌ absent | beta7 `[DXP-01]` |
| API freeze pass on `contracts/`, security re-audit, docs completion | not yet schedulable | **beta8** |
| Real-world validation under production-like load | n/a | **EcoShield-Gateway** POC (beta6) → alpha (beta7) → beta (beta8) → soak (RC1) |

## 🚫 EXPLICIT NON-GOALS FOR v1 (post-v1 backlog)

- **Templating engine** — API-first framework; no HTML rendering layer.
- **Translation / i18n** — API errors ship in English; userland concern.
- **Full ORM** (Doctrine-style unit-of-work) — `data/` repositories + mappers are the v1 answer.
- **Mailer transport** — `MailerInterface` contract only (beta7 decision `[QUEUE-03]`); SMTP/API adapters are post-v1.
- **Reactive broadcast and WebSockets** — `[REACTIVE-01]` is a no-go for v1.0 (`[SPK-02]`, decided 2026-12-05): its beta5 surface is deprecated in beta8 and removed in RC1, and a hub-tested design is a 1.1 candidate (`Roadmap_Post_v1.md` §2). Meanwhile SSE goes through explicit event dispatch; WebSockets stay post-v1. (Until 2026-12-05: "WebSockets beyond Mercure/SSE — covered only if `[REACTIVE-01]` spike is a go.")
- **Admin / web UI of any kind.**

## 📊 v1.0 SUCCESS INDICATORS (revised)

1. **Stability:** $\geq 95\%$ coverage on all components; 100% on the critical path (`contracts`, `security`, `auth`, `http`); zero Mago baselines; `wfl igor` 0 KO.
2. **Performance:** <10ms p99 "hello world" in production worker mode; memory-growth slope ~10× lower per concurrent request vs PHP-FPM, with the measured total-RAM factor and crossover point published (EcoShield-Gateway FinOps benchmark, k6 $\geq 1000$ rps). *The former bare "$5\text{–}10\times$ RAM" indicator was reframed by beta6 `[BENCH-05]`: measured false below ~12 concurrent requests (0.87×), crossover at 12–16, 2.37× at 128 — the slope is the defensible claim.*
3. **Security:** zero known critical vulnerabilities on the **final** surface (re-audited in beta8, certified in RC1).
4. **Adoption:** **EcoShield-Gateway running the full Strangler-Fig scenario on RC1 for $\geq 4$ weeks** without critical incident (replaces the former Sentinel criterion).
5. **Completeness:** every capability row in the gap table above closed or explicitly moved to the non-goals list.

## 🧭 CROSS-CUTTING RULES (apply to every release of the train)

- **Contracts-first sequencing:** every new interface lands in `waffle-commons/contracts` before its consuming component; `mago guard` perimeter is non-negotiable.
- **Branching:** one `pre-release/<version>` branch per component per release (all components ship together: composer constraints, README, CHANGELOG). Delete the previous release's branches once the new ones are cut.
- **Release mechanics:** umbrella tag pushed, which runs the dry run on the pushed tag → LIVE wave, dispatched on that tag with `dry_run=false` (D15, decided 2026-12-05; until `release-wave.yml` carries it, a tag push runs LIVE).
- **Definition of done per component:** `composer mago && composer tests` green, $\geq 95\%$ coverage.
- **New components planned:** `queue`, `openapi`, `serializer`, `testing` (beta7) — monorepo grows from 26 to 30 submodules; repo-creation overhead is budgeted in the beta7 window. Beta6 added the `ecoshield-gateway` app-level POC (a dogfooding application, not a contracts-perimeter library) — tracked as a plain directory until its own repository exists, and deliberately excluded from the release wave.
