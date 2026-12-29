/**
 * Evidence: what the cockpit remembers about the definition of done.
 *
 * - Which components an edit touched since their last green `wfl dod`, so the
 *   turn does not end on "done" without the gate (AGENTS.md §7).
 * - Each component's last DoD verdict, kept across sessions.
 * - The instant Mago check after an edit, as the model reads it.
 * - The local-only commit count and the age of the last backup.
 *
 * Pure, so it is tested without an engine.
 */
import type { DodRecord, DodRun, Evidence } from '../types'
import { applyLine, emptyRun } from './dod'

/** Files whose change the DoD gate has to see: PHP, and the files that configure the gates. */
const GATED_FILE = /\.php$|(^|\/)(composer\.json|composer\.lock|mago\.toml|phpunit\.xml(\.dist)?|igor\.json)$/

/** Paths inside a component the gate never reads. */
const UNGATED_DIR = /(^|\/)(vendor|var|node_modules|\.git)\//

/**
 * The component whose folders are repositories of their own: academy holds no
 * gate at its root, and `wfl dod` takes each of its repositories by its path
 * (`wfl dod academy/sandbox`, scripts/dod.sh).
 */
const NESTED = 'academy'

/** A folder name as `wfl dod` takes it. */
const NAME = /^[a-z0-9][a-z0-9-]*$/

/** A name `wfl dod` takes: a component, or one of academy's repositories by its path. */
const DOD_NAME = /^(?:[a-z0-9][a-z0-9-]*|academy\/[a-z0-9][a-z0-9-]*)$/

/**
 * academy's labs: a course whose tests fail until each lesson is solved, so
 * their answer key is their gate (Mago and PHPUnit over the solutions), not
 * `wfl dod`.
 */
export const LABS = `${NESTED}/labs`

/** The labs' gate, as the cockpit names it. */
export const LABS_GATE = 'docker exec -w /waffle-commons/academy/labs waffle-dev composer verify'

/** A Bash command that runs the labs' answer key. */
const RUNS_LABS_GATE = /\/waffle-commons\/academy\/labs\b[^;&|]*\bcomposer\s+verify\b/

