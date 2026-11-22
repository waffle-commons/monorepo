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
