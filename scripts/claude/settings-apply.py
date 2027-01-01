#!/usr/bin/env python3
"""scripts/claude/settings-apply.py — merge the hardened Claude Code settings.

Claude does not edit its own permission settings, so the person applies them
with this script. It merges: existing rules stay and missing ones are added,
except the over-broad allow rules listed in RETIRED_ALLOW, which it removes.
Each run prints what would change. Nothing is written without --write.

Team settings (.claude/settings.json, committed):
  * Read deny rules for secret files (.env and its variants, keys, key stores,
    SSH identities, the credential stores in the home folder): the Read tool
    can no longer open them. The waffle-cockpit guard covers the shell
    (`cat .env`) and the project's secret files.
  * allow rules for the waffle-cockpit tools (mcp__waffle-cockpit__dod, xref,
    coverage_gaps, dod_history), which only run wfl and read the cockpit state.
  * the release audit (the release-audit skill): allow the commands a run
    needs (`wfl audit:init|evidence|calibrate|status|claims|check|fixed`), so
    dozens of agents do not prompt, and deny `wfl audit:sign` and the script
    behind it: a decision on a finding is the maintainer's, recorded in /audit
    or typed in their own terminal.
  * the agentic-layer findings of the beta8 release audit (S-AG-02 to -06,
    the maintainer's call of 2026-12-04):
      - ask before an edit of the controls that constrain the agent (the
        settings, the cockpit, the agents, the MCP launchers, the release-audit
        script, AGENTS.md, CLAUDE.md); never edit git's configuration or hooks;
      - ask before the commands that run another program, write a file or
        dispatch work out of the rules' sight (gh workflow run, aliases and
        extensions, docker inspect and compose exec/run, git config writes and
        ref plumbing, watch/parallel/script/flock, rg --pre, --output and
        --upload-pack); deny `docker context use`;
      - the dev container's commands pinned: `docker exec` into waffle-dev
        allows named composer scripts and tools only, and a command that slips
        another container in before `waffle-dev` is denied;
      - the shell denies cover the credential stores the guard's own rules
        miss in a plain spelling (`~/.config/gh`, `~/.npmrc`, `~/.netrc`,
        `~/.git-credentials`, `~/.aws`, Composer's `auth.json`, Docker's
        `config.json`), and the edit rule for the code owners names the
        umbrella's `/CODEOWNERS` (the maintainer's call of 2026-12-05).
    Two more layers close them: `.git` and `.claude` are read-only inside
    waffle-dev (workspace/docker-compose.yml), and the umbrella-only GitHub tag
    ruleset on `*.*.*`, "release-tags-umbrella", with no bypass
    (scripts/rulesets.sh checks it).

Personal opt-ins (.claude/settings.local.json, gitignored), only when asked:
  --telemetry     Claude Code's OpenTelemetry metrics on a local Prometheus
                  endpoint (http://localhost:9464/metrics; read by
                  `wfl ai:telemetry`). No prompt text, no tool arguments.
  --no-telemetry  removes those variables again.
  --sandbox       runs Bash in Claude Code's sandbox with a network allowlist
                  (Packagist, GitHub, Docker Hub, the CDNs); docker, git, gh and
                  wfl run outside it, as they need the Docker socket, SSH and
                  the iCloud backup folder. EXPERIMENTAL: try it, keep it if
                  nothing you use breaks.
  --no-sandbox    removes the sandbox block again.

Usage:   python3 scripts/claude/settings-apply.py [--write] [--telemetry|--no-telemetry] [--sandbox|--no-sandbox]
Exit:    0 on success.
"""
from __future__ import annotations

import argparse
import copy
import difflib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
TEAM = ROOT / ".claude/settings.json"
LOCAL = ROOT / ".claude/settings.local.json"

SECRET_DENY = [
    "Read(**/.env)",
    "Read(**/.env.local)",
    "Read(**/.env.*.local)",
    "Read(**/.env.dev)",
    "Read(**/.env.prod)",
    "Read(**/.env.production)",
    "Read(**/.env.staging)",
    "Read(**/*.pem)",
    "Read(**/*.key)",
    "Read(**/*.p12)",
    "Read(**/*.pfx)",
    "Read(**/*.jks)",
    "Read(**/*.keystore)",
    "Read(~/.ssh/**)",
]

COCKPIT_ALLOW = [
    "mcp__waffle-cockpit__dod",
    "mcp__waffle-cockpit__xref",
    "mcp__waffle-cockpit__coverage_gaps",
    "mcp__waffle-cockpit__dod_history",
]

