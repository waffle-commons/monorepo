# Reference — `CODEOWNERS`

> **Release:** `0.1.0-beta8`.
> **Scope:** `<umbrella>/CODEOWNERS`.
> **Purpose:** GitHub review routing — who must approve a PR before it can merge.

## Current contents

A default for every file, then the control plane by path:

```text
*                                       @waffle-commons/waffle-core

/.claude/settings.json                  @waffle-commons/waffle-core
/.claude/plugins/                       @waffle-commons/waffle-core
/.claude/agents/                        @waffle-commons/waffle-core
/.claude/skills/                        @waffle-commons/waffle-core
/.claude-plugin/                        @waffle-commons/waffle-core
/.mcp.json                              @waffle-commons/waffle-core
/scripts/mcp/                           @waffle-commons/waffle-core
/scripts/claude/                        @waffle-commons/waffle-core
/scripts/hooks/                         @waffle-commons/waffle-core
/scripts/release-audit.py               @waffle-commons/waffle-core
/scripts/rulesets.sh                    @waffle-commons/waffle-core
/*-ruleset.json                         @waffle-commons/waffle-core
/.github/                               @waffle-commons/waffle-core
/AGENTS.md                              @waffle-commons/waffle-core
/CLAUDE.md                              @waffle-commons/waffle-core
/CODEOWNERS                             @waffle-commons/waffle-core
```

The `@waffle-commons/waffle-core` GitHub team owns every file. Any PR against this repository requires at least one `@waffle-commons/waffle-core` approval (enforced by [`component-ruleset.json`](component-ruleset.md)'s `require_code_owner_review: true`).

## Why the control plane is named on its own

GitHub applies the **last** pattern that matches a path. With one team, the per-path lines change nothing today. They keep the control plane with the core team when a narrower rule is added later: placed above them, such a rule can never take a control file away.

The control plane is every file that constrains the AI agents or the release:
- the Claude Code settings, the `waffle-cockpit` plugin and its marketplace, the agents and skills;
- the MCP launchers, the release audit script, the git hooks;
- the rulesets, their templates and `scripts/rulesets.sh`, and the workflows;
- `AGENTS.md`, `CLAUDE.md` and this file.

The agents' permission rules (`wfl ai:settings`) ask before an edit of most of them: the settings, the cockpit and its marketplace, the agents, the MCP configuration and launchers, `scripts/claude/`, the release audit script, `AGENTS.md`, `CLAUDE.md` and the code owners.

## Why the file sits at the root

GitHub looks for a `CODEOWNERS` file in the `.github` folder, then at the root, then in the `docs` folder, and uses the first one it finds. A new one in `.github` would silently replace this one, so the agents' permission rules ask before an edit at any of the three places.

## Adding per-path ownership

Add narrower rules **between** the default and the control plane:

```text
*                  @waffle-commons/waffle-core

# Documentation can also be reviewed by the docs team.
/docs/             @waffle-commons/waffle-core @waffle-commons/docs

# … then the control plane, unchanged, last.
```

Component-specific review happens in each component's *own* repository, where that repo's `CODEOWNERS` (often the same `@waffle-commons/waffle-core` team) takes over.

## Verifying the rule applies

```bash
gh api /repos/waffle-commons/monorepo/codeowners/errors
```

A clean response (no errors) means the file parses and every team referenced exists.

## Related

- [`component-ruleset.json` reference](component-ruleset.md) — enforces `CODEOWNERS` via `require_code_owner_review: true`.
- [GitHub's CODEOWNERS docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners).
