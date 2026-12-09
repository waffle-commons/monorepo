/**
 * Where the report-only agents may write. Their frontmatter can drop Edit, not narrow Write, so the
 * cockpit holds each to its own files: a finder to its candidates, a verifier to its verdicts, the
 * triager to its run's ledger and reports, the bench and soak agents to their results. Everything
 * else they write is refused, whatever an injected text in the code under audit asks for. An agent
 * whose type the cockpit cannot tell is refused every Write (fail closed).
 */

import { blindOutsideOf, climbsOutOf, folded, normalized } from './guard'

/** Any audit run's folder, up to the slash before a run file. */
const RUN = String.raw`project_system/Audits/(?:[^/]+/)+`

/** A file below one of a run's folders. `ignoreCase` for a path the agent may not read: the volume ignores letter case. */
const under = (folder: string, ignoreCase = false) => new RegExp(String.raw`^${RUN}${folder}/(?:[^/]+/)*[^/]+$`, ignoreCase ? 'i' : '')

/** The files each report-only agent writes, by type. */
const AGENT_FILES: Readonly<Record<string, { files: readonly RegExp[]; what: string }>> = {
  'owasp-finder': { files: [under('candidates')], what: 'its run\'s candidates/' },
  'modernization-finder': { files: [under('candidates')], what: 'its run\'s candidates/' },
  'finding-verifier': { files: [under('verdicts')], what: 'its run\'s verdicts/ (never candidates/ or a ledger)' },
  'audit-triager': {
    files: [under('ledger\\.parts'), new RegExp(String.raw`^${RUN}(ledger\.json|consolidated\.md|roadmap-proposal\.md)$`)],
    what: 'its run\'s ledger.json, ledger.parts/, consolidated.md and roadmap-proposal.md',
  },
  'soak-analyst': {
    files: [/^bench\/results\/(?:[^/]+\/)*[^/]+$/, /^bench\/[^/]+\.md$/, /^contributions\/ecoshield-gateway\/bench\/(?:[^/]+\/)*[^/]+\.md$/],
    what: 'bench/results/, a report in bench/, or a report under the gateway\'s bench/',
  },
  'chaos-runner': {
    files: [/^bench\/results\/(?:[^/]+\/)*[^/]+$/, /^contributions\/ecoshield-gateway\/bench\/results\/(?:[^/]+\/)*[^/]+$/],
    what: 'bench/results/ or the gateway\'s bench/results/',
  },
  'benchmark-runner': {
    files: [/^bench\/results\/(?:[^/]+\/)*[^/]+$/, /^bench\/[^/]+-GATE-RESULT\.md$/, /^[a-z][a-z0-9-]*\/benchmarks\/[^/]+-GATE-RESULT\.md$/],
    what: 'bench/results/, bench/<…>-GATE-RESULT.md or <component>/benchmarks/<ITEM>-GATE-RESULT.md',
  },
}

/** The agents held to their own files, by type. */
export const AUDIT_AGENTS: ReadonlySet<string> = new Set(Object.keys(AGENT_FILES))

/** The agent type without a plugin's prefix: `waffle:owasp-finder` is `owasp-finder`. */
export const agentTypeOf = (type: string) => type.slice(type.lastIndexOf(':') + 1)

/** Whether a path climbs or stands still (`..`, `.`, `//`): such a path is never one of an agent's files. */
const isPlain = (path: string) => !path.split('/').some((part, i) => part === '..' || part === '.' || (part === '' && i > 0))

/**
 * Why a Write by an agent of this type is refused, or undefined.
 *
 * @param type the agent type, as it was spawned
 * @param path the file the Write names, absolute or relative to the umbrella
 * @param root the umbrella checkout
 */
export function auditWriteVerdictOf(type: string, path: string, root: string): string | undefined {
  const agent = agentTypeOf(type)
  const scope = AGENT_FILES[agent]
  if (scope === undefined) return undefined
  const inner = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path.startsWith('/') ? undefined : path
  if (inner !== undefined && isPlain(inner) && scope.files.some(file => file.test(inner))) return undefined
  return `${agent} writes only ${scope.what}. \`${path}\` is none of them (its agent file).`
}

/** Why a Write by a subagent whose type the cockpit could not tell is refused. */
export const UNKNOWN_AGENT_REFUSAL =
  'the cockpit could not tell which agent type makes this Write, so it cannot check the agent stays in its own files: refused (fail closed). Run it from the main loop, or respawn the agent.'