AUDIT_ALLOW = [
    f"Bash({prefix}wfl audit:{sub}{rest})"
    for sub in ("init", "evidence", "calibrate", "status", "claims", "check", "fixed")
    for prefix in ("./bin/", "bin/", "")
    for rest in ("", " *")
]

# Deny rules take a leading wildcard without a warning; the cockpit guard covers what these spellings miss.
AUDIT_DENY = [
    "Bash(wfl audit:sign)",
    "Bash(wfl audit:sign *)",
    "Bash(bin/wfl audit:sign *)",
    "Bash(./bin/wfl audit:sign *)",
    "Bash(*/bin/wfl audit:sign *)",
    "Bash(scripts/release-audit.py sign *)",
    "Bash(./scripts/release-audit.py sign *)",
    "Bash(*/scripts/release-audit.py sign *)",
    "Bash(python3 scripts/release-audit.py sign *)",
    "Bash(python3 -I scripts/release-audit.py sign *)",
]

# --- The agentic-layer findings of the beta8 release audit (S-AG-02 to -06), the maintainer's call of 2026-12-04.
# Only `*` is a wildcard and it matches spaces too; a trailing ` *` also matches the bare command when it is the
# rule's only `*`. Precedence is deny, then ask, then allow: an ask rule overrides an allow rule it overlaps.
# An Edit rule covers every tool that edits files (Edit, Write, NotebookEdit).

# S-AG-02: the agent asks before it edits the controls that constrain it.
CONTROL_PLANE = (
    "**/.claude/settings.json",
    "**/.claude/settings.local.json",
    "**/.claude/agents/**",
    "**/.claude/plugins/waffle-cockpit/**",
    "**/.claude-plugin/**",
    "**/.mcp.json",
    "**/scripts/claude/**",
    "**/scripts/mcp/**",
    "**/scripts/release-audit.py",
    # The umbrella's code owners live at its root (a leading `/` is the project root). GitHub reads
    # `.github/CODEOWNERS` first and `docs/CODEOWNERS` last: a new file there would shadow the root one.
    "/CODEOWNERS",
    "/.github/CODEOWNERS",
    "/docs/CODEOWNERS",
    "**/AGENTS.md",
    "**/CLAUDE.md",
)
CONTROL_PLANE_ASK = [f"Edit({path})" for path in CONTROL_PLANE]

# Git runs its hooks, and parts of its configuration, as code on the next git command: no tool edits them.
# `**/.git` is a submodule's pointer file; `**/.git/**` holds every repository's config, hooks and refs.
GIT_EDIT_DENY = [
    "Edit(**/.git)",
    "Edit(**/.git/**)",
    "Edit(~/.gitconfig)",
    "Edit(~/.config/git/**)",
]

# S-AG-05: the credential stores in the home folder, and the commands that print a stored credential. The Bash
# rules catch the plain spellings of a path; the cockpit guard owns the project's secret files.
HOME_SECRETS = (
    "~/.config/gh/**",
    "~/.npmrc",
    "~/.netrc",
    "~/.git-credentials",
    "~/.docker/config.json",
    "~/.composer/auth.json",
    "~/.config/composer/auth.json",
    "~/.gnupg/**",
    "~/.aws/**",
    "~/.kube/**",
)
CREDENTIAL_DENY = [f"Read({path})" for path in HOME_SECRETS] + [
    "Bash(*.config/gh/*)",
    "Bash(*.npmrc*)",
    "Bash(*.netrc*)",
    "Bash(*.git-credentials*)",
    # AWS keeps its keys under one folder: a path into it, or the folder itself (`rg -l . ~/.aws`).
    "Bash(*.aws/*)",
    "Bash(*/.aws)",
    "Bash(*/.aws *)",
    # Composer's token store (`~/.composer/auth.json`, `~/.config/composer/auth.json`) and Docker's registry logins.
    "Bash(*composer/auth.json*)",
    "Bash(*.docker/config.json*)",
    "Bash(git credential*)",
    "Bash(git -C * credential*)",
    "Bash(gh auth status *--show-token*)",
    "Bash(gh auth status -t*)",
    "Bash(gh auth status * -t*)",
    "Bash(security find-*)",
]


def git_forms(*tails: str) -> list[str]:
    """A git rule in both spellings: plain, and through `git -C <dir>`."""
    return [f"Bash(git {tail})" for tail in tails] + [f"Bash(git -C * {tail})" for tail in tails]


