---
title: "Waffle Ecosystem Roadmap: (RC 1)"
date_created: 2026-06-07
date_updated: 2026-12-16
type: project
status: pending
tags:
  - project
  - roadmap
  - waffle
  - release
aliases: []
---
# 🧇 WAFFLE-COMMONS — RELEASE CANDIDATE ROADMAP 1.0.0-RC1

> **Status:** Pending Validation — Draft
> 
> **Target Tag:** February 2027, after the beta8 tag (January 2027) and a pause · **Soak window:** tag → tag + 4 weeks or more — set 2026-12-28 by the maintainer; re-planned 2026-12-16 (then late January 2027 at the earliest), when the beta8 validation moved into January (`Roadmap_Beta8.md` D2); before that, January 2027 (~7 January, soak to ~4 February), re-dated 2026-12-05, when the beta8 tag was set to Tuesday 29 December 2026; earlier December 2026 (~12 December, soak to ~9 January), re-dated 2026-09-06 for the one-month train slip, then 2026-10-21 for the one-week beta7 slip (tag 5 November 2026); see `Roadmap_v1_Master.md`
> 
> **Core Mandate:** Prove that nothing needs changing. An RC adds **zero** features — it certifies the beta8 freeze under real conditions. If RC1 needs anything beyond a bug fix, that work was beta8's and the freeze date moves; it does not leak into the RC.
> 
> **Versioning:** tagged `1.0.0-RC1` (not `0.1.0-RC1`) — the RC certifies the v1 API and must order correctly for Composer. Branch: `pre-release/1.0.0-RC1` in every component.
> 
> **Schedule guard (added 2026-09-08):** the ≥4-week soak — not the tag — is the binding constraint. *Set 2026-12-28:* the tag and the soak start together in February 2027, so Gold stays March 2027 at the earliest. *Re-planned 2026-12-16:* no measurement VM could be provisioned before January, so the beta8 tag follows the January runs (`Roadmap_Beta8.md` D2), and the RC1 tag also waits for RC-04's VM: late January 2027 at the earliest, Gold March 2027 at the earliest. *Re-dated 2026-12-05*, when the beta8 tag was set to Tuesday 29 December 2026: **a late-February 2027 Gold requires the `1.0.0-RC1` tag by ~7 January 2027**. The soak clock starts at the tag and ends ~4 February, which leaves February for the Gold wave. Earlier, a January 2027 Gold required the tag by ~December 12, 2026 (*re-dated 2026-10-21* from ~December 5, after beta7 moved to 5 November and beta8 to ~3 December), with a soak over the year-end holidays to ~9 January and no slack. Two facts belong in the plan rather than in the retrospective — incident response must be staffed for the whole soak, or the soak certifies nothing (decided 2026-12-05: the harness alerts the maintainer, who checks within 12 h, holidays included, and it never restarts the app), and an RC2 trigger **restarts the four-week clock**, putting Gold about five weeks later (early April 2027). If beta8 (January 2027 since the 2026-12-16 re-plan) slips — a failed 72 h soak alone adds about 4 days — RC1 and Gold slip by the same amount: **the soak is never shortened to recover a date.**

## 🏁 AXE 1: FREEZE CERTIFICATION

### `[RC-01]` Beta8 Exit-Gate Re-Verification

- Re-run the entire beta8 freeze exit checklist on the RC1 tree. Any failure is a freeze regression → fix is the only permitted change.
    

### `[RC-02]` Deprecation Removal

- Delete every symbol beta8 deprecated. v1.0 ships with zero deprecated code. Skeleton, workspace, Academy, and EcoShield-Gateway must compile and pass against the post-removal tree.
    
- *Amended 2026-12-05:* the removal check searches both markers: the native `#[\Deprecated]` attribute, and the `@deprecated` docblock, which beta8 uses where the attribute is fatal (classes, interfaces, enums, properties) or never fires (interface methods). The list is the BC ledger's (§4.C, §10) and `BC-POLICY.md`'s; it includes `[SPK-02]`'s reactive surface, with the S-A10-06 fix (`Roadmap_Beta8.md` AXE 1).
    