/** A script an agent may run with `python3` (`guard.ts`'s `AgentAnalyser`). */
type Analyser = { script: string; command?: string; runDirIn?: readonly string[] }

/** The commands an agent may run beyond the reading ones: its `wfl` commands, the gate checks in the dev container, its analysers. */
type Commands = { wfl: readonly string[]; container: boolean; analysers?: readonly Analyser[] }

/**
 * The agents held to an allow-list of reading commands (decided 2026-12-05, AI-agents, for the audit
 * agents; the soak analyst since the fix-check of 2026-12-09, S-AG-09): beyond rg, grep, cat, head,
 * tail, sed, jq, ls, find, wc and git log|show|diff|…, the `wfl` commands each may run, whether it may
 * run the gate checks in the dev container (the fix-check runner), and the analysers it may run. The
 * soak analyst reads a series and computes on it: the soak harness's `analyze` (which writes a new
 * analysis file in the run folder, never over one) and the gateway's three analysers, which print.
 */
const AGENT_COMMANDS: Readonly<Record<string, Commands>> = {
  'owasp-finder': { wfl: ['audit:status', 'xref'], container: false },
  'modernization-finder': { wfl: ['audit:status', 'xref'], container: false },
  'finding-verifier': { wfl: ['audit:status', 'audit:claims', 'xref'], container: true },
  'audit-triager': { wfl: ['audit:status', 'audit:check', 'audit:assemble', 'xref'], container: false },
  'soak-analyst': {
    wfl: ['xref'],
    container: false,
    analysers: [
      { script: 'bench/soak/soak.py', command: 'analyze', runDirIn: ['~/soak-runs', 'project_system/Audits', 'bench/results'] },
      { script: 'contributions/ecoshield-gateway/bench/drift.py' },
      { script: 'contributions/ecoshield-gateway/bench/report.py' },
      { script: 'contributions/ecoshield-gateway/bench/scripts/perf-report.py' },
    ],
  },
}

/** The allow-list an agent of this type runs its shell commands under, or undefined when it has none. */
export function agentAllowListOf(type: string): ({ agent: string } & Commands) | undefined {
  const agent = agentTypeOf(type)
  const commands = AGENT_COMMANDS[agent]
  return commands === undefined ? undefined : { agent, ...commands }
}

/**
 * Whether the cockpit holds an agent of this type to its tools and spawns: one with an allow-list. An
 * agent whose type it cannot tell is not held so: the engine's own forks (memory, compaction, an
 * artifact's comment, a Slack thread) carry ids no list names and raise no spawn, and would lose the
 * tools they answer with. The Write, shell and read rules still hold such an agent (fail closed).
 */
export const isConfinedAgent = (type: string | undefined): boolean => type !== undefined && agentAllowListOf(type) !== undefined

/**
 * The tools a confined agent may call (S-AG-09): reading (Read, Grep, Glob), its scoped Write and Bash,
 * loading a tool or a skill, its to-do list, and handing its report back. Everything else is refused:
 * spawning or messaging another agent, which would run without its scope, a schedule, a monitor, the
 * web, and the other servers' tools.
 */
const CONFINED_TOOLS: ReadonlySet<string> = new Set(['Read', 'Grep', 'Glob', 'Bash', 'Write', 'ToolSearch', 'Skill', 'TodoWrite', 'StructuredOutput', 'SubagentHandback'])

/**
 * Why an agent of this type may not call a tool, or undefined.
 *
 * @param type the agent type, as it was spawned; undefined when the cockpit cannot tell it
 * @param tool the tool's name
 * @param cockpitTools the cockpit's own tools this agent may call besides (its reading tools)
 */
export function confinedToolVerdictOf(type: string | undefined, tool: string, cockpitTools: readonly string[]): string | undefined {
  if (type === undefined || !isConfinedAgent(type) || CONFINED_TOOLS.has(tool) || cockpitTools.includes(tool)) return undefined
  return `${agentTypeOf(type)} works with reading tools, its own files and its allow-listed shell commands: \`${tool}\` is none of them (fail closed). Another agent, a message, a schedule or the web would work outside its scope: report back, and the main loop decides.`
}