# S-AG-03, S-AG-06 and the plumbing list: commands that run another program, write a file, change git's
# configuration or refs, or dispatch work. `rg *`, `git fetch *`, `sort *` and the others stay allowed in every
# other spelling.
COMMAND_ASK = [
    # A workflow dispatch can start the LIVE release wave on a tag already pushed (S-AG-06). Aliases and
    # extensions run arbitrary commands under gh's name; release edit changes a published release.
    "Bash(gh workflow run *)",
    "Bash(gh * workflow run *)",
    "Bash(gh alias *)",
    "Bash(gh extension *)",
    "Bash(gh release edit *)",
    "Bash(gh api *-X *)",
    "Bash(gh api *--method*)",
    # inspect prints a container's environment, its secrets included; compose exec and run start any command in
    # any service.
    "Bash(docker inspect *)",
    "Bash(docker container inspect *)",
    "Bash(docker compose exec *)",
    "Bash(docker compose run *)",
    "Bash(docker compose * exec *)",
    "Bash(docker compose * run *)",
    # Wrappers that run another command out of the rules' and the guard's sight.
    "Bash(watch *)",
    "Bash(parallel *)",
    "Bash(script *)",
    "Bash(flock *)",
    # Options that run a program or write a file (S-AG-03).
    "Bash(rg *--pre*)",
    "Bash(sort *-o*)",
    "Bash(sort *--compress-program*)",
    "Bash(uniq * *)",
    "Bash(git *--output*)",
    "Bash(git *--upload-pack*)",
    "Bash(git *--receive-pack*)",
] + git_forms(
    # Configuration writes: hooksPath, fsmonitor, sshCommand and aliases run code. A write names a dotted key and
    # a value; the other writes are named.
    "config *.* *",
    "config --unset-all *",
    "config --remove-section *",
    "config --rename-section *",
    "config --edit *",
    "config -e *",
    "config unset *",
    "config edit *",
    "config remove-section *",
    "config rename-section *",
    # Ref and push plumbing, and tags fetched over the local ones.
    "update-ref *",
    "send-pack *",
    "fetch * *:refs/tags/*",
    "grep *-O*",
    "grep *--open-files-in-pager*",
)

# S-AG-04: a command that slips another container in before `waffle-dev` matched the allow rules below.
# `docker context use` would send every later docker command to another daemon.
COMMAND_DENY = [
    "Bash(docker exec -w /waffle-commons/* * waffle-dev *)",
    "Bash(docker context use *)",
]

# The dev container's commands, pinned: named composer scripts and commands, and named tools. The deny rule above
# keeps the component's `*` to one word.
DEV = "docker exec -w /waffle-commons/* waffle-dev"
COMPOSER_NAMES = (
    "formatter",
    "linter",
    "analyzer",
    "guard",
    "mago",
    "tests",
    "igor",
    "benchmark",
    "install",
    "update",
    "dump-autoload",
    "audit",
    "validate",
    "show",
    "outdated",
)
VENDOR_TOOLS = ("phpunit",)
# Each checks its program against the SHA-256 it pins before running it; vendor/bin/mago and vendor/bin/igor-php
# run what they downloaded as it came.
PINNED_LAUNCHERS = ("mago-pinned.sh", "igor-pinned.sh")
UMBRELLA_PHP_SCRIPTS = ("coverage-gaps.php", "coverage-percent.php", "sec03-compare-audit.php", "academy-card.php")
CONTAINER_ALLOW = (
    [f"Bash({DEV} composer {name})" for name in COMPOSER_NAMES]
    + [f"Bash({DEV} composer {name} *)" for name in COMPOSER_NAMES]
    + [f"Bash({DEV} vendor/bin/{tool})" for tool in VENDOR_TOOLS]
    + [f"Bash({DEV} vendor/bin/{tool} *)" for tool in VENDOR_TOOLS]
    + [f"Bash({DEV} bash scripts/{launcher})" for launcher in PINNED_LAUNCHERS]
    + [f"Bash({DEV} bash scripts/{launcher} *)" for launcher in PINNED_LAUNCHERS]
    + [f"Bash(docker exec -w /waffle-commons waffle-dev php scripts/{script} *)" for script in UMBRELLA_PHP_SCRIPTS]
)

# Allow rules the hardened settings remove: the four wildcards the pinned lines replace, the two tools that now go
# through their launcher, and the two commands that now ask.
RETIRED_ALLOW = [
    f"Bash({DEV} vendor/bin/mago)",
    f"Bash({DEV} vendor/bin/mago *)",
    f"Bash({DEV} vendor/bin/igor-php)",
    f"Bash({DEV} vendor/bin/igor-php *)",
    "Bash(docker exec -w /waffle-commons/* waffle-dev composer *)",
    "Bash(docker exec -it -w /waffle-commons/* waffle-dev composer *)",
    "Bash(docker exec -w /waffle-commons/* waffle-dev vendor/bin/*)",
    "Bash(docker exec -w /waffle-commons waffle-dev php scripts/*)",
    "Bash(gh workflow run)",
    "Bash(gh workflow run *)",
    "Bash(docker inspect)",
    "Bash(docker inspect *)",
]