- *Amended 2026-12-28:* the list also holds the compiled container and the route export (RFC-019): console's two compile commands with their compiler and exception, contracts' two container interfaces, `Container::classDefinitions()` and `memoise()`, `SecureContainer::classDefinitions()`, and the export half of `RouteTrie`. **One piece carries neither marker**, because the kernel itself builds it: waffle's `CompiledContainerLoader`, removed by name, with its call in `AbstractKernel::configure()` and the `waffle.paths.compiled_container` key. `WAFFLE_AOT` stays, for the compiled normalizers.
    

### `[RC-03]` Final Packaging Pass

- Every component's `composer.json`: PHP `^8.5.14` constraint (amended 2026-12-05 from `>=8.5`, then 2026-12-28 from `^8.5.13`: the floor since S-A03-04, kept in `.php-floor` and moved by `wfl php:floor`; per the BC ledger §10.5, a 1.x minor may raise it, or require a new extension, when announced), inter-component constraints pinned to `^1.0@RC` then `^1.0`, license/authors/description/keywords complete, `support` links live.
    
- README + CHANGELOG finalized per component (the per-component release branches carry exactly this).
    
- SemVer strict officially starts at the `1.0.0` tag; `BC-POLICY.md` linked from every README.
    

## 🛡️ AXE 2: PRODUCTION SOAK — ECOSHIELD-GATEWAY

### `[RC-04]` Four-Week Gateway Soak (success indicator #4)

- EcoShield-Gateway runs the full Strangler-Fig scenario on RC1 continuously for ≥4 weeks: production-like traffic profile, chaos injections (upstream outages → breaker behavior, Redis restarts → limiter/queue recovery, rolling restarts → drain correctness).
    
- **Pass:** zero critical incidents, zero memory drift, SLOs held (below). This soak **is** the v1 adoption criterion (replaces Sentinel).
    
- **SLOs (`[X-RC1-SLO]`, D13), set on 2026-12-05 before any soak data existed.** Every 24 h window holds all four:
    - served routes (the ones the gateway serves itself): p99 < 30 ms and p95 < 15 ms;
    - proxied routes (relayed to the legacy application): p99 < 50 ms;
    - zero 5xx made by the gateway outside the fault injections and the 60 s that follow each one;
    - zero criticals.

  The error budget is zero: a single gateway-made 5xx outside those windows breaks the SLOs, and the soak does not pass.

- *2026-12-16:* its machine is open. Beta8's runs moved to client-like VMs (`Roadmap_Beta8.md` D4); RC-04's machine is decided when its VM is provisioned.
- *2026-12-28:* a client VM and a generator of its own, the same pair as beta8's campaign, from February 2027.
    

### `[RC-05]` Launch-Asset Benchmark Re-Run

- Re-run the beta8 FinOps benchmark (`[GATE-03]`) on the RC bits — published launch numbers must come from the RC, not a beta.
    

## 🔁 AXE 3: RELEASE REHEARSAL

### `[RC-06]` Wave Dry-Run Discipline

- Full release-wave rehearsal on the RC tag: the umbrella tag pushed, which runs the dry run on the pushed tag, then the LIVE wave, dispatched on that tag with `dry_run=false` (D15, decided 2026-12-05; until `release-wave.yml` carries it, a tag push runs LIVE). It validates Packagist metadata for every repo in the `RELEASE_INCLUDE` allow-list (27, with the four beta7 newcomers — `queue`, `openapi`, `serializer`, `testing` — since beta7), including those newcomers' first stable-channel publication.
    

## ⚠️ RC2 CONTINGENCY CLAUSE

- **RC2 is never planned — only triggered.** Trigger: a **critical** defect found during the soak (security, data corruption, crash, memory drift). Cosmetic and minor issues ride to 1.0.1.
    
- If triggered: fix + targeted regression tests only, re-tag `1.0.0-RC2`, and **restart the 4-week soak clock** (a soak interrupted by a critical fix proved nothing). This pushes Gold by ~5 weeks — acceptable; shipping the defect is not.
    

## ✅ ACCEPTANCE CRITERIA — GOLD ENTRY GATE

1. Soak completed uninterrupted: ≥4 weeks, zero criticals.
2. All components pass gates on the exact RC SHA set (no post-tag drift).
3. Wave rehearsal green end-to-end; Packagist pages verified for every `RELEASE_INCLUDE` repo.
4. Benchmark + audit reports archived; launch numbers sourced from RC bits.
5. `Roadmap_v1_Gold.md` launch checklist unblocked.
