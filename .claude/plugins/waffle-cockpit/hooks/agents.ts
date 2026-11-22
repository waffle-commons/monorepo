/**
 * Where a release audit's report-only agents may write. Their frontmatter can drop Edit, not
 * narrow Write, so the cockpit holds them to their run's files: a candidates, verdicts,
 * claims or ledger-parts file, and the triager's ledger and reports. Everything else they
 * write is refused, whatever an injected text in the code under audit asks for.
 */

/** The audit agents held to their run's files, by type. */
export const AUDIT_AGENTS: ReadonlySet<string> = new Set(['finding-verifier', 'owasp-finder', 'modernization-finder', 'audit-triager'])

/** A file in a run's own folders: `project_system/Audits/<…>/{candidates,verdicts,ledger.parts,claims}/<…>`. */
const RUN_FOLDER_FILE = /^project_system\/Audits\/(?:[^/]+\/)+(candidates|verdicts|ledger\.parts|claims)\/(?:[^/]+\/)*[^/]+$/

/** A run's report: its ledger, the consolidated report and the roadmap proposal. */
const RUN_REPORT = /^project_system\/Audits\/(?:[^/]+\/)+(ledger\.json|consolidated\.md|roadmap-proposal\.md)$/

/** The agent type without a plugin's prefix: `waffle:owasp-finder` is `owasp-finder`. */
export const agentTypeOf = (type: string) => type.slice(type.lastIndexOf(':') + 1)

/** Whether a path climbs or stands still (`..`, `.`, `//`): such a path is never one of a run's files. */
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
  if (!AUDIT_AGENTS.has(agent)) return undefined
  const inner = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path.startsWith('/') ? undefined : path
  if (inner !== undefined && isPlain(inner) && (RUN_FOLDER_FILE.test(inner) || RUN_REPORT.test(inner))) return undefined
  return `${agent} writes only its run's files: project_system/Audits/<…>/{candidates,verdicts,ledger.parts,claims}/ and the run's ledger.json, consolidated.md and roadmap-proposal.md. \`${path}\` is none of them (the release-audit skill).`
}
