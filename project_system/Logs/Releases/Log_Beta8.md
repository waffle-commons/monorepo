---
title: "Log Beta 8"
date_created: '2026-11-20'
date_updated: '2026-12-28'
type: project
status: active
tags:
  - waffle
  - beta8
  - project
  - milestone
  - release
aliases: []
---

# 🚀 Release Log: Waffle 0.1.0-beta8

> [!SUMMARY]
> Goal: **the API freeze.** Beta8 is the last feature release before v1. It settles the three beta5 spikes, freezes the public contracts (BC review, `BC-POLICY.md`, deprecations, the naming pass), soaks the deep changes for 72 h, re-audits the full security surface and completes the docs. After its tag, only bug fixes ship. Release: January 2027, after the January measurement runs (re-planned 2026-12-16). The dates before it: "not before ~8 December" at the kickoff, then Tuesday 29 December, set on 2026-12-05 (`Roadmap_Beta8.md`, *Kickoff state & carry-overs*).
>
> **How this log is kept:** step by step from the kickoff, on the maintainer's request of 2026-11-20, because this release is the contract freeze. Each step records what ran, its evidence and its commits. Audit findings appear by ID, severity, component and size only until their fixes ship.

## 0. Journal

### 2026-11-20 — the kickoff

- **About 15:14 CET** (the first command after it ran at 15:14): the maintainer accepted the kickoff plan's day-0 recommendations and gave "proceed" for its first wave. The decisions and their reasons are in `Roadmap_Beta8.md`. The plan itself stays local (`project_system/Notes/beta8-kickoff/`, git-ignored).
- **Shortly before the cut** (15:57 CET), the maintainer: "You can start the beta8 step by step. Keep detailed tracks of this release, it must be bulletproof as it is the contract freeze."

### 2026-11-20 15:57 CET — day 0: the branch cut

- **Preconditions** (read-only, just before):
  - `submodule.recurse` is unset in the umbrella, in academy and in the global config, so switching the umbrella's branch leaves the submodules' checkouts alone. The umbrella has `push.recurseSubmodules=check`.
  - `wfl sync:status --fetch`: the umbrella and the 30 submodules on `main`, clean, +0/−0 against `origin/main`, every gitlink matching.
  - academy's three nested repositories, fetched and checked by hand, since `sync:status` does not list them: `labs` `5d07d3d`, `obsidian` `2aa4102` and `sandbox` `9576855`, each on `main`, clean, level with `origin/main`, its gitlink matching.
  - No `pre-release/*` ref anywhere, local or remote-tracking.
- **The cut:** the kickoff plan's command (its §2), run under `bash -eu`.
  - It checks all 33 repositories before touching any: each on `main`, clean, `main` equal to `origin/main`, and no `pre-release/0.1.0-beta8` branch, locally or (a check added at the cut) on `origin`.
  - It then creates the branch from local `main` in academy's `labs` and `sandbox`, then in the 30 submodules, and in the umbrella last.
  - Run 15:57:34–15:57:40 CET. Output: "checks: 33 repos passed", then "cut: 33 repos".
- **Verification** (read-only): in each repository the branch is checked out, its head equals `origin/main` and the recorded gitlink, and it has no upstream yet: 33 of 33. `wfl sync:status` shows every row on the branch. academy's `obsidian` stays on `main`: it joins only if beta8 edits it.
- **Nothing is pushed.** The first push follows the toolchain wave (kickoff decision D6).

**Starting points** (each branch's first commit, equal to `origin/main` at the cut):

| Repository | Commit |
|---|---|
| umbrella | `e1db37d` |
| `academy/labs` | `5d07d3d` |
| `academy/sandbox` | `9576855` |
| `component-template` | `928ba5d` |
| `documentation` | `4837c08` |
| `cache` | `6d7b0c7` |
| `config` | `d4e26cb` |
| `console` | `7b53eae` |
| `container` | `dd1900f` |
| `contracts` | `9a0f59b` |
| `error-handler` | `d2f6172` |
| `event-dispatcher` | `d2660fd` |
| `http` | `c0b280e` |
| `log` | `bd2240f` |
| `pipeline` | `165f72f` |
| `routing` | `343da8b` |
| `runtime` | `e76b70e` |
| `security` | `14b304d` |
| `skeleton` | `266e796` |
| `utils` | `20b7067` |
| `waffle` | `c0484e0` |
| `workspace` | `9de577c` |
| `http-client` | `98f28fe` |
| `auth` | `120f25b` |
| `data` | `62274ae` |
| `telemetry` | `d6c890b` |
| `telemetry-otel` | `c024e1e` |
| `async` | `b220e2b` |
| `academy` | `104a0ed` |
| `queue` | `0438de6` |
| `openapi` | `05a7ebc` |
| `serializer` | `dbd3ac1` |
| `testing` | `d3b58c0` |

### 2026-11-20 — the kickoff records (the plan's 0.4 and 0.5)

- **`Roadmap_Beta8.md`:** the kickoff state, the day-0 decisions with their reasons, and the seven carried items. Umbrella `d43b8b4`, the branch's first commit. The maintainer reviews it before any push.
  - Re-checked that day before writing it: `contracts/src` holds 195 PHP files in 35 namespaces; `mixed` on 26 lines in 17 files, the six named symbols included; zero TODO/FIXME; no deprecation marker in any component's `src`; both `[FRZ-02]` candidates still present; no `BC-POLICY.md`; 24 console command names, read from the source (the plan's reader had counted 25); `.igor-version` 0.10.1; TruffleHog v3.99.7; `async`'s coverage floor 100.00 %; no gate report under `async/`.
- **The skills the agents read (0.5):** umbrella `937fd0c`, written by one agent and reviewed diff by diff before the commit. `wfl ai:check` is clean: 35 skills, 22 agents, 26 script tests, 148 cockpit tests.
  - `tech-lead`: beta8 is the current phase, with the beta8 guard and the new dates. The beta7 row and its capacity guard are history.
  - `api-freeze`: 195 files in 35 namespaces; the console baseline is the 24 names the source declares.
  - `soak-endurance`: `MAX_REQUESTS` above the run's total (AGENTS.md §7), not per worker. Trap 8 is fixed in the umbrella rig (`34bfe84`), but not in the gateway's `perf-run.sh`. The breaker, limiter, probes and drain shipped in beta7, and `wfl rolling-restart` is the two-replica rig.
  - `benchmark-gate`: `[CARRY-01]` and `[CARRY-02]` are history, and the method rules they set now sit in its traps and protocol.
  - `roadmap-steward`: `[CARRY-01..10]`, this log kept from the kickoff on, and the train line.
  - **Drift noticed and left as it is, for `[DOC-02]`:**
    - `api-freeze` gives a spike no-go as "removal before RC1", without the `[FRZ-02]` deprecation step that `Roadmap_Beta8.md` now records; it also says "verified on PHP 8.5.11".
    - `benchmark-gate` quotes the beta6 figures (10.5×, crossover 12–16, 2.37× at 128) where the current series reads 12.5×, about 14 and 2.81×. It still triggers on `[CARRY-01]`, and it calls the four-engine rig "tri-engine", as `soak-endurance` does.
    - `roadmap-steward`'s schedule guards still read as if a January Gold were the plan.
  - **A rig gap for the harness work (`[X-PREREQ-INFRA]`):** `bench/scripts/run-bench.sh` defaults `MAX_REQUESTS` to 1 000 000, below the 1 080 001 requests of BENCH-03's 2 h soak. That holds per worker, but breaks the "above the run's total" rule.

### 2026-11-20 16:15 CET — the toolchain wave, 1.6: the igor-php 0.11.0 trial

- **Request:** the maintainer's "run the igor trial".
- **A defect in the plan's recipe, found before it ran:**
  - The bootstrapper (`vendor/bin/igor-php`, one identical file in every target) takes its version from the `IGOR_VERSION` environment variable, or else from the Composer-installed `igor-php/igor-php` (`v0.10.1` in every lock). It never reads the `.version` file that `igor.sh`, `wfl dod` and CI write.
  - `igor.sh` and `wfl dod` do not pass `IGOR_VERSION` into `docker exec`. The planned `IGOR_VERSION=0.11.0 igor.sh --docker -s` would have re-downloaded 0.10.1 and failed its version check on every target, measuring nothing. CI is unaffected: its step sets `IGOR_VERSION` in the environment.
  - Each version has its own folder (`resources/bin/<x-y-z>_linux_amd64/`), so the planned deletion of the binaries was not needed. Nothing was deleted, and 0.10.1's binaries, which `wfl dod` uses, are untouched.
- **The binary:** `igor-php_0.11.0_linux_amd64.tar.gz` from the v0.11.0 release (2026-11-14), downloaded into an empty folder.
  - Its SHA-256, `c799c028…66c5`, matches the release's `checksums.txt`. The release publishes no signature or build attestation.
  - The extracted binary (SHA-256 `c4775369…52dd`) was copied into each target's `resources/bin/0-11-0_linux_amd64/`, so the bootstrapper ran exactly that file and downloaded nothing.