const ANSI = /\u001b\[[0-9;]*m/g

/**
 * The component a path belongs to, and its path inside it, when the path sits
 * in one of the umbrella's components; undefined otherwise. Each of academy's
 * repositories is a component of its own, named by its path (academy/sandbox).
 */
export function placeOf(root: string, path: string, components: ReadonlySet<string>): { component: string; inner: string } | undefined {
  const prefix = `${root.replace(/\/+$/, '')}/`
  if (!path.startsWith(prefix)) return undefined
  const rest = path.slice(prefix.length)
  const cut = rest.indexOf('/')
  if (cut <= 0) return undefined
  const top = rest.slice(0, cut)
  if (!components.has(top)) return undefined
  const nested = top === NESTED ? rest.indexOf('/', cut + 1) : -1
  const component = nested > cut + 1 && NAME.test(rest.slice(cut + 1, nested)) ? rest.slice(0, nested) : top
  const inner = rest.slice(component.length + 1)
  if (UNGATED_DIR.test(inner)) return undefined
  return { component, inner }
}

/** Whether `wfl dod` takes this name: a component, or one of academy's repositories by its path. */
export function isDodName(name: string): boolean {
  return DOD_NAME.test(name)
}

/** The name `wfl dod` takes for a folder, from its path inside the umbrella: academy's repositories by theirs. */
export function dodNameOfFolder(inner: string): string {
  const [top = '', next = ''] = inner.split('/')
  return top === NESTED && NAME.test(next) ? `${top}/${next}` : top
}

/** Where the gate of a name is when `wfl dod` is not it (academy's root, its labs); undefined otherwise. */
export function notDodOf(name: string): string | undefined {
  if (name === NESTED) return `${NESTED} has no gate of its own: run \`bin/wfl dod ${NESTED}/sandbox\` for its sandbox; ${LABS} is gated by its answer key (\`${LABS_GATE}\`).`
  if (name === LABS) return `${LABS} is a course whose tests fail until each lesson is solved: its gate is its answer key, \`${LABS_GATE}\`.`
  return undefined
}

/** Whether a Bash command runs the labs' answer key. */
export function runsLabsGate(command: string): boolean {
  return RUNS_LABS_GATE.test(command)
}

/**
 * The labs' answer key as the history keeps it: a pass on PHPUnit's clean
 * verdict (`OK (…)`, not `OK, but…`, read as scripts/phpunit-verdict.sh reads
 * it) from a command that did not fail; a fail on a failed command or on any
 * other verdict; nothing when the output shows neither (a pipe cut it short).
 */
export function labsRecordOf(output: string, isError: boolean, at: number): DodRecord | undefined {
  const verdicts = output
    .replace(ANSI, '')
    .split('\n')
    .filter(line => /^(OK|FAILURES!|ERRORS!|No tests executed!)/.test(line))
  const last = verdicts.at(-1)
  if (last === undefined && !isError) return undefined
  const isClean = !isError && last !== undefined && last.startsWith('OK (')
  return { component: LABS, verdict: isClean ? 'pass' : 'fail', at, coverage: '', failed: isClean ? [] : ['answer key'] }
}

/** Whether a component-relative path is one the DoD gate has to see again after a change. */
export function isGated(inner: string): boolean {
  return GATED_FILE.test(inner)
}

export const EMPTY_EVIDENCE: Evidence = { edited: {}, gated: {} }

/** The evidence after an edit of a gated file in `component`. */
export function withEdit(evidence: Evidence, component: string, at: number): Evidence {
  return { ...evidence, edited: { ...evidence.edited, [component]: at } }
}

/** The evidence after a green DoD for `component`. */
export function withGreen(evidence: Evidence, component: string, at: number): Evidence {
  return { ...evidence, gated: { ...evidence.gated, [component]: at } }
}

/** The components edited since their last green DoD, sorted. */
export function staleOf(evidence: Evidence): string[] {
  return Object.entries(evidence.edited)
    .filter(([component, at]) => at > (evidence.gated[component] ?? -1))
    .map(([component]) => component)
    .sort()
}

/** What the model reads when the turn would end with stale components: `wfl dod` for each, the answer key for the labs. */
export function stopReasonOf(stale: readonly string[]): string {
  const list = stale.join(', ')
  const dod = stale.filter(component => component !== LABS)
  const hasLabs = dod.length < stale.length
  const runs = [
    ...(dod.length > 0 ? [`\`bin/wfl dod <component>\` (absolute path; or the mcp__waffle-cockpit__dod tool) for ${dod.join(', ')}`] : []),
    ...(hasLabs ? [`the labs' answer key (\`${LABS_GATE}\`) for ${LABS}`] : []),
  ]
  return [
    `waffle-cockpit: ${list} changed since ${stale.length === 1 ? 'its' : 'their'} last green ${hasLabs ? 'gate' : '`wfl dod`'} (AGENTS.md §7: done means evidence).`,
    `Run ${runs.join(', and ')} and report the verdict,`,
    'or say plainly that the gate was not run and why. This reminder comes once per stop.',
  ].join(' ')
}

/** Every `wfl dod` run in a command's output, one per `═══ Definition of Done — c ═══` header (c may be academy/sandbox). */
export function runsOfOutput(output: string): DodRun[] {
  const runs: DodRun[] = []
  let run: DodRun | undefined
  for (const line of output.split('\n')) {
    const header = /Definition of Done — ([a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?)/.exec(line)?.[1]
    if (header !== undefined) {
      if (run !== undefined) runs.push(run)
      run = emptyRun(header)
      continue
    }
    if (run !== undefined) run = applyLine(run, line)
  }
  if (run !== undefined) runs.push(run)
  return runs.filter(one => one.verdict !== 'running')
}

/** A finished run as the history keeps it. */
export function recordOf(run: DodRun, at: number): DodRecord {
  const coverage = /([\d.]+)%/.exec(run.steps.find(step => step.name === 'coverage')?.message ?? '')?.[1] ?? ''
  return {
    component: run.component,
    verdict: run.verdict === 'pass' ? 'pass' : 'fail',
    at,
    coverage,
    failed: run.error !== '' ? ['before the gates'] : run.steps.filter(step => step.state === 'fail').map(step => step.name),
  }
}

/** The history with these records in, newest per component. */
export function withRecords(history: Readonly<Record<string, DodRecord>>, records: readonly DodRecord[]): Record<string, DodRecord> {
  const next = { ...history }
  for (const record of records) next[record.component] = record
  return next
}

/** Mago's own all-clear, Composer's echo and the pinned launcher's notes (`· downloading …`), which are not findings. */
const BENIGN = /^\s*$|^\s*INFO\s|^> |^· /

/**
 * What the model reads after an edit when Mago finds something in the file;
 * undefined when both runs are clean (zero output beyond the all-clear).
 */
export function lintContextOf(component: string, inner: string, outputs: readonly string[], maxLines = 60): string | undefined {
  const findings = outputs.flatMap(output => output.split('\n')).filter(line => !BENIGN.test(line))
  if (findings.length === 0) return undefined
  const shown = findings.slice(0, maxLines)
  // `wfl mago` takes the umbrella's components only: one of academy's repositories runs its own.
  const full = component.includes('/') ? `docker exec -w /waffle-commons/${component} waffle-dev composer mago` : `wfl mago ${component}`
  const more = findings.length > maxLines ? [`… ${findings.length - maxLines} more line(s): run \`${full}\``] : []
  return [
    `waffle-cockpit instant check: Mago on ${component}/${inner} is not clean (zero output is the bar; this is an early warning, not the gate):`,
    ...shown,
    ...more,
  ].join('\n')
}

/** `scripts/local-only.sh` output: commits on no remote, and seconds since the last backup (null when never). */
export function localOf(output: string): { localOnly: number | null; backupAgeS: number | null } {
  const local = /^local-only\s+(\d+)\s*$/m.exec(output)?.[1]
  const age = /^backup-age-s\s+(\d+)\s*$/m.exec(output)?.[1]
  return { localOnly: local === undefined ? null : Number(local), backupAgeS: age === undefined ? null : Number(age) }
}
