---
title: "Waffle Ecosystem Roadmap: (Beta 8)"
date_created: 2026-06-07
date_updated: 2026-12-28
type: project
status: active
tags:
  - project
  - roadmap
  - waffle
aliases: []
---
# 🧇 WAFFLE-COMMONS — ECOSYSTEM ROADMAP 0.1.0-beta8

> **Status:** Current — kicked off on 2026-11-20: the release branches were cut that day and the day-0 decisions recorded (see *Kickoff state & carry-overs* below). The scope is the five axes plus seven carried items, partly set by the beta5 spike outcomes and the beta7 retrospective. On 2026-12-05 the maintainer took every decision still waiting (the decisions interview, `Log_Beta8.md`): the tag date (D2), the three spike verdicts (AXE 1), the `[FRZ-01]` calls, the kickoff's open D10 to D15, and two delta runs for D8. On 2026-12-16 the maintainer re-planned the validation (an interview, `Log_Beta8.md`): no measurement VM can be provisioned before January, so the tag moves after the January runs (D2), client-like VMs replace D4's hosts for every beta8 figure (D4, D5, `[GATE-03]`), and RC1 and Gold move with it. On 2026-12-28 the maintainer set the day of the first VMs, Friday 8 January 2027, and took the last decisions the soak waited on (an interview, `Log_Beta8.md`).
> 
> **Target Release:** **January 2027, about Monday 18**: the tag follows the January measurement runs, about ten days after the first measurement VMs, created on the evening of Friday 8 January (set 2026-12-28; re-planned 2026-12-16, D2 in the kickoff decisions below: no measurement VM can be provisioned before January). The formal runtime-final is Sunday 10 January, the eve of the shakedown. Before that: **Tuesday 29 December 2026** (decided 2026-12-05), with runtime-final on Tuesday 22 December, the 72 h soak from Wednesday 23 to Saturday 26 and the exit-gate check on Sunday 27 and Monday 28; earlier, not before ~8 December (decided 2026-11-20; it was ~3 December), the date to be set at the audit's triage, with planning on a central case of about 21 December; and earlier, re-dated on 2026-10-21 from November 2026: beta7 tagged on 5 November and the freeze keeps its four weeks (see `Roadmap_v1_Master.md`). **The last feature release before v1**: the tag of beta8 *is* the feature freeze.
> 
> **Core Mandate:** Resolve every open decision, soak every deep change, freeze the public API, and re-audit the final security surface. A beta exists to change things; after beta8, nothing changes except bug fixes.
> 
> **Commitment Tiers:** Everything in this roadmap is must-ship — by definition, anything that slips here slips out of v1 entirely (to the post-v1 backlog), not to RC1.

## 🧰 KICKOFF STATE & CARRY-OVERS (2026-11-20)

### Where the release starts

