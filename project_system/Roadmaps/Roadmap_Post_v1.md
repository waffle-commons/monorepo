---
title: "Waffle Framework - Post-v1.0 Backlog (Vision 2027+)"
date_created: '2026-04-13'
date_updated: '2026-12-28'
type: roadmap
status: draft
tags:
  - waffle
  - future
  - r&d
  - ecosystem
aliases: []
---

# 🔮 Waffle Framework: Post-v1.0 Backlog

> **Post-v1.0 era philosophy: "From Kernel to Ecosystem."**
> Once the core is frozen (beta8) and shipped (`1.0.0` Gold, March 2027 at the earliest), we build the satellites needed to compete with the giants (Symfony/Laravel) on microservice use cases — without ever sacrificing performance.
> 
> **Refreshed 2026-06-07:** the original 2026-04-13 draft predates RFC-021/022 and the v1 release train (`Roadmap_v1_Master.md`). Most of its content was absorbed into pre-v1 releases — the ledger below keeps the traceability; the backlog that follows is what genuinely remains post-v1.
> 
> **Re-numbered 2026-09-08:** the ledger and backlog below still carried pre-pivot release numbers. They now follow the post-BBL pivot and the 2026-09-06 one-month slip — the production-surface items (NET / QUEUE / OPS / API / TEST / DXP) are **beta7 (October 2026)** and the beta5 spike verdicts are **beta8 (November 2026)**; see `Roadmap_v1_Master.md`. The full refresh (deleting the absorbed rows outright) stays scheduled as beta8 `[DOC-02]`.

## 📒 ABSORPTION LEDGER (original items → where they went)

| Original item (Apr 2026) | Status | Landed in |
|---|---|---|
| Lightweight DBAL, repository pattern, connection pool | ✅ Shipped | RFC-022 (`data/`) + beta5 `[DBAL-01/02]` |
| Migration manager (CLI, versioned schemas) | 🚆 Scheduled | beta7 `[OPS-03]` |
| Fiber integration / task runner | ✅ Shipped | beta5 `[ASYNC-01]`, a go at beta8 (2026-12-05, `[SPK-01]`, its throughput measured before the tag) + `queue` component (beta7) |
| Mercure hub wrapper (real-time push) | 🔮 Post-v1 (1.1 candidate) | beta5 `[REACTIVE-01]`, a no-go at beta8 (2026-12-05, `[SPK-02]`): deprecated in beta8, removed in RC1; a hub-tested design in 1.1 (§2 below) |
| OpenAPI attributes, auto-discovery, Swagger UI | 🚆 Scheduled | beta7 `[API-01]` |
| Rate limiter (token bucket) | 🚆 Scheduled | beta7 `[NET-01]` |
| OIDC / OAuth2 client | ✅ Shipped | RFC-021 (`auth/`) |
| HMAC webhook signature validation | ✅ Shipped | RFC-021 (`auth/` UAB assertions) |
| Waffle Maker scaffolding | ✅ Shipped | RFC-020 + beta4 `[DX-01]` |
| Profiler (dev headers) | 🚆 Scheduled | beta7 `[DXP-01]` (stretch) |
| Testing bridge (kernel test case) | 🚆 Scheduled | beta7 `[TEST-01]` |
| AOT container & router compilation | ⛔ Retired | shipped in beta5 `[AOT-01/02]`, deprecated in beta8, removed in RC1 (RFC-019, 2026-12-28); the DTO normalizers stay compiled |
| JIT optimization hints | 🔮 Still post-v1 | backlog §3 below |

## 🗃️ THE POST-v1 BACKLOG

### 1. Deferred by design (beta7 scoping decisions)

- **Mailer transports** (SMTP / API adapters) — the `MailerInterface` contract ships in beta7 `[QUEUE-03]`; transports are 1.x.
    
- **Additional queue drivers** — AMQP/RabbitMQ, SQS, database driver, beyond the Redis Streams reference driver.
    
- **Live migration round trip on SQL Server and Oracle** — beta7 `[OPS-03]` covers both dialects with SQL-generation tests only (decided 2026-10-17): no image carries `pdo_sqlsrv` or `pdo_oci`. The live `db:migrate` / `db:rollback` round trip needs those drivers and a CI engine matrix.