/** Why an agent of this type may not spawn another agent, or undefined: what a confined agent spawned would run free of its scope (S-AG-09). */
export function spawnVerdictOf(parentType: string | undefined): string | undefined {
  if (parentType === undefined || !isConfinedAgent(parentType)) return undefined
  return `${agentTypeOf(parentType)} works alone: an agent it spawned would run without its write scope, allow-list and read scope (fail closed). Do the work in this agent, or report back and let the main loop dispatch it.`
}

/**
 * A release audit's run files a blind verifier never reads, relative to the umbrella: the finders'
 * candidates, every verdict, the ledger and its reports, the issues, and the local notes and to-dos that
 * quote them (S-AG-09). Tested on the path as the volume compares names (`folded`).
 */
const BLIND_FILES = [
  under('candidates', true),
  under('verdicts', true),
  under('ledger\\.parts', true),
  new RegExp(String.raw`^${RUN}(ledger\.json|ledger\.md|consolidated\.md|roadmap-proposal\.md)$`, 'i'),
  new RegExp(String.raw`^${RUN}(candidates|verdicts|ledger\.parts)$`, 'i'),
  /^\.scratch\/release-audit-[^/]+(\/.*)?$/i,
  /^project_system\/(notes|todos)(\/.*)?$/i,
]

/**
 * A path relative to the umbrella, its segments compared as the volume compares names (`folded`): `''`
 * for the umbrella itself, undefined outside it. A relative path is taken as the umbrella's.
 */
function innerOf(path: string, root: string): string | undefined {
  if (!path.startsWith('/')) return path
  const parts = normalized(path).split('/').filter(part => part !== '')
  const base = normalized(root).split('/').filter(part => part !== '')
  if (parts.length < base.length || base.some((part, i) => folded(part) !== folded(parts[i] ?? ''))) return undefined
  return parts.slice(base.length).join('/')
}

/** Whether an agent of this type verifies blind: the finding verifier, and an agent whose type the cockpit cannot tell (fail closed). */
export const isBlindAgent = (type: string | undefined): boolean => type === undefined || agentTypeOf(type) === 'finding-verifier'

/**
 * Why an agent of this type may not read a path, or undefined. The finding verifier verifies blind: it
 * never reads the finders' candidates, the other verdicts (an earlier round's included), the ledger, the
 * issues or the notes that quote them (S-AG-09). Nor does it read where copies of them lie outside the
 * umbrella (`blindOutsideOf`: the session transcripts, the memory, the vault, the temporary folders) or
 * the umbrella under another spelling, and a path that climbs out of a folder (`a/../b`), which the
 * volume resolves through links the cockpit does not see. An agent whose type the cockpit cannot tell is
 * held to the same (fail closed).
 *
 * @param type the agent type, as it was spawned; undefined when the cockpit cannot tell it
 * @param path the path read, absolute or relative to the umbrella
 * @param root the umbrella checkout
 */
export function blindReadVerdictOf(type: string | undefined, path: string, root: string): string | undefined {
  if (!isBlindAgent(type)) return undefined
  const who = type === undefined ? 'an agent whose type the cockpit cannot tell' : agentTypeOf(type)
  if (climbsOutOf(path)) {
    return `${who} verifies blind, and \`${path}\` climbs out of a folder through links the cockpit does not see (\`a/../b\`): it may name a release audit's run file (fail closed). Name the file by its own path.`
  }
  const inner = innerOf(path, root)
  if (inner === undefined) {
    const outside = blindOutsideOf(path)
    if (outside === undefined) return undefined
    return `${who} verifies blind: it reads nothing under \`${outside}\` (\`${path}\`), where copies of a release audit's run files lie (the session transcripts and memory, the vault, the temporary folders and saved tool output) or the umbrella goes by another spelling. Re-read the code itself, in the umbrella; narrow a long command's output (\`| head\`, \`sed -n\`) instead of reading a saved copy.`
  }
  if (inner === '') return undefined
  const isBlind = !isPlain(inner) ? /(^|\/)(candidates|verdicts|ledger|\.scratch|notes|todos)/i.test(inner) : BLIND_FILES.some(file => file.test(folded(inner)))
  if (!isBlind) return undefined
  return `${who} verifies blind: it never reads a release audit's candidates, the other verdicts, the ledger, the issues or the notes that quote them (\`${inner}\`). Re-read the code itself.`
}