- **The method:** the audit `igor.sh` runs (`vendor/bin/igor-php .` from each target's root, with its own `igor.json`), in `waffle-dev` only, with `docker exec -e IGOR_VERSION=<v>`. First a 0.10.1 baseline, then 0.11.0.
  - Before each audit, `--version` had to print exactly `igor-php version <v>`: 54 of 54 did.
  - 27 targets: the 28 that declare igor-php, minus `component-template`, which has no `vendor/` (as with 0.10.1).
  - Run 16:15–16:18 CET: 0.10.1 in 2 min 3 s, 0.11.0 in 48 s.
- **The result: identical in all 27 targets.**
  - Both versions: 657 service files, 652 OK, 0 KO, 5 WARN (`cache` 1, `config` 1, `http-client` 1, `http` 2; WARN passes). Every audit exited 0.
  - The only text that changed is the hint printed with those WARNs, reworded in 0.11.0. Its new rules (`StaleDependency`, #116) raise nothing.
- **Raw evidence** (local, git-ignored): `project_system/Audits/Beta8/igor-0.11.0-trial/`, with `RESULT.md`, `summary.tsv` and the 54 logs.
- **Next:** the maintainer's decision (D7): adopt 0.11.0, with every pin moving in one sweep inside 1.1 and 1.3, or keep 0.10.1 for beta8.

### 2026-11-20 16:25–16:45 CET — the toolchain wave, 1.1: one CI sweep

- **Decisions** (the maintainer, about 16:25): adopt igor-php 0.11.0 (D7), and fix `igor.sh` and `wfl dod` so they pass `IGOR_VERSION` into Docker.
- **The change,** made once in `component-template`:
  - **TruffleHog v3.100.0, with the action's `version:` input.** The action runs the image `ghcr.io/trufflesecurity/trufflehog:<version>`, `latest` by default, so pinning the action alone would not pin the scanner. The `3.100.0` tag was checked to exist.
  - **igor-php 0.11.0, pinned for the whole igor job.** Only the step that checked the version had the variable. The step that ran the audit fell back to `composer.lock`, so CI audited with the lock's version. `umbrella-ci` had the same gap.
  - **S-B1-02 (MEDIUM, M):** its fix, per its ticket.
  - Every action stays at the commit its current major tag points to, so nothing changes in behaviour. The exact version is in a comment.
- **Propagation:**
  - 23 libraries were byte-identical to the template's committed workflow. Each was checked first, then copied byte for byte.
  - `telemetry` and `telemetry-otel` carry their own extension and ini lines, so the same scripted transform ran on their own files.
  - The umbrella's three workflows followed.
  - All 29 workflows parse as YAML. CI first runs on the draft PRs after the first push (D6).
- **The regression check** (D9's terms): new `wfl ci:check` rules, for S-B1-02 and for TruffleHog's version input.
  - On the unchanged workflows: 873 findings across 30 files.
  - With the version input still missing, the TruffleHog rule fired on its own.
  - After the change: no drift.
- **`igor.sh` and `wfl dod`:**
  - Both pass `IGOR_VERSION` into `docker exec`. `igor.sh` now matches the banner as a whole line, and both remedy messages name the versioned folder. AGENTS.md §5 was corrected.
  - `/bin/bash -n` (3.2.57) passes on both.
  - `igor.sh --docker -s` at 0.11.0, while the lock still says 0.10.1: 27 OK, 0 ERROR (the 28th, `component-template`, is the usual exempt scaffold).
  - An `IGOR_VERSION=0.10.1` override is still honoured. `wfl dod utils` passes, with its igor step at 0.11.0.
- **Commits** (local):
  - The 26 component repos, one identical change each: `component-template` `a96efd4`, `cache` `4ee5faf`, `config` `8212728`, `console` `6c997ed`, `container` `072e42b`, `contracts` `ae9590f`, `error-handler` `99f3178`, `event-dispatcher` `098b54a`, `http` `022e77a`, `log` `a45041a`, `pipeline` `6026716`, `routing` `8dfaa94`, `runtime` `6afa5e4`, `security` `1341689`, `utils` `8ad6d85`, `waffle` `24bb378`, `http-client` `f396a38`, `auth` `d488804`, `data` `6c17373`, `telemetry` `0720dea`, `telemetry-otel` `4b2f47d`, `async` `77b54e4`, `queue` `52ad36b`, `openapi` `6b9ce50`, `serializer` `36f86df`, `testing` `9caa429`.
  - Umbrella: `6f0a4f9` (the tooling) and `62a106b` (the 26 gitlinks, each checked against its repo's HEAD).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-ci-sweep/`.
- **Still to do for S-B1-02:**
  - The maintainer's repository-settings part, after each repo's release PR (D9).
  - `wfl dod queue` in the 1.3 sweep, then its fix-check.

### 2026-11-20 16:46–17:23 CET — the toolchain wave, 1.2 and 1.3: S-B1-07 and the relock pass

- **S-B1-07 (LOW, S):** its fix, per its ticket, in two halves.
  - **The CI half** (16:50): one step in the build job of the 26 component workflows, made in `component-template` and copied as in 1.1, and in `umbrella-ci`. Commits: queue `1bdb076`, serializer `92d8a5e` and the 24 other component repos; umbrella `534b183`.
  - **The composer.json half:** in the relock pass below, contracts first (`5121389`).
  - **The regression check:** a new `wfl ci:check` rule. On the unchanged files it reports 57 findings (30 composer.json, 27 workflows); after the CI half, 30; after the relock, no drift.
- **The relock pass (1.3):**
  - PHPUnit 12.5.45, psalm 6.20.13 and igor-php `^0.11.0` in every repo that uses them, and `cacheResult` out of the 29 `phpunit.xml` files (the PHPUnit 12.5 default; 13.4.8 deprecates it).
  - One local commit per dependency per repo: 140 commits.
  - psalm is held at 6.20.13 with Composer's `--with`: `^6.20` alone would take 6.21.0, which D7 set aside.
  - Every update runs with `--no-scripts`, because skeleton's post-update hook runs its create-project setup.
  - **Before each commit:** the target version is locked, no `waffle-commons/*` entry moves, and only the expected files change. A step that failed any check was not committed.
  - **The guards stopped four repos at their first step, and none of them was a defect:**
    - skeleton's lock is git-ignored, so its updates stay local and only `composer.json` and `phpunit.xml` are committed.
    - workspace, academy/labs and academy/sandbox take `waffle-commons/*` from path repositories, whose path reference moves with every lock write; their versions and sources did not move. Each was finished under a guard that allows exactly that.
  - **Times:** 37 s for contracts (the test run), 940 s for the other 29 repos, 65 s for the follow-up. The median per step: PHPUnit 11 s, psalm 15 s, igor 7 s.
- **The first measured DoD sweep:** `wfl dod` on the 25 libraries, skeleton and workspace.
  - 27 of 27 PASS, in 365 s (9 to 28 s each). skeleton and workspace passed again after their relock.
  - A full sweep costs about 6 minutes, so gating every repo after each fix is cheap. The plan's binding constraints stay the agent windows, the machines and the 72 h clock, and P1–P2 keep their dates on that basis.
- **After the relock:**
  - `wfl ci:check`: no drift. `igor.sh`: 27 OK.
  - academy labs' answer key, `composer verify`: OK (54 tests, 122 assertions) on PHPUnit 12.5.45. The sandbox's `composer mago` is clean.
  - `wfl academy:test` exits 2: it is the students' TDD suite, failing until the labs are solved.
- **Gitlinks:** academy `c5dc1e9` (labs `4231519`, sandbox `52a375b`); umbrella `b0515f4` (29 gitlinks, each equal to its repo's HEAD).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-relock/`, with every step's time and commit, every composer run and DoD log, and the scripts as run.
- **Next:**
  - 1.4 (S-B1-08), with the maintainer's review of the new `SECURITY.md`; 1.5 (Predis); 1.7 (`Psr\` in `igor.json`).
  - Then the fix-checks of S-B1-02, -07 and -08.

### 2026-11-20 17:25–17:34 CET — the toolchain wave, 1.7 and 1.5

- **1.7, `Psr\` back among igor's safe namespaces:**
  - igor's defaults are `Symfony\`, `Doctrine\`, `Psr\`, `Twig\`, `ApiPlatform\` and `IgorPhp\IgorBundle\` (igor 0.11.0's README). Every Waffle `igor.json` sets `safe_namespaces`, which replaces that list, so `Psr\` was gone. It is back in all 28; contracts had an empty list.
  - auth retires the three PSR-16 method marks that `Psr\` covers: `OidcDiscovery::discover`, `ClientCredentialsProvider::accessToken` and `JwksKeyResolver::keys`.
  - **Checked in two steps:** with the marks removed and `Psr\` absent, igor reports 3 KO ("Mutation detected on an injected dependency"); with `Psr\` restored, 0 KO. `wfl dod auth`: PASS (coverage 99.54 %, its floor).
  - **Commits:** auth `4bcb6ae` (igor.json) and `0990c34` (the marks), 27 `igor.json` commits, umbrella `b25e145`. `igor.sh`: 27 OK.
  - **Noticed:** auth's pre-commit hook printed "no staged PHP files" for a commit that staged three PHP files, so the hook seems not to see PHP staged inside a submodule. Mago was proven clean on the same tree by `wfl dod auth`. To examine with the tooling items (5.10).
- **1.5, Predis `^3.7.1` in cache:**
  - The deferred major (D7), not a security fix. `composer.json` and the lock change, and only Predis moves: v2.4.1 → v3.7.1.
  - The container's `composer show` listed 3.7.0 as the newest, from stale cached metadata. Packagist and GitHub both have 3.7.1 (released 2026-11-03), and the update took it.
  - **Checked:** `wfl dod cache` PASS (coverage 95.57 %, floor 95.52 %).
    - cache's unit tests run on a Predis stub, so `RedisCache` was also exercised through `CacheFactory`, on Predis 3.7.1, against the dev Redis.
    - 9 of 9 checks passed: SET, GET, EXISTS, SETEX, MGET, DEL, SCAN and expiry.
  - **workspace** was relocked through cache, its path repository: Predis 3.7.1, with the path references refreshed. `wfl dod workspace`: PASS.
  - **For the release PR:** the `breaking` label, and a line in the upgrade guide (`[DOC-01]`, not written yet), since apps that pin predis ^2 will conflict. skeleton relocks on release day, because it resolves cache from Packagist; the gateway relocks at its re-lock.
  - **Commits:** cache `1c13a27`, workspace `0adbec1`, umbrella `f7faac7`.
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-igor-psr/` and `wave1-predis/`.
- **Left in Wave 1:**
  - 1.4 (S-B1-08): its `SECURITY.md` text is with the maintainer.
  - The `## [Unreleased]` CHANGELOG entries in every repo. The legend asks each repo's first beta8 commit to open one; Wave 1's commits did not, so one pass adds them.
  - The fix-checks of S-B1-02, -07 and -08.
  - The first push, on the maintainer's word (D6).

### 2026-11-20 17:45–17:57 CET — the toolchain wave, 1.4 (S-B1-08) and the CHANGELOG pass

- **1.4, S-B1-08 (LOW, S):** its fix, per its ticket. The maintainer reviewed the text in the vault and approved it ("go with your recommendations").
  - **One policy for every Waffle package,** written in `component-template` and copied byte for byte to the 25 libraries.
    - waffle's own longer policy is replaced; its private list, its 48-hour acknowledgement and its six-month rule carry over.
    - skeleton gets the French version (AGENTS.md §1), without the section on CI checks, since skeleton has no CI of its own yet.
  - **A correction to the recommendation the maintainer accepted:** projects created from skeleton never inherited its `SECURITY.md`. `skeleton/.gitattributes` already marks it `export-ignore`, with `CONTRIBUTING.md`, `CHANGELOG.md` and `create-project.sh`. The planned placeholder in `create-project.sh` would have fixed nothing, so it was not made.
  - **The regression check:** a new `wfl ci:check` rule. On the unchanged files it reports 8 findings (component-template, waffle and skeleton); after the change, no drift.
  - **Commits:** 26 policy commits (queue `addfc5c`, serializer `43671c7`, waffle `3544cd9`) and skeleton `7f7dc6a`; umbrella `a81e186` (the rule) and `d2ee226` (27 gitlinks).
  - **The maintainer's part:** private vulnerability reporting in every public repository (D9, by 2026-11-23). The API shows it still off in queue and serializer, so S-B1-08's fix-check waits for it.
  - **Not covered:** the umbrella, workspace, academy and documentation have no `SECURITY.md`. An organisation-level policy, in the organisation's `.github` repository, would cover them; that is the maintainer's call.
- **The CHANGELOG pass:**
  - The legend asks each repo's first beta8 commit to open `## [Unreleased]`, and Wave 1's commits did not. One pass added the section to the 25 libraries and skeleton. `component-template`'s CHANGELOG is the new-component starter and stays as it is.
  - Security lines name S-B1-02, -07 and -08 by ID, severity and component. cache's Predis line is marked breaking, and auth's lists the retired marks.
  - **Commits:** 26 (queue `7d39ae5`), umbrella `c358130`.
- **The fix-checks of S-B1-02 and S-B1-07** run from 17:58: for each finding, one `finding-verifier` writes the official verdict, and an independent read-only skeptic tries to refute the fix.

### 2026-11-20 17:58–18:02 CET — the fix-checks of S-B1-07 and S-B1-02

- A workflow of four agents, two per finding: the official `finding-verifier` (Opus, high effort) writes the verdict file, and an independent read-only skeptic tries to refute the fix. It took 3 min 36 s.
- **S-B1-07 (LOW, S): HOLDS**, by both agents. Recorded: `wfl audit:fixed 0.1.0-beta8 S-B1-07 queue@0e5e675 --run pilot`, so the pilot ledger has 1 of 31 fixed.
- **S-B1-02 (MEDIUM, M): contested.** The official verifier answers HOLDS; the skeptic answers that one part of the finding's scope is still open. The detail stays in the local evidence. S-B1-02 is not recorded until the maintainer decides.
- **S-B1-08** waits for private vulnerability reporting, which is part of its fix (D9).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-fix-checks/`, and the verdict files in `project_system/Audits/Beta8/pilot/verdicts/`.

### 2026-11-20 18:03–18:10 CET — S-B1-02 (MEDIUM, M): its fix completed, then checked again

- The maintainer took the recommendation: "go with your recommendation for S-B1-02".
- **The second part of the fix,** made in component-template and copied as before: queue `6c63c43`, serializer `d4b7a82` and the 24 other component repos.
- **Umbrella:** `9de2a0a` (the tightened `wfl ci:check` rules; umbrella-ci and fresh-install follow) and `6fa85a8` (26 gitlinks).
- **The regression check:** the tightened rules report 292 findings on the workflows as they were before this part, and no drift after it. All 29 workflows parse as YAML.
- **The fix-check runs again,** with both agents, on `queue@6c63c43`.
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-s-b1-02-part2/`.

### 2026-11-20 18:10–18:14 CET — S-B1-02 checked again: HOLDS

- **Both agents answer HOLDS** on `queue@6c63c43`, so S-B1-02 (MEDIUM, M) is recorded: `wfl audit:fixed 0.1.0-beta8 S-B1-02 queue@6c63c43… --run pilot`. The pilot ledger has 2 of 31 fixed (S-B1-02, S-B1-07).
- **Residual notes** that do not decide the verdict are kept in the local evidence for the maintainer: two downloads that pinned actions make at run time, and three blind spots of the new rules, none of which affects today's workflows.
- **Wave 1 is complete,** except S-B1-08's fix-check, which waits for private vulnerability reporting. Next comes the first push, on the maintainer's word (D6).

### 2026-11-20 18:16–18:42 CET — Wave 1 residuals: Composer and the Codecov CLI as fixed releases, the rules' blind spots closed

- The maintainer took the recommendations: "go with your recommendations, push and open the PRs". The sweep runs first, so the PRs' CI tests the final workflows.
- **Composer 2.11.2, checked against its SHA-256,** in the 26 component workflows and umbrella-ci (`tools: composer:2.11.2@sha256:dd158c0a…d028`).
  - setup-php, read at the pinned SHA (`src/tools.ts`, `add_tools.sh`), verifies a tool only in the form `tool:X.Y.Z@sha256:<hash>`. A mismatch on Composer fails the job, because setup-php turns `fail_fast` on for Composer.
  - The hash is the same from getcomposer.org and from the GitHub release asset's digest.
  - 2.11.2 rather than 2.10.3: it fixes GHSA-jhfp-4ppm-crmm and GHSA-w6hj-6587-3jh5 (high, both affect 2.10.3). CI's `composer:v2` already resolved to the latest 2.x, so CI never ran an affected version; the pin fixes the version and adds the check.
- **The Codecov CLI v11.3.2,** set with codecov-action's `version:` input, which defaulted to `latest`.
- **`wfl ci:check`:**
  - **New rules:** `composer` (Composer as `X.Y.Z@sha256:<hash>`, one value in every workflow) and `codecov` (a fixed CLI release). `igor hash` now compares against `.igor-sha256`, a new umbrella file, and `images` also reads job-level `container:` strings and `docker run` / `docker pull` lines.
  - **`--online`** checks, over the network:
    - the 7 pinned action SHAs against their version tags (`git ls-remote`, tags peeled);
    - `.igor-sha256` against igor's `checksums.txt`, and the Composer hash against getcomposer.org;
    - the TruffleHog image digest on ghcr.io, and the Codecov CLI release.
  - It calls curl, because the python.org build on macOS ships no trust store.
- **The regression checks:**
  - On the unchanged workflows: 264 findings (237 composer, 27 codecov). After the change: no drift, offline and online.
  - A wrong `.igor-sha256` fails both modes. A planted `container: ubuntu:24.04` and `docker run alpine:3.20` give one finding each; a `docker pull` by digest passes.
  - All 29 workflows parse as YAML, and the 24 library workflows other than telemetry's two are byte-identical to the template.
- **Commits:** 26 component repos (component-template `32c3514`, queue `c92e95e`, serializer `cc2c3c0`; each library's CHANGELOG CI line follows), umbrella `a32589e` (the rules, `.igor-sha256`, umbrella-ci) and `24a0287` (26 gitlinks).
- **Not in this sweep, for the maintainer:** the Docker images still pin `composer:2.10.3`: the skeleton, workspace and bench Dockerfiles, and `skeleton/create-project.sh`. That version is affected by the two high advisories above and by GHSA-fm2w-xgf2-f9fh (medium).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-ci-hardening/`.

### 2026-11-20 18:44–19:15 CET — the first push and the draft release PRs

- The maintainer's word: "go with your recommendations, push and open the PRs". It also amends D6: queue and serializer go up with the other repositories.
- **Before the push:**
  - Every repository is clean and none is behind `main`. `documentation` has no beta8 commit, so it gets neither a push nor a PR.
  - The 356 commit messages to publish were scanned for wording beyond finding IDs: none. The carried item `X-RETRY-CEILING` in `Roadmap_Beta8.md` repeats what `main` already says (`Retro_Beta7.md`, `Log_Beta7.md`).
- **The push (18:44–18:48),** one branch refspec per repository and no tag:
  - in the plan's order: academy's labs and sandbox, academy, component-template, the 25 libraries, skeleton, workspace, then the umbrella (`bdf95c9`), once every gitlink was found on its remote;
  - each remote head equals the local one;
  - the 28 public repositories report two rules bypassed through the maintainer's admin bypass: ref creation is restricted, and commits must have verified signatures.
- **A gap in the pre-push gate:** it answered "no PHP changes" in every submodule, though auth's range changes 3 PHP files. Run from a submodule, the hook moves to the umbrella, then reads the submodule's range in the umbrella's repository. auth's DoD passed after that change (`0990c34`), and again below. Like the pre-commit hook's blind spot, it is recorded here, not fixed.
- **Dependabot (18:56):** three PRs opened after the first sweep (queue#6, serializer#6, waffle#89, all TruffleHog 3.99.9) are closed with the standard comment; the branches carry v3.100.0.
- **The DoD sweep on the pushed heads (18:57–19:05):**
  - `wfl dod`: 27 PASS of 27 (the 25 libraries, skeleton and workspace), in 492 s;
  - labs' answer key (`composer verify`): OK, 54 tests and 122 assertions. sandbox `composer mago`: clean. `wfl ai:check`: clean;
  - `wfl academy:test` exits 2 by design: it runs the students' suite, which fails until the labs are solved.
- **The draft PRs (19:07–19:11):** 32, each from `pre-release/0.1.0-beta8` into `main`.
  - Each has the milestone `0.1.0-beta8` and the labels `release`, `dependencies` and `v1.0`, plus `breaking` on cache and `documentation` on the umbrella.
  - Each body contains:
    - the repository's `[Unreleased]` CHANGELOG section, or its commit subjects where it has no CHANGELOG;
    - the sweep's gate output;
    - the merge danger: Composer installs the release only on PHP `^8.5.12`, and cache needs `predis/predis` `^3.7.1`.
  - The umbrella's PR, [monorepo#17](https://github.com/waffle-commons/monorepo/pull/17), lists the 31 others:
    - academy: labs#3, sandbox#4, academy#5;
    - component-template#15;
    - the libraries: cache#16, config#41, console#16, container#34, contracts#75, error-handler#40, event-dispatcher#15, http#31, log#16, pipeline#38, routing#41, runtime#32, security#39, utils#38, waffle#90, http-client#19, auth#14, data#14, telemetry#11, telemetry-otel#11, async#11, queue#7, openapi#6, serializer#7, testing#7;
    - the apps: skeleton#14, workspace#21.
- **CI on the PRs (19:07–19:30):**
  - **The 25 libraries: green,** each on its pushed head, with the Wave 1 workflow. That workflow pins:
    - TruffleHog by digest;
    - igor-php 0.11.0 and Composer 2.11.2, each checked against its hash;
    - the Codecov CLI v11.3.2;
    - the PHP floor check.
  - **component-template's own run** skips every job by design (`github.repository != 'waffle-commons/component-template'`), as in beta7. Its workflow runs through the 25 byte-identical copies.
  - **No CI of their own:** skeleton, workspace and the academy repositories.
  - **umbrella-ci failed in one job, `wfl ai:check`**, on `bdf95c9`:
    - **Cause:** `soak-endurance` cites `bench/results` (`937fd0c`), which `bench/.gitignore` ignores as `results/`. A directory-only pattern matches a missing path only when the path ends with a slash. The folder exists on the maintainer's machine, so the local run passed; CI's fresh checkout has none.
    - **Fix:** `ai-check.py` also tries the path as a directory (`73317ab`).
    - **Checks, in a fresh local clone:** the lint fails before the fix with CI's message and passes after it; a planted missing path is still caught.
    - The other 28 jobs passed: the 25 components, workspace, the change detection and the SEC-03 gate.
  - **umbrella-ci on `73317ab`: green** (run 44791732660).
- **For the maintainer:**
  - the `0.1.0-beta8` milestones still carry their first due date (the API returns 2026-12-02), set before the tag moved (D2);
  - S-B1-02's repository-settings part, per repository once its release PR merges, the umbrella last;
  - private vulnerability reporting (D9), by 23 November.
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-push/`.

### 2026-11-20 19:25–20:05 CET — the push's three follow-ups, and the audit's quiet window moved

- The maintainer's word: "go with your recommendations for the three items".
- **Composer 2.11.2 in the Docker images** (was 2.10.3, which GHSA-jhfp-4ppm-crmm and GHSA-w6hj-6587-3jh5, high, and GHSA-fm2w-xgf2-f9fh, medium, affect):
  - **The pins:** `composer:2.11.2@sha256:919efe8e…`, the multi-arch index (16 platform entries). Docker Hub's API and the registry give the same digest. They sit in:
    - skeleton's `docker/Dockerfile` (the dev and builder stages) and `create-project.sh`;
    - workspace's `docker/Dockerfile`, which builds `waffle-dev`;
    - bench's `engines/waffle/Dockerfile`.
  - **How:** the tag was bumped first, keeping the old digest.
    - `wfl images:pin --verify --pull` then flagged exactly the 4 Dockerfile pins as stale; every FrankenPHP pin matched.
    - `--write` re-pinned those 4, and `--verify` is clean.
    - `create-project.sh` keeps its pin in a shell variable, so it was set by hand to the same digest.
    - Docker Hub's `2.10.3` tag had itself moved (rebuilt on 29 October), while the old pin still named the earlier build. That is why the pins carry digests.
  - **`waffle-dev`:**
    - its image was rebuilt (`wfl build waffle`);
    - a dry run of the entrypoint's `composer install` with 2.11.2 had nothing to do;
    - the container was then recreated (`wfl up --no-deps waffle`): every startup check passed, Composer 2.11.2 on PHP 8.5.12.
  - **The other images:**
    - skeleton `dev`: 179 s;
    - skeleton `prod`: 36 s, with `docker build --target prod`. Its compose file cannot build without `WAFFLE_AUTH_SECRET` set, because compose interpolates the whole file;
    - the bench engine: 941 s. Both builders ran `composer install` with 2.11.2 (58 packages).
  - **The DoD sweep in the rebuilt `waffle-dev` (19:44–20:00):**
    - `wfl dod`: 27 PASS of 27, `composer audit` clean;
    - labs' answer key OK (54 tests, 122 assertions); sandbox `composer mago` clean.
  - **Commits:** skeleton `38ee3e6` (with its CHANGELOG line), workspace `c3c13bd`, umbrella `6bf4c73` (bench) and `5cc5d9d` (gitlinks).
- **The hooks:**
  - **The cause, corrected:** only a submodule with an in-tree `.git` directory was affected: auth, async, telemetry and telemetry-otel.
    - git exports `GIT_DIR` to a hook, and there it is the relative `.git`. The submodule wrapper's `cd ..` made it name the umbrella's repository.
    - A `.git` file layout gets an absolute `GIT_DIR`, and `core.worktree` points back, so those hooks worked. queue's range simply had no PHP change.
  - **The fix:** the wrappers run the script from the submodule's working tree (`168f38f`).
  - **The regression test** `scripts/tests/test_git_hooks.py`:
    - it builds a throwaway umbrella with one submodule of each layout, installs the hooks with the real installer and stubs `docker`;
    - it fails on the old wrapper for the in-tree layout, for both hooks, and passes after the fix;
    - `wfl ai:check` runs it, now with 28 script tests.
  - **On the real repositories:**
    - the installer refreshed the installed hooks in 29 submodules;
    - on auth, `git hook run` now runs Mago and the tests in pre-push (`OK (253 tests, 488 assertions)`), and Mago's format check and lint in pre-commit (through a throwaway index).
    - component-template's hooks are left as they are: they date from before the installer excluded it (DX-02), and its `.git` file layout keeps them working.
- **The milestones:** approved. Their due date moves with the tag-date commit at checkpoint 2.
- **The audit's quiet window** moves from Monday 23 November to Tuesday 24 or Wednesday 25, the maintainer's pick, because the maintainer is unavailable on Monday.
  - The finders, checkpoint 2 and every later phase move by the same days, so the triage lands about 27–30 November instead of 26–28.
  - Wave 1 itself ended three days early.
- **Nothing pushed** (D6).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave1-composer-images/` and `project_system/Audits/Beta8/wave1-hooks/`.

### 2026-11-21 02:40–03:40 CET — Wave 2A day 1: S-B2-04 and S-B3-07, settled test first

- The maintainer: "go with your recommendations" (start Wave 2A with the two PLAUSIBLE findings, test first).
- **S-B2-04 (MEDIUM, S): confirmed.** Its regression test fails on the audited code against the dev stack's Redis 7.4.10, and a control run with `redis-cli` isolates the cause. Fixed in queue `c35dd82`.
  - Fix-check: the official `finding-verifier` and an independent skeptic both answer HOLDS. Recorded: `wfl audit:fixed 0.1.0-beta8 S-B2-04 queue@c35dd82b3f30 --run pilot`, so the pilot ledger has 3 of 31 fixed.
  - One residual is introduced by the fix: a cost per receive that grows with the pending list. Decision (2026-11-21, on the recommendation): keep the fix, measure again once S-B2-01, S-B2-05 and S-B1-03 have landed, and change the method only if the measurement asks for it.
- **S-B3-07 (LOW, S): confirmed.** Its regression test fails on the audited code. Fixed in queue `2b99fd7`.
  - The fix marks one method `#[WorkerSafe]` (igor 0.11.0 grades the change it makes on a leased client, which it undoes before the lease goes back), and queue's guard now permits igor's attribute namespace, as data's does.
  - **The first fix-check did not hold.** The skeptic showed that the fix broke one client configuration it was meant to protect, and the first regression test could not see it. Corrected in queue `61ef284`, with two more regression tests that fail on `2b99fd7`. The official verifier on `2b99fd7` was stopped before it wrote a verdict.
  - On `61ef284` the skeptic answers HOLDS WITH RESIDUALS. The official verifier is running; S-B3-07 is recorded only on its HOLDS.
  - The residuals outside this finding's scope go to the full-surface run (data and cache are in its scope).
- **Gates:** queue's DoD passes at `61ef284` (Mago clean, PHPUnit OK, coverage 97.93 %, igor 0 KO, no advisories).
- **Umbrella:** `d9fa729` and `c8bc6e4` (the queue gitlink). Nothing pushed (D6).
- **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/`, and the verdict files in `project_system/Audits/Beta8/pilot/verdicts/`.

### 2026-11-21 03:40–05:30 CET — Wave 2A day 1, continued: S-B3-07 recorded, S-B1-04, S-B3-02, S-B2-03

- The maintainer: "go with your recommendations" (the residual decisions offered at 03:40).
- **Decisions on the residuals:** S-B2-04's residual is kept as it is and measured again once S-B2-01, S-B2-05 and S-B1-03 have landed. The residuals outside the pilot's repositories go to the full-surface run.
- **S-B3-07 (LOW, S): recorded.** On `61ef284` both agents answer HOLDS: `wfl audit:fixed … S-B3-07 queue@61ef284defac --run pilot`. Its docblocks and the queue reference then say what the fix restores: queue `f85d49d`, documentation `9ad1a46`, umbrella `8b3e0e7`.
- **S-B1-04 (LOW, S): fixed and recorded.** The tests were changed first and failed on the audited code. serializer `938bd48`, documentation `16a6120`, umbrella `d1157d6`; both agents answer HOLDS: `wfl audit:fixed … S-B1-04 serializer@938bd4883e09 --run pilot`.
  - It changes behaviour for applications, recorded under `Changed` in serializer's CHANGELOG: only a validation exception gives a 422 its own message (RFC-011).
  - The skeptic found that the docs promised more than the error handler does; corrected in serializer `063d10e`, documentation `00301e2`, umbrella `0ff248e`.
- **S-B3-02 (MEDIUM, M; merges M-api-async-12): fixed and recorded.** The tests came first and failed on the audited code. queue `694e100`, documentation `ba1684f`, umbrella `cb2ba86`; the queue and workspace DoDs pass. Both agents answer HOLDS: `wfl audit:fixed … S-B3-02 queue@694e1008ad73 --run pilot`.
  - It adds public surface for the freeze's BC review, all additive: `QueueObservers` (the optional last parameter of both Redis classes), `EnvelopeCodec::read()`, `Envelope\Unreadable` and `Envelope\Enum\UnreadableReason`, and a direct `psr/log` requirement.
  - The skeptic's residuals were acted on after the recording, in follow-up commits: queue `ae8ca75`, workspace `5a3c36a` (the demo worker now passes its logger), documentation `967f9bc`, umbrella `61d6277`. The skeptic checks them again.
- **S-B2-03 (LOW, S; merges M-api-async-08): fixed, corrected after its fix-check.**
  - The first version (serializer `0b9af0f`, documentation `a87a2b4`, umbrella `fea1c51`) removed the per-value cost, but the skeptic measured a new cost on common requests, a behaviour change and a public class too open for the freeze. The official verifier on it was stopped before it wrote a verdict.
  - The correction (serializer `7d02a87`, documentation `4d4b1f8`, umbrella `22e797c`) is a per-lookup memo, internal and worker-safe. The skeptic now answers HOLDS: the per-value cost is gone, common requests cost what they did before, and the behaviour is unchanged. The official verifier is running; S-B2-03 is recorded only on its HOLDS.
- **The pilot ledger has 6 of 31 fixed** (S-B1-02, S-B1-04, S-B1-07, S-B2-04, S-B3-02, S-B3-07).
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 05:30–08:00 CET — Wave 2A day 1, continued: S-B2-03, S-B2-07, M-api-async-03 recorded; S-B2-09

- **S-B3-02's follow-ups:** a second re-check found one more LOW residual of the follow-up itself, fixed in queue `0718258`, documentation `64f32c3`, umbrella `ba52b21`.
- **S-B2-03 (LOW, S): recorded.** On the corrected `7d02a87` both agents answer HOLDS: `wfl audit:fixed … S-B2-03 serializer@7d02a87af5c8 --run pilot`. The verifier counted the reads before and after the fix and measured the common requests back at their audited cost.
- **S-B2-07 (LOW, S; merges S-B3-06): fixed and recorded.** The tests came first. queue `ed2c94f`, documentation `552c3d0`, umbrella `92aa65b`; both agents answer HOLDS: `wfl audit:fixed … S-B2-07 queue@ed2c94f29e21 --run pilot`.
  - Both agents found the same new LOW residual in the fix's own scope; corrected after the recording in queue `62b31be`, documentation `aa96e74`, umbrella `80f750f`, then checked again by the skeptic: it holds.
- **M-api-async-03 (LOW, S): fixed and recorded.** Tests first. serializer `57b73c6`, then queue's half in `62b31be`.
  - The first fix-check failed for a missing regression test on queue's half, and the skeptic found two more frames the fix could reach. Corrected in serializer `99fcbc4` and queue `c645d53`, umbrella `ce4ca12`; both agents then answer HOLDS: `wfl audit:fixed … M-api-async-03 serializer@99fcbc4cb550 --run pilot`.
  - The verdict's fix line named two repositories; it was split into the parsed `fix:` line and an `also verified:` line, its content unchanged, so `audit:fixed` could read it.
  - One residual, in a third-party extension's frame, is carried to the full-surface run; a further one in queue's set-aside was closed in queue `37e6e08`.
- **S-B2-09 (LOW, M): fixed, its fix-check running.** The maintainer chose (2026-11-21) that both parts land in beta8, so the BC review sees their final shape.
  - The retention half: queue `37e6e08`, documentation `6daaa71`, umbrella `92479f1`.
  - The console half, the new `queue:failed` command: console `0797452`, workspace `0e5e357` (registered on the worker's store), documentation `80f0d77`, umbrella `6786614`. The console, queue and workspace DoDs pass.
- **The pilot ledger has 9 of 31 fixed.**
- **New public surface for the freeze's BC review (FRZ-01)**, all additive: `EnvelopeCodec::encodeForDispatch()` and its payload limits; `StreamOptions::$unreadableMaxLength`; `RedisFailedMessageStore::$retentionSeconds`; `QueueException::outOfBounds()` and `setAsideTransport()`; the `queue:failed` command.
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 08:00–11:30 CET — Wave 2A day 1, continued: S-B2-09, S-B1-06 and M-api-async-01 recorded

- **S-B2-09 (LOW, M): recorded.** Both agents answer HOLDS on `queue@37e6e08`: `wfl audit:fixed … S-B2-09 queue@37e6e08b8d27 --run pilot`.
  - Follow-ups on both agents' residuals: queue `5275143` (a bounded trim), console `f40450d` (stricter options), documentation `23f7a8d`, umbrella `992f376`.
  - That follow-up's own re-check found a regression in it (the command refused the application's verbosity flags); fixed in console `d251830`, documentation `2d416fc`, umbrella `c90e541`.
- **S-B1-06 (LOW, S; merges S-B2-08 and M-api-async-02): fixed, corrected, recorded.**
  - The first version (queue `4a57d38`, documentation `27e9fc3`, umbrella `4faf59c`) moved a key; its skeptic showed that a rolling upgrade would lose data, and its official verifier was stopped before it wrote a verdict.
  - The correction (queue `236923c`, documentation `803ffcb`, umbrella `f8efd16`) keeps the key layout and reserves a name instead, so no migration is needed. The skeptic also found a case that stopped the worker in a loop; it is set aside now.
  - Both agents answer HOLDS on `236923c`: `wfl audit:fixed … S-B1-06 queue@236923c4c1b2 --run pilot`. Follow-up on the verifier's residuals: queue `c1c4f77`, documentation `937481d`, umbrella `e600652`.
  - **Breaking for applications**, recorded as such in queue's CHANGELOG: queue names keep to `[A-Za-z0-9._-]`, at most 200 characters, and `failed` is reserved.
- **M-api-async-01 (MEDIUM, M): fixed and recorded.** The tests came first. serializer `c4a4650`, umbrella `fba3c4a`; both agents answer HOLDS: `wfl audit:fixed … M-api-async-01 serializer@c4a465054a65 --run pilot`. Docs follow-up: serializer `0a48ea8`, documentation `cf626b9`, umbrella `46e2caf`.
- **The pilot ledger has 12 of 31 fixed.**
- **For the maintainer** (decisions, not taken): whether the queue-name rule is stated in contracts before the freeze (so that `queue:work` and `testing`'s in-memory queue apply it too); whether a list-element error carries its full nesting path, which changes the generated normalizers' signature.
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 11:30–14:00 CET — the maintainer's two calls; S-B2-01 and S-B1-01 recorded

- The maintainer: "go with your recommendations" on the two decisions offered at 11:30.
  - **The portable queue name is in the contracts:** `QueueDispatcherInterface::QUEUE_NAME_PATTERN` (additive), which the Redis Streams driver, `queue:work --queue` (a usage error, exit 64) and `testing`'s in-memory queue apply. contracts `a68786e`, queue `a4aa229`, console `330c9be`, testing `5c16064`, documentation `f003867`, umbrella `08b0e65`. Five DoDs pass.
  - **List-element errors keep naming the field only**; the generated normalizers' signature is unchanged.
- **S-B2-01 (MEDIUM, M; merges S-B3-01): fixed and recorded.** Tests first, one against the real Redis. queue `028ce8a`, console `c9f373d`, documentation `bb9ed94`, umbrella `dd18182`.
  - The official verifier ran real worker processes under a supervisor loop: the parent code loops, the fix gives up after the attempt limit. Both agents answer HOLDS: `wfl audit:fixed … S-B2-01 queue@028ce8a0c80b --run pilot`.
  - Follow-up on both agents' residuals (the dead-letter reason, the guidance on the claim idle time): console `4b7f221`, queue `0307cb1`, documentation `3161f13`.
- **S-B1-01 (LOW, S; merges S-B2-12): fixed and recorded,** within the decided scope (documentation and fixtures). Tests first. utils `708711c`, serializer `0087d12`, documentation `68925c5`, umbrella `1308315`. Both agents answer HOLDS: `wfl audit:fixed … S-B1-01 serializer@0087d12d76f1 --run pilot`.
  - Follow-up on both agents' residuals (utils' own fixture, a stricter test, one more line of guidance): utils `f3e18ef`, serializer `04d16c0`; the umbrella pins both follow-ups at `1d2fb9f`.
- **The pilot ledger has 14 of 31 fixed.** Residuals outside the pilot's repositories are carried to the full-surface run.
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 14:00–17:30 CET — M-api-async-04, S-B2-05, S-B1-03 and S-B1-05 recorded

- The maintainer: "go with your recommendations" (carry on both lines). Every fix below came with its tests first; each was recorded only on HOLDS from its official verifier and a skeptic (one skeptic covered two small fixes at a time).
- **M-api-async-04 (LOW, S): recorded** at serializer `6119373`. Follow-ups: serializer `55a92ed` (a boundary test), documentation `58c7449` (a status code the reference had wrong).
- **S-B2-05 (LOW, S): recorded** at queue `a8109ac`. Follow-up: queue `3cfd00a`. Umbrella `a21e7a1` pins both follow-ups.
- **S-B1-03 (LOW, S; merges S-B2-06 and S-B3-03): recorded** at queue `cb139ce`, with contracts `c9d44b4` (a behaviour guard, no signature change) and S-B1-06's `236923c`; documentation `b099515`, umbrella `3576f0c`. Part of the proposed fix is left to S-B3-04, which has its own trigger; both agents found the claim closed without it.
- **S-B1-05 (LOW, S; merges S-B2-11): recorded** at serializer `b23421a`, documentation `508dd3e`, umbrella `ff5b2df`. Follow-up on both agents' residuals: serializer `4c6f389`, documentation `f4daf4e`, umbrella `b316a00`.
  - **For applications:** a compiled serializer build made before this release is not loaded until it is rebuilt (the CHANGELOG says so).
- **A regression from this wave, found by S-B1-03's two agents:** a part of S-B2-01's fix could be driven to hold workers for a long time. Corrected in queue `0d3a7a4`, with a bound added in console `42d2f03`; umbrella `948a8f7`. The skeptic's re-check answers HOLDS.
- A background process left by an agent stopped earlier in the day was found running in the dev container and stopped.
- **The pilot ledger has 18 of 31 fixed.** Residuals outside the pilot's repositories are carried to the full-surface run.
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 17:45–20:30 CET — S-B3-04, S-B2-10 and M-api-async-10 recorded

- The maintainer: "go with your recommendations", then "proceed with your recommendations". Tests first for each fix; each recorded only on HOLDS from its official verifier and a skeptic (one skeptic covered all three).
- **S-B3-04 (LOW, S): recorded** at queue `546e4e2`; documentation `ecf03a7`, umbrella `023180c`.
  - **Known limit kept** (the maintainer's call): `acknowledge()` and `release()` return nothing, so `queue:work` cannot see a settle that did nothing. Carried to the FRZ-01 BC review; changing it means a contracts signature change.
- **S-B2-10 (LOW, S; merges M-api-async-11): recorded** at serializer `192db97`, with utils `f5638b6` (`File\PhpLint`). Follow-up on both agents' residuals: serializer `9e0d93c` (a lint refusal reported and tested).
- **M-api-async-10 (LOW, M; kept whole, D9): recorded** at serializer `192db97`, with utils `5a9cb8c` (`File\AtomicFile`) adopted by console `9e97dde`, openapi `9624c29`, data `7e43062` and cache `01dd9a5`; umbrella `aa1de0c`.
  - data and cache now require `waffle-commons/utils`, inside the perimeter.
  - The first fix-check answered FAILS: a verification that throws left a temporary file. Corrected in utils `e0475e2` and data `363fa80`, umbrella `ff54198`; the re-check answers HOLDS. Follow-up: utils `5ca4e18`, serializer `ec00b9e`, umbrella `02c5fae`.
  - **Found while correcting it:** `frankenphp php-cli -l` runs the file instead of linting it. The shared lint refuses that binary, so the code generators fail closed unless run with the `php` CLI (serializer README).
- **At push time:** utils goes first; then the utils lock entry is refreshed in serializer, console, openapi, data and cache, whose locks still pin utils at its beta7 commit.
- **The pilot ledger has 21 of 31 fixed.**
- **Nothing pushed** (D6). **Evidence** (local, git-ignored): `project_system/Audits/Beta8/wave2a-fix-checks/` and `pilot/verdicts/`.

### 2026-11-21 (morning to night) — the full-surface audit run, and the pilot at 26 of 31

- **Runtime moved to FrankenPHP 1.13.6 on PHP 8.5.13 (Caddy 2.11.9) before the audit** (the maintainer: "bump before init"): skeleton `08d4e1b`, workspace `0f28d9d`, umbrella `a24619b`. The Compose service images were re-pinned by digest (Redis 7.4.12, PostgreSQL 17.12). `wfl check:all --with-tests` passed on 27 components, igor reports 0 KO, the drain check holds, and the skeleton's production image builds. The gateway was not moved: its released `main` waits for its branch cut (D3). The composer `php` floor stays `^8.5.12`.
- **The security lens's threat notes were refreshed** (umbrella `455a2e8`), with public advisories only.
- **The [AUD-01] full-surface run, started the same day** (the maintainer's call, instead of Tue 24 or Wed 25):
  - **Scope:** 24 repositories plus the gateway, with the agentic, WebAuthn and calibration units, under the economy profile (verifiers and triager at high effort).
  - **Calibration:** 3 of 4 known defects found, as in the pilot.
  - **Finders and verification:** 26 finders raised 196 candidates. All 196 were verified blind (185 confirmed, 10 plausible, 1 refuted), and every HIGH got a verifier of its own.
  - **Triage:** after merging, **177 findings (0 CRITICAL, 5 HIGH, 44 MEDIUM, 93 LOW, 35 INFO)**. `wfl audit:check` is clean. The proposal: 78 MUST, 7 SHOULD, 92 COULD.
  - **Decisions:** none yet. They are the maintainer's.
  - **Cost:** about 8.6 M tokens.
  - **Evidence:** local, git-ignored, in `project_system/Audits/Beta8/release-audit/`.
- **Pilot findings recorded today (afternoon to night):**
  - **S-B3-05 (LOW, S):** queue `590e484`, umbrella `d1559ef`.
  - **M-api-async-09 (LOW, S):** serializer `36e3edb`, with utils `961831a` and `2fff09f`, and openapi `1926f6b`; umbrella `c4b755e`.
    - The first version, `2543674`, hid an author's mistake: an abstract `#[Dto]` class was dropped from the build silently. The skeptic caught it, and the rework keeps that error loud.
  - **M-api-async-05 (LOW, S):** queue `5d21a87`. Follow-up: queue `48076a5`.
  - **M-api-async-13 (LOW, S):** queue `24f6a73`. Follow-up: queue `87c11a1`, umbrella `e127c20`.
  - **S-B2-02 (LOW, M):** queue `57665b0`, workspace `cfad6e0`. Envelope signing is optional, the maintainer's choice for beta8. Follow-up: queue `156c5c9`, workspace `0fcbe0c`, umbrella `344c55d`.
- **The pilot ledger has 26 of 31 fixed.** The other five wait on the maintainer:
  - **M-api-async-06, -07, -14 and -15:** to re-sign as post-v1 (D9).
  - **S-B1-08:** waits for private vulnerability reporting in the public repositories.
- **Nothing pushed** (D6).

### 2026-12-04 — locks, Mago 1.61, dependency floors, the push, and the maintainer's calls

- **Security locks** (the maintainer: "bump the locks"): auth, telemetry-otel and the workspace lock webauthn-lib 5.3.17, symfony/serializer 8.1.13 and symfony/http-client 8.1.13, which clears their published advisories. `composer audit` is clean in every repository. Umbrella `7b99258`.
- **Mago 1.61.0 in every repository** ("go on Mago 1.61"), with native fixes. utils' numeric assertions now return the type they were given (`@template T of int|float`). event-dispatcher keeps one more scoped PSR-14 ignore, on `ListenerProvider::getListenersForEvent()` (the maintainer's option 1). Umbrella `d75ba6a`, `d694268`.
- **The follow-ups:**
  - Dependency floors, so that a dependent project can no longer resolve an affected release: auth requires webauthn-lib `^5.3.13` and symfony/serializer `^8.1.12`; telemetry-otel requires symfony/http-client `^8.1.12`; skeleton and workspace require webauthn-lib `^5.3.13`.
  - The dispatcher's ignore was re-measured against 1.61; the four alternatives are still rejected.
  - The 25 CHANGELOGs now name TruffleHog v3.100.1.
  - Umbrella `1499be2`, then this entry's commit.
- **Pushed** (the maintainer: "push everything"), 10:49–11:00, one branch refspec per repository, no tag, the umbrella last:
  - the 25 libraries, contracts and utils first;
  - documentation, whose `pre-release/0.1.0-beta8` branch is new on GitHub;
  - academy's labs and sandbox, then academy;
  - component-template, skeleton and workspace.

  Every pre-push gate passed, and the DoD passed on the 27 components' pushed heads (27 of 27).
- **Correction to the 2026-11-21 push note:** the utils lock entry cannot be refreshed at push time.
  - The consumers' locks pin `waffle-commons/utils` at `dev-main`, which Packagist serves from `main` (`20b7067`, the beta7 merge). `pre-release/0.1.0-beta8` is not `main`.
  - As in beta7 (`Log_Beta7.md`: "every lock refreshed after the contracts merge"), the locks are refreshed in the wave, after the contracts and utils merges.
  - Until then, CI on a draft PR whose code uses a beta8 symbol from contracts or utils runs against the beta7 versions and is expected to fail.
- **The maintainer's calls** (an interview on the open `@moi` items):
  - The gateway's beta8 branch: go (D3).
  - Measurement: no dedicated machines; hourly VMs, for the runs only (D4).
  - No days away until the tag, and more than an hour each weekday (D17).
  - The two igor-php issues wait until after beta8.
  - The six AI-layer findings close through `wfl ai:settings` (rules added by Claude, applied by the maintainer), plus a tag ruleset.
  - The four calls of 23 November are confirmed:
    - the workspace's dev secret defaults;
    - one key rule for bearer tokens, through `KeyMaterial` (pipeline, telemetry and queue's `EnvelopeSigner`);
    - the unused skeleton exception is removed;
    - the workspace's empty transaction on the shared Postgres stays.
- **After the push** (pushed at 11:16): umbrella-ci's SEC-03 gate flagged two comparisons that hold no secret. auth's `HostAllowList` now names its extra URL components (`d94bdf8`), and telemetry's `ApcuMetricStore` names the series it places (`a92569e`). `wfl dod:sweep` and `wfl ci:runs` join the monorepo (umbrella `43ce286`).
- **Two of the calls, done** (local commits, not pushed):
  - One key rule. pipeline's `ProbeMiddleware` and telemetry's `MetricsMiddleware` apply `KeyMaterial::isStrong()` to their bearer tokens, and queue's `EnvelopeSigner` to its signing key, instead of a 32-byte length floor (pipeline `2b6dc88`, telemetry `30901fe`, queue `e41b603`).
    - The three require `waffle-commons/utils`; their locks pin it at `dev-main`, like every other consumer, until the wave.
    - The two exceptions' `tooShort()` becomes `weak()`, which states the rule; both were unreleased.
    - The skeleton (`94416f8`), the workspace (`484044c`) and the documentation (`da5afe4`) no longer describe a length floor.
  - skeleton's `UnusableAuthSecretException` is gone (`cb777c6`): nothing threw it since the one-rule change of 23 November, and the CHANGELOG entry now names the `WeakSecretException` that ships.
  - DoD PASS: pipeline, telemetry (SEC-03 included), queue, skeleton, workspace.
  - `wfl sync:contracts` now mirrors utils as well as contracts into a consumer's vendored copy, with a test.
- **The measurement VMs** (D4): `bench/VM-SETUP.md`, what to create for each run and what to run on it (umbrella `547dd9d`).
- **The AI layer** (the maintainer: "put them in `wfl ai:settings`"), for the six agentic-layer findings S-AG-02, -03, -04, -05, -06 and -09. Local commits; nothing is applied yet.
  - `wfl ai:settings` now merges, on top of the existing rules:
    - asks before an edit of the controls that constrain the agent, and before commands that run another program, write a file or dispatch work, `gh workflow run` among them;
    - denies edits of git's configuration and hooks, reads of the credential stores in the home folder, `docker context use`, and a `docker exec` that slips another container in before `waffle-dev`;
    - pins the dev container's commands to named composer scripts and tools, and removes the four wildcards they replace.
  - Against today's team settings: allow +40 −8, ask +60, deny +26. A test pins what the merged rules decide for 48 commands.
  - `.git`, `.claude` and the four in-tree git directories are read-only in `waffle-dev` (workspace `c427b27`, with a test). `AGENTS.md` §6 describes the settings as the script writes them.
  - The maintainer's part: run `wfl ai:settings --write`, recreate `waffle-dev`, and create the tag ruleset on `*.*.*`.
  - What settings alone do not close, for the maintainer to decide:
    - S-AG-03's `sed … w` writes and S-AG-05's shell readers (redirections, globs, recursive searches) belong to the cockpit guard;
    - S-AG-09 needs either a guard path check for the audit agents' writes or a recorded acceptance;
    - S-AG-02 also proposes a `CODEOWNERS` file.

### 2026-12-05 — psalm 6.21.4, the decisions interview, the BC ledger, delta-1 and the waves

- **psalm 6.21.4** (morning; the maintainer reopened `[X-TOOLCHAIN]`): `vimeo/psalm` `^6.21`, locked at 6.21.4 where the lock is tracked, in 28 repositories: the 25 libraries (contracts `bde66c0` among them), component-template, skeleton and workspace. It replaces the kickoff's 6.20.13. Every gate green. Umbrella `e5488a5`.
- **The decisions interview:** the maintainer took every decision still waiting, in 13 dialogs. Each real choice was asked on its own, after a skeptic had checked it against the code; rows with no alternative were approved as themed batches. The register stays local (`project_system/Notes/beta8-kickoff/decisions-2026-12-05.md`, git-ignored). The tracked records are `Roadmap_Beta8.md`, the BC ledger's §10 and the roadmaps below.
  - **The tag (D2): Tuesday 29 December 2026.**
    - Runtime-final (every change to runtime behaviour landed) by Tuesday 22 December, and the soak's shakedown that day. The 72 h soak runs from Wednesday 23 to Saturday 26, and the exit gate is checked on Sunday 27 and Monday 28.
    - A runtime change after runtime-final voids the soak, and a failed soak adds about 4 days. RC1 moves to about 7 January 2027 and Gold to about late February 2027. The CHANGELOG stamp stays `2026-12`.
    - The `0.1.0-beta8` milestones are due 2026-12-29 (read back in six repositories).
  - **The spikes (D11, `Roadmap_Beta8.md` AXE 1):**
    - SPK-01 go, measured: a GATE-RESULT from hourly VMs before runtime-final, or the verdict returns to the maintainer.
    - SPK-02 no-go: the surface is deprecated in beta8 and removed in RC1; the template demos and the broadcast docs leave before runtime-final; 1.1 may re-add it as a hub-tested design.
    - SPK-03 go: the literal W3C vectors as tests before the tag; three seams and the ceremony header move to contracts.
  - **`[FRZ-01]` (D12):** every row of the BC ledger, its §4 as written plus the §10 answers. Among them: `ContainerInterface::get()` returns `object`; one exception root; the queue's `acknowledge()` and `release()` return `bool`; no `mixed` in contracts except PSR-16's and PSR-6's; the RetryPolicy and breaker ceilings (`[X-RETRY-CEILING]`).
  - **The kickoff's other open decisions:**
    - D8: two delta runs, the first now, the second after the naming pass and the gateway's 0.3.0, decided and fixed by about Monday 21 December.
    - D10: the skeleton's preload fix before runtime-final. The other leftovers (tests, CI, scripts, docs) may follow the tag.
    - D13: the RC1 SLOs, set before any soak data (`Roadmap_RC1.md` `[RC-04]`).
    - D14: 3–4 more hours on the benchmark's host-2 VM for the database-path gap, which beta8 publishes as measured.
    - D15: a tag push runs the wave's DRY run; the LIVE wave runs only from a dispatch with `dry_run=false` on the pushed tag.
  - **Also decided:**
    - one more push of every framework repository, never the gateway, before the soak's test run (about 22 December), on the maintainer's word then;
    - the soak harness alerts the maintainer, who checks within 12 h, holidays included; it never restarts the app; the RC1 VM stays up four weeks or more;
    - one `SECURITY.md` for the organisation, in its `.github` repository, pushed only on request;
    - a `*.*.*` tag ruleset on the umbrella with no bypass, which the maintainer turns off and on again around the release;
    - 16 items for the gateway's branch (GW-01 to GW-16), and one framework item in `waffle` before the tag (GW-KERNEL-ENV), named here by ID until they ship;
    - the six open AI-layer findings (S-AG-02 to -06 and -09) close through the cockpit guard, the audit agents' allow-lists, `wfl ai:settings` and a `CODEOWNERS` file, with one combined fix-check;
    - four smaller items: console's maker stubs (BC ledger §9), the skeleton's production compose, http-client's `Resilience\Settlement` marked `@internal`, and the workspace's French lines for the queue's signing key.
  - **The maintainer's own actions** (Claude reminds, never does them):
    - `wfl ai:settings --write`, then restarting and recreating `waffle-dev`, once the settings script carries the new rules;
    - the VM quota request on Monday 7 December, then the hourly VMs for SPK-01, for GATE-03 with D14, and for the soak, and the alert target;
    - the push of the organisation's `SECURITY.md`, and the framework push about 22 December;
    - on release day: the ruleset off, the tag, the LIVE dispatch, the ruleset on (§5).
- **The BC ledger** (`project_system/Logs/BC_Ledger_Beta8.md`): the review pass of 2026-12-04 (195 files, 265 rows, 169 decisions) and the decisions of 2026-12-05 in its §10. Umbrella `a49ee30` (16:50).
- **delta-1, initialised at 16:51** on umbrella `a49ee30`: `[AUD-01]`'s first delta run (D8).
  - 25 repositories: the 24 libraries other than `contracts`, plus `skeleton`.
  - Profile `balanced`: the finders on opus at medium effort, the verifiers and the triager on opus at high effort.
  - 21 finders: 13 security units (A01 to A10, W1, W2 and WA) and 8 modernization groups.
  - The evidence step ran for all 25 by 16:56, and the 21 finders had written their candidates by 17:30. Blind verification and the triage come next.
  - Archive: `project_system/Audits/Beta8/delta-1/` (local, git-ignored).
- **The roadmaps:**
  - The tag date in one commit, as D2 asked: `Roadmap_Beta8.md`, the master train table and its RC1 guard, `Roadmap_RC1.md`, `Roadmap_v1_Gold.md`, the post-v1 banner and AGENTS.md §5b. Umbrella `8c75929` (17:24).
  - The decisions, in the umbrella commit "docs(roadmap): record the 2026-12-05 decisions":
    - `Roadmap_Beta8.md`: AXE 1's dated verdicts, D8, D10 to D15, the `[FRZ-01]` to `[FRZ-03]` states and the carried items;
    - `Roadmap_RC1.md`: the SLOs, the removal check on both deprecation markers, the `^8.5.13` floor and D15;
    - the master roadmap: the reactive non-goal and D15; `Roadmap_v1_Gold.md`: D15;
    - `Roadmap_Post_v1.md`: §2's reactive row, a new §6 (four rows) and the `M-kernel-04` amendment;
    - AGENTS.md: D15 in §5b and §6.
- **The waves started** (local work; nothing pushed):
  - contracts: the `[FRZ-01]` wave, contracts first, then `wfl sync:contracts` and each consumer's gates (edits under way, not yet committed when this entry was written);
  - the umbrella: the bench keeps its host record and k6 can run on generator G (`4d915c4`, D14), `scripts/ci-check.py` can be imported by its tests (`24a1247`), and D15's change to `release-wave.yml` (under way, not yet committed);
  - the gateway, on its `pre-release/0.1.0-beta8` branch: GW-01, GW-14, GW-02 and GW-04 (`6f6a822`, `c301e5d`, `11f7ddf`, `efb609e`, 17:26–17:30).
- **Found while recording, for the maintainer:** the register and the ledger's §10.1 have `BC-POLICY.md` state that `run()` drains up to budget × 8 tasks. Since async `65c82a2` (2026-11-22) the budget spans every drain round, so one request runs at most `$budget` tasks in all, over up to 8 rounds (the `MAX_ROUNDS` docblock and async's README). `Roadmap_Beta8.md` records the two limits without the product; the `BC-POLICY.md` line waits for the maintainer's word.

### 2026-12-09 — the contracts wave closed, C2, the docs pass, and the 12-05 umbrella lanes

Everything below was done as recommended on the maintainer's standing word of 2026-12-09 ("continue as long as
you need to proceed with recommendations in order to have the beta8 ready ASAP"): local commits, nothing pushed.
The commit list is in the local register (`project_system/Notes/beta8-kickoff/c1-closeout-decisions-2026-12-09.md`).

- **The 12-05 decisions recorded** in the roadmaps and AGENTS.md (umbrella `7b318f0`).
- **C1, the contracts wave, closed:** the 32 small contract-text calls of its close-out, recorded as BC ledger
  §10.6, then contracts pinned (umbrella `ba6c98e`).
- **C2 complete:** every framework component, the skeleton, the workspace and the gateway follow the frozen
  contracts, each with its definition of done green. The DIAG-02 sweep marked or fixed the services the dev boot's
  compliance scan now checks. The docs pass brought `documentation/` to the beta8 contracts, with an upgrade note
  on that scan, and its README to `0.1.0-beta8` (pins `55d0de5`, `f45f0c5`, `a84f349`).
- **The maintainer's go on three open questions:** the reactive-broadcast skill follows the SPK-02 no-go
  (`f7116c2`); RFC-022 §3.2, `save()` is an upsert (`551a058`); the documentation README (above).
- **The 12-05 umbrella lanes,** left in the working tree when the prep workflow hit the usage limits, each
  reviewed against its brief, the register and the code:
  - D15 in `release-wave.yml`, with the skills and reference pages on the release-day order (`f900774`);
  - two `wfl ci:check` rules, D15 and GW-09 (the gateway's stack images are the skeleton's), with their tests
    (`63e93c2`);
  - the umbrella CI's skeleton job (`54a9618`, plan 5.6);
  - the umbrella tag lock's template, so `wfl rulesets:check` expects it (`a16da45`; 30 aligned);
  - the code owners' control plane (`3573636`) and the `wfl ai:settings` denies (`d542b22`);
  - the nine remaining RFC edits of `[DOC-02]` (`d5d4bda`);
  - the umbrella CHANGELOG's first beta8 lines (`649a22d`).
- **Found:** the committed `.claude/settings.json` still lacks the hardened rules `scripts/claude/settings-apply.py`
  holds (its dry run adds 136 lines). The S-AG findings they fix stay open until the maintainer runs
  `wfl ai:settings --write`.
- **Still to do before the gate:** the soak harness (only a draft clean-export script exists), cockpit 0.7.8 and
  its combined fix-check, delta-1's last 15 verifications and its triage.

### 2026-12-09 (afternoon) — delta-1 triaged, the workspace production image, the soak harness, two runtime defects

As recommended, on the maintainer's standing word of 2026-12-09: local commits, nothing pushed.

- **Delta-1, ready for the maintainer's decisions:** its last 15 verifications, then its triage. 82 findings:
  0 critical, 0 high, 13 medium, 53 low, 16 info; the proposal sorts them 26 MUST, 2 SHOULD, 54 COULD. `wfl
  audit:check` is clean, with one PLAUSIBLE verdict left as such. Every decision field is empty: the decisions are
  the maintainer's (`project_system/Audits/Beta8/delta-1/`).
- **The workspace production image (C3):** `workspace/docker/prod/`, built from the clean export. The AOT
  artefacts are compiled at build time into a cache the worker cannot write, preload is on, the worker runs as a
  non-root user, and the soak stack runs it on a read-only root. `APP_ENV=bench` (`config/app_bench.yaml`) opens
  the SPK-01 deferral route (`/bench/defer`, every parameter bounded), closed in every other environment.
  `WAFFLE_CONNECTION_TRACKER` turns the connection tracker on outside dev, for the soak (workspace `14e7975`).
- **The soak producer:** `bench:enqueue` puts e-mails on the queue at a fixed rate, so that `queue:work` works
  for the whole campaign (workspace `b8b72e9`).
- **A metrics defect, found while booting the soak stack:** `waffle_http_requests_total` counted every
  application exception (a 400 on a bad host, a 401, a 404, a 422, a 429…) as a 500. `TracingMiddleware` records
  the status it sees; the error renderer decides the real one, further out. Fixed where the stack is wired: the
  same error handler again, just inside the tracing middleware (workspace `f42d8d9`, with a wiring test), and
  documented in `how-to/enable-telemetry-and-metrics.md` step 3 (documentation `eec7df3`) and the telemetry
  README (`f9a0744`). Teaching the middleware the rendered status would need a contract: proposed for after v1,
  the maintainer's call.
- **The 72 h soak harness (`[STAB-01]`):** `bench/soak/` (umbrella `f310ef0`). `soak.py` prepares a run (its own
  directory outside the checkout, secrets in `env/`, `MAX_REQUESTS` above the run's total) and brings up two
  replicas behind a `/readyz` load balancer, with PostgreSQL, Redis, the queue worker, the producer and the
  fan-out's downstream. It then runs k6 (`bench/k6/scenarios/soak-workspace.js`). Every minute it samples and
  scans the logs and k6's failures; every hour it regresses the slopes with their 95 % bound. It alerts the
  maintainer's phone and never restarts the app. `chaos` injects one fault at a time; `down` collects every log.
  55 tests.
- **Three laptop trials** (a function check, never a figure) went through the four faults. The rolling restart
  lost no request. On the Redis restart the limiter failed open and the queue worker was restarted. The fan-out
  failed inside the upstream window, then its breaker closed. The trials found eight defects in the harness or
  its stack, each fixed before the commit:
  - `queue:work` exits 1 when Redis restarts and counts on a supervisor (its documented fail mode): Docker
    restarts the worker, and only it, and the harness counts each restart;
  - the FrankenPHP process's descriptors are root's to list (its binary carries a file capability): the probes
    run as root, read only;
  - the sampling-gap check never saw a sample succeed (it compared bound methods with `is`);
  - a leak alert fired on minutes of warm-up: it now waits for a settled fit of 6 hours;
  - a counter's growth, and a k6 failure (stamped to the second), were dated by a point: both are now judged
    over their whole interval against the fault windows;
  - an alert held inside a fault window silenced the same alert for 30 minutes after it;
  - an exception in the hourly analysis would have ended the run: every step of the instrument is guarded;
  - the pool gauges read 0 (D-162): sampled, not analysed.
- **A pool defect, found by the database-restart trial:** a connection the database dropped mid-transaction
  stayed inside its transaction (its rollback failed), and inside the ping freshness window ([CARRY-01]) the pool
  dispensed it again without the probe: the next request failed with "There is already an active transaction".
  The pool now turns such a connection away and opens a new one (data `c3019d7`, two tests, red then green;
  documentation `0e01e79`). Before runtime-final, as a bug fix. A fourth trial, on an image built from the clean
  export at `5bc509a`, restarted the database twice: the error did not come back, and the run ended without a
  finding (every failed request inside a window, no error line outside one, no orphaned connection).
- **For the maintainer, a design question the trial raised:** both replicas' `/readyz` check the database, so
  during the database restart both left the load balancer at once and every route answered 503 for about two
  seconds, the routes that never touch the database included. It falls inside the fault window. Whether readiness
  should check a database every replica shares is the maintainer's call (RFC-023); nothing is changed.
- **Pins:** umbrella `336a86d` (workspace, documentation, telemetry) and `5bc509a` (data, documentation).
- **Still to do before the gate:** SPK-01's k6 scenario, its run script and its GATE-RESULT template;
  `bench/VM-SETUP.md`'s per-run sections; cockpit 0.7.8 and its combined fix-check; the maintainer's delta-1
  decisions.

### 2026-12-09 (evening) — the response reaches the client before the deferred work; the SPK-01 harness

As recommended, on the maintainer's standing word of 2026-12-09: local commits, nothing pushed.

- **A runtime defect, found by SPK-01's first check:** under FrankenPHP the client waited for every deferred task.
  FrankenPHP sends what the emitter wrote when the request's handler returns, and `WaffleRuntime::finish()` ran
  `terminate()`, which drains the async deferred tasks, inside the handler. On the workspace production image, a
  request deferring about half a second of work answered in about half a second, as the inline mode did; with the
  fix it answered in a few milliseconds and the tasks still ran (laptop, a function check). `finish()` now calls
  `frankenphp_finish_request()` between emit and `terminate()`, after a failed emit too; another SAPI is unchanged
  (runtime `dadc622`, three tests, red then green, `wfl dod runtime` PASS; documentation `1b83776`; pin `ea898eb`,
  image `waffle-workspace:prod-ea898eb` from the clean export). Before runtime-final, as a bug fix. The gateway gets
  it once it resyncs onto the local beta8 tree or moves to beta8.
- **The SPK-01 harness (`[SPK-01]` `[ASYNC-01]`, D11):** `bench/spk01/` and `bench/k6/scenarios/spk01-deferral.js`
  (umbrella `4568637`). `spk01.py drive` runs on generator G: it starts the subject on host 2 over SSH (the
  workspace production image, one replica, `APP_ENV=bench`), runs k6, always stops the subject, and copies host 2's
  run back without its secrets; host 2 samples the replica's cgroup CPU counter once a second. `analyze` checks the
  thresholds fixed today, before any measurement run:
  - T1, the budget holds at 64 tasks: no failed request, no runner warning;
  - T2, deferral keeps at least 90 % of the heavy work off the response;
  - T3, the runner costs at most 50 µs per deferred task (95 % bound), in CPU at low load, and in CPU and worker
    time with every worker busy.

  `local` is the one-machine function check, which never gets a verdict. 27 tests; the record's template is
  `bench/spk01/GATE-RESULT.template.md`.
- **A method amendment, made after two laptop function checks and before any measurement:** on the laptop a
  deferred task looked several times costlier with every worker busy than at low load, and held its worker several
  times longer than it used the CPU. The low-load line alone could have passed T3, and the first validity rule (90 %
  of the CPUs in the closed-model steps) would have voided the very run that shows it. Hence the saturation steps
  (work 0, none against 64 tasks), T3's terms under load, and closed-model steps judged valid when the subject's
  workers set the pace. The bound is unchanged; the gate is only stricter. A hypothesis for the VM run to test,
  nothing more: each task's Fiber maps and unmaps its own C stack, and unmapping memory in a multi-threaded process
  (FrankenPHP) interrupts every CPU running its threads.
- **`bench/VM-SETUP.md`, one section per run** (umbrella `e11e853`): a SPK-01, b D14, c GATE-03, d STAB-01,
  e RC-04. It adds k6 v2.3.0 natively on host 1 and G, checked against its release digest. The workspace image's
  export is limited to its 26 gitlinks: academy, private, is never checked out on a VM, and an export without
  `--only` stopped there. `soak.py` and `clean-export.py`, which the soak README runs directly, were not executable
  in git: fixed.
- **For the maintainer:**
  - run a needs code that is still local (the runtime fix, this harness): the separate push the 2026-12-05 decision
    provides for, before the VMs are created;
  - GATE-03 (run c) is not ready: the gateway's production image from the local beta8 tree (D1) and a generator on G
    are still to come (the gateway's `perf-run.sh` targets `localhost` and reads the gateway through `docker exec`);
  - the gateway publishes its port on every interface (no `GATEWAY_BIND`): on the VMs the provider's firewall keeps
    it private; changing its compose is the maintainer's call.
- **Still to do before the gate:** the SPK-01 run on host 2 + G; cockpit 0.7.8 and its combined fix-check (it edits
  the controls that constrain the agent: on the maintainer's approval); the maintainer's delta-1 decisions.

### 2026-12-09 (night) — the push, cockpit 0.7.8, the combined fix-check, cockpit 0.7.9

On the maintainer's word for the push and for cockpit 0.7.8 with one combined fix-check; the rest as recommended, on
the standing word of 2026-12-09: local commits after the push.

- **The push:** the umbrella (`43ce286..fcc7ba7`) and the `pre-release/0.1.0-beta8` branch of each framework
  repository, 30 repositories in all; not the gateway, no tag. The CI runs of the pushed heads (`wfl ci:runs`): 7
  green, 19 red, 8 without a run. The red ones fail on lock skew: their `composer.lock` pins `contracts` and `utils`
  at a dev-main from before beta8. The fix is a lock refresh of the consumers once `contracts` and `utils` land.
- **Cockpit 0.7.8** (umbrella `814ab7a`, `d65205f`): the 2026-12-05 decisions AI-guard, AI-agents and AI-guardfp.
- **The combined fix-check** (one blind finding verifier on `umbrella@814ab7a`, about 250k tokens and 13 minutes):
  S-AG-04 and S-AG-06 hold, recorded with `wfl audit:fixed`; S-AG-03, S-AG-05 and S-AG-09 fail. The routes are in the
  run's verdicts (local), kept under dated names beside the 2026-11-22 round.
- **Cockpit 0.7.9** (umbrella `ca6a5f4`, `c600644`), the three failures' follow-up, tests first (299 tests, 18 new;
  `tsc`, `claude plugin validate` and `wfl ai:check` clean): letter case counts for nothing, as on the volume; the
  home folder's dot-entries and `~/Library`'s app-data folders are credential areas no tool reads (the verdict: a
  list of stores cannot be complete), but for this project's Claude folder and the public ssh files; more spellings of
  a sed write; PHPUnit's options read as PHPUnit 12.5 reads them; the Grep tool and a Monitor's command meet the
  guard; the soak analyst gets an allow-list; the audit agents and the soak analyst call only their tools and spawn
  none. S-AG-03, -05 and -09 stay open in the ledger until a fix-check holds them. The choices, the residuals and the
  routes are in a local note (`project_system/Notes/beta8-kickoff/cockpit-0.7.9-2026-12-09.md`).
- **For the maintainer:**
  - confirm or veto two choices beyond the 12-05 decisions: the credential areas (no tool reads `~/.gitconfig`,
    `~/.zshrc` or `~/.claude/settings.json` any more), and the tool allow-list of the confined agents. An agent whose
    type the cockpit cannot tell keeps its tools: the engine's own forks (memory, an artifact's comment, a Slack
    thread) are such agents;
  - one re-check of S-AG-03, -05 and -09 on `umbrella@ca6a5f4` (one blind verifier, about 250k tokens);
  - `/reload-plugins`, then `wfl ai:settings --write`, recreate `waffle-dev` and commit the settings (AI-settings);
  - the delta-1 decisions; the push of the local commits since `fcc7ba7`.

### 2026-12-09 (late night) — the re-check on 0.7.9, the push, cockpit 0.7.10

On the maintainer's word for one re-check and the push; cockpit 0.7.10 as recommended, on the standing word of
2026-12-09.

- **The push:** the umbrella's five local commits (`fcc7ba7..04e4eca`); no tag.
- **The re-check** (one blind finding verifier on `umbrella@ca6a5f4`, 168,619 tokens): S-AG-03, S-AG-05 and S-AG-09
  fail again, each on routes of the classes below. Nothing recorded with `wfl audit:fixed`. The verdicts (local) are
  kept under dated names beside the earlier rounds.
- **Cockpit 0.7.10** (umbrella `1045ee8`, `c1afad9`), tests first (315 tests, 16 new; `tsc`, `claude plugin validate`
  and `wfl ai:check` clean; a probe on this machine's real paths, 0 unexpected). Fix classes:
  - S-AG-05, S-AG-09: a path counts in every spelling the volume and the kernel give it, and fails closed where the
    guard cannot place it;
  - S-AG-05: a link to, or a recursive copy of, a folder that holds a credential area is refused;
  - S-AG-03, S-AG-05: a reader option that runs a program, loads a module or writes a file is refused in every
    spelling the tool accepts;
  - S-AG-09: the blind verifier reads nothing outside the umbrella that may hold copies of a run's files, nor the
    local notes.

  S-AG-03, -05 and -09 stay open in the ledger until a fix-check holds them. The choices, the residuals and the
  routes are in a local note (`project_system/Notes/beta8-kickoff/cockpit-0.7.10-2026-12-09.md`).
- **For the maintainer:**
  - `/reload-plugins` (the loaded cockpit stays 0.7.9 until then);
  - confirm or veto three choices: another spelling of a path (an external volume included) is refused to every
    tool; `~name` and a climb out of a folder are refused to every reader; the blind verifier narrows a long output
    instead of reading the saved copy;
  - one re-check of S-AG-03, -05 and -09 on `umbrella@1045ee8` (one blind verifier, about 170–250k tokens);
  - the push of `1045ee8`, `c1afad9` and this entry;
  - still open: `wfl ai:settings --write` and recreating `waffle-dev`, the delta-1 decisions, the 0.7.9 choices, the
    consumers' lock refresh.

### 2026-12-11 — the four runtime-final items

On the maintainer's word ("go with step 1", after a status check: the tag stays Tuesday 29 December). Local commits,
nothing pushed.

- **GW-KERNEL-ENV** (waffle `6f04913`; documentation `3e2413c`, `f7cbe4f`; umbrella `0a5ecd7`): `AbstractKernel::boot()`
  reads the `waffle.env` key, then the `APP_ENV` process variable, then `prod`; a key that is not a string refuses
  the boot. BC ledger §7.3 gains the `waffle.env` row. `wfl dod waffle`: pass.
- **GW-06, the skeleton's half** (skeleton `3d1656b`): `public/index.php` refuses `APP_ENV=test` with a French
  `TestEnvironmentServedException`. Run in a subprocess with `APP_ENV=test`, the real front controller answered
  "Hello from Waffle!" with exit 0 before; it stops on the guard with exit 255 now.
- **D10** (skeleton `96edbf9`; umbrella `1a17a29`, with the `[X-DEMO-HYGIENE]` state): `config/preload.php` selects the
  `src/` folder of each package under `vendor/waffle-commons/`, by real path (`App\Preload\FrameworkSources`). On the
  dev container's optimized classmap (6,817 entries), the old substring test took 6,743, Psalm, PHPUnit, Predis and
  53 project classes included; the new one takes the framework's 619. Their real preload, through a loader without
  the dev packages' files autoloads (the image installs with `--no-dev`), exits 0 with 657 classes and nothing on
  stderr. With the full dev autoloader, a CLI preload stops after the script on two dev-only files autoloads
  (`amphp/byte-stream`, `php-mock-phpunit`), whichever selector runs.
- **Plan 5.5, the workspace's half** (workspace `72abf86`; umbrella `ab02932`): the mirror of skeleton `d6791c9`.
  Every logger comes from `Workspace\Factory\LoggerFactory` (`WAFFLE_LOG_STREAM`, standard error by default), and
  `phpunit.xml` sends the test logs to `var/log/test.log`. The 11 JSON log lines leave the console; what remains there
  (496 lines, 13,249 bytes, from 507 and 16,825) is the OpenTelemetry console exporter's span dumps and two
  `bench:enqueue` messages. `wfl dod workspace`: pass.
- **The skeleton's DoD** passes mago, tests, coverage (98.67 %) and igor; composer audit fails on the lock's
  `predis/predis` v2.4.1 (PKSA-f9j7-4qg7-xnh7, critical; PKSA-b567-hr8h-6y87), which `waffle-commons/cache` dev-main
  (beta7, `predis ^2.4`) brings in. cache's beta8 branch requires `^3.7.1`: the wave's lock refresh resolves it, and the
  gate stays red until then.
- **Found, then fixed on the maintainer's go** (workspace `354d100`): the workspace's `config/preload.php`
  (`14e7975`, written for its production image) tested `/vendor/waffle-commons/` against classmap paths of the form
  `/app/vendor/composer/../waffle-commons/…`. On the dev container's optimized classmap (7,814 entries) it selected 0
  classes, so the soak's image and the SPK-01 bench image preloaded none of the framework. The skeleton's fix
  (`Workspace\Preload\FrameworkSources`) selects the framework's 684; their production-like preload exits 0 with 727
  classes and nothing on stderr. A runtime change, landed before runtime-final. `wfl dod workspace`: pass.
- **For the maintainer:**
  - the push of the umbrella's commits from `0a5ecd7` on, with waffle, documentation, skeleton and workspace;
  - step 2: the blind fix-check of the seven FRZ-01 findings, then S-A06-02.

### 2026-12-11 (afternoon) — step 2: the fix-check of the FRZ-01 findings

On the maintainer's word ("continue"). Local commits, nothing pushed. The audit gate went from 12 problems to 4;
the ledger has 161 of its 165 fixes recorded, and the seven `[FRZ-01]` findings are settled.

- **S-A06-02 (MEDIUM, security, S):** the gate compared the ledger's `security@54b0529` with the first verdict in
  `verdicts/fix-S-A06-02.md`, the skeleton pass B check (`skeleton@152090b`). Both verdicts HOLD; the file now puts
  the framework one first, with a dated note, and no verdict text changed.
- **Before the check**, the claim locations were read at the umbrella's pins. Of the seven, one fix lacked a
  decided part: M-kernel-23's data half. Decision 8.5 (BC ledger §10.2) keeps data's `ValidationException`, and the
  data position it adopts makes the class pass 422, like every other validation failure; it passed 0. Done tests
  first (data `ed3d169`, documentation `bdccdfb`, umbrella `b574550`); `wfl dod data`: pass, coverage 96.54 %.
- **One blind `finding-verifier`** (opus, effort high; 198,570 tokens, 97 tool calls, about 8 minutes) checked the
  seven against the claims, the fix commits and the maintainer's recorded decisions:
  - HOLDS, recorded with `wfl audit:fixed`: M-foundation-01 (LOW, contracts, M) and M-foundation-06 (INFO,
    contracts, S) at `contracts@5e6f05f`; M-kernel-03 (LOW, waffle, S), M-kernel-20 (MEDIUM, waffle, S) and
    M-kernel-23 (LOW, waffle, M) at `waffle@e66ae34`. Their residuals are the ones the decisions keep (§10.1:
    `MutationRecord` leaves at RC1; §10.2 8.5 and D-078: the component exception classes callers catch through the
    contracts' interfaces).
  - FAILS: M-security-01 (LOW, security, M). The decided narrowing holds, but the regression test the decision
    asked for did not exist. Written since (security `3e4c37e`, umbrella `628a86b`; `wfl dod security`: pass,
    coverage 99.28 %). A second blind verifier (opus, effort high; 93,778 tokens) re-checked it: HOLDS, recorded at
    `security@3e4c37e`.
  - FAILS: M-console-ops-11 (LOW, console, M). The decided remedy holds, with a test that fails on its parent. Two
    other parts of the claim are outside the decision. The maintainer moved the finding to post-v1 and signed it
    from a terminal (`.scratch/release-audit-0.1.0-beta8/sign-2026-12-11.sh`, local). Its row is in `Roadmap_Post_v1.md`
    §5, which records that its decided part shipped in beta8.
  - The two failed rounds are kept as `fix-<ID>.2026-12-11.md`, and M-kernel-03's 2026-11-22 round as
    `fix-M-kernel-03.2026-11-22.md`.
- **For the maintainer:** the four open problems are S-AG-02, -03, -05 and -09 (the cockpit steps in the vault
  TODO).

### 2026-12-11 (evening) — step 3: the gateway lane

On the maintainer's word ("proceed"). The gateway's `pre-release/0.1.0-beta8` branch stays local, never pushed; the
framework changes are local commits.

- **GW-12, the circuit-group trial** (gateway `526e57f`): a test composes the gateway's breaker with
  `withCircuitGroup()` by path prefix, against a real Redis. It found no behavioural defect. The docblocks said
  neither that a group's circuit is named `<origin> <group>` nor that groups must come from a small fixed set. Fixed
  in the framework, docblocks only (contracts `093f8e9`, http-client `e9ba521`, documentation `3faecbe`, umbrella
  `940f84a`; `wfl dod contracts` and `wfl dod http-client` pass).
- **GW-13** (gateway `87f983a`), each red without its fix:
  - a SQLSTATE class 42 failure is rethrown, a 500 with its detail masked, instead of a 503
    `database_unavailable`;
  - a Redis DSN with a path, a query or a fragment is refused;
  - an unset pool size is left to `PDOConnectionPool`.
- **GW-06, the gateway's half** (`1a45aa0`): `public/index.php` refuses `APP_ENV=test`, tested on the real front
  controller (exit 255, nothing on stdout).
- **GW-03** (gateway `17dc592`, umbrella `8ec4f44`): the dev, lab, bench and perf overlays publish the gateway on
  `${GATEWAY_BIND:-127.0.0.1}` (`ports: !override`), tested. `bench/VM-SETUP.md` sets `GATEWAY_BIND` with
  `LEGACY_BIND` for run c.
- **GW-07** (`1322e03`): Mago's Kan-defect rule runs at its default threshold. Only the compose test exceeded it;
  it is now split into three classes.
- **GW-16** (documentation `6f30fbf`, umbrella `0b0148b`): `waffle.paths.root` is documented as the preferred
  root, and `APP_ROOT` as its fallback throughout 1.x.
- **D1 (a), exit gate #5's build path** (gateway `4419c48`, `d38998f`; the `ecoshield` skill, umbrella
  `da5015b`):
  - What it is: the Dockerfile's `builder-export` stage installs the `waffle-commons` packages from a clean export
    (path repositories in copy mode), the rest from `composer.lock`. `docker-compose.export.yml` runs the stack on
    the prebuilt image.
  - Built and run on the laptop from umbrella `8ec4f44` and gateway `4419c48`:
    - the fifteen packages at `0.1.0-beta8` and predis 3.8.0, as in the tested local tree;
    - `check-image`: 0 forbidden paths in 14,590 entries;
    - the production stack healthy.
  - It is a shakedown of the build path, not a measurement.
- **GW-15, measured, its fix open.** Read on that image through Caddy's admin API (`/frankenphp/threads`):
  - The production compose (16 workers, `PHP_NUM_THREADS` unset, so 4) runs 20 PHP threads: 16 worker threads and
    4 regular ones. The perf overlay (2 workers, `PHP_NUM_THREADS=4`) runs 6.
  - On FrankenPHP 1.13.6, `num_threads` counts the regular threads, the workers come on top, and nothing is
    refused. The 0.1.1 campaign verified "4 threads / 2 workers" on 1.12.2, where the pool included the workers.
  - The decision's "`PHP_NUM_THREADS` above `WORKER_COUNT`" rests on the older behaviour, so the fix goes back to
    the maintainer. GW-11 follows it.
- **Gates:** the gateway's `composer mago` finds no issue, `OK (177 tests, 864 assertions)`, 521 of 521 statements
  covered, igor 0 KO.
- **Left in step 3:** GW-15 (the maintainer's call), then GW-11; GW-10, the Redis TLS probe in the lab.

### 2026-12-11 (night) — GW-15 fixed, GW-10's Redis TLS probe

- **GW-15, fixed** (gateway `a3e1edb`, on the maintainer's call):
  - The perf overlay sets `PHP_NUM_THREADS=2`: 2 workers and 2 regular threads, the 4 PHP threads of the
    published campaign. Re-read on the export image: 4 threads, 2 of them workers. Production is unchanged
    (20 threads, 16 workers).
  - The harness reads the running pool (`/frankenphp/threads`) in its preflight and records it in the run's
    environment. The report prints it, and falls back to the declared configuration for older runs.
  - The Caddyfile comment states the 1.13 semantics. `ThreadPoolTest` holds both composes and the harness.
- **GW-10, done** (gateway `52d3e93`). `bench/scripts/redis-tls-probe.sh` starts a throwaway TLS Redis and
  connects the gateway's two Redis clients to it from the production image:
  - the Redis is the compose's pinned image, with one-day certificates, on an internal network;
  - each client goes through its own factory: phpredis through `RedisPoolFactory`, Predis through the
    framework's `CacheFactory`.
- **The probe's result on the export image:** all six cases behave as expected, for both clients.
  - Accepted: the right certificate, and a private CA added to the store by a derived image.
  - Refused:
    - a wrong name ("subjectAltName did not match");
    - an unknown CA, and a private CA against the image's store alone ("certificate verify failed");
    - a plaintext Redis: the TLS handshake times out, with no fallback to plaintext.
- **The image's CA store:**
  - `/etc/ssl/certs/ca-certificates.crt`: 148 certificates, from Debian trixie's `ca-certificates`
    20250419+deb13u1;
  - `openssl.cafile` and `openssl.capath` are unset;
  - the DSN cannot carry a CA, because the pool refuses a query (GW-13).
- **`SECURITY.md`** documents that store and two ways to trust a private CA, both measured by the probe:
  - a derived image that runs `update-ca-certificates`;
  - `SSL_CERT_FILE`, which replaces the store's file.
- **Gates:**
  - Mago is clean. That includes the probe's client, named explicitly; a sanity check first showed that Mago
    analyzes a named file outside its configured paths.
  - `OK (183 tests, 891 assertions)`, 521 of 521 statements covered.
  - igor: 24 OK, 0 KO.
- **GW-11, done** (gateway `fde036f`, documentation only). `SECURITY.md` states the slow-client bound,
  derived from the configuration and not measured:
  - Caddy reads the headers before a worker is taken (10 s);
  - the worker reads the body, which the gateway streams, and a slow sender holds it for up to 30 s;
  - nothing bounds the write of the response.

  Sixteen slow clients therefore occupy the 16 production workers, and the limiter, which counts requests
  rather than connections, does not bound them. The per-connection limit belongs to the edge.
- **Step 3's gateway items are done:** every 2026-12-05 GW decision has its commit (GW-09 and GW-16 in the
  umbrella, GW-KERNEL-ENV in waffle, the rest in the gateway), all local. The gateway's push and its `0.3.0`
  follow the framework wave.
- **Open, the maintainer's call:** no `write` timeout bounds a slow reader. Setting one is a runtime change, so
  it would have to land before runtime-final (Tue 22 Dec), and it would also cap legitimately slow downloads.

### 2026-12-11 (night) — step 4: the sandbox parity (plan 5.7)

The maintainer's go for step 4: the sandbox parity, the SPK-03 vectors and the upgrade guide. The parity went
first, since it is the only part of the step that changes an application's code; the vectors (tests only) and the
guide (docs) may land until the tag.

- **Found first:** the sandbox's own `composer mago` was red. The 2026-12-09 contracts wave had not reached it.
  - `WaffleRuntime::loop()` now wants a positive request cap.
  - `RookieVoter` still took `mixed` where `VoterInterface::decide()` now takes `?object`.
- **The seven deviations of plan 5.7, closed** (sandbox `157cba2`):
  1. A PHPUnit 12.5 suite of 29 tests, covering all of `src/` (110 of 110 statements). It sends real requests
     through the pipeline with the testing bridge's `WaffleTestCase`. It reads a copy of `config/` under `var/`,
     so a test that corrupts the config never touches the tracked file.
  2. igor-php 0.11.0 and an `igor` script: 11 of 11 services OK, 0 KO. `igor.sh` now walks academy's nested
     repositories too (umbrella `c877d7f`), so `wfl igor` audits 29 entries, `academy/sandbox` among them.
     `scripts/tests/test_igor_discovery.py` covers the discovery; three of its four tests fail on the previous
     script.
  3. FIX-01's refusal of debug mode in production.
  4. The DIAG-02 strict compliance scan in dev. A test plants a stateful shared service and the dev boot refuses
     it, while test and prod boot past it.
  5. `minimum-stability: beta`.
  6. `LICENSE.md` (MIT).
  7. CorrelationIdMiddleware in the factory's docblock.
- **Beyond the list, the same family:** the two production guards both other apps carry. A config that does not
  parse refuses the production boot instead of falling back to Failsafe (FIX-01), and so does an empty
  trusted-host list (S-A02-03). "Production" is every environment but dev and test (S-A02-02), as in the
  skeleton and the workspace.
- **Gates:**
  - the sandbox's `composer mago` is clean, and `composer tests` gives `OK (29 tests, 51 assertions)`;
  - `wfl igor`: 28 OK, 0 KO, plus the exempt template's WARN;
  - `wfl academy:test` is red by design on an unsolved tree (0 of 50 labs solved, every error a class the
    learner has yet to write), and its Mago line is clean;
  - the labs' answer key, `composer verify`: `OK (54 tests, 122 assertions)`;
  - the umbrella's script tests: 79, OK.
- **Pins:** academy `9b8ef83` (sandbox `157cba2`), umbrella `96b8144`. Nothing pushed.

### 2026-12-11 (night) — step 4: the SPK-03 vectors

D11 asked for the literal W3C test vectors as tests before the tag, or else a dated amendment that makes the
beta5 fixture the go criterion. The vectors are in, so no amendment is needed (auth `48979c3`, tests only).

- **Source:** WebAuthn Level 3 §16, the W3C Recommendation of 25 August 2026, downloaded on 2026-12-11. The values
  were transcribed mechanically into `tests/src/WebAuthn/Helper/W3cTestVectors.php`, with no value typed by hand,
  and cross-checked before use: each clientDataJSON carries its challenge, and each attestation object carries
  the `example.org` RP ID hash, its AAGUID and its credential id.
- **What runs** (`WebAuthnW3cTestVectorsTest`, 11 tests), the specification's procedure for relying parties:
  - 16.2 (ES256, no attestation) and 16.6 (a 1023-byte credential id) register with the example's challenge, then
    authenticate with the credential their registration produced. The stored key is the COSE key that the
    attestation object carries, byte for byte.
  - 16.5, a ceremony in a cross-origin iframe with `topOrigin`, is refused: the adapter configures no top-origin
    validator.
  - Eight refusals each change one thing against 16.2: the challenge and the user-verification requirement in both
    ceremonies, the RP ID and the origin at registration, the signature and the signed authenticator data at
    authentication.
- **Out of scope:** the examples with an attestation statement (16.3, 16.7 to 16.16). The adapter requests no
  attestation and verifies the `none` format only. Example 16.4 waited for a maintainer decision (see below).
- **Gates (auth):** `composer mago` clean; `OK (484 tests, 6898 assertions)`, a clean verdict; 1148 of 1152
  statements covered (99.65 %); igor 0.11.0 0 KO.
- **Records:** `Roadmap_Beta8.md` `[SPK-03]` carries the evidence; auth's CHANGELOG has the line under `Added`.

### 2026-12-11 (night) — step 4: the upgrade guide (DOC-01)

The last part of step 4: "How to Upgrade from the Beta Series to 1.0", `documentation/how-to/upgrade-to-1.0.md`
(documentation `725df7e`), linked from the docs README and recorded in the docs CHANGELOG.

- **What it covers**, in the order an application does the work:
  1. the requirements: PHP `^8.5.13`, `predis/predis` `^3.7.1` (the line this log promised for the predis change),
     and the auth and OTel library floors;
  2. the three compiled artefacts to rebuild, and what happens to one left from beta7;
  3. the contract signatures, split between implementers and callers;
  4. what the boot now checks: the key-material rule, the bounded settings, the queue names, the container lock and
     the DIAG-02 compliance scan;
  5. the behaviour that changed;
  6. what the beta8 skeleton adds to an application's own code, which `composer update` does not touch;
  7. the deprecations to replace;
  8. the move to `1.0.0-RC1` and `1.0.0`.
- **How it was checked:** each signature against `contracts/src`, each default and refusal against the component's
  source, and the requirement table against a script that compares every component's `require` block with its
  `0.1.0-beta7` tag. That comparison found one requirement no note had listed, telemetry-otel's `symfony/http-client`
  `^8.1.12`. It also lists `psr/log` `^3.0`, which runtime and queue now require directly. The first version of the
  guide gave it a row; a second pass over every statement the guide added removed it, because the contracts already
  required `psr/log` `^3.0` in beta7, so no update newly fails on it.
- **Found on the way, fixed:**
  - `contracts/BC-POLICY.md` §8.3 contradicted the code on four points (contracts `a3ea37d`). Three were defaults:
    `TrustedHostMiddleware`'s `allowEmpty` and `ApiDocsMiddleware`'s `enabled` are true, and
    `CompiledNormalizerLoader`'s `requireWriteProtected` is false. The fourth was a writable compiled container,
    which the kernel logs and skips (it boots on the reflection container) instead of refusing. The section now also
    lists what an application must plan for and did not: the key-material rule for auth's secrets, the CSRF secret
    and the queue signing key, `BasicAuthenticator`'s bcrypt and SHA-crypt bounds, the queue name rule and the
    serializer manifest.
  - `reference/openapi.md` lacked `ApiDocsMiddleware`'s `$generator` and `$enabled`.
- **Still open in `[DOC-01]`:** the coverage matrix per component, and the three tutorials, still stamped
  `0.1.0-beta6`. They are re-run on the beta8 tree before the tag, then from Packagist after the wave.

### 2026-12-11 (night) — SPK-03 16.4 fixed, and `wfl dod` for academy's nested repositories

The maintainer's go that night: "yes to both, fix 16.4 then dod.sh".

- **16.4 (LOW, auth, S):** auth `2a2587a`, a runtime change made before runtime-final (Tue 22 Dec).
  - Test first: the vector class gains example 16.4, generated from the same extraction (no value typed by hand).
    `WebAuthnW3cTestVectorsTest` gains five tests and drops one; the five failed on the code before the fix.
  - Gates: `wfl dod auth` pass (Mago clean, `OK (488 tests, 6918 assertions)`, 99.65 % against a floor of
    99.54 %, igor 0 KO, `composer audit` clean). `wfl compare-audit auth`: SEC-03 clean.
  - The docs follow: documentation `3e7adea` (the passkey reference, how-to and explanation, the upgrade guide),
    contracts `0e8572a` (BC-POLICY §8.3).
  - Umbrella `00d61ef` pins the three repositories and records the fix under `[SPK-03]`.
- **`wfl dod` for academy (umbrella `1b2c495`):** academy has no gate of its own, since its root holds no
  `composer.json`. So `wfl dod academy` failed on scripts that do not exist, and the cockpit's reminder for academy
  could never be cleared.
  - `scripts/dod.sh` now takes `academy/<name>` (a repository with a `composer.json`), named by its path as
    `igor.sh` names it, and runs the full gate there. `wfl dod academy/sandbox`: pass (Mago clean, tests green,
    100 % coverage, igor 0 KO, `composer audit` clean; with `--compare-audit`, SEC-03 clean).
  - `academy` alone, and `academy/labs`, exit 1 with where their gate is. The labs are a TDD course whose tests fail
    until each lesson is solved (54 tests, 50 errors on the unsolved checkout), so their gate is their answer key,
    `composer verify` in academy/labs (Mago and PHPUnit over the solutions); `wfl academy:test` runs the students'
    suite. The first wording (`1b2c495`) named `wfl academy:test` as their gate: corrected in `21955e8`.
  - Cockpit 0.7.10 read a run's name up to the first `/`, so a green `academy/sandbox` run cleared the reminder
    after an edit of the labs too (fixed below).
  - `scripts/tests/test_dod_nested.py`: 7 tests, four of them fail on the previous script. All 86 script tests
    pass, and `wfl ai:check` is clean.
- **The sweep and the cockpit follow** (the maintainer's "yes to both", the same night):
  - `wfl dod:sweep` with no names runs `academy/sandbox` in academy's place, never the labs (umbrella `21955e8`).
    On the tree it lists 28 entries, checked with a stub gate; a new script test fails on the previous script, and
    87 pass.
  - Cockpit 0.7.11 (umbrella `22311a8`, `6cb90e9`): each of academy's repositories is a component of its own, by
    its path, so a green `academy/sandbox` run no longer clears an edit of the labs. A `composer verify` run in
    academy/labs that ends on a clean `OK (…)` clears the labs, and the reminder names that command.
  - The `dod` tool and `/dod` take `academy/sandbox`; for `academy` and `academy/labs` they name the gate and run
    nothing. The instant Mago check runs in the repository's folder: it ran in academy's root, which has no
    `vendor/`.
  - 11 new cockpit tests, 326 pass; `claude plugin validate --strict` passes; `wfl ai:check` is clean. The new
    version loads on `/reload-plugins`.

### 2026-12-16 — the validation re-plan (interview): no measurement VM before January

No code changed. The maintainer re-planned the beta8 validation by interview, from two notes of the same morning
(the minimal configuration for runs a–d, and client-like VM profiles).

- **Why:** no measurement VM can be provisioned before January. The free options were checked that day and none
  applies. The three exit-gate points that need the runs (#1 through `[SPK-01]`'s figure, #3 the soak, #5 the
  gateway benchmark) cannot be met before Tuesday 29 December.
- **The tag (D2):** it moves after the January runs. Beta8 tags only when all seven points hold, and the soak is never
  shortened. Not taken: a 29 December tag with those points moved to RC1's entry gate.
  - The schedule, from the first measurement VM: runs a and b and `[GATE-03]`'s baseline, the formal runtime-final,
    the shakedown, the 72 h soak, the exit-gate check, then the tag, about ten days after the first VM.
  - That day is not known yet, so the roadmaps give the month only: January 2027.
- **Runtime-final:** runtime changes still aim to land by Tuesday 22 December. The formal runtime-final is the eve of
  the January shakedown, after SPK-01's figure.
- **Machines (D4):** client-like VMs replace host 1 and host 2 for every beta8 figure.
  - The baseline is one 2 vCPU / 4 GB dedicated VM holding the whole subject stack.
  - G keeps its spec and drives every run, the soak included. No CPU sets.
  - Run a: the baseline. Run b: the baseline, and PostgreSQL on a VM of its own. Run c: the baseline gates the tag,
    and eight single changes follow, beside or after the soak, before the gateway's 0.3.0. Run d: the baseline, one
    client VM per stack.
- **`[GATE-03]`:** the ladder climbs to each client VM's breaking point. "≥ 1000 rps" becomes the reach G must
  offer, so the subject, never G, ends the ladder.
- **The soak (D5):** each stack runs at half the breaking point measured on its client VM.
  - Every baseline and the soak keep the two recorded overrides.
  - The simulated legacy's PHP-FPM pool is sized to its VM; the gateway keeps its shipped `WORKER_COUNT`.
  - The shipped settings without the overrides are one of GATE-03's single changes.
- **RC1 and Gold:** RC1 follows the beta8 tag once RC-04's VM is provisioned (late January 2027 at the earliest);
  Gold is March 2027 at the earliest. RC-04's machine is open.
- **Recorded:** `Roadmap_Beta8.md` (D2, D4, D5, D6, `[X-DB-PATH-GAP]`, `[X-PREREQ-INFRA]`, `[SPK-01]`, `[STAB-01]`,
  `[GATE-03]`), `Roadmap_RC1.md`, `Roadmap_v1_Gold.md`, `Roadmap_v1_Master.md` and AGENTS.md §5b, in one umbrella
  commit.
- **Follows, each on the maintainer's word:**
  - the client-like mode of the harnesses and `bench/VM-SETUP.md`, before the January runs;
  - the CHANGELOG stamp `2026-12` → `2027-01` at the tag;
  - the 33 milestones' due date (2026-12-29), once the tag's day is known.

### 2026-12-27 and 28 — delta-1's MUST fixes, FrankenPHP 1.14.3, and the measurement campaign made ready

The maintainer, on 2026-12-27: the full campaign for the framework and the gateway on client-like VMs, one pair per
project; then its preparation, Ember included, with any code the soak still lacked as the top priority. Every commit
is local: nothing was pushed, no VM exists yet.

- **The campaign (D4, amended in `Roadmap_Beta8.md`):** each project has its client VM and its own generator, and a
  database VM joins run b for its second half. A measured machine builds nothing and clones nothing: one command per
  image builds it at home from the recorded commits, and the image rehearsed is the one measured.
- **FrankenPHP 1.14.3 on PHP 8.5.14** (from 1.13.6 and 8.5.13) in every image: development, production, the bench, the
  two template apps and the gateway (umbrella `bfa2c39`, `e2c4aca`, `468074b`; workspace `5074f07`, skeleton
  `5b1bb38`, documentation `3238e39`, gateway `b18451e`).
  - Since FrankenPHP 1.14.0 the `-php8-` tags carry PHP 8.6. Ours pin `php8.5`, by digest.
  - The bench's Engine A had drifted from the skeleton's configuration and no longer started: it follows it again.
- **delta-1 (`[AUD-01]`): the 26 MUST findings have their fix committed**, the gateway's part included. None is HIGH
  or CRITICAL. The maintainer's decisions and the blind fix-check are still to come, so the ledger stays open.
  - MEDIUM: S-A01-01 (http-client, S), S-A02-01 (skeleton, S), S-A03-01 (skeleton, M), S-A06-01 (skeleton, S),
    S-A06-02 (skeleton, M), S-A07-01 (skeleton, M), S-A08-01 (routing, M), S-A08-02 (http, M), S-A09-01 (runtime, M),
    S-A10-03 (auth, S), S-W1-01 and S-W1-02 (skeleton, S).
  - LOW: S-A02-02 and S-A03-02 (skeleton, S), S-A02-03 (openapi, S), S-A04-01 and S-A04-03 (auth, S), S-A04-02
    (utils, S), S-A05-01 (log, S), S-A05-02 (console, S), S-A09-02 (auth, M), S-WA-01 and S-WA-02 (auth, S),
    M-api-async-02 and -03 (queue, S), M-http-06 (http-client, S).
  - With them: S-A09-05, M-http-05 and twelve COULD findings (M-foundation-02, M-kernel-03, -04, -06 and -07,
    M-http-04, M-console-ops-03, -04, -07 and -08, M-api-async-01, M-security-03).
  - Open, a decision of the maintainer's before the soak: M-console-ops-01 (MEDIUM, console, M), with M-console-ops-06.
- **December's advisories**, reported by Composer since the last relock: Predis `^3.8.2` in `cache` (`047446f`), and the
  locks of auth, telemetry-otel (`c52fd08`) and the workspace (`e9b7b85`).
- **Corrections to this log:**
  - *2026-12-09, "C2 complete":* thirteen decisions of 2026-12-05 had not reached the code. They have now (umbrella
    `12c08a3`), among them the four smaller items listed on 2026-12-05.
  - *2026-12-11, the defaults in `BC-POLICY.md` §8.3:* the policy had been aligned on the code of that day. Both now
    follow the decisions: `TrustedHostMiddleware` refuses an empty list unless `allowEmpty` is true, `ApiDocsMiddleware`
    serves nothing unless `enabled` is true, and `CompiledNormalizerLoader` refuses a writable build by default.
- **A dead upstream took the application's own pages with it** (found by the soak's rehearsal, fixed in `data`
  `21dd258`). Each relayed request holds a PHP worker while it waits, and the breaker opened only once half the calls of
  its window had failed, the healthy calls before the outage included. It now also opens after ten failures in a row
  (`minimum_calls` when that is higher). No signature changed; the behaviour did, so the maintainer confirms it before
  the soak.
  - The workspace on a laptop, two replicas of four workers, 150 requests per second, one in ten calling an upstream
    whose machine is silent for 40 s, one run each: before, 4,677 failed requests, 3,711 of them the application's own
    pages, which nobody answered for 32 s; after, 796, every one a call to the dead upstream.
  - The guide says how to size timeouts, budget and window (documentation `8927cd7`). The gateway gained shorter ones
    and 16 workers by default (`5c204be`): with two instances of 16 workers at 200 and 400 requests per second, a dead
    upstream no longer fails or slows any page it serves itself (six rounds). A frozen one, which accepts the
    connection and never answers, still costs about ten seconds, the total timeout.
- **The gateway's 0.3.0 features, decided for GATE-03 and not written until now** (gateway `136d4f3`): the probes, the
  drain, the metrics and the watched circuit, tried on its production image. A database that no longer answers used to
  hold a worker for 30 s; it holds one for 2 s (`e8a9961`). A frozen database that still acknowledges packets stays
  unbounded: measured, and documented with its remedy in the gateway and the framework.
- **The measurement tools, for both projects:**
  - *The soak* (`bench/soak/`, umbrella `6a0c27b`): the stack on the client VM and the load on the generator; five
    faults, and any request a fault should not have touched fails the run; a ladder that finds the breaking point; Ember
    as a recorder. Rehearsed on a laptop for the workspace and the gateway, every fault once.
  - *The compiled application against the normal one* (`bench/soak/parity.py`, `757dffe`): 29 requests to two replicas
    of the production image, no difference. This closes `[STAB-01]`'s parity.
  - *Run a* (`dee0782`, `bdb288f`): its default rate needed about four cores; it is now one two vCPUs can serve.
  - *Run b* (`8a340a0`, `37b534c`): Engine A against Engine D in turn from another machine, with PostgreSQL beside them
    or at another address. As documented before, it would have measured the released beta7 packages, or not built.
  - *Run c* (gateway `c7c6f1c`): the benchmark driven from another machine, each step of the ladder with its warm-up,
    and Ember's record of the threads next to it.
  - *Their tests run in CI* (`8552c1b`, `e944b0d`) and through `wfl bench:test`.
  - Every trial was a function check on a laptop, through a stand-in for SSH where two machines are needed. None gives
    a figure to publish.
- **Found while wiring the gateway's metrics:** the skeleton counted a 401, a 404 or a 422 as a 500 in its own. Fixed
  (`cccbb09`).
- **Still to do before the first VM:** the maintainer's decisions on delta-1, the breaker and M-console-ops-01; then the
  fix-check and the second delta audit.

### 2026-12-28 — The pre-soak interview: the first VMs on 8 January, and the last decisions

Every framework repository was pushed (151 commits), then backed up. The maintainer then took every decision the soak
waited on, in one interview.

| Subject | Decision |
|---|---|
| Calendar | The first VMs on the evening of Friday 8 January 2027, the tag about Monday 18 January, RC1 in February (`Roadmap_Beta8.md` D2) |
| VMs | Claude runs the commands over SSH, with a key made for these machines only; the maintainer creates and deletes them |
| Breaking point | The highest rate with no failed request, none dropped and no growing queue, while the generator still has CPU to spare |
| Alerts | ntfy, tested before the shakedown |
| Circuit breaker | The rule of ten failures in a row stays (`data` `21dd258`) |
| `/readyz` | The two template applications stop requiring the database, as the gateway does. The detailed report still shows it, and an application can require it again |
| Slow readers | Left to the proxy in front of the gateway: nothing changes |
| Compiled container | `container:compile` and `route:compile` are deprecated in beta8 and removed in RC1. The compiled DTO serializer stays |
| A controller class without `#[Route]` | Its methods' routes were ignored without a word. The application now refuses to start, and names the class |
| The end of a Redis address, in the skeleton | A path or a query was ignored without a word. It is refused at startup, as in the gateway |
| PHP | `^8.5.14` in every repository |
| Mago | Its program is checked against a known SHA-256 before it runs, as igor's is |
| delta-1 (`[AUD-01]`) | The triage's proposal is accepted as a whole: 43 to fix, of which 41 are committed, and 39 after v1. The maintainer records it in the ledger |
| Security reviews | One agent at a time, before the shakedown: the blind check of delta-1's fixes, then the second delta audit |
| beta7 | Not released again. Composer has refused to install it since 14 December, for three low or medium advisories on Predis 2.4; beta8 requires Predis 3.8 |
| The gateway's branch | Local until its 0.3.0 |

### 2026-12-28 — The interview's code decisions, carried out one by one

- **The compiled container is retired.** contracts, container, security, console and routing deprecate every piece of it,
  and of the route export (`BC-POLICY.md` §8.2); 1.0.0-RC1 removes them.
  - The two commands still work and write a deprecation line first. The template apps no longer offer them, and the
    workspace's production image compiles the DTO normalizers alone.
  - waffle's loader carries no marker, since the kernel builds it until RC1 (`Roadmap_RC1.md` `[RC-02]`). Without a
    compiled container, `WAFFLE_AOT=1` now leaves a debug line instead of a warning.
  - The AOT pages, the upgrade guide, RFC-019, Academy lesson 5.08 and the `aot-*` skill and agent follow. No page
    promises a faster cold start any more. academy's `obsidian` joined the release branch for its lesson.
- **`/readyz` no longer requires the database**, in the skeleton and the workspace. An empty list was not enough: the
  `db.pool` check is critical by default, so both apps now build it with `critical: false`, and the list alone decides.
  - The soak's load balancer waited 900 ms for an answer that takes 2 s while the database stays silent, and would
    still have emptied its rotation: it now waits 3 s, as the documented Kubernetes probe does.
- **A controller class without `#[Route]` stops the boot** when one of its methods carries it (routing,
  `MissingClassRouteException`, which names both). An abstract class is left alone, and so is a class that extends a
  controller which already serves these routes. No controller of the framework, the template apps or the gateway was
  concerned; one Academy lesson was (3.02), corrected with its solution and its test.
- **The skeleton refuses a Redis address that names a database** (`RedisPoolFactory`: a path, a fragment or an option).
  Two time limits still pass, `?timeout=…&read_write_timeout=…`: the documentation offers them for the cache, and the
  default skeleton gives one address, `REDIS_DSN`, to the cache, the rate limiter, the breakers and the passkeys. The
  workspace's own factory still ignores the end of the address: the decision named the skeleton alone.
- **PHP `^8.5.14` is required everywhere**: the template, the 25 libraries, the three apps, the labs and the gateway.
  The release now lives in one file, `.php-floor`, which `wfl ci:check` holds every repository to; `wfl php:floor
  <release>` moves it (manifests, CI, lock hashes) and puts back a lock whose packages would move. It was the third
  such pass by hand.
  - Each component's changelog now announces the raised minimum, as `BC-POLICY.md` §5 asks; none did.
- **Mago is checked before it runs, as igor-php is.** `scripts/mago-pinned.sh` holds the SHA-256 of the 1.61.0
  archives; every repository carries it, and the Composer scripts, the CI, the git hook and the audit go through it.
  `vendor/bin/mago` downloads its program and runs it as it comes. The program installed here was the published one,
  byte for byte.
  - The gateway moves from Mago 1.59.0 to 1.61.0, which found eight needless `?->` in two of its tests.
  - The 27 gated components pass Mago and their tests through it, the labs' answer key and the sandbox too, and the
    gateway its four checks and 236 tests on the local beta8.
- **The maintainer can take a whole triage at once** (`wfl audit:sign <version> --run <run> --as-proposed`), in their
  own terminal only: every finding still open under its proposal, one confirmation, all recorded or none. A postponed
  finding keeps its triager's note as its residual risk.
- **CI of the 28 December push** (umbrella `f53b6df`), read the same morning. 19 of the 25 libraries are red, as
  expected until the wave: their locks still install the beta7 `contracts` and `utils`. The umbrella had two failures of
  its own:
  - a test of the benchmark tools meant "no Docker" by a path of `/usr/bin:/bin`, where GitHub's runner has one; it now
    brings a Docker that fails, and a machine without any;
  - the skeleton, which has no lock, took Mago 1.72.3 four minutes before that release had its files, and got a 404.
    The checked launcher runs the version it names, whatever Composer installed.
- **Stopping a soak stack left the Ember recorders behind:** Compose leaves the services of a profile out of `down`.
  `soak.py down` now names every profile.
- **The laptop trial again, on the rebuilt workspace image** (umbrella `41b4b32`; 150 requests per second, 4 workers
  per replica; no measurement, the load shares the machine):
  - the five faults: each failed only the pages it may, and nothing failed outside their windows;
  - the database stopped for 30 s: the 52 requests per second that use it answered 500, every other page kept
    answering, no replica left the rotation, and all was good within a second of its return. This is what taking the
    database out of `/readyz` was for. A database that is frozen, not down, still holds the workers: the Kubernetes
    guide says so.
- **`[GATE-03]` gets a third subject: the old application with its PostgreSQL connection kept open** (the maintainer's
  request, prepared before the first VM). PHP-FPM opens one connection per request by default, which weighs heavily in
  the published ÷5.2 and ×10.5; the gateway's two pages said a better tuned monolith could not catch up, which is false.
  - The same image with one setting (`LEGACY_DB_PERSISTENT=1`), and `perf-run.sh compare` for its two curves alone,
    about 27 minutes after the full campaign (`bench/VM-SETUP.md` §6). It informs the report and does not gate the tag.
  - Every campaign now records the connections open after each phase against PostgreSQL's limit, and the refused ones.
    By the settings, the VM could reach 128 for a limit of 100; about 80 are expected.
  - Tried end to end on the laptop, both ways, with no refused connection: a check of the tool, not a figure.
  - The published figures stay, with their condition: on the gateway's branch (`dbd05dd`, public with its next push),
    in `bench/BENCH-GATE-RESULT.md` for engine B, and on the documentation's performance page (`24a70a5`).
- **The blind check of delta-1's fixes has started**, one reviewer at a time. The `auth` batch: eight of nine hold.
  S-WA-01 (LOW, S) did not hold completely and is finished (auth `a2e5c22`); its second check is in the next batch. Two
  obligations of an implementation are now written in the contracts (`d1a407b`).
  - The template apps' batch: ten of eleven hold, S-WA-01 among them. S-A02-01 (MEDIUM, S) held in the skeleton, not in
    the workspace, which now has it too (`8a1285a`): the development stack of this repository takes it at its next
    `wfl up`. Two notes the reviewer asked for are in the apps' configuration and the reference.
  - The HTTP and kernel batch: ten of ten hold, S-A02-01 now complete. It left one item worth closing before the
    freeze: a passkey login reads at most 64 KiB of its body, sixteen levels deep (auth `136898e`).
  - The console and runtime batch: thirteen of fourteen hold. M-console-ops-07 (INFO, S) is completed since (console
    `2a98a30`) and went back to the reviewer with S-A03-01: both hold. **All 43 fixes are checked and hold**, 40 of them at the
    first check, three once completed.
    Two of its leftovers are closed as well: the last warning that still advised compiling the retired container
    (waffle `716da64`), and the academy's lesson 3.08 on vetoes (academy/obsidian `0d4c271`). M-kernel-04 and S-A05-02
    each leave a small one, still to look at.
  - **One of the 43 had never been written:** M-kernel-06 (LOW, S), found while listing the next batches. The
    interview's table above counts it among the 41 committed by then; it was 40. Done in pipeline `4a27a3d`, cache
    `b6b3a24` and waffle `9c3ed3d` (`BC_Ledger_Beta8.md` §10.7).

### 2026-12-29 — The last leftovers of the blind check, before the second delta audit

- **What the reviewers had left open is closed.** M-kernel-04 and S-A05-02 are completed (runtime `810cc56`, console
  `ae0a154`), each with a test that failed first. The other two needed words, not code:
  - a deprecated method that the framework itself still calls keeps its docblock tag alone, since the attribute would
    fire on the framework's own calls; `BC-POLICY.md` §4 now says so (contracts `074714b`);
  - `testing` spells out the name and values of `waffle.body_error` instead of requiring `utils` for three strings.
    They never change within v1, and a test on each side asserts them (testing `6940db3`).
- **A stop signal now ends `igor.sh`, `run-bench.sh` and `run-remote.sh`** (`a847a8a`). They cleaned up, then went on: a
  stopped `--serve-start` announced the engine it had just torn down, and a stopped run exited 0, which `run-pairs.sh`
  would have taken for a finished one. A run cut short from the generator now also says where its files stay on the
  client VM. Checked under bash 3.2 (macOS) and 5.2 (the container), for the three signals.
- **The first delta run is closed.** The maintainer recorded its 82 decisions at 04:05, as the triage proposed: 43 to fix,
  39 after v1. The 43 fixes, already checked blind, are recorded with their commits and tickets, and both roadmaps list the
  findings (`Roadmap_Beta8.md` `[AUD-01]`, `Roadmap_Post_v1.md` §5). `wfl audit:check 0.1.0-beta8 --gate` went from 47
  problems to 4, the AI-layer findings whose second check waits for the maintainer.
- **Four decisions of the maintainer.** The second delta audit reviews security and quality: 14 reviews, each followed by an
  independent check, one agent at a time until 8 January. The four AI-layer findings get their second check before it. The
  workspace takes the skeleton's two rules below, and the cockpit follows the checksum launchers.
- **The cockpit reads a pinned launcher as the tool it runs** (0.7.13, `9486b92`; the permission rules, `6365abc`). Since the
  launchers of 28 December, it took `scripts/mago-pinned.sh` and `scripts/igor-pinned.sh` for unknown scripts. An audit
  agent could no longer run `composer linter`, `analyzer`, `guard` or `igor`, while the limits meant for Mago and igor-php
  (never on the host, no reformatting by a read-only agent) did not reach the launchers. Both follow the tool again.
- **The workspace applies the skeleton's rules for the Redis address and for passkey registration** (workspace `d62d7a5`).
  - A Redis pool refuses an address whose scheme, path, fragment or options it would not honour. `rediss://` and `tls://` now
    speak TLS, with the certificate and the host name checked, and an ACL user goes with its password.
  - `waffle.auth.webauthn.registration` says who may register a passkey: anyone in `dev` and `test`, for one day; nobody
    elsewhere until the configuration chooses. Login does not depend on it.
- **Predis 3.9.0** (cache `6330a5c`, workspace `43ec203`). GHSA-76pm-m236-89rf, published on the evening of 28 December,
  covers every release up to 3.8.2: a persistent connection could be reused with the unread replies of an interrupted
  request. Nothing in the framework opens one, but the cache passes its DSN's options on, so `?persistent=1` would. The
  gates pass on 3.9.0 in the cache, the workspace, the skeleton (98.50 %) and the gateway (236 tests), whose tracked lock
  waits for the beta8 packages.
- **The second delta audit is under way.** It covers what changed since the first one: 27 repositories, 14 units, one agent at a
  time (`delta-2`, local). Its threat notes hold the advisories published up to 29 December (umbrella `dba05fa`).
  - Five units are reviewed, each checked blind by a second agent: the OWASP categories in three bundles with worker state
    and timing (S-B1, S-B2, S-B3), the passkeys (S-WA), and the contracts with `utils` (M-foundation).
  - 34 findings, all confirmed: 1 HIGH, 7 MEDIUM, 23 LOW, 3 INFO. The decisions come after the triage.
  - S-B1-01 (HIGH, `data`, M) came in during beta8 and is in no release. It is fixed at once (data `b940701`); its blind
    check follows with the others.
- **`save()` on MySQL and MariaDB** (RFC-022, amended the same day; `BC_Ledger_Beta8.md` §10.8). These two engines have no
  upsert limited to one key, so the write runs as several statements in one transaction. The live tests run on both
  engines, one of them with ten processes at once: two earlier designs passed every single-process test and failed that one.
- **A new project's workers reload on a change** (skeleton `efcce24`). They kept the application in memory and watched
  nothing, so a new controller answered only after a restart, while the README promised an instant reload. Found by following
  the quick start on a fresh project; 30 edits out of 30 were picked up afterwards.
- **`[DOC-01]` has a measure: `wfl docs:coverage`** (umbrella `7e5a895`, 26 tests). It reads the pages and the code in two
  seconds, and fails on a component, a public type or a command without a page, and on a name, signature, command or link
  that does not exist. `Roadmap_Beta8.md` keeps the state of the item.
  - The first run's findings are corrected: 59 types without a mention, about 40 wrong names and signatures, and 53 `wfl`
    commands missing from their page (documentation `8a2078f`, `b1dcfb7`).
  - The quick start and the async tutorial were followed end to end on a new project, the CRUD one up to its database steps.
  - Six pages with an older stamp are read against the code (documentation `acb2125`). The main correction: the transaction
    middleware commits when the controller returns any response, a `4xx` or a `5xx` included, where the pages said `2xx`.
- **The measurement VMs restart after their first upgrade,** and their automatic updates stay off (umbrella `a02e0fa`).
  Ubuntu starts its own at random times of the day, on the CPUs being measured.

## 1. Technical changelog (what changed)

_Filled as the items land._

## 2. Soak and benchmark results

_`[STAB-01]` and `[GATE-03]`, each with its environment and method._

## 3. Quality gates

_The exit-gate run, point by point._

## 4. Known gaps carried forward

_Filled at the exit-gate run._

## 5. Release mechanics

_The release-day order, the dry run and the wave._

- *Decided 2026-12-05 (D15, and the umbrella's tag ruleset):* the release-day order, with the cockpit's `releaseTag` set to `0.1.0-beta8`.
  1. The maintainer turns the umbrella's `*.*.*` tag ruleset off.
  2. The umbrella tag is pushed: it runs the wave's dry run on that tag.
  3. Once that run is clean, the LIVE wave is dispatched on the tag (`release-wave.yml`, `dry_run=false`).
  4. The ruleset goes back on.

  `release-wave.yml` carries D15 since umbrella `f900774` (2026-12-09), and `wfl ci:check` holds it there. Before
  that commit reaches the remote, a tag push runs the LIVE wave. The ruleset is `release-tags-umbrella` (no bypass),
  and `wfl rulesets:check` reports it while it is off (`a16da45`).
