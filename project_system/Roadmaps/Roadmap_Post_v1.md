---
title: "Waffle Framework - Post-v1.0 Backlog (Vision 2027+)"
date_created: '2026-04-13'
date_updated: '2026-12-05'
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
> Once the core is frozen (beta8) and shipped (`1.0.0` Gold, late February 2027), we build the satellites needed to compete with the giants (Symfony/Laravel) on microservice use cases — without ever sacrificing performance.
> 
> **Refreshed 2026-06-07:** the original 2026-04-13 draft predates RFC-021/022 and the v1 release train (`Roadmap_v1_Master.md`). Most of its content was absorbed into pre-v1 releases — the ledger below keeps the traceability; the backlog that follows is what genuinely remains post-v1.
> 
> **Re-numbered 2026-09-08:** the ledger and backlog below still carried pre-pivot release numbers. They now follow the post-BBL pivot and the 2026-09-06 one-month slip — the production-surface items (NET / QUEUE / OPS / API / TEST / DXP) are **beta7 (October 2026)** and the beta5 spike verdicts are **beta8 (November 2026)**; see `Roadmap_v1_Master.md`. The full refresh (deleting the absorbed rows outright) stays scheduled as beta8 `[DOC-02]`.

## 📒 ABSORPTION LEDGER (original items → where they went)

| Original item (Apr 2026) | Status | Landed in |
|---|---|---|
| Lightweight DBAL, repository pattern, connection pool | ✅ Shipped | RFC-022 (`data/`) + beta5 `[DBAL-01/02]` |
| Migration manager (CLI, versioned schemas) | 🚆 Scheduled | beta7 `[OPS-03]` |
| Fiber integration / task runner | 🧪 Spike | beta5 `[ASYNC-01]` (verdict at beta8) + `queue` component (beta7) |
| Mercure hub wrapper (real-time push) | 🧪 Spike | beta5 `[REACTIVE-01]` (verdict at beta8) |
| OpenAPI attributes, auto-discovery, Swagger UI | 🚆 Scheduled | beta7 `[API-01]` |
| Rate limiter (token bucket) | 🚆 Scheduled | beta7 `[NET-01]` |
| OIDC / OAuth2 client | ✅ Shipped | RFC-021 (`auth/`) |
| HMAC webhook signature validation | ✅ Shipped | RFC-021 (`auth/` UAB assertions) |
| Waffle Maker scaffolding | ✅ Shipped | RFC-020 + beta4 `[DX-01]` |
| Profiler (dev headers) | 🚆 Scheduled | beta7 `[DXP-01]` (stretch) |
| Testing bridge (kernel test case) | 🚆 Scheduled | beta7 `[TEST-01]` |
| AOT container & router compilation | 🚆 Scheduled | beta5 `[AOT-01/02]` |
| JIT optimization hints | 🔮 Still post-v1 | backlog §3 below |

## 🗃️ THE POST-v1 BACKLOG

### 1. Deferred by design (beta7 scoping decisions)

- **Mailer transports** (SMTP / API adapters) — the `MailerInterface` contract ships in beta7 `[QUEUE-03]`; transports are 1.x.
    
- **Additional queue drivers** — AMQP/RabbitMQ, SQS, database driver, beyond the Redis Streams reference driver.
    
- **Live migration round trip on SQL Server and Oracle** — beta7 `[OPS-03]` covers both dialects with SQL-generation tests only (decided 2026-10-17): no image carries `pdo_sqlsrv` or `pdo_oci`. The live `db:migrate` / `db:rollback` round trip needs those drivers and a CI engine matrix.

- **Additional serialization formats / content negotiation** — XML, MessagePack, beyond the committed JSON.
    

### 2. Spike rejects (placeholder — finalized by the beta8 verdicts `[SPK-01..03]`)

- Whatever beta8 cuts among `[ASYNC-01]` (fiber deferral), `[REACTIVE-01]` (write-hook broadcasting), and `[AUTH-01]` (WebAuthn/passkeys) lands here, with its spike report attached as the starting point.
    

### 3. New candidates (never in the v1 train)

- **Task scheduler component** — cron-style orchestration (`schedule:run`) built on `console/` + `queue/`.
    
- **GraphQL serving layer** — `data/` already compiles GraphQL queries (RFC-022); the inbound endpoint layer is the missing half.
    
- **i18n error catalogs** for API responses (English-only at v1, per the master non-goals).
    
- **WebSockets beyond Mercure/SSE.**
    
- **JIT optimization hints** (from the original v2.0 horizon) — marginal versus the AOT gains already shipped; needs a benchmark case first.
    
- **Web profiler UI** — headers ship in beta7; visual tooling is 1.x.
    
- **PHP 8.6 as the default runtime (1.1)** — decided 2026-11-22 (the maintainer): v1 stays on PHP 8.5 (8.5.13 on FrankenPHP 1.13.6 at the beta8 audit) through the freeze, the RC1 soak and Gold; the composer floor `^8.5.12` already admits 8.6.
    - *Measured 2026-11-22:* all 27 suites give a clean `OK` on PHP 8.6.0 (FrankenPHP 1.14.0 image `1.14-php8.6-trixie`), no failure, no PHPUnit issue, no deprecation. APCu, phpredis and ext-yaml have no PHP 8.6 release yet: the probe built them from their development commits; the 8.6 images also drop `mbstring` and PECL, so the images must install them.
    - *Not measured yet:* worker mode under FrankenPHP 1.14, igor / Mago / Psalm running on 8.6, performance, the EcoShield gateway.
    - *Acceptance for 1.1:* the extensions released for 8.6; every image on a `php8.6` tag pinned by digest; `wfl dod` green and `wfl igor` 0 KO everywhere on 8.6; the drain check and a benchmark on the production image against the 8.5 baseline (AGENTS.md §7); the floor raised to `^8.6` only in a minor that says so.
    

### 4. Ecosystem & business

- **EcoShield-Gateway productization** — evolving the "Audit & Rescue" gateway (its own repository, outside this monorepo) into a maintained commercial offering.
    
- **LTS execution & 1.x cadence** — policy defined at Gold (`[GOLD-02]`); execution lives here.
    

### 5. Deferred by the beta8 release audit (`[AUD-01]`, the maintainer's decisions of 2026-12-04)

Four INFO findings of the full-surface audit, moved to post-v1. Their reason and residual risk are recorded in the run's ledger (`wfl audit:status 0.1.0-beta8`). None changes behaviour or security: each is a maintainability cost, and the code stays as audited.

| Finding | Component | What | When it can land |
|---|---|---|---|
| `M-foundation-07` | `contracts` | Getter methods on validation contracts where an interface property hook fits | A contract shape change: a major (2.0), or a new interface beside the old one in a 1.x minor. |
| `M-kernel-04` | `container` | `object\|string\|null` return types that never carry a string or null | Narrowing a public return type waits for a major unless the class is final; PSR-11 lets a factory return a string, and console's compiled container calls `memoise()`. |
| `M-data-02` | `data` | Seven repositories repeat the same span/try/catch-Throwable/fail/finally wrapper 42 times | A refactor with no public change, in any 1.x release, once a shared form fits the coding rules (the beta8 fix-check found none). |
| `M-data-04` | `data` | `JsonFileRepository` and `KeyValueRepository` exceed Mago's class thresholds | A refactor with no public change (split under the thresholds), in any 1.x release. |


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