- **Additional serialization formats / content negotiation** — XML, MessagePack, beyond the committed JSON.
    

### 2. Spike rejects (the beta8 verdicts `[SPK-01..03]`, 2026-12-05)

The maintainer's verdicts of 2026-12-05 (`Roadmap_Beta8.md` AXE 1): `[ASYNC-01]` (fiber deferral) and `[AUTH-01]` (WebAuthn/passkeys) go, `[REACTIVE-01]` (write-hook broadcasting) no-go. Until then this section was a placeholder: "whatever beta8 cuts lands here, with its spike report attached as the starting point."

- **Reactive broadcast, re-added in 1.1 as a hub-tested design** (`[REACTIVE-01]`, no-go for v1.0 on 2026-12-05).
    - *Why:* a product call. The beta5 go bar was met (enqueue-only write hooks, igor clean), but no subscriber has ever been served: the template apps write the frames to STDOUT and to a log. A symbol added in 1.1 is free, while one removed after the tag waits for 2.0.
    - *v1.0:* the surface is deprecated in beta8 (`#[Broadcast]`, `BroadcastBufferInterface`, `BroadcastTransportInterface`, `MutationRecord`, and waffle's `RequestBroadcastBuffer`, `SseBroadcastTransport` and `BroadcastFlushListener`; BC ledger D-127 to D-132) and removed in RC1 (`[RC-02]`), with the template demos and the broadcast docs. Until 1.1, SSE goes through explicit event dispatch.
    - *Starting point:* the beta5 spike (`Roadmap_Beta5.md` `[REACTIVE-01]`, RFC-018), the code beta8 deprecates, and the ledger's go terms for its rows (D-127 to D-132: no `mixed` in `MutationRecord::$value`, `push()` out of the transport contract).
    - *Acceptance for 1.1:* a hub-tested design, that is, frames that reach a real subscriber through a hub in an end-to-end test; new contracts symbols, landed contracts first; the full Definition of Done, igor 0 KO included.
    

### 3. New candidates (never in the v1 train)

- **Task scheduler component** — cron-style orchestration (`schedule:run`) built on `console/` + `queue/`.
    
- **GraphQL serving layer** — `data/` already compiles GraphQL queries (RFC-022); the inbound endpoint layer is the missing half.
    
- **i18n error catalogs** for API responses (English-only at v1, per the master non-goals).
    
- **WebSockets beyond Mercure/SSE.**
    
- **JIT optimization hints** (from the original v2.0 horizon) — marginal versus the AOT gains already shipped; needs a benchmark case first.
    
- **Web profiler UI** — headers ship in beta7; visual tooling is 1.x.
    
- **PHP 8.6 as the default runtime (1.1)** — decided 2026-11-22 (the maintainer): v1 stays on PHP 8.5 (8.5.13 on FrankenPHP 1.13.6 at the beta8 audit, 8.5.14 on FrankenPHP 1.14.3 since 2026-12-27) through the freeze, the RC1 soak and Gold; the composer floor `^8.5.12` already admits 8.6.
    - *Measured 2026-11-22:* all 27 suites give a clean `OK` on PHP 8.6.0 (FrankenPHP 1.14.0 image `1.14-php8.6-trixie`), no failure, no PHPUnit issue, no deprecation. APCu, phpredis and ext-yaml have no PHP 8.6 release yet: the probe built them from their development commits; the 8.6 images also drop `mbstring` and PECL, so the images must install them.
    - *The tag trap:* since FrankenPHP 1.14.0, the `-php8-` image tags carry PHP 8.6. Every image pins `php8.5`, by digest.
    - *Not measured yet:* worker mode on PHP 8.6 (FrankenPHP 1.14 itself runs the 8.5 images), igor / Mago / Psalm running on 8.6, performance, the EcoShield gateway.
    - *Acceptance for 1.1:* the extensions released for 8.6; every image on a `php8.6` tag pinned by digest; `wfl dod` green and `wfl igor` 0 KO everywhere on 8.6; the drain check and a benchmark on the production image against the 8.5 baseline (AGENTS.md §7); the floor raised to `^8.6` only in a minor that says so.
    

### 4. Ecosystem & business

- **EcoShield-Gateway productization** — evolving the "Audit & Rescue" gateway (its own repository, outside this monorepo) into a maintained commercial offering.
    
- **LTS execution & 1.x cadence** — policy defined at Gold (`[GOLD-02]`); execution lives here.
    

### 5. Deferred by the beta8 release audit (`[AUD-01]`, the maintainer's decisions of 2026-12-04, 2026-12-11 and 2026-12-29)

Five findings of the full-surface audit (four INFO, one LOW), moved to post-v1. Their reason and residual risk are recorded in the run's ledger (`wfl audit:status 0.1.0-beta8`). None changes behaviour or security: each is a maintainability cost. The code stays as audited, except for the part of `M-console-ops-11` that beta8 fixed.

| Finding | Component | What | When it can land |
|---|---|---|---|
| `M-foundation-07` | `contracts` | Getter methods on validation contracts where an interface property hook fits | A contract shape change: a major (2.0), or a new interface beside the old one in a 1.x minor. |
| `M-kernel-04` | `container` | `object\|string\|null` return types that never carry a string or null | Narrowing a public return type waits for a major unless the class is final; PSR-11 lets a factory return a string, and console's compiled container calls `memoise()`. *Amended 2026-12-05 (BC ledger §10.2, D-074):* `ContainerInterface::get()` returns `object` from beta8, and `Container::get()` refuses a factory result that is not an object, which brings this forward for `get()` alone; `memoise()` keeps `object\|string\|null` and stays here. |
| `M-data-02` | `data` | Seven repositories repeat the same span/try/catch-Throwable/fail/finally wrapper 42 times | A refactor with no public change, in any 1.x release, once a shared form fits the coding rules (the beta8 fix-check found none). |
| `M-data-04` | `data` | `JsonFileRepository` and `KeyValueRepository` exceed Mago's class thresholds | A refactor with no public change (split under the thresholds), in any 1.x release. |
| `M-console-ops-11` | `console` | `ContainerCompiler` exceeds Mago's class thresholds: it reads the definitions, decides what to inline and emits the source in one class. `inlinableClass()` catches `Throwable` around the one call that can fail, a reflection. | A refactor with no public change (split the emitter out, narrow the catch), in any 1.x release. *Decided 2026-12-11:* the decided part shipped in beta8: the compiler reads the definitions through the `@internal` `CompilableContainerInterface` (D-077, console `74603e5`). The `memoise()` check by name waits for `M-kernel-04`. |

**From the first delta run (`delta-1`, decided 2026-12-29):** 39 more, 25 LOW and 14 INFO, all of them modernization findings, none a security one. A few are small bugs whose fix has no compatibility cost: they may land in a 1.0.x patch, the rest in any 1.x release unless its ledger entry says otherwise. They are named by ID, severity, component and size only, as the audit's disclosure rule asks while the code ships as it is; each one's description, reason and residual risk is in the run's ledger (local archive). The IDs are that run's own: its `M-data-02` and `M-data-04` are not those of the table above.

| Component | Findings (severity, size) |
|---|---|
| `auth` | `M-security-01` (LOW, M), `M-security-02` (INFO, S), `M-security-07` (INFO, S) |
| `cache` | `M-kernel-05` (LOW, S), `M-kernel-08` (INFO, S) |
| `container` | `M-kernel-02` (LOW, S) |
| `data` | `M-data-01` (LOW, M), `M-data-02` (LOW, S), `M-data-03` (LOW, S), `M-data-04` (INFO, S), `M-data-05` (INFO, S), `M-data-06` (INFO, S) |
| `error-handler` | `M-console-ops-05` (LOW, S) |
| `http` | `M-http-01` (LOW, M), `M-http-02` (LOW, S), `M-http-03` (LOW, M) |
| `pipeline` | `M-kernel-09` (INFO, S) |
| `queue` | `M-api-async-07` (LOW, M), `M-api-async-08` (LOW, S), `M-api-async-10` (LOW, S), `M-api-async-05` (INFO, S) |
| `routing` | `M-http-07` (INFO, S) |
| `serializer` | `M-api-async-06` (LOW, M), `M-api-async-09` (LOW, S), `M-api-async-11` (INFO, S) |
| `skeleton` | `M-app-01` (LOW, S), `M-app-02` (LOW, S), `M-app-03` (LOW, S), `M-app-04` (LOW, M), `M-app-05` (LOW, M), `M-app-06` (LOW, S), `M-app-08` (LOW, S), `M-app-07` (INFO, S), `M-app-09` (INFO, S), `M-app-10` (INFO, S) |
| `telemetry` | `M-api-async-04` (LOW, M) |
| `utils` | `M-foundation-03` (LOW, S), `M-foundation-05` (LOW, S), `M-foundation-04` (INFO, S) |

### 6. Decided at the beta8 freeze (the maintainer's interview of 2026-12-05)

Left out of v1.0 by the `[FRZ-01]` and `[SPK-03]` decisions (BC ledger §10) and by one audit follow-up. Each is additive in a 1.x minor unless its row says otherwise: after 1.0, a frozen interface grows only through a new capability interface checked with `instanceof`, never through an added method (BC ledger §10.2, 8.7).

| Item | Component | What | When it can land |
|---|---|---|---|
| WebAuthn Level 3 backup flags | `contracts`, `auth` | v1.0 does not model backup eligibility and backup state. `BC-POLICY.md` says so, and the docs and the verifier's docblock name the check this skips, "backup eligibility unchanged" (`Roadmap_Beta8.md` `[SPK-03]`). | 1.1 may add an optional interface on the stored credential, checked with `instanceof`. |
| Pool statistics from data's pools | `data` | `PoolStatsInterface` (its `idle()` renamed `idleConnections()` before the tag) has no implementation among data's connection pools, so the tutorial stops promising non-zero pool gauges (BC ledger D-162, D-163). | 1.1: data's pools implement `PoolStatsInterface`. |
| OAuth token refresh and userinfo | `contracts`, `auth` | No `refresh()` or `userinfo()` on `OauthClientInterface` in v1.0 (BC ledger D-010, §10.2). | A 1.x minor, through a new capability interface beside `OauthClientInterface`. |
| The queue's Mago score | `queue` | Measured with Mago's default limits, which queue's `mago.toml` turns off: `RedisFailedMessageStore` scores 1.82 on the kan-defect metric (limit 1.6) since the pilot's `M-api-async-14` fix, and the `RedisStreamsQueue` constructor takes 7 parameters, its internal dispatcher's 6 (limit 5). | The store and the internal dispatcher: a refactor with no public change, in any 1.x release. The public `RedisStreamsQueue` constructor: fewer parameters wait for 2.0, or come through an added factory in a minor. |


## 📊 PRIORITY MATRIX (Impact vs Effort) — to re-rank after the beta8 verdicts

| Feature | Priority | Complexity | EcoShield-Gateway justification |
| :--- | :--- | :--- | :--- |
| Queue drivers (AMQP/SQS) | 🔥 High | Medium | Gateway deployments meet existing broker infrastructure |
| Task scheduler | 🟡 Medium | Low | Recurring audits/reports in the "Audit & Rescue" offer |
| Mailer transports | 🟡 Medium | Low | Incident notifications |
| GraphQL serving | 🔵 Low | High | Not gateway-relevant; API-product relevant |
| i18n catalogs | 🔵 Low | Medium | Client-facing error policies |
| JIT hints | 🔵 Low | High | Marginal vs shipped AOT gains |

## 📝 NOTE FOR STAFF ENGINEERS

This backlog demonstrates that:

- **The core stays small.** None of this lands in `waffle-commons/waffle`; everything is a separate package behind a `contracts/` interface.
    
- **The architecture is extensible.** The middleware system, the container, and the guard perimeter let all of this bolt on without touching the frozen v1 API.
    
- **The vision is industrial.** Operational table stakes (rate limiting, queues, probes, observability, docs) were promoted *into* v1 by the release train — this backlog is growth, not survival.