- **Branches:** `pre-release/0.1.0-beta8` was cut on 2026-11-20 at 15:57 CET in 33 repositories: the umbrella, the 30 submodules, and academy's `labs` and `sandbox` (academy's `obsidian` joins only if beta8 edits it). Each branch starts at its repository's `origin/main`, every gitlink matching; `Log_Beta8.md` lists the 33 starting commits. Nothing is pushed yet (see the decisions below).
- **The starting tree:** umbrella `e1db37d`. Everything had reached `main` through merge commits, CI green: the release-audit tooling (monorepo#12), the workspace's dev stack (workspace#19, #20), waffle-cockpit 0.6.2 and the scripts' fallback fix (monorepo#13 to #15), and the sandbox's Mago alignment (sandbox#3, academy#4, monorepo#16). The weekly fresh-install run is green on `b555697` (run 44703671002); the next scheduled one is on 2026-11-23.
- **Code work:** none yet in the components since the beta7 tag. The pilot's 31 findings are open (see `[AUD-01]`).
- **Toolchain at the cut:** beta7's, as refreshed on 2026-11-02 (`Roadmap_Beta7.md`): igor-php 0.10.1 (`.igor-version`), TruffleHog v3.99.7 in `component-template`. The updates are decided under `[X-TOOLCHAIN]`.
- **Dependabot (the maintainer's rule, 2026-11-20):** every Dependabot PR is closed with a comment, and its update is resolved in the `pre-release/0.1.0-beta8` branches; none is merged into `main`. 28 PRs and `testing#6` were closed on 2026-11-20.
- **Measurement:** no dedicated host or load generator exists yet, and the workspace has a dev image only. A laptop measures no capacity and holds no multi-day soak (AGENTS.md §7): see `[X-PREREQ-INFRA]`.
- **Release log:** `Log_Beta8.md` is kept step by step from the kickoff on, instead of being written on release day. The maintainer asked for detailed tracks of this release, the contract freeze (2026-11-20).

### Decisions at the kickoff (2026-11-20)

The maintainer accepted the kickoff plan's day-0 recommendations. The plan stays local (`project_system/Notes/beta8-kickoff/`, git-ignored) because it schedules unfixed findings; its decision numbers are given for reference. Still open, each before the step it gates: D10 (tests and tooling after the tag, by the triage), D11 (the spike verdicts' evidence), D12 (the `[FRZ-01]` calls, among them the `[X-RETRY-CEILING]` values), D13 (the RC1 SLOs, by the triage) and D15 (the wave's dry-run order). **All five were decided on 2026-12-05:** D10 under `[X-DEMO-HYGIENE]`, D11 in AXE 1, D12 under `[FRZ-01]` and `[X-RETRY-CEILING]`, D13 under `[X-RC1-SLO]` and D15 under `[X-WAVE]`. The same interview set D2's date, split D8's delta run in two (`[AUD-01]`) and sized D14's database-path measurement (`[X-DB-PATH-GAP]`).

- **The tag date (D2): Tuesday 29 December 2026, set on 2026-12-05.** At the kickoff: not before about 8 December 2026.
  - Why not 3 December (2026-11-20): the work needs about 50–110 five-hour agent windows (central ~72) against about 25–38 before 3 December. The 72 h soak had to start by 30 November to end before 3 December, and no machine exists for it. Exit gate #5 had no path before the tag (D1).
  - The date itself was to be set at the audit's triage (about 26–28 November) and recorded in one umbrella commit: here, in the `Roadmap_v1_Master.md` train table and in AGENTS.md §5b, which kept "~3 Dec" until then.
  - Planning assumed the central case, a tag about 21 December. Per the master roadmap's corollary, RC1 and Gold move by the same amount (central case then: RC1 about 30 December, Gold about mid-February 2027), and the ≥ 4-week RC1 soak runs through January.
  - 2026-12-04 (D17, the maintainer): no days away until the tag, and more than an hour each weekday. The date still waited on the soak machine (D4).
  - **2026-12-05, the maintainer, at the decisions interview: the tag is Tuesday 29 December 2026.**
    - How it was set: the triage decided the audit's findings on 2026-11-22 without the date, which then waited on the soak machine (D4), settled on 2026-12-04 as hourly VMs. Four dates were put to the maintainer: Wednesday 16 December; Tuesday 22 December with a fallback to 5 January, the recommendation; Tuesday 29 December; Tuesday 5 January 2027. The maintainer chose Tuesday 29 December, a week of slack more than 22 December.
    - The schedule: runtime-final (every change to runtime behaviour landed) by Tuesday 22 December; the soak's shakedown on Tuesday 22; the 72 h soak from Wednesday 23 to Saturday 26; the exit-gate check on Sunday 27 and Monday 28; the tag on Tuesday 29. A runtime change after runtime-final voids the soak, and a failed soak (a fix, a new shakedown, 72 h again) adds about 4 days.
    - RC1 and Gold move by the same amount: RC1 about 7 January 2027, its ≥ 4-week soak to about 4 February, Gold about late February 2027. The CHANGELOG stamp stays `2026-12`.
    - Recorded in one umbrella commit: here, the `Roadmap_v1_Master.md` train table, `Roadmap_RC1.md`, `Roadmap_v1_Gold.md` and AGENTS.md §5b. The 33 `0.1.0-beta8` milestones take 2026-12-29 as their due date (a GitHub change, made apart from this commit).
  - **2026-12-16, the maintainer, at the validation re-plan: the tag moves after the January runs.**
    - Why: no measurement VM can be provisioned before January (the maintainer's constraint; the free options were checked that day). Three exit-gate points need the runs: #1 through SPK-01's figure, #3 the soak and #5 the gateway benchmark. Beta8 tags only when all seven hold, and the soak is never shortened, so the tag follows the runs. The other option put to the maintainer, a 29 December tag with those points moved to RC1's entry gate, was not taken.
    - The schedule, from the first measurement VM: runs a (`[SPK-01]`), b (D14) and `[GATE-03]`'s baseline; then the formal runtime-final, the soak's shakedown, the 72 h soak and the exit-gate check; then the tag, about ten days after the first VM. That day is not known yet, so the roadmaps give the month only: January 2027. A first VM after about 20 January puts the tag in February.
    - Runtime changes still aim to land by Tuesday 22 December, so the holidays stay free and the January VMs never wait on code. The formal runtime-final is the eve of the January shakedown, after SPK-01's figure; a runtime change after it voids the soak, as before.
    - RC1 and Gold move with it: the RC1 tag follows the beta8 tag once RC-04's VM is provisioned, late January 2027 at the earliest, and Gold is March 2027 at the earliest. The CHANGELOG stamp becomes `2027-01` at the tag (the headings read `2026-12` today). The 33 milestones keep 2026-12-29 until the tag's day is known (a GitHub change, made apart).
    - Recorded in one umbrella commit: here, the `Roadmap_v1_Master.md` train table, `Roadmap_RC1.md`, `Roadmap_v1_Gold.md`, AGENTS.md §5b and `Log_Beta8.md`.
  - **2026-12-28, the maintainer, at the pre-soak interview: the first VMs are created on the evening of Friday 8 January 2027.**
    - The schedule: runs a, b and c's baseline over the weekend of 9 and 10 January; the formal runtime-final on Sunday 10; the shakedown on Monday 11; the 72 h soak from Tuesday 12 to Friday 15; the exit-gate check over the following weekend; the tag about Monday 18 January. Nothing is shortened to hold a date: a fix the shakedown asks for, or a failed soak, moves what follows it.
    - RC1 starts in February 2027, its tag and its soak together: the maintainer takes a pause after the beta8 release. Gold stays March 2027 at the earliest.
    - Claude runs the commands on the VMs over SSH, with a key made for these machines only. The maintainer creates and deletes them.
- **Exit gate #5 (D1): a gateway production image built from the local beta8 tree.**
  - The conflict: the gateway's production image installs releases from `composer.lock`, so it cannot build on an unpublished beta8, and every published number must come from a production image.
  - The decision: a production-image variant that installs a clean export of the recorded beta8 commit set and records the umbrella SHA, documented in the gateway's `CONTRIBUTING.md` and the `ecoshield` skill. GATE-03 and the gateway half of STAB-01 then run on production images before the tag. After the wave the gateway is re-locked on Packagist, and a short confirmation run precedes its 0.3.0 tag.
  - The fallback, if the build path does not work by the soak's shakedown: a dated amendment of exit point #5, and of `[STAB-01]` for the gateway stack, accepting a not-for-publication report measured on the frozen pre-release code. The publishable numbers then come from a re-check on Packagist before the RC1 tag, on a host other than RC-04's.
- **The gateway's 0.3.0 (D3):** the scope is decided.
  - 0.3.0: the `/healthz` and `/readyz` probes, the drain, metrics (adding a telemetry package), a per-step warm-up in the ladder, the one-circuit-per-origin watch, the build path above, its pins aligned with beta8, an `[Unreleased]` section and the stale docs.
  - With it: its bench and harness off the laptop, its share of `[STAB-01]`, and `[GATE-03]`.
  - Development starts on the pre-release through the development overlay, as 0.2.0 did on the local beta7 tree. The gateway is a released artefact: its work starts when the maintainer asks for its branch.
  - **Asked 2026-12-04** ("go now"): `pre-release/0.1.0-beta8` is cut from the gateway's `main`; the audit's gateway findings are fixed there in batches, the most severe first, and the gateway moves onto beta8. Its commits stay local until the maintainer asks for a push.
- **Measurement machines (D4):** two dedicated hosts and a separate generator, never the laptop (`[X-PREREQ-INFRA]`).
  - Host 1 runs STAB-01, then RC-04.
  - Host 2 runs GATE-03's subjects, any SPK-01 re-measure and later RC-05, which never shares the soak host.
  - Generator G drives host 2 from another machine: the gateway's method requires a separate generator for any throughput figure.
  - Transfers to the machines go by digest or `git bundle` over a private channel, on the maintainer's request.
  - **2026-12-04, the maintainer: no dedicated machines; hourly VMs, for the runs only.** Each run gets a VM with the specs above, created for it and deleted after it: about 4 days for STAB-01, about a day for GATE-03, and four weeks or more for RC-04, which is never shortened. The maintainer creates and pays for them, from setup steps written for each run (`bench/VM-SETUP.md`). Never the laptop.
  - **2026-12-16, the maintainer: client-like VMs replace host 1 and host 2 for every beta8 figure.** The measurements describe the machines clients run, rather than an ideal host.
    - The baseline: one client VM with 2 dedicated vCPU and 4 GB, holding the whole subject stack as a client's single server does. Generator G keeps its spec (4 dedicated vCPU, 8 GB) on the subjects' private network, and drives every run, the soak included: a k6 on a 2 vCPU client VM would take the subject's cores. No CPU sets.
    - Run a (`[SPK-01]`): the baseline. Run b (D14): the baseline, and PostgreSQL on a VM of its own. Run c (`[GATE-03]`): the baseline gates the tag; eight single changes follow, beside or after the soak and never on its VMs, before the gateway's 0.3.0: 2 vCPU / 8 GB, 4 vCPU / 8 GB, shared cores at 2 / 4 and at 4 / 8, PostgreSQL on a VM of its own, containers with limits under compose and under Kubernetes, and the shipped settings without the overrides. Run d (`[STAB-01]`): the baseline, one client VM per stack, both driven from G.
    - Shared-core VMs record their steal time as part of what they measure; G and the dedicated VMs keep the zero-steal check.
    - Each VM still exists for its run only. The setup steps (`bench/VM-SETUP.md`) and the harnesses get a client-like mode before the January runs. RC-04's machine is decided when its VM is provisioned.
  - **2026-12-27, the maintainer: the whole campaign, on one pair of VMs per project.** The framework and the gateway each get a client VM (2 dedicated vCPU, 4 GB) and a generator of their own (4 dedicated vCPU, 8 GB), so that the two measure side by side and neither waits for the other. A database VM joins run b for its second half.
    - A measured machine builds nothing and clones nothing: the images are built at home from the commits the umbrella records, rehearsed, then sent. The runs therefore no longer need the push planned under D6 below.
    - Ember records FrankenPHP's own view of the workers in run c, the rehearsal and the soak. It never decides a verdict.
- **Soak method (D5):**
  - The workspace soaks on its own production image. A skeleton fallback would lose `queue` and `serializer`, and with them the queue-worker endurance.
  - The production compose runs with two recorded overrides: `MAX_REQUESTS` above the run's total, and the limiter's thresholds above the offered rate. The rate is 300 rps per stack.
  - The leak evidence: the pool gauges, the client counts and the fd counts, plus `ConnectionTracker` through a soak-only toggle.
  - GATE-03's Scenario B reports the soak's 60/30/10 mix, plus `dbread` against `legacydb` for continuity with 0.1.1. The gateway gets more than 2 vCPU.
  - **2026-12-16, on client-like VMs (the maintainer):**
    - Every baseline and the soak keep the two recorded overrides. Without them, recycling hides leaks, and the limiter, not the VM, sets the breaking point. The shipped settings without the overrides are one of `[GATE-03]`'s single changes.
    - The simulated legacy's PHP-FPM pool is sized to its VM, as a client's would be; the gateway keeps its shipped `WORKER_COUNT`.
    - The rate is no longer 300 rps per stack. Each stack runs at half the breaking point measured on its client VM before the soak (the gateway's from `[GATE-03]`'s baseline; the workspace's from run a, or from a ladder in the shakedown), and the record states the share and the rate.
    - *2026-12-28, the maintainer:* the breaking point is the highest rate the VM holds with no failed request, none dropped and no growing queue, while the generator still has CPU to spare. The response times are published at every rate.
    - *2026-12-28, the maintainer:* the alerts reach a phone through ntfy, tested before the shakedown.
    - The gateway no longer gets more than 2 vCPU: it shares its client VM's two cores with the legacy, PostgreSQL and Redis.
- **Pushes (D6):**
  - The first push follows the toolchain wave and carries only its commits (`queue` and `serializer` stay local), so draft PRs can prove the new CI.
  - Every later commit stays local until about two working days before the tag: a public branch would show every fix diff.
  - **2026-12-04, the maintainer: "push everything".** Every repository's commits up to that day were pushed (`Log_Beta8.md`, 2026-12-04). The gateway's branch is not included: it stays local until asked.
  - **2026-12-05, the maintainer: one more push, before the soak.** Every framework repository, never the gateway, is pushed once the runtime code has landed and before the soak's test run (about Tuesday 22 December when set; since the 2026-12-16 re-plan, before the January shakedown), on the maintainer's word then: the soak and benchmark VMs clone the framework from GitHub (`bench/VM-SETUP.md`). If SPK-01's measurement needs newer code earlier, that push is asked for separately.
  - **2026-12-28, the maintainer: "commit and push everything".** That push: every framework repository, 151 commits. The gateway's branch stays local until its 0.3.0.
    - *2026-12-27:* the VMs no longer clone anything (D4 above), so the runs do not wait for this push. It stays on the maintainer's word.
  - The umbrella's `main` is frozen from the cut. The one exception is a newcomer-path fix after a failed fresh-install run, merged into the branch on request.
- **The toolchain (D7):** `[X-TOOLCHAIN]` below. **The audit (D8, D9):** `[AUD-01]` below. **The carried items (D14):** the seven below.

### Carried over — schedule these alongside the axes

Seven items the roadmap did not hold, from `Retro_Beta7.md` §6 and `Log_Beta7.md` §4, or found at the kickoff:

- **`[X-RETRY-CEILING]` A ceiling for `RetryPolicy`'s back-off cap and retry budget** (`Retro_Beta7.md` §6; S; before the tag).
  - `RetryPolicy` rejects a back-off cap and a retry budget above a documented ceiling, as it already does below its floor. Tests and RFC-024 are updated.
  - Also decide whether retrying an upstream 429 is intended (a report-only `[GATE-02]` observation).
  - Depends on `http-client`, contracts first if the policy contract changes, and `[FRZ-01]`. The ceiling values are the maintainer's (D12).
  - *Decided 2026-12-05 (D12; BC ledger §8.1 and §10.2):*
    - `RetryPolicy`: public `MAX_ATTEMPTS` = 10, `MAX_DELAY_MS` = 60 000 and `MAX_BUDGET_MS` = 120 000, enforced in its hooks, and base ≤ cap ≤ budget checked in the constructor. The shipped values fit (base 100 ms, cap 2 000 ms, budget 15 000 ms). http-client's `RetryingClient::MAX_BUDGET_MS` becomes redundant: deprecated, removed at RC1.
    - Retrying an upstream 429 is intended: RFC-024 is to say so in a new decision 5, and the template apps' `app.yaml` comments follow, in French.
    - `CircuitBreakerPolicy`: `MAX_HALF_OPEN_TRIALS` = 10, and its 3 600 s literals become the public `MAX_WINDOW_SECONDS` and `MAX_COOL_DOWN_SECONDS`; `minimumCalls` stays unbounded.
    - A configuration above a ceiling, or out of order, then fails at boot.
- **`[X-DB-PATH-GAP]` The database-path gap against Engine D** (`Retro_Beta7.md` §6; M).
  - A benchmark-gate record explains the gap the beta7 `[CARRY-02]` run showed: 0.3–0.4 ms at the median at 50–100 rps, p99 up to 0.8 ms. It is measured on the production image with run-unique series. The gap is then closed by an internal change or documented as a known gap.
  - Beta8 documents it. The diagnosis runs on host 2 only if a slot is free while STAB-01 and GATE-03 are not using it.
  - *Decided 2026-12-05 (D14):* about 3–4 more hours on GATE-03's host-2 VM and generator G measure Engine A against Engine D (the same per-request work in Symfony) on production images. Beta8 publishes the gap as measured, its cause unknown: the item's second outcome, a documented known gap.
  - *Amended 2026-12-16 (D4):* measured on the baseline client VM driven from G, and again with PostgreSQL on a VM of its own.
- **`[X-TOOLCHAIN]` Toolchain decisions before the freeze** (`Retro_Beta7.md` §6, `[CARRY-05]`; decided 2026-11-20).
  - Predis `^3.7.1` in `cache` before the freeze, with the `breaking` label and an upgrade-guide line: apps that pin predis ^2 will conflict. It is the deferred major, not a security fix.
  - PHPUnit 12.5.45 for v1. `testing` requires `^12.5`; 13.4 waits for a 1.x minor that widens it to `^12.5 || ^13.4`, together with the test rewrites.
  - psalm 6.20.13. 6.21.0 came out on 2026-11-20, and its changelog touches monorepo autoloading.
    - *Reopened 2026-12-05 (the maintainer):* psalm 6.21.4 replaces 6.20.13 in 28 repositories, the 25 libraries, component-template, skeleton and workspace (`^6.21`, locked at 6.21.4 where the lock is tracked), every gate green (umbrella `e5488a5`).
  - TruffleHog v3.100.0, with the action's `version:` input, in every workflow.
    - *2026-12-04:* TruffleHog v3.100.1 (umbrella `2509153`), and Mago 1.61.0 in every repository with native fixes, on the maintainer's word (`Log_Beta8.md`, 2026-12-04).
  - igor-php: 0.11.0 is measured in Docker first. The maintainer then adopts it, or keeps 0.10.1 for beta8, from the figures; every pin moves together (`wfl ci:check` clean). Every `igor.json` gets `Psr\` back among its safe namespaces.
  - Dependabot: the rule above.
- **`[X-PREREQ-INFRA]` Measurement machines and the 72 h harness** (found at the kickoff; a prerequisite of STAB-01, GATE-03 and RC-04; the maintainer provisions them).
  - Host 1: 16 dedicated vCPU, 32 GB RAM, 250 GB SSD. Both stacks on disjoint CPU sets, each with its own k6 on cores of its own. Booked through the RC1 soak, always on at the RC1 tag, with incident response staffed over the holidays.
  - Host 2: 12 dedicated vCPU, 32 GB RAM, 100 GB SSD. Generator G: 4 dedicated vCPU, 8 GB RAM, on host 2's private network.
  - All three: Linux x86_64, Docker Engine with compose v2, cgroup v2, one pinned k6 version, dedicated CPUs with SMT siblings kept in the same set, and synchronised clocks.
  - The 72 h tooling: result rotation, periodic analysis, alerting, and a shakedown run of several hours. A production image for the workspace. `MAX_REQUESTS` pinned and recorded.
  - *Decided 2026-12-05:* the harness alerts the maintainer, who checks within 12 h, holidays included (the beta8 soak runs over Christmas); it never restarts the app, since a restart would hide a leak. The RC1 soak's VM stays up four weeks or more. The maintainer requests the VM quota on Monday 7 December.
  - *Amended 2026-12-16 (D2, D4):* client-like VMs replace host 1 and host 2 for beta8; G keeps its spec. The tooling gains a client-like mode before the January runs: no CPU sets, the soak's two k6 on G, and the gateway's runs driven from G. The beta8 soak no longer runs over Christmas; the alerting rule stays. The quota request follows the client-like sizes.
  - *Amended 2026-12-27 (D4):* one generator per project. The tooling is written for both projects and tried end to end on a laptop, a function check and never a figure (`Log_Beta8.md`, 2026-12-28); the machines remain to be provisioned.
- **`[X-WAVE]` Beta8 release mechanics** (M).
  - The branches: cut on 2026-11-20 (above).
  - CHANGELOG headings `## [0.1.0-beta8] — 2026-12`. `Log_Beta8.md` is kept from the kickoff on, and `Retro_Beta8.md` follows.
  - `wfl pre-release --all` READY, the audit gate included.
  - The dry-run order (D15): a tag push always runs LIVE, so as wired, a dry run on the pushed tag cannot come before LIVE.
    - *Decided 2026-12-05 (D15):* a tag push runs the wave's DRY run on that tag, and the LIVE wave runs only from a `workflow_dispatch` of `release-wave.yml` with `dry_run=false` on the pushed tag. It is one change to the workflow's `DRY_RUN` expression, first used on beta8; a stray tag push then publishes nothing. Until that change lands, a tag push still runs LIVE. AGENTS.md §5b and §6, `[RC-06]`, the master roadmap and `Roadmap_v1_Gold.md` follow.
      - *Landed 2026-12-09:* umbrella `f900774` (local until the umbrella push), held by `wfl ci:check` (`63e93c2`); the release-wave skill follows the release-day order.
    - *Decided 2026-12-05:* the umbrella gets a `*.*.*` tag ruleset with no bypass. On release day the maintainer turns it off, the tag is pushed (its DRY run), the LIVE wave is dispatched, and the ruleset goes back on.
      - *Done:* `release-tags-umbrella` created 2026-12-05; its template `umbrella-tags-ruleset.json`, which `wfl rulesets:check` expects on the umbrella, 2026-12-09 (`a16da45`).
  - The umbrella tag only on the maintainer's request, with the cockpit's `releaseTag` set to `0.1.0-beta8`. Merge commits only.
- **`[X-DEMO-HYGIENE]` Leftovers from the 2026-11-04 pre-tag audit and release day** (`Log_Beta7.md` §4; M in all; which may land after the tag is decided at the triage, D10).
  - Mago on the workspace entry points (`bin/waffle`, `public/index.php`, `config/preload.php`).
  - A skeleton job in the umbrella CI matrix.
  - French for the skeleton's `.env.example` and `.gitignore` comments and its README (AGENTS.md §1).
  - `config/preload.php` no longer picks the framework's classes by a `/waffle-commons/` substring.
  - `create-project.sh`'s last message names `APP_SECRET` and `WAFFLE_AUTH_SECRET`.
  - The skeleton's dev compose no longer fixes container names and host ports.
  - A created project's tests no longer print JSON log lines.
  - `data`'s codecov/patch: 93.81 % against a 94.76 % base.
  - Reproduce, then report upstream, the dev container's `zend_mm_heap` crash on a watcher reboot.
  - *State 2026-12-05:* four are done on 2026-12-04: the created project's last message, the dev compose and the quiet test logs (skeleton, pinned at umbrella `4ebb7f8`), and `data`'s patch coverage, now 99.49 % (umbrella `280bf21`). Five are open.
  - *Decided 2026-12-05 (D10):* the skeleton's preload fix (`config/preload.php` still selects by the `/waffle-commons/` substring) lands before runtime-final. The other open leftovers, and tests, CI, scripts and docs, may follow the tag. Bug and security fixes keep shipping after it, as the freeze allows.
  - *State 2026-12-11:* the preload fix is done (skeleton `96edbf9`). `App\Preload\FrameworkSources` selects the `src/` folder of each package under `vendor/waffle-commons/`, by real path. In the dev container the old test took 6,743 of 6,817 classmap entries; the new one takes the framework's 619, and their preload without the dev packages exits 0. The workspace's preload, written on 2026-12-09 for its production image, selected 0 of 7,814 entries (Composer writes `vendor/composer/../waffle-commons/…`, which its `/vendor/waffle-commons/` test never matched): the same fix, the same day (workspace `354d100`), takes 684. Four leftovers stay open, all allowed after the tag.
- **`[X-RC1-SLO]` The RC1 soak's SLOs** (S). The maintainer's numbers, recorded in `Roadmap_RC1.md` before the RC1 tag: p99 latency per route class, an error budget (the share of 5xx outside the injection windows), and zero criticals. They are proposed before any STAB-01 data exists, so that they stay a test and not a fit: by the triage, before the soak's shakedown (D13).
  - *Decided 2026-12-05 (D13), before any STAB-01 data:* per 24 h window, served routes p99 < 30 ms and p95 < 15 ms, proxied routes p99 < 50 ms, zero 5xx made by the gateway outside the fault injections and the 60 s after each, and zero criticals; recorded in `Roadmap_RC1.md` `[RC-04]`. The error budget is therefore zero.

## 🔬 AXE 1: SPIKE RESOLUTION (BETA5 GO/NO-GO DEBT)

_The three beta5 research spikes get their final verdict. "Go" means landing the production implementation here with full gates; "no-go" means a formal cut to the post-v1 backlog, documented in the master roadmap's non-goals._

_Kickoff note 2026-11-20: the three spikes' code shipped in beta5, so each verdict is a verdict on shipped code. A go keeps it under the full Definition of Done. A no-go deprecates it in `[FRZ-02]` before the tag and removes it in RC1 (`[RC-02]`), with a `Roadmap_Post_v1.md` §2 row and a master non-goal._

_Verdicts 2026-12-05, the maintainer's (D11 sets the evidence each one records): two go, one no-go. Work a verdict brings to runtime code or the template apps lands before runtime-final (Tuesday 22 December), since a change after it voids the soak; SPK-03's tests-only vectors may land until the tag._

### `[SPK-01]` `[ASYNC-01]` Fiber-Based Deferred Task Runner — verdict

- Land (with the load-test report's throughput budget enforced) or cut. If cut, the documented alternative is `waffle-commons/queue` (beta7) for everything beyond trivial deferral.
- *Kickoff state 2026-11-20:* no gate report exists under `async/` (checked that day).
  - The verdict cites the beta5 spike report if it meets the benchmark-gate method, or re-measures.
  - A throughput budget is a throughput figure, so a re-measure runs on host 2, driven from G, and never on the laptop.
  - A go keeps `async` at its full Definition of Done: coverage floor 100.00 %, igor 0 KO.
- **Verdict 2026-12-05 (the maintainer): go, measured.**
  - Evidence (D11): a GATE-RESULT record from hourly VMs before runtime-final (Tuesday 22 December): a deferral route and a k6 scenario in the bench, on the workspace production image, which must exist first, with host 2 driven from generator G. With no figure by then, the verdict returns to the maintainer.
  - *Amended 2026-12-16 (D2, D4):* the figure comes before the formal runtime-final, the eve of the January shakedown, from the baseline client VM driven from G. The go stands until then; with no figure by then, the verdict returns to the maintainer.
  - "Throughput budget enforced" means the existing task count: `DEFAULT_BUDGET` = 64 and at most 8 drain rounds (`MAX_ROUNDS`), the bound on what `run()` drains that `BC-POLICY.md` is to state (its §8.3). No new limit in code: the measured cost per task and a sizing rule go into the async README and docs.
  - The contract rows D-001 to D-005 change PHPDoc only (BC ledger §10.1).
    

### `[SPK-02]` `[REACTIVE-01]` Reactive Write-Hook Observers — verdict

- Land (enqueue-only hooks + middleware flush, Igor-clean) or cut. If cut, SSE/Mercure remains available through explicit event dispatch.
- *Kickoff state 2026-11-20:* a go must also settle `Reactive\MutationRecord::$value`, which contracts type as `mixed`, under `[FRZ-01]`.
- **Verdict 2026-12-05 (the maintainer): no-go, re-added in 1.1.**
  - Why: a product call. The written go bar is met (enqueue-only hooks, igor clean), but no subscriber has ever been served (the template apps write the frames to STDOUT and to a log), and a symbol added in 1.1 is free, while one removed after the tag waits for 2.0.
  - `[FRZ-02]`: `@deprecated` on the four contract symbols (`#[Broadcast]`, `BroadcastBufferInterface`, `BroadcastTransportInterface`, `MutationRecord`; BC ledger D-127 to D-132) and on waffle's `RequestBroadcastBuffer`, `SseBroadcastTransport` and `BroadcastFlushListener`.
  - Before runtime-final: the template demos leave with their wiring (skeleton's `OrderStatus` and `ReactiveDemoController`, workspace's `LiveOrder` and `BroadcastDemoController`), and so do the broadcast docs.
  - `[RC-02]` deletes the surface, the S-A10-06 fix included. `MutationRecord::$value` keeps its native `mixed` through beta8 and leaves with the class, so v1.0 has none; the kickoff question above lapses.
  - Until 1.1, SSE goes through explicit event dispatch. `Roadmap_Post_v1.md` §2 holds the 1.1 row (a hub-tested design), and the master roadmap's non-goals say so.
    

### `[SPK-03]` `[AUTH-01]` WebAuthn / Passkeys — verdict

- Land (contracts + `web-auth/webauthn-lib` adapter, W3C test vectors green, security-audit gate passed) or cut to post-v1. **A half-implemented authentication scheme does not ship in a v1.**
- *Kickoff state 2026-11-20:* beta5 accepted a deviation: a self-signing fixture runs the full ceremony instead of the literal FIDO conformance vectors (`Roadmap_Beta5.md`).
  - The verdict either re-accepts that deviation in writing, or adds the literal vectors, which is test-only work.
  - It comes after `[AUD-01]` has covered `auth` and its findings are decided.
- **Verdict 2026-12-05 (the maintainer): go.**
  - Evidence (D11): the literal W3C test vectors, as tests, before the tag. If they are not in by the closing pass, a dated amendment here makes the beta5 fixture the go criterion. The audit's WebAuthn findings are settled: S-WA-01, -02, -04 and -05 and S-W1-03 fixed and fix-checked, S-WA-03 accepted on 2026-12-04.
  - WebAuthn Level 3's backup flags are not modelled in v1.0. `BC-POLICY.md` says so, and the docs and the verifier's docblock name the check this skips, "backup eligibility unchanged". 1.1 may add an optional interface on the stored credential (`Roadmap_Post_v1.md` §6).
  - Moved to contracts before the tag: `SignCountCompareAndSetInterface` and `WebAuthnRegistrationStoreInterface` (auth deletes its unreleased copies), `WebAuthnChallengeStoreInterface` (auth's becomes a deprecated empty `extends`, removed at RC1) and the ceremony header constant, `'X-Wfl-Webauthn-Ceremony'` (auth aliases it).
  - The value interfaces keep their getter methods (M-foundation-07 stays post-v1). Both `toArray()` methods return `array<string, scalar|array|null>` with `@throws`. D-026 to D-040 as written, without any "call-only" wording (BC ledger §10.1).
- **Evidence 2026-12-11 (D11 met, tests only):** auth `48979c3` runs the literal vectors of WebAuthn Level 3 §16 (the W3C Recommendation of 25 August 2026) through `WebAuthnLibAdapter`, in `WebAuthnW3cTestVectorsTest` (11 tests). No amendment is needed: the beta5 fixture no longer stands in for the vectors.
  - 16.2 (ES256, no attestation) and 16.6 (a 1023-byte credential id) register, then authenticate with the credential their registration produced. 16.5 (a ceremony in a cross-origin iframe, with `topOrigin`) is refused.
  - Eight refusals each change one thing against 16.2: the challenge and the user-verification requirement in both ceremonies, the RP ID and the origin at registration, the signature and the signed authenticator data at authentication.
  - The examples with an attestation statement (16.3, 16.7 to 16.16) are outside the adapter's scope: it verifies the `none` format only. Example 16.4: see the next bullet.
  - auth's gates: `composer mago` clean, `OK (484 tests, 6898 assertions)`, 99.65 % of statements covered, igor 0.11.0 0 KO.
- **16.4, decided and fixed 2026-12-11 (the maintainer's call that night; LOW, auth, S):** auth `2a2587a`, before runtime-final. `WebAuthnW3cTestVectorsTest` runs 16.4 and 16.5 at registration and at authentication (15 tests), and the five new tests failed on the code before the fix. auth: `wfl dod auth` pass (Mago clean, `OK (488 tests, 6918 assertions)`, 99.65 %, igor 0 KO, `composer audit` clean), SEC-03 clean. The docs follow: documentation `3e7adea`, contracts `0e8572a` (BC-POLICY §8.3).
    

## 🧊 AXE 2: API FREEZE (THE CENTRAL DELIVERABLE)

### `[FRZ-01]` Contracts BC Review

- **Specification:**
    
    - Exhaustive review of every interface, DTO, enum, and attribute in `waffle-commons/contracts` — each one is either confirmed (frozen for all of v1.x under strict SemVer) or fixed **now**.
        
    - Checklist per symbol: final naming, parameter/return types explicit (beta4 `[ARCH-01]` bar), no leaked implementation details, PHPDoc contract semantics (preconditions, failure modes) complete.
        
    - Produce `contracts/BC-POLICY.md`: what is covered by the BC promise (interfaces, DTO shapes) and what is not (internal classes, `@internal` markers).

    - *Kickoff state 2026-11-20 (counted that day):* `contracts/src` holds 195 PHP files in 35 top-level namespaces.
        - 26 lines in 17 files carry `mixed`, each to be resolved or justified. Among them: `ContainerInterface::get` (PSR-11), `VoterInterface::decide`, `SubjectResolverInterface::resolve`, `ViolationInterface::getInvalidValue`, `StampedeProtectionInterface::compute` and `Reactive\MutationRecord::$value`.
        - Also in scope: whether to mark `@internal` the beta7 classes that no public signature exposes (`Log_Beta7.md` §4).
        - `BC-POLICY.md` does not exist yet. Zero TODO/FIXME already holds.
        - Fixes ripple to the consumers in the same wave: `wfl sync:contracts`, then each consumer's gates.
    - *State 2026-12-05:*
        - The review ran on 2026-12-04 over the 195 files: 265 rows, 169 of them decisions for the maintainer, merged with the `[FRZ-03]` inventory into `project_system/Logs/BC_Ledger_Beta8.md`.
        - The maintainer decided every row on 2026-12-05 (D12): its §4 as written, plus its §10 answers. Among them: `ContainerInterface::get()` returns `object`; no `mixed` stays in contracts except where PSR-16 and PSR-6 declare it natively (the cache contracts extend them) and in the deprecated `MutationRecord::$value`, which leaves with its class at RC1; one exception root, `WaffleExceptionInterface`; the queue's `acknowledge()` and `release()` return `bool`; the `[X-RETRY-CEILING]` values. Ledger commit: umbrella `a49ee30`.
        - The contracts wave started the same day: contracts first, then `wfl sync:contracts` and each consumer's gates. `BC-POLICY.md` takes the ledger's §8.10 statements, with §10.2's two edits.
    - *State 2026-12-09:* contracts is done and committed (contracts `5e6f05f`, the wave; `00db518`, `contracts/BC-POLICY.md`), its gate green (100 % coverage, igor 0 KO). The wave's BC verification raised 32 contract-text calls, which the maintainer took that day as recommended (BC ledger §10.6). The consumers follow, one component at a time, before runtime-final; until they have, the workspace cannot boot against the new contracts.
        

### `[FRZ-02]` Deprecation Sweep

- **Specification:**
    
    - Everything superseded during the beta series gets `#[Deprecated]` now and **removed in RC1** — v1.0 ships zero deprecated symbols.
        
    - Cross-component grep for usages; skeleton/workspace/Academy templates updated to the final APIs.
        
    - *Candidates recorded 2026-10-22:* `http-client`'s `Client::CONNECT_TIMEOUT_MS` and `Client::TIMEOUT_MS`, which the client no longer reads since `[NET-02]` (`TimeoutPolicy::DEFAULT_CONNECT_MS` / `DEFAULT_TOTAL_MS` replaced them).

    - *Kickoff state 2026-11-20:* no component's `src` carries a deprecation marker yet, and the two candidates above are still unmarked.
        - The forms: the native `#[\Deprecated(message, since: '0.1.0-beta8')]` on methods, constants, functions and enum cases; a `@deprecated` docblock on classes, interfaces, enums and properties, where the attribute is fatal.
        - Each one is listed in the CHANGELOG and `BC-POLICY.md`, and its callers move (`wfl xref <Symbol> --tests`).
    - *Decided 2026-12-05:* beta8's deprecations are the BC ledger's §4.C rows plus those its §10 adds: `[SPK-02]`'s surface, waffle's and runtime's `ValidationException`, `bindArgumentNames()` and `RetryingClient::MAX_BUDGET_MS` among them. `[RC-02]` removes them all, its check searching both markers.
        

### `[FRZ-03]` Naming & Convention Consistency Pass

- **Specification:**
    
    - One sweep across all components: namespace conventions (`Waffle\Commons\*` / `Waffle\Commons\Contracts\*`), exception hierarchies, config key naming, console command naming (`domain:action`), error response shapes.
        
    - Inconsistencies found after v1 are permanent — this is the last cheap moment.

    - *Kickoff state 2026-11-20:* the console baseline holds 24 command names, counted in the source that day: `cache:clear`, `container:compile`, `data:warmup`, `db:migrate`, `db:rollback`, `db:status`, `igor:audit`, `make:{command,controller,dto,entity,event-pair,http-client,middleware,migration,repository,voter}`, `openapi:generate`, `queue:work`, `route:compile`, `route:list`, `security:audit`, `security:compare-audit` and `serializer:compile`. The exception sweep checks that every thrown exception implements a contracts exception interface.
    - *Decided 2026-12-05 (BC ledger §7, §10.5):* the 12 exception classes outside a contract interface implement a contracts marker under the one root. The names on the ledger's list are kept and documented, among them `igor:audit`, both header prefixes (`X-Waffle-`, `X-Wfl-`), `APP_ENV` and `APP_DEBUG`. The rate limiter's 429 and 503 bodies become problem+json, 401 responses carry `WWW-Authenticate`, and an unknown console command exits 64.
        

## 🧯 AXE 3: SOAK & STABILIZATION

### `[STAB-01]` Deep-Change Soak Fixes

- **Specification:**
    
    - Dedicated bake time for the invasive beta5/beta7 machinery under sustained load: AOT compiled-vs-runtime parity on real apps (the DTO normalizers alone since 2026-12-28: the compiled container is retired, RFC-019), DBAL pool exhaustion/reconnect edge cases, queue worker endurance, breaker/limiter behavior under chaos testing.
        
    - 72h continuous k6 soak on the workspace demo apps + EcoShield-Gateway: zero memory drift (Igor), zero connection leakage, zero 5xx not injected by the chaos scenario.

    - *Kickoff decisions 2026-11-20 (D4, D5):* production images only, on host 1, both stacks on disjoint CPU sets with their own k6; the method is in the kickoff decisions above.
        - The run starts once the code that changes runtime behaviour has landed (the FRZ ripples, the pilot's and the audit's fixes), after a shakedown of 6–12 h. A run before that may not cover the tagged tree.
        - Prerequisites: `[X-PREREQ-INFRA]`.
        - *Schedule (D2, set 2026-12-05):* runtime-final by Tuesday 22 December, the shakedown that day, the run from Wednesday 23 to Saturday 26, the exit-gate check on Sunday 27 and Monday 28. A failed run adds about 4 days.
        - *Amended 2026-12-16 (D2, D4, D5):* the soak runs in January on client-like VMs, one per stack (2 dedicated vCPU, 4 GB), both driven from G, each stack at half the breaking point measured on its VM. The formal runtime-final is the eve of the shakedown; the tag follows the exit-gate check, about ten days after the first measurement VM. *2026-12-28:* the shakedown on Monday 11 January, the soak from Tuesday 12 to Friday 15.
        - *Amended 2026-12-27 (D4):* each stack has its own generator. The fault plan covers the upstream, Redis, PostgreSQL, a full database pool and a rolling restart; the shakedown injects each of them once.
        - *2026-12-28:* the compiled-against-normal parity is shown on the workspace's production image: 29 requests, no difference (`bench/soak/parity.py`).
        

### `[GATE-03]` EcoShield-Gateway Beta + FinOps Benchmark

- **Specification:**
    
    - Take EcoShield-Gateway to **beta** on beta8 (from the beta7 alpha, `[GATE-02]`) and run the FinOps benchmark in its own repository: a k6 ladder up to each client VM's breaking point, from a generator able to offer $\geq 1000$ rps, Scenario A (direct legacy PHP-FPM) vs Scenario B (gateway) — RAM ceiling, latency, breaking point. *Amended 2026-12-16 (the maintainer):* it read "k6 $\geq 1000$ rps", sized for the dedicated host 2; on a client VM, the subject's breaking point ends the ladder, never G.
        
    - The benchmark report is a v1 launch asset **and** the empirical proof for success indicator #2 (memory-growth slope + measured RAM factor + crossover point, per the beta6 `[BENCH-05]` reframing — never a bare "$5\text{–}10\times$").

    - *Kickoff state 2026-11-20:* GATE-03 closes the open `[GATE-02]` items: the OPS-01/02 probes and drain, metrics, and a per-step warm-up in the ladder. *2026-12-28:* all four are written and tried on the production image; what remains is the campaign.
        - The gateway's 0.3.0 is tagged after the framework wave by design, since its releases install from Packagist. Exit gate #5 is met before the tag on a production-image variant built from the local beta8 tree (kickoff decision D1).
        - The benchmark runs on host 2, driven from generator G. `BENCHMARK_RESULTS.md` is in French and records both machines.
        - *Since 2026-12-16 (D4):* on client-like VMs. The baseline (2 dedicated vCPU, 4 GB, the whole stack on one VM) meets exit gate #5 before the tag. The eight single changes run beside or after the soak, before the gateway's 0.3.0, and the report gets them as an addendum.
        - *Since 2026-12-28 (the maintainer's request):* a third subject right after the baseline campaign, Scenario A with its PostgreSQL connection kept open (`LEGACY_DB_PERSISTENT=1`, `perf-run.sh compare`, about 27 minutes). PHP-FPM opens one connection per request by default, and the published ÷5.2 and ×10.5 hold against that default only: the gateway's two pages say so on its branch, and in public from its next push. The subject informs the report and does not gate the tag; `[RC-05]` repeats it.
        

## 🔐 AXE 4: FINAL SECURITY RE-AUDIT

### `[AUD-01]` Full-Surface Audit

- **Specification:**
    
    - Re-run the complete audit (the one that produced the beta4 findings) against the **final** surface: everything beta4 fixed (regression check) plus the new beta5/beta6/beta7 attack surface — `/waffle-metrics`, connection pooling, rate limiter storage, queue payload handling, OpenAPI/Swagger dev routes, health endpoints, WebAuthn (shipped in beta5), the gateway proxy path (header smuggling, hop-by-hop handling, request smuggling).
        
    - Every finding is fixed in beta8 or formally risk-accepted with sign-off in the audit report. RC1 inherits zero open criticals.

    - *Decision 2026-11-05, the method:* the `release-audit` skill runs the audit end to end with Claude Code (`/release-audit 0.1.0-beta8`). It replaces the zipped payload sent to Google AI Studio and beta6's rule of "more than one independent engine" (the maintainer: "You will handle everything"). Independence now comes from:
        - tool evidence read before any code (`wfl audit:evidence`: Mago metrics, Psalm taint, `composer audit`, igor, SEC-03);
        - one finder per lens: the OWASP Top 10:2025 categories, worker-state leaks, timing-safe comparisons, and the repository's AI layer against OWASP's Top 10 for Agentic Applications 2026;
        - blind, refute-first verifiers, two on every HIGH or CRITICAL, majority verdicts and a third on a tie;
        - a calibration on known beta6 defects (`wfl audit:calibrate`).

      The sweep includes dated threat notes: PHP2Shell (CVE-2026-109618, CVE-2026-109619), CVE-2026-115560 and the Symfony security releases of 2026-11-04.

    - *Sign-off:* the decision on each finding (fix, accept the risk, post-v1) is the maintainer's, recorded in the cockpit's `/audit` pane or with `wfl audit:sign` in their own terminal. Claude never records one (guard rails back that: the `release-audit` skill). A risk acceptance and a move to post-v1 carry a reason and the residual risk; a move to post-v1 is a risk acceptance for v1.
        - The run lives in `project_system/Audits/Beta8/release-audit/` (gitignored, local only).
        - `wfl audit:check 0.1.0-beta8 --gate` is the evidence for exit gate #4: every run of beta8 complete and reconciled, every finding decided, every fix fix-checked and released, the surface covered. `wfl pre-release --all` holds the tag on it.

    - *Pilot run, set up on 2026-11-05 and decided on 2026-11-06 (`queue` + `serializer`):* the security finders ran under the session's own settings, the rest under profile `balanced`. 42 candidates, 40 confirmed and 2 plausible by blind verification, none refuted, merged into 31 findings (0 CRITICAL, 0 HIGH, 5 MEDIUM, 25 LOW, 1 INFO). The maintainer decided all 31 as *fix in beta8* in `/audit` on 2026-11-06. Archive: `project_system/Audits/Beta8/pilot/` (local, gitignored); one ticket each in `.scratch/release-audit-0.1.0-beta8/issues/`, which keeps each finding's description and location until its fix ships. A hand-run calibration on the pre-fix code of three beta6 `[FIX-01]` items, made before the calibration step existed and kept outside that archive, raised 3 of the 4 known defects, and all three fixes still hold. The beta8 gate reads the pilot's run as well: its 31 fixes must be fix-checked and released before the tag. The full-surface run covers every other repository, the gateway, the AG and WA lenses and the calibration step.

        | # | Finding | Severity | Component | Size |
        |---|---|---|---|---|
        | 1 | `M-api-async-01` | MEDIUM | `serializer` | M |
        | 2 | `S-B1-02` | MEDIUM | `queue` | M |
        | 3 | `S-B2-01` | MEDIUM | `queue` | M |
        | 4 | `S-B2-04` | MEDIUM | `queue` | S |
        | 5 | `S-B3-02` | MEDIUM | `queue` | M |
        | 6 | `M-api-async-03` | LOW | `serializer` | S |
        | 7 | `M-api-async-04` | LOW | `serializer` | S |
        | 8 | `M-api-async-05` | LOW | `queue` | S |
        | 9 | `M-api-async-06` | LOW | `serializer` | L |
        | 10 | `M-api-async-07` | LOW | `queue` | M |
        | 11 | `M-api-async-09` | LOW | `serializer` | S |
        | 12 | `M-api-async-10` | LOW | `serializer` | M |
        | 13 | `M-api-async-13` | LOW | `queue` | S |
        | 14 | `M-api-async-14` | LOW | `queue` | S |
        | 15 | `S-B1-01` | LOW | `serializer` | S |
        | 16 | `S-B1-03` | LOW | `queue` | S |
        | 17 | `S-B1-04` | LOW | `serializer` | S |
        | 18 | `S-B1-05` | LOW | `serializer` | S |
        | 19 | `S-B1-06` | LOW | `queue` | S |
        | 20 | `S-B1-07` | LOW | `queue` | S |
        | 21 | `S-B1-08` | LOW | `queue` | S |
        | 22 | `S-B2-02` | LOW | `queue` | M |
        | 23 | `S-B2-03` | LOW | `serializer` | S |
        | 24 | `S-B2-05` | LOW | `queue` | S |
        | 25 | `S-B2-07` | LOW | `queue` | S |
        | 26 | `S-B2-09` | LOW | `queue` | M |
        | 27 | `S-B2-10` | LOW | `serializer` | S |
        | 28 | `S-B3-04` | LOW | `queue` | S |
        | 29 | `S-B3-05` | LOW | `queue` | S |
        | 30 | `S-B3-07` | LOW | `queue` | S |
        | 31 | `M-api-async-15` | INFO | `serializer` | S |

    - *Full-surface run, run and triaged on 2026-11-21, decided on 2026-11-22 (24 repositories plus the gateway, with the AG, WA and calibration units):* started the same day it was prepared (the maintainer's call, instead of Tue 24 or Wed 25), after the runtime moved to PHP 8.5.13 and FrankenPHP 1.13.6. Economy profile (finders sonnet · medium, verifiers and triager opus · high), about 8.6 M tokens. The calibration found 3 of the 4 known defects, as in the pilot. 26 finders raised 196 candidates; blind verification confirmed 185, found 10 plausible and refuted 1, with a verifier of its own on every HIGH. Merged into **177 findings: 0 CRITICAL, 5 HIGH, 44 MEDIUM, 93 LOW, 35 INFO.** The maintainer decided **all 177 as *fix in beta8*** in `/audit` on 2026-11-22. Archive: `project_system/Audits/Beta8/release-audit/` (local, gitignored); one ticket each in `.scratch/release-audit-0.1.0-beta8/issues/` (032 to 208), which keeps each finding's description and location until its fix ships.
        - **The 5 HIGH findings are in released code:** they appear in no tracked file until their fixes ship (the release-audit disclosure rule). Three of them are in the gateway and wait for its `pre-release/0.1.0-beta8` branch (D3).
        - **The pilot's four refactor-only COULDs** (`M-api-async-06`, `-07`, `-14`, `-15`) stayed *fix*, as decided on 2026-11-06: they are not re-signed as post-v1.
        - **Capacity (raised 2026-11-22):** 181 fixes in the two runs, against a plan placeholder of 15–30. One at a time, with their fix-checks, they cost about 45 agent windows; batched per component and lens (the 108 modernization findings by group, the security ones one by one or by file), about 15–20. They are worked most severe first. The tag date is set at checkpoint 2, which this risk feeds (set on 2026-12-05: Tuesday 29 December, D2).

        | # | Finding | Severity | Component | Size |
        |---|---|---|---|---|
        | 1 | `M-api-async-05` | MEDIUM | `telemetry` | S |
        | 2 | `M-app-07` | MEDIUM | `skeleton` | S |
        | 3 | `M-console-ops-02` | MEDIUM | `event-dispatcher` | S |
        | 4 | `M-console-ops-08` | MEDIUM | `config` | S |
        | 5 | `M-foundation-02` | MEDIUM | `utils` | S |
        | 6 | `M-http-18` | MEDIUM | `http` | S |
        | 7 | `M-kernel-12` | MEDIUM | `waffle` | S |
        | 8 | `M-kernel-13` | MEDIUM | `cache` | S |
        | 9 | `M-kernel-15` | MEDIUM | `cache` | M |
        | 10 | `M-kernel-20` | MEDIUM | `waffle` | S |
        | 11 | `S-A01-02` | MEDIUM | `http` | M |
        | 12 | `S-A01-03` | MEDIUM | `http-client` | S |
        | 13 | `S-A01-04` | MEDIUM | `data` | S |
        | 14 | `S-A01-05` | MEDIUM | `http-client` | S |
        | 15 | `S-A01-06` | MEDIUM | `utils` | S |
        | 16 | `S-A01-08` | MEDIUM | `telemetry` | S |
        | 17 | `S-A02-01` | MEDIUM | `skeleton` | S |
        | 18 | `S-A02-02` | MEDIUM | `skeleton` | S |
        | 19 | `S-A02-04` | MEDIUM | `pipeline` | S |
        | 20 | `S-A02-06` | MEDIUM | `ecoshield-gateway` | S |
        | 21 | `S-A02-10` | MEDIUM | `skeleton` | S |
        | 22 | `S-A03-03` | MEDIUM | `ecoshield-gateway` | S |
        | 23 | `S-A04-01` | MEDIUM | `auth` | S |
        | 24 | `S-A04-02` | MEDIUM | `auth` | S |
        | 25 | `S-A04-06` | MEDIUM | `skeleton` | S |
        | 26 | `S-A05-01` | MEDIUM | `data` | S |
        | 27 | `S-A05-02` | MEDIUM | `data` | S |
        | 28 | `S-A06-01` | MEDIUM | `skeleton` | M |
        | 29 | `S-A06-02` | MEDIUM | `security` | S |
        | 30 | `S-A06-03` | MEDIUM | `http-client` | S |
        | 31 | `S-A07-02` | MEDIUM | `auth` | S |
        | 32 | `S-A08-02` | MEDIUM | `waffle` | M |
        | 33 | `S-A09-02` | MEDIUM | `log` | S |
        | 34 | `S-A10-01` | MEDIUM | `runtime` | S |
        | 35 | `S-A10-07` | MEDIUM | `pipeline` | S |
        | 36 | `S-AG-01` | MEDIUM | `umbrella` | M |
        | 37 | `S-AG-02` | MEDIUM | `umbrella` | S |
        | 38 | `S-AG-03` | MEDIUM | `umbrella` | S |
        | 39 | `S-AG-05` | MEDIUM | `umbrella` | S |
        | 40 | `S-AG-06` | MEDIUM | `umbrella` | S |
        | 41 | `S-AG-08` | MEDIUM | `umbrella` | S |
        | 42 | `S-W1-02` | MEDIUM | `container` | S |
        | 43 | `S-WA-01` | MEDIUM | `auth` | S |
        | 44 | `S-WA-02` | MEDIUM | `auth` | M |
        | 45 | `M-api-async-01` | LOW | `telemetry` | S |
        | 46 | `M-api-async-02` | LOW | `openapi` | M |
        | 47 | `M-api-async-04` | LOW | `telemetry` | M |
        | 48 | `M-api-async-06` | LOW | `telemetry` | S |
        | 49 | `M-api-async-08` | LOW | `telemetry` | S |
        | 50 | `M-api-async-09` | LOW | `async` | S |
        | 51 | `M-api-async-12` | LOW | `openapi` | S |
        | 52 | `M-app-01` | LOW | `skeleton` | S |
        | 53 | `M-app-02` | LOW | `skeleton` | S |
        | 54 | `M-app-03` | LOW | `skeleton` | S |
        | 55 | `M-app-04` | LOW | `skeleton` | M |
        | 56 | `M-console-ops-03` | LOW | `error-handler` | S |
        | 57 | `M-console-ops-05` | LOW | `config` | S |
        | 58 | `M-console-ops-06` | LOW | `console` | S |
        | 59 | `M-console-ops-07` | LOW | `config` | S |
        | 60 | `M-console-ops-09` | LOW | `error-handler` | S |
        | 61 | `M-console-ops-10` | LOW | `console` | S |
        | 62 | `M-console-ops-11` | LOW | `console` | M |
        | 63 | `M-console-ops-12` | LOW | `console` | M |
        | 64 | `M-console-ops-13` | LOW | `console` | S |
        | 65 | `M-data-01` | LOW | `data` | M |
        | 66 | `M-data-03` | LOW | `data` | M |
        | 67 | `M-data-05` | LOW | `data` | S |
        | 68 | `M-foundation-01` | LOW | `contracts` | M |
        | 69 | `M-foundation-04` | LOW | `contracts` | S |
        | 70 | `M-gateway-01` | LOW | `ecoshield-gateway` | M |
        | 71 | `M-gateway-02` | LOW | `ecoshield-gateway` | S |
        | 72 | `M-gateway-03` | LOW | `ecoshield-gateway` | S |
        | 73 | `M-gateway-04` | LOW | `ecoshield-gateway` | S |
        | 74 | `M-gateway-05` | LOW | `ecoshield-gateway` | S |
        | 75 | `M-gateway-07` | LOW | `ecoshield-gateway` | M |
        | 76 | `M-http-02` | LOW | `http` | S |
        | 77 | `M-http-03` | LOW | `http` | S |
        | 78 | `M-http-04` | LOW | `http` | S |
        | 79 | `M-http-05` | LOW | `http-client` | S |
        | 80 | `M-http-06` | LOW | `http` | M |
        | 81 | `M-http-07` | LOW | `http-client` | M |
        | 82 | `M-http-08` | LOW | `routing` | M |
        | 83 | `M-http-11` | LOW | `http` | S |
        | 84 | `M-http-12` | LOW | `http` | M |
        | 85 | `M-http-13` | LOW | `routing` | S |
        | 86 | `M-http-14` | LOW | `routing` | S |
        | 87 | `M-http-15` | LOW | `http` | S |
        | 88 | `M-http-17` | LOW | `http` | S |
        | 89 | `M-kernel-01` | LOW | `pipeline` | S |
        | 90 | `M-kernel-03` | LOW | `waffle` | S |
        | 91 | `M-kernel-05` | LOW | `cache` | S |
        | 92 | `M-kernel-08` | LOW | `waffle` | M |
        | 93 | `M-kernel-14` | LOW | `cache` | S |
        | 94 | `M-kernel-16` | LOW | `cache` | S |
        | 95 | `M-kernel-18` | LOW | `pipeline` | S |
        | 96 | `M-kernel-19` | LOW | `waffle` | S |
        | 97 | `M-kernel-21` | LOW | `waffle` | S |
        | 98 | `M-kernel-22` | LOW | `waffle` | S |
        | 99 | `M-kernel-23` | LOW | `waffle` | M |
        | 100 | `M-kernel-26` | LOW | `pipeline` | S |
        | 101 | `M-kernel-27` | LOW | `cache` | S |
        | 102 | `M-security-01` | LOW | `security` | M |
        | 103 | `M-security-02` | LOW | `auth` | S |
        | 104 | `M-security-04` | LOW | `auth` | S |
        | 105 | `M-security-05` | LOW | `security` | S |
        | 106 | `M-security-07` | LOW | `security` | S |
        | 107 | `S-A01-07` | LOW | `http` | S |
        | 108 | `S-A02-03` | LOW | `pipeline` | S |
        | 109 | `S-A02-08` | LOW | `security` | S |
        | 110 | `S-A02-09` | LOW | `pipeline` | S |
        | 111 | `S-A02-11` | LOW | `skeleton` | S |
        | 112 | `S-A03-02` | LOW | `ecoshield-gateway` | S |
        | 113 | `S-A03-04` | LOW | `utils` | M |
        | 114 | `S-A04-03` | LOW | `skeleton` | M |
        | 115 | `S-A04-04` | LOW | `auth` | S |
        | 116 | `S-A04-05` | LOW | `auth` | S |
        | 117 | `S-A04-07` | LOW | `contracts` | S |
        | 118 | `S-A04-08` | LOW | `security` | S |
        | 119 | `S-A04-09` | LOW | `auth` | M |
        | 120 | `S-A06-04` | LOW | `ecoshield-gateway` | S |
        | 121 | `S-A07-05` | LOW | `auth` | M |
        | 122 | `S-A07-06` | LOW | `auth` | S |
        | 123 | `S-A08-03` | LOW | `console` | S |
        | 124 | `S-A09-03` | LOW | `security` | S |
        | 125 | `S-A09-04` | LOW | `error-handler` | S |
        | 126 | `S-A10-02` | LOW | `http-client` | S |
        | 127 | `S-A10-03` | LOW | `data` | S |
        | 128 | `S-A10-04` | LOW | `waffle` | S |
        | 129 | `S-A10-06` | LOW | `waffle` | S |
        | 130 | `S-AG-04` | LOW | `umbrella` | S |
        | 131 | `S-AG-09` | LOW | `umbrella` | M |
        | 132 | `S-AG-10` | LOW | `umbrella` | S |
        | 133 | `S-W1-03` | LOW | `skeleton` | S |
        | 134 | `S-W2-03` | LOW | `auth` | S |
        | 135 | `S-WA-03` | LOW | `auth` | S |
        | 136 | `S-WA-04` | LOW | `skeleton` | S |
        | 137 | `S-WA-05` | LOW | `auth` | S |
        | 138 | `M-api-async-03` | INFO | `openapi` | S |
        | 139 | `M-api-async-10` | INFO | `async` | S |
        | 140 | `M-api-async-11` | INFO | `telemetry-otel` | S |
        | 141 | `M-api-async-13` | INFO | `openapi` | S |
        | 142 | `M-api-async-14` | INFO | `async` | S |
        | 143 | `M-app-05` | INFO | `skeleton` | S |
        | 144 | `M-app-06` | INFO | `skeleton` | S |
        | 145 | `M-app-08` | INFO | `testing` | S |
        | 146 | `M-app-09` | INFO | `skeleton` | S |
        | 147 | `M-console-ops-04` | INFO | `log` | S |
        | 148 | `M-console-ops-14` | INFO | `event-dispatcher` | S |
        | 149 | `M-data-02` | INFO | `data` | M |
        | 150 | `M-data-04` | INFO | `data` | S |
        | 151 | `M-data-06` | INFO | `data` | S |
        | 152 | `M-foundation-05` | INFO | `contracts` | S |
        | 153 | `M-foundation-06` | INFO | `contracts` | S |
        | 154 | `M-foundation-07` | INFO | `contracts` | M |
        | 155 | `M-gateway-08` | INFO | `ecoshield-gateway` | S |
        | 156 | `M-gateway-09` | INFO | `ecoshield-gateway` | S |
        | 157 | `M-gateway-10` | INFO | `ecoshield-gateway` | S |
        | 158 | `M-http-09` | INFO | `http` | S |
        | 159 | `M-http-16` | INFO | `routing` | S |
        | 160 | `M-http-19` | INFO | `routing` | S |
        | 161 | `M-http-20` | INFO | `http-client` | S |
        | 162 | `M-kernel-02` | INFO | `container` | S |
        | 163 | `M-kernel-04` | INFO | `container` | S |
        | 164 | `M-kernel-06` | INFO | `waffle` | S |
        | 165 | `M-kernel-07` | INFO | `runtime` | S |
        | 166 | `M-kernel-09` | INFO | `waffle` | S |
        | 167 | `M-kernel-10` | INFO | `cache` | M |
        | 168 | `M-kernel-11` | INFO | `runtime` | S |
        | 169 | `M-kernel-17` | INFO | `cache` | S |
        | 170 | `M-kernel-24` | INFO | `pipeline` | S |
        | 171 | `M-security-03` | INFO | `security` | S |
        | 172 | `M-security-06` | INFO | `security` | M |

    - *Kickoff state 2026-11-20:* none of the pilot's 31 fixes has landed, and the full-surface run has not started.
        - **The full-surface run (D8):** `--only` 24 repositories plus the gateway, with the AG, WA and calibration units: 26 finders, 23 or more verifiers and one triager. It runs on the economy profile with the verifiers and the triager at high effort (`--profile economy --effort verifier=high,triager=high`). It starts after the toolchain wave, whose updates the evidence step reads.
        - **The delta run (D8):** `--run delta` then covers what changes after the full run starts. RC1's diff run starts at its own commits.
        - **The pilot (D9):** four refactor-only COULDs are to be re-signed by the maintainer as post-v1, each with its reason and residual risk, and each becomes a `Roadmap_Post_v1.md` row: `M-api-async-06` (L), `-07` (M), `-14` (S) and `-15` (S). `M-api-async-10` is kept as a whole. The new `wfl ci:check` rules count as the checks that fail on the parent commit for `S-B1-02`, `-07` and `-08`.
    - *Decided 2026-12-05 (D8): two delta runs instead of one.*
        - **Run 1** covers the fixes made since the full run (2026-11-21), and the pilot's `queue` and `serializer`. Initialised on 2026-12-05 as `delta-1` on umbrella `a49ee30`: 25 repositories (the 24 libraries other than `contracts`, plus `skeleton`), profile `balanced`, 21 finders (13 security units and 8 modernization groups). Its evidence step ran for all 25 that afternoon. Archive: `project_system/Audits/Beta8/delta-1/` (local, gitignored).
        - **Run 2** covers what changes after run 1 (the `[FRZ-01]` wave, the naming pass, the gateway's 0.3.0 work) and starts once those have landed. It is decided and fixed by about Monday 21 December, before runtime-final.
        - Exit gate #4 reads both, as it reads the pilot and the full run (`wfl audit:check 0.1.0-beta8 --gate`).
    - *State 2026-12-05, before that day's waves:* of the full run's 177 findings, 153 are fixed and fix-checked, 7 accepted and 4 moved to post-v1 (`Roadmap_Post_v1.md` §5). 13 are open: six in the AI layer (S-AG-02 to -06 and -09), whose closing the maintainer decided that day, and seven in `contracts`, `waffle`, `security` and `console` that waited on the `[FRZ-01]` calls.
    - *State 2026-12-11, after the fix-check of the seven:* 161 of the 165 fixes are recorded and fix-checked, 7 findings are accepted and 5 moved to post-v1. The seven `[FRZ-01]` findings are settled:
      - six hold and are recorded: M-foundation-01 and -06, M-kernel-03, -20 and -23, and M-security-01 (its missing regression test written, then re-checked);
      - M-console-ops-11 moves to post-v1 (the maintainer's call of 2026-12-11): its decided part is fixed, and its other two parts are in `Roadmap_Post_v1.md` §5.
      - The four open findings are S-AG-02, -03, -05 and -09, the maintainer's cockpit steps. `wfl audit:check 0.1.0-beta8 --gate`: 4 problems. Details in `Log_Beta8.md`, 2026-12-11.
    - *Run 1 closed on 2026-12-29.* `delta-1`: 91 candidates, 82 findings (13 MEDIUM, 53 LOW, 16 INFO; no HIGH or CRITICAL). The maintainer took the triage's proposal as a whole that day: 43 to fix, 39 moved to post-v1, all of them modernization findings (`Roadmap_Post_v1.md` §5). The 43 fixes are in this release's branches, each checked blind and recorded with its commit (`wfl audit:status 0.1.0-beta8 --run delta-1`). The release gate is left with the four AI-layer findings above.

        | # | Finding (run `delta-1`) | Severity | Component | Size |
        |---|---|---|---|---|
        | 1 | `S-A01-01` | MEDIUM | `http-client` | S |
        | 2 | `S-A02-01` | MEDIUM | `skeleton` | S |
        | 3 | `S-A03-01` | MEDIUM | `skeleton` | M |
        | 4 | `S-A06-01` | MEDIUM | `skeleton` | S |
        | 5 | `S-A06-02` | MEDIUM | `skeleton` | M |
        | 6 | `S-A07-01` | MEDIUM | `skeleton` | M |
        | 7 | `S-A08-01` | MEDIUM | `routing` | M |
        | 8 | `S-A08-02` | MEDIUM | `http` | M |
        | 9 | `S-A09-01` | MEDIUM | `runtime` | M |
        | 10 | `S-A10-03` | MEDIUM | `auth` | S |
        | 11 | `S-W1-01` | MEDIUM | `skeleton` | S |
        | 12 | `S-W1-02` | MEDIUM | `skeleton` | S |
        | 13 | `M-console-ops-01` | MEDIUM | `console` | M |
        | 14 | `S-A02-02` | LOW | `skeleton` | S |
        | 15 | `S-A02-03` | LOW | `openapi` | S |
        | 16 | `S-A03-02` | LOW | `skeleton` | S |
        | 17 | `S-A04-01` | LOW | `auth` | S |
        | 18 | `S-A04-02` | LOW | `utils` | S |
        | 19 | `S-A04-03` | LOW | `auth` | S |
        | 20 | `S-A05-01` | LOW | `log` | S |
        | 21 | `S-A05-02` | LOW | `console` | S |
        | 22 | `S-A09-02` | LOW | `auth` | M |
        | 23 | `S-WA-01` | LOW | `auth` | S |
        | 24 | `S-WA-02` | LOW | `auth` | S |
        | 25 | `M-api-async-01` | LOW | `async` | S |
        | 26 | `M-api-async-02` | LOW | `queue` | S |
        | 27 | `M-api-async-03` | LOW | `queue` | S |
        | 28 | `M-console-ops-03` | LOW | `event-dispatcher` | S |
        | 29 | `M-console-ops-04` | LOW | `config` | S |
        | 30 | `M-console-ops-06` | LOW | `console` | S |
        | 31 | `M-console-ops-08` | LOW | `console` | S |
        | 32 | `M-foundation-02` | LOW | `utils` | S |
        | 33 | `M-http-04` | LOW | `routing` | S |
        | 34 | `M-http-05` | LOW | `http` | S |
        | 35 | `M-http-06` | LOW | `http-client` | S |
        | 36 | `M-kernel-03` | LOW | `waffle` | S |
        | 37 | `M-kernel-04` | LOW | `runtime` | S |
        | 38 | `M-kernel-06` | LOW | `pipeline` | S |
        | 39 | `M-kernel-07` | LOW | `runtime` | S |
        | 40 | `M-security-03` | LOW | `auth` | M |
        | 41 | `M-security-06` | LOW | `auth` | S |
        | 42 | `S-A09-05` | INFO | `telemetry` | S |
        | 43 | `M-console-ops-07` | INFO | `console` | S |
        

## 📚 AXE 5: DOCUMENTATION & ONBOARDING COMPLETION

### `[DOC-01]` Diátaxis Completion

- **Specification:**
    
    - `documentation/` (tutorials / how-to / reference / explanation) covers every component at v1 API state — including the four beta7 newcomers.
        
    - Reference pages generated/verified against frozen contracts; upgrade guide "beta series → 1.0" drafted.

- *State 2026-12-11:* the upgrade guide is written: `documentation/how-to/upgrade-to-1.0.md` (documentation `725df7e`, corrected the same night), linked from the docs README.
  - It orders the work from 0.1.0-beta7: the five requirements that move (PHP `^8.5.14`, `predis/predis` `^3.9.0`, three library floors), the retired compiled container and the normalizers to rebuild, the contract signatures, the boot checks, the behaviour changes, what the beta8 skeleton adds to an application's own code, and the deprecations. Then it moves on to `1.0.0-RC1` and `1.0.0`. Every statement was checked against the source.
  - Found on the way and fixed: `contracts/BC-POLICY.md` §8.3 contradicted the code on four points (contracts `a3ea37d`). Three were defaults: `TrustedHostMiddleware`'s `allowEmpty` and `ApiDocsMiddleware`'s `enabled` are true, `CompiledNormalizerLoader`'s `requireWriteProtected` false. The fourth was a writable compiled container, which the kernel logs and skips instead of refusing. The section now also lists the key-material rule for auth's secrets, the CSRF secret and the queue signing key. `reference/openapi.md` lacked `ApiDocsMiddleware`'s `$generator` and `$enabled`.
  - *Corrected 2026-12-28:* on the three defaults the policy was right and the code was late. BC ledger §10.5 had decided the safe values on 2026-12-05, and no component carried them. They are in the code since openapi `a482081`, pipeline `a8bd593` and serializer `adcb96b`, with the rest of §10.5 that was still missing (release log, 2026-12-28); the policy, the guide and the reference pages follow.
  - Still open in this item (plan v2 6.2): the coverage matrix per component, and the three tutorials, still stamped `0.1.0-beta6`. They are re-run on the beta8 tree before the tag, then from Packagist after the wave, and a page's stamp moves only once that page has been re-verified.
- *State 2026-12-29:* "covers every component" has a measure, `wfl docs:coverage` (`scripts/docs-coverage.py`). It reads the pages and the code, and fails when a component has no row in the matrix of `reference/index.md` or no reference page, when no reference page names a public type or a command, or when a page gives a name, a signature, a command or a link that does not exist. **Exit gate #6 asks for its exit code 0, and for no page with an older stamp.**
  - Its first run found 59 public types without a mention, about 40 wrong signatures, names and members, and 53 undocumented `wfl` commands. They are corrected, the matrix is written, and six of the seven older stamps have moved after a reading against the code (documentation `8a2078f`, `b1dcfb7`, `acb2125`).
  - Still open: the two database steps of the CRUD tutorial, whose footer keeps `0.1.0-beta6` until they are replayed; one public type of `waffle` without a mention; and the three tutorials again from Packagist, after the wave.
        

### `[DOC-02]` RFC & Internal Doc Reconciliation

- **Specification:**
    
    - Pending rewrites land: RFC-021 universal-auth reframing (RFC/skill/AGENTS), `Roadmap_Post_v1.md` refreshed to remove absorbed items, Academy labs aligned with final APIs.
        

## ✅ ACCEPTANCE CRITERIA — FREEZE EXIT GATE

Beta8 tags only when **all** of the following hold; this checklist is re-verified as RC1's entry gate:

1. Zero open spike decisions; post-v1 backlog updated with every cut.
2. `contracts/` BC review 100% complete; `BC-POLICY.md` published; zero TODO/FIXME in contracts.
3. 72h soak: zero memory drift, zero leaked connections/transactions, zero un-injected 5xx.
4. Security audit: zero open criticals; report archived in `project_system/` (`[AUD-01]`: `wfl audit:check 0.1.0-beta8 --gate` passes).
5. EcoShield-Gateway benchmark report produced; RAM factor documented.
6. Docs complete for all components (`wfl docs:coverage` exits 0 and no page carries an older stamp, `[DOC-01]`); Academy labs green against beta8.
7. Standard gates everywhere: `composer mago && composer tests`, $\geq 95\%$ coverage, zero baselines, `wfl igor` 0 KO.