TELEMETRY_ENV = {
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_METRICS_EXPORTER": "prometheus",
    "OTEL_LOGS_EXPORTER": "none",
    "OTEL_METRIC_EXPORT_INTERVAL": "60000",
}

SANDBOX = {
    "enabled": True,
    "autoAllowBashIfSandboxed": False,
    "excludedCommands": ["docker *", "git *", "gh *", "wfl *", "bin/wfl *", "./bin/wfl *", "claude *"],
    "network": {
        "allowedDomains": [
            "packagist.org",
            "*.packagist.org",
            "repo.packagist.org",
            "github.com",
            "*.github.com",
            "*.githubusercontent.com",
            "registry-1.docker.io",
            "*.docker.io",
            "*.docker.com",
            "cdnjs.cloudflare.com",
            "cdn.jsdelivr.net",
            "unpkg.com",
            "registry.npmjs.org",
            "code.claude.com",
        ],
        "allowLocalBinding": True,
    },
}


def load(path: pathlib.Path) -> dict:
    return json.loads(path.read_text()) if path.exists() else {}


def merged_rules(rules: list[str], extra: list[str]) -> list[str]:
    return rules + [rule for rule in extra if rule not in rules]


def harden_team(before: dict) -> dict:
    """The team settings with every hardened rule merged in and the retired allow rules removed."""
    team = copy.deepcopy(before)
    perms = team.setdefault("permissions", {})
    perms["deny"] = merged_rules(
        perms.get("deny", []), SECRET_DENY + CREDENTIAL_DENY + AUDIT_DENY + GIT_EDIT_DENY + COMMAND_DENY
    )
    perms["ask"] = merged_rules(perms.get("ask", []), CONTROL_PLANE_ASK + COMMAND_ASK)
    allow = merged_rules(perms.get("allow", []), COCKPIT_ALLOW + AUDIT_ALLOW + CONTAINER_ALLOW)
    perms["allow"] = [rule for rule in allow if rule not in RETIRED_ALLOW]
    return team


def summary(before: dict, after: dict) -> str:
    """One line per rule list: how many rules the run adds and removes."""
    lines = []
    for key in ("allow", "ask", "deny"):
        old = before.get("permissions", {}).get(key, [])
        new = after.get("permissions", {}).get(key, [])
        added = len([rule for rule in new if rule not in old])
        removed = len([rule for rule in old if rule not in new])
        if added or removed:
            lines.append(f"  {key}: +{added} -{removed}")
    return "\n".join(lines)


def show(path: pathlib.Path, before: dict, after: dict) -> bool:
    old = json.dumps(before, indent=2).splitlines()
    new = json.dumps(after, indent=2).splitlines()
    diff = list(difflib.unified_diff(old, new, f"{path.name} (now)", f"{path.name} (after)", lineterm="", n=1))
    if not diff:
        print(f"= {path.relative_to(ROOT)}: already up to date")
        return False
    print("\n".join(diff))
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Merge the hardened Claude Code settings")
    parser.add_argument("--write", action="store_true")
    tel = parser.add_mutually_exclusive_group()
    tel.add_argument("--telemetry", action="store_true")
    tel.add_argument("--no-telemetry", action="store_true")
    box = parser.add_mutually_exclusive_group()
    box.add_argument("--sandbox", action="store_true")
    box.add_argument("--no-sandbox", action="store_true")
    args = parser.parse_args()

    team_before = load(TEAM)
    team = harden_team(team_before)

    local_before = load(LOCAL)
    local = copy.deepcopy(local_before)
    if args.telemetry:
        local.setdefault("env", {}).update(TELEMETRY_ENV)
    if args.no_telemetry and "env" in local:
        for key in TELEMETRY_ENV:
            local["env"].pop(key, None)
        if not local["env"]:
            del local["env"]
    if args.sandbox:
        local["sandbox"] = SANDBOX
    if args.no_sandbox:
        local.pop("sandbox", None)

    changed = [(TEAM, team) if show(TEAM, team_before, team) else None, (LOCAL, local) if show(LOCAL, local_before, local) else None]
    changed = [item for item in changed if item is not None]
    if not changed:
        return 0
    counts = summary(team_before, team)
    if counts:
        print(f"{TEAM.relative_to(ROOT)}:\n{counts}")
    if not args.write:
        print("\n(dry run: nothing written; rerun with --write to apply)")
        return 0
    for path, data in changed:
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        print(f"✓ wrote {path.relative_to(ROOT)}")
    print("Restart Claude Code (or open /permissions) for the new rules to take effect.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
