/**
 * Where the report-only agents may write. Their frontmatter can drop Edit, not narrow Write, so the
 * cockpit holds each to its own files: a finder to its candidates, a verifier to its verdicts, the
 * triager to its run's ledger and reports, the bench and soak agents to their results. Everything
 * else they write is refused, whatever an injected text in the code under audit asks for. An agent
 * whose type the cockpit cannot tell is refused every Write (fail closed).
 */

/** Any audit run's folder, up to the slash before a run file. */
const RUN = String.raw`project_system/Audits/(?:[^/]+/)+`

/** A file below one of a run's folders. */
const under = (folder: string) => new RegExp(String.raw`^${RUN}${folder}/(?:[^/]+/)*[^/]+$`)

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

/**
 * The audit agents held to an allow-list of reading commands (decided 2026-12-05, AI-agents): beyond
 * rg, grep, cat, head, tail, sed, jq, ls, find, wc and git log|show|diff|…, the `wfl` commands each may
 * run, and whether it may run the gate checks in the dev container (the fix-check runner).
 */
const AGENT_COMMANDS: Readonly<Record<string, { wfl: readonly string[]; container: boolean }>> = {
  'owasp-finder': { wfl: ['audit:status', 'xref'], container: false },
  'modernization-finder': { wfl: ['audit:status', 'xref'], container: false },
  'finding-verifier': { wfl: ['audit:status', 'audit:claims', 'xref'], container: true },
  'audit-triager': { wfl: ['audit:status', 'audit:check', 'audit:assemble', 'xref'], container: false },
}

/** The allow-list an agent of this type runs its shell commands under, or undefined when it has none. */
export function agentAllowListOf(type: string): { agent: string; wfl: readonly string[]; container: boolean } | undefined {
  const agent = agentTypeOf(type)
  const commands = AGENT_COMMANDS[agent]
  return commands === undefined ? undefined : { agent, ...commands }
}

/** A release audit's run files a blind verifier never reads, relative to the umbrella: the finders' candidates, every verdict, the ledger and its reports, the issues. */
const BLIND_FILES = [
  under('candidates'),
  under('verdicts'),
  under('ledger\\.parts'),
  new RegExp(String.raw`^${RUN}(ledger\.json|ledger\.md|consolidated\.md|roadmap-proposal\.md)$`),
  new RegExp(String.raw`^${RUN}(candidates|verdicts|ledger\.parts)$`),
  /^\.scratch\/release-audit-[^/]+(\/.*)?$/,
]

/** Whether an agent of this type verifies blind: the finding verifier, and an agent whose type the cockpit cannot tell (fail closed). */
export const isBlindAgent = (type: string | undefined): boolean => type === undefined || agentTypeOf(type) === 'finding-verifier'

/**
 * Why an agent of this type may not read a path, or undefined. The finding verifier verifies blind: it
 * never reads the finders' candidates, the other verdicts (an earlier round's included), the ledger or
 * the issues. An agent whose type the cockpit cannot tell is held to the same (fail closed).
 *
 * @param type the agent type, as it was spawned; undefined when the cockpit cannot tell it
 * @param path the path read, absolute or relative to the umbrella
 * @param root the umbrella checkout
 */
export function blindReadVerdictOf(type: string | undefined, path: string, root: string): string | undefined {
  if (!isBlindAgent(type)) return undefined
  const agent = type === undefined ? undefined : agentTypeOf(type)
  const inner = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path === root || path.startsWith('/') ? undefined : path
  if (inner === undefined) return undefined
  const isBlind = !isPlain(inner) ? /(^|\/)(candidates|verdicts|ledger|\.scratch)/.test(inner) : BLIND_FILES.some(file => file.test(inner))
  if (!isBlind) return undefined
  return `${agent ?? 'an agent whose type the cockpit cannot tell'} verifies blind: it never reads a release audit's candidates, the other verdicts, the ledger or the issues (\`${inner}\`). Re-read the code itself.`
}
