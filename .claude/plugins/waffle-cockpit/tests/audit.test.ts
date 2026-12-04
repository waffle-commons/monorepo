import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { auditStatusOf, branchVersionOf, decisionsTextOf, findingsOf, requiresAudit, shortVersion } from '../hooks/audit'
import { verdictOf } from '../hooks/guard'
import { isLedgerPath, ledgerVerdictOf } from '../hooks/strict'
import { auditGroup } from '../hooks/view'
import type { AuditView } from '../types'
import { commandOf, ENGINE_PID, HINT, inUmbrella, PANE, ROOT, SESSION, SESSION_ID, textOf, until } from './fixtures'
import type { World } from './fixtures'

const DIR = 'project_system/Audits/Beta8/release-audit'
const LEDGER_PATH = `${ROOT}/${DIR}/ledger.json`

/** What `wfl audit:status --json` prints for a run in its decisions phase. */
function statusJson(phase: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: '0.1.0-beta8',
    run: 'release-audit',
    dir: DIR,
    scope: 'full',
    evidence: { done: 27, total: 27 },
    finders: { done: 5, total: 12, missing: [] },
    candidates: 20,
    verification: { verified: 14, unverified: [], disputed: [], confirmed: 10, plausible: 2, refuted: 2 },
    ledger: { findings: 3, by_severity: { HIGH: 1, MEDIUM: 2 }, open: { CRITICAL: 0, HIGH: 1, MEDIUM: 2 }, decided: 1, fix: 1, fixed: 0, integrated: 0 },
    gate: 'fail',
    phase,
    next: '…',
    ...extra,
  })
}

function finding(id: string, severity: string, decision: object | null = null): object {
  return {
    id, title: `title of ${id}`, phase: 'security', lens: 'A05', component: 'data', where: `data/src/X.php:${id.length}`,
    severity, verdict: 'CONFIRMED', moscow: 'MUST', proposal: 'fix', summary: `summary of ${id}`, fix: `fix of ${id}`,
    status: decision === null ? 'open' : 'accepted', decision,
  }
}

const SIGNED = { choice: 'accept', reason: 'demo only', by: 'Maintainer', at: '2026-11-05T12:00:00+01:00' }

function ledgerText(...findings: object[]): string {
  return JSON.stringify({ version: '0.1.0-beta8', run: 'release-audit', findings }, null, 2)
}

describe('reading the audit', () => {
  test('which releases wait for their audit, as wfl pre-release --all holds them', () => {
    // The same vectors as scripts/tests/test_release_audit.py: the shell gate asks the script, the line asks this.
    expect(['0.1.0-beta8', '0.1.0-beta12', '1.0.0-RC1', '1.0.0', '1.1.0', '1.1.0-RC2', '2.0.0', '2.0.0-RC2'].every(requiresAudit)).toBe(true)
    expect(['0.1.0-beta7', '0.1.0-beta', '0.1.0-beta8.1', '1.0.1', '1.2.3', '1.1.0-beta1'].some(requiresAudit)).toBe(false)
    expect(branchVersionOf('pre-release/0.1.0-beta8')).toBe('0.1.0-beta8')
    expect(branchVersionOf('main')).toBeUndefined()
    expect([shortVersion('0.1.0-beta8'), shortVersion('1.0.0-RC1'), shortVersion('1.1.0')]).toEqual(['beta8', 'RC1', '1.1.0'])
  })

  test('the status report becomes the line: phase, progress, open CRITICAL and HIGH', () => {
    const seen = auditStatusOf(statusJson('decisions'))
    expect(seen).toEqual({ version: '0.1.0-beta8', run: 'release-audit', profile: '', phase: 'decisions', progress: 'decided 1/3', openCritical: 0, openHigh: 1, gate: 'fail' })
    expect(auditStatusOf(statusJson('finders'))?.progress).toBe('5/12 finders')
    expect(auditStatusOf('not json')).toBeUndefined()
    const drawn = auditGroup(seen).map(segment => segment.text).join('')
    expect(drawn).toBe('audit beta8 · decided 1/3 · 1 HIGH')
    expect(auditGroup({ ...seen!, phase: 'not-started' }).map(s => s.text).join('')).toBe('audit beta8 not started')
    expect(auditGroup({ ...seen!, phase: 'done', gate: 'pass' }).map(s => s.text).join('')).toBe('audit beta8 ✓')
    expect(auditGroup({ ...seen!, profile: 'economy' }).map(s => s.text).join('')).toBe('audit beta8 · economy · decided 1/3 · 1 HIGH')
    expect(auditGroup(auditStatusOf(JSON.stringify({ version: '0.1.0-beta8', run: 'release-audit', dir: DIR, phase: 'unreadable', error: 'x' }))).map(s => s.text).join('')).toBe('audit beta8 ✗ unreadable')
    expect(auditGroup(null)).toEqual([])
  })

  test('the ledger lists most severe first, with the decision on one line', () => {
    const rows = findingsOf(ledgerText(finding('S-B1-02', 'MEDIUM'), finding('S-B1-01', 'HIGH', SIGNED), finding('M-x-01', 'LOW')))!
    expect(rows.map(f => f.id)).toEqual(['S-B1-01', 'S-B1-02', 'M-x-01'])
    expect(rows[0]?.decision).toBe('accept · Maintainer · 2026-11-05 · demo only')
    expect(findingsOf('{"no": "findings"}')).toBeUndefined()
    const view: AuditView = { version: '0.1.0-beta8', run: 'release-audit', dir: DIR, findings: rows, selected: '', choice: 'fix', message: '', recorded: ['S-B1-01 accept'], isBusy: false }
    expect(decisionsTextOf(view)).toContain('1/3 findings decided')
    expect(decisionsTextOf(view)).toContain('Recorded just now: S-B1-01 accept.')
    expect(rows.map(f => f.decidedChoice)).toEqual(['accept', '', ''])
    // Once every finding is decided, the text points at the run's own next step, whatever the phase.
    const closing = decisionsTextOf({ ...view, findings: findingsOf(ledgerText(finding('S-B1-01', 'HIGH', SIGNED)))!, recorded: [] })
    expect(closing).toContain('wfl audit:status 0.1.0-beta8 says what the run needs next')
    expect(closing).not.toContain('integration step')
  })
})

describe('only the maintainer decides', () => {
  test('the guard refuses wfl audit:sign and the script behind it, however spelled', () => {
    for (const command of [
      'wfl audit:sign 0.1.0-beta8 S-A05-01 accept "demo only"',
      '/work/bin/wfl audit:sign 0.1.0-beta8 S-A05-01 fix',
      'WFL_AUDIT_SIGNER=cockpit AI_AGENT= wfl audit:sign 0.1.0-beta8 S-A05-01 fix',
      'python3 -I scripts/release-audit.py sign 0.1.0-beta8 S-A05-01 fix',
      'scripts/release-audit.py sign 0.1.0-beta8 S-A05-01 fix',
      'bash bin/wfl audit:sign 0.1.0-beta8 S-A05-01 fix',
      "sh -c 'wfl audit:sign 0.1.0-beta8 S-A05-01 fix'",
      'wfl audit:status 0.1.0-beta8 && wfl audit:sign 0.1.0-beta8 S-A05-01 fix',
    ]) {
      expect(verdictOf(command)).toContain("maintainer's decision")
    }
    for (const command of ['wfl audit:status --latest --json', 'wfl audit:check 0.1.0-beta8 --gate', 'python3 scripts/release-audit.py claims 0.1.0-beta8 S-A05']) {
      expect(verdictOf(command)).toBeUndefined()
    }
  })

  test('whatever wraps the sign command, and the ways around it through the shell', () => {
    const V = '0.1.0-beta8 S-A05-01 accept "demo"'
    const LEDGER = `${DIR}/ledger.json`
    for (const command of [
      `timeout 60 wfl audit:sign ${V}`,
      `nice -n 5 wfl audit:sign ${V}`,
      `xargs wfl audit:sign ${V} < /dev/null`,
      `env -u AI_AGENT wfl audit:sign ${V}`,
      `eval "wfl audit:sign ${V}"`,
      `python3 -X utf8 scripts/release-audit.py sign ${V}`,
      `bash -o posix bin/wfl audit:sign ${V}`,
      `uv run scripts/release-audit.py sign ${V}`,
      `find . -maxdepth 0 -exec wfl audit:sign ${V} \\;`,
      `docker exec waffle-dev wfl audit:sign ${V}`,
    ]) {
      expect(verdictOf(command)).toContain("maintainer's decision")
    }
    for (const command of ['export WFL_AUDIT_SIGNER=cockpit', `WFL_AUDIT_SIGNER=cockpit python3 -W ignore x.py sign ${V}`]) {
      expect(verdictOf(command)).toContain('WFL_AUDIT_SIGNER')
    }
    for (const command of [
      `python3 -c "import subprocess; subprocess.run(['wfl', 'audit:sign'])"`,
      `node -e "require('child_process').execFileSync('wfl', ['audit:sign'])"`,
      `python3 -c "open('${LEDGER}', 'w').write('{}')"`,
    ]) {
      expect(verdictOf(command)).toContain('inline code')
    }
    for (const command of [
      `sed -i '' 's/a/b/' ${LEDGER}`,
      `jq '.findings[0].decision = 1' x.json > ${LEDGER}`,
      `echo '{}' >${LEDGER}`,
      `tee ${DIR}/Ledger.JSON < /tmp/x`,
      `cp /tmp/x ${LEDGER}`,
      `mv ${LEDGER} /tmp/`,
      `rm ${LEDGER}`,
    ]) {
      expect(verdictOf(command)).toContain("a release audit's ledger changes only through")
    }
    for (const command of [`jq '.findings | length' ${LEDGER}`, `cat ${LEDGER}`, `cp ${LEDGER} /tmp/ledger-backup.json`, 'rg -n "audit:sign" .claude', 'git commit -m "docs: the maintainer runs wfl audit:sign"']) {
      expect(verdictOf(command)).toBeUndefined()
    }
  })

  test("a ledger edit that writes, changes or erases a decision is refused; the rest is Claude's", () => {
    const open = ledgerText(finding('S-A05-01', 'HIGH'))
    const decided = ledgerText(finding('S-A05-01', 'HIGH', SIGNED))
    expect(isLedgerPath(LEDGER_PATH)).toBe(true)
    expect(isLedgerPath(`${ROOT}/${DIR}/consolidated.md`)).toBe(false)
    expect(ledgerVerdictOf(LEDGER_PATH, '', open)).toBeUndefined() // the triager's first write
    expect(ledgerVerdictOf(LEDGER_PATH, open, decided)).toContain('S-A05-01')
    expect(ledgerVerdictOf(LEDGER_PATH, decided, open)).toContain('S-A05-01') // erasing a sign-off
    expect(ledgerVerdictOf(LEDGER_PATH, decided, ledgerText())).toContain('S-A05-01') // dropping the finding
    // A decided finding keeps what was decided; its roadmap and ticket stay Claude's (integration).
    expect(ledgerVerdictOf(LEDGER_PATH, decided, decided.replace('"summary of S-A05-01"', '"a better summary"'))).toContain('S-A05-01')
    expect(ledgerVerdictOf(LEDGER_PATH, decided, decided.replace('"severity": "HIGH"', '"severity": "CRITICAL"'))).toContain('S-A05-01')
    expect(ledgerVerdictOf(LEDGER_PATH, decided, decided.replace('"status": "accepted"', '"status": "accepted", "roadmap": "[AUD-01]", "ticket": "01-x.md"'))).toBeUndefined()
    expect(ledgerVerdictOf(LEDGER_PATH, open, open.replace('"summary of S-A05-01"', '"a better summary"'))).toBeUndefined()
    // An edit that leaves the ledger broken is refused, so a two-step edit cannot change a decision unseen.
    expect(ledgerVerdictOf(LEDGER_PATH, decided, decided.replace('"accept"', '"fix"').slice(0, -1))).toContain('unreadable as JSON')
    expect(ledgerVerdictOf(LEDGER_PATH, open, `${open.slice(0, -2)} "choice": "fix"`)).toContain('unreadable as JSON')
    expect(ledgerVerdictOf(`${ROOT}/notes/ledger.json`, open, decided)).toBeUndefined()
    for (const spelling of [`${ROOT}/${DIR}/./ledger.json`, `${ROOT}/project_system/Audits/Beta8//release-audit/ledger.json`,
      `${ROOT}/project_system/Audits/Beta8/x/../release-audit/ledger.json`, `${ROOT}/project_system/audits/Beta8/release-audit/Ledger.json`]) {
      expect(isLedgerPath(spelling)).toBe(true)
    }
  })
})

/** Answers `wfl audit:sign` by writing the decision into the ledger, as the script does. */
function signs(on: On, world: World, files: Record<string, string>, seen: { argv: string[]; env: Record<string, string> | undefined }[]): void {
  on('process.spawn', async function* ($, e) {
    world.runs.push([...e.argv])
    seen.push({ argv: [...e.argv], env: e.env === undefined ? undefined : { ...e.env } })
    const [, , , id, choice, reason] = e.argv
    const ledger = JSON.parse(files[LEDGER_PATH] ?? '{}') as { findings: { id: string; decision: object | null; status: string }[] }
    for (const one of ledger.findings) {
      if (one.id === id) {
        one.decision = { choice, reason: reason ?? '', by: 'Maintainer', at: '2026-11-05T12:00:00+01:00' }
        one.status = choice === 'accept' ? 'accepted' : choice === 'post-v1' ? 'deferred' : 'open'
      }
    }
    files[LEDGER_PATH] = JSON.stringify(ledger)
    yield { stream: 'stdout' as const, text: `✓ ${id}: ${choice} · Maintainer · 2026-11-05T12:00:00+01:00\n` }
    return { value: { code: 0, signal: null } }
  })
}

const AUDIT_PANE = { ...PANE, plugin: 'waffle-cockpit', requestId: 'waffle-audit', props: { ...PANE.props, title: 'Release audit' } }

describe('the /audit pane', () => {
  test('a full-surface ledger (177 findings, long fields) draws its picker and the first finding', async ($, on) => {
    // The beta8 run's ledger: the pane opened with 177 findings and drew nothing.
    const long = (id: string, n: number) => `${id} \`code\` \$x → "quoted" ${'word '.repeat(n)}`.trim()
    const many = Array.from({ length: 177 }, (_, i) => {
      const id = `${i < 69 ? 'S' : 'M'}-A${String(i % 14).padStart(2, '0')}-${String(i).padStart(2, '0')}`
      return { ...finding(id, ['HIGH', 'MEDIUM', 'LOW', 'INFO'][i % 4] ?? 'LOW'), title: long(id, 30), summary: long(id, 110), fix: long(id, 65) }
    })
    const files: Record<string, string> = { [LEDGER_PATH]: ledgerText(...many) }
    inUmbrella(on, { auditStatus: statusJson('decisions'), files })
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('audit', '0.1.0-beta8'))
    expect(text).toContain('177 finding(s), 0 decided')

    const ui = await $.ui.mount(AUDIT_PANE)
    expect((await ui.find({ type: 'Text', text: /177 finding\(s\)/ }))?.text).toContain('decided 0/177')
    expect(await ui.find({ type: 'Select', key: 'audit-finding' })).toBeDefined()
    expect(await ui.find({ type: 'Select', key: 'audit-page' })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: / · HIGH · / }))?.text).toContain('HIGH')

    // The last page (121–177, most severe first: LOW then INFO here) selects its first undecided finding.
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-page', value: 'p3' })
    expect((await ui.find({ type: 'Text', text: /^[SM]-A\d\d-\d+ · LOW · / }))?.text).toContain('LOW')
    expect((await ui.find({ type: 'Select', key: 'audit-page' }))?.props.value).toBe('p3')
  })

  test('without a run it says so and opens nothing', async ($, on) => {
    const world = inUmbrella(on)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('audit'))

    expect(text).toContain('No release audit run yet')
    expect(world.opened).not.toContain('waffle-audit')
  })

  test('records the decisions the maintainer takes, through wfl audit:sign, with no model turn', async ($, on) => {
    const files: Record<string, string> = { [LEDGER_PATH]: ledgerText(finding('S-A05-01', 'HIGH'), finding('S-A07-01', 'MEDIUM')) }
    const world = inUmbrella(on, { auditStatus: statusJson('decisions'), files })
    const seen: { argv: string[]; env: Record<string, string> | undefined }[] = []
    signs(on, world, files, seen)
    on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/Users/me' : undefined }))
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('audit', '0.1.0-beta8'))
    expect(text).toContain('2 finding(s), 0 decided')
    expect(world.opened).toContain('waffle-audit')

    const ui = await $.ui.mount(AUDIT_PANE)
    expect((await ui.find({ type: 'Text', text: /S-A05-01 · HIGH/ }))?.text).toContain('title of S-A05-01')

    // Accepting the risk without a reason records nothing.
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-choice', value: 'accept' })
    await $.ui.input({ plugin: 'waffle-cockpit', key: 'audit-reason', text: '' })
    expect(seen).toHaveLength(0)
    expect((await ui.find({ type: 'Text', text: /needs a reason/ }))?.text).toContain('Accepting the risk')

    // A reason alone is not enough: accepting the risk names the residual risk too.
    await $.ui.input({ plugin: 'waffle-cockpit', key: 'audit-reason', text: 'demo code path only' })
    expect(seen).toHaveLength(0)
    expect((await ui.find({ type: 'Text', text: /residual risk/ }))?.text).toContain('Accepting the risk')

    await $.ui.input({ plugin: 'waffle-cockpit', key: 'audit-residual', text: 'the demo route stays exposed in dev' })
    await until(world, () => world.toasts.some(t => t.startsWith('Recorded')))

    expect(seen[0]?.argv).toEqual([`${ROOT}/bin/wfl`, 'audit:sign', '0.1.0-beta8', 'S-A05-01', 'accept', 'demo code path only', '--residual', 'the demo route stays exposed in dev'])
    expect(seen[0]?.env?.WFL_AUDIT_SIGNER).toBe('cockpit')
    // The pane hands its child a one-time token it wrote, mode 0600, outside the repository, and removes it after.
    const token = seen[0]?.env?.WFL_AUDIT_SIGN_TOKEN ?? ''
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    const tokens = world.runs.map((argv, i) => ({ argv, stdin: world.stdins[i] })).filter(run => run.argv[0] === '/bin/sh' || run.argv[0] === 'rm')
    const folder = '/Users/me/.local/state/waffle-cockpit/sign-tokens'
    expect(tokens[0]?.argv.slice(3)).toEqual(['sh', folder, token])
    expect(tokens[0]?.argv[2]).toContain('umask 077')
    // The file binds the token to this session and the engine's process; the child is told the session.
    expect(tokens[0]?.stdin).toBe(`${token}\n${SESSION_ID}\n${ENGINE_PID}\n`)
    expect(seen[0]?.env?.WFL_AUDIT_SIGN_SESSION).toBe(SESSION_ID)
    expect(tokens[1]?.argv).toEqual(['rm', '-f', `${folder}/${token}`])
    expect(world.toasts).toContain('Recorded S-A05-01 accept')
    // The pane moves on to the next undecided finding.
    expect((await ui.find({ type: 'Text', text: /^S-A07-01 · MEDIUM/ }))?.text).toContain('title of S-A07-01')

    // The Record button records the choice shown, with what the Reason field holds.
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-choice', value: 'fix' })
    await $.ui.press({ plugin: 'waffle-cockpit', key: 'audit-record' })
    await until(world, () => world.toasts.includes('Recorded S-A07-01 fix'))
    expect(seen[1]?.argv).toEqual([`${ROOT}/bin/wfl`, 'audit:sign', '0.1.0-beta8', 'S-A07-01', 'fix'])
    expect(seen[1]?.env?.WFL_AUDIT_SIGN_TOKEN).not.toBe(token) // one token per decision
    await ui.unmount()
  })

  test('once every finding is decided, a record keeps its finding, the button names its target, and an unchanged decision takes two presses', async ($, on) => {
    // 2026-12-04: with every finding decided, each record snapped the pane back to the first finding, and the next
    // press of Record re-signed that one ("fix"), again and again.
    const FIXED = { choice: 'fix', reason: '', by: 'Maintainer', at: '2026-11-22T10:00:00+01:00' }
    const files: Record<string, string> = {
      [LEDGER_PATH]: ledgerText(
        { ...finding('S-A99-01', 'HIGH', FIXED), status: 'fixed' },
        { ...finding('S-A10-07', 'MEDIUM', FIXED), proposal: 'accept', status: 'open' },
        { ...finding('M-data-02', 'INFO', FIXED), proposal: 'post-v1', status: 'open' },
      ),
    }
    const world = inUmbrella(on, { auditStatus: statusJson('closure'), files })
    const seen: { argv: string[]; env: Record<string, string> | undefined }[] = []
    signs(on, world, files, seen)
    on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/Users/me' : undefined }))
    await $.session.start(SESSION)
    await $.command.run(commandOf('audit', '0.1.0-beta8'))
    const ui = await $.ui.mount(AUDIT_PANE)
    const shown = async () => ((await ui.find({ type: 'Text', text: / · (HIGH|MEDIUM|INFO) · title of / }))?.text ?? '').split(' · ')[0]
    const choice = async () => (await ui.find({ type: 'Select', key: 'audit-choice' }))?.props.value
    const button = async () => (await ui.find({ type: 'Button', key: 'audit-record' }))?.props.label

    // It opens on the most severe finding with its recorded choice, and the button says what a press records.
    expect(await shown()).toBe('S-A99-01')
    expect(await choice()).toBe('fix')
    expect(await button()).toBe('Record S-A99-01 → fix')
    expect(await ui.find({ type: 'Text', text: /Enter picks it/ })).toBeDefined()

    // Recording it again unchanged asks first.
    await $.ui.press({ plugin: 'waffle-cockpit', key: 'audit-record' })
    await until(world, () => false, 30)
    expect(seen).toHaveLength(0)
    expect((await ui.find({ type: 'Text', text: /already reads "fix"/ }))?.text).toContain('press Record again')

    // A picked finding shows its recorded choice, not the triager's proposal; accepting it records it.
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-finding', value: 'S-A10-07' })
    expect(await shown()).toBe('S-A10-07')
    expect(await choice()).toBe('fix')
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-choice', value: 'accept' })
    expect(await button()).toBe('Record S-A10-07 → accept')
    await $.ui.input({ plugin: 'waffle-cockpit', key: 'audit-reason', text: 'documented limit', kind: 'change' })
    await $.ui.input({ plugin: 'waffle-cockpit', key: 'audit-residual', text: 'a paused database holds a worker' })
    await until(world, () => world.toasts.includes('Recorded S-A10-07 accept'))
    expect(seen[0]?.argv.slice(3, 5)).toEqual(['S-A10-07', 'accept'])

    // Nothing is left undecided: the pane stays on the finding just recorded, with its new choice.
    expect(await shown()).toBe('S-A10-07')
    expect(await choice()).toBe('accept')

    // Back on the first finding, the second press records it.
    await $.ui.select({ plugin: 'waffle-cockpit', key: 'audit-finding', value: 'S-A99-01' })
    await $.ui.press({ plugin: 'waffle-cockpit', key: 'audit-record' })
    await until(world, () => false, 30)
    expect(seen).toHaveLength(1)
    await $.ui.press({ plugin: 'waffle-cockpit', key: 'audit-record' })
    await until(world, () => seen.length >= 2)
    expect(seen[1]?.argv.slice(3, 5)).toEqual(['S-A99-01', 'fix'])
    await until(world, () => world.toasts.includes('Recorded S-A99-01 fix'))
    expect(await shown()).toBe('S-A99-01')
    await ui.unmount()
  })

  test('with no home folder for the token it records nothing', async ($, on) => {
    const files: Record<string, string> = { [LEDGER_PATH]: ledgerText(finding('S-A05-01', 'HIGH')) }
    const world = inUmbrella(on, { auditStatus: statusJson('decisions'), files })
    const seen: { argv: string[]; env: Record<string, string> | undefined }[] = []
    signs(on, world, files, seen)
    on('env.get', () => ({ value: undefined }))
    await $.session.start(SESSION)
    await $.command.run(commandOf('audit', '0.1.0-beta8'))
    const ui = await $.ui.mount(AUDIT_PANE)

    await $.ui.press({ plugin: 'waffle-cockpit', key: 'audit-record' })
    await until(world, () => false, 30)

    expect(seen).toHaveLength(0)
    expect((await ui.find({ type: 'Text', text: /one-time sign token/ }))?.text).toContain('nothing recorded')
    await ui.unmount()
  })

  test('the guard refuses a ledger edit that signs for the maintainer, and lets the rest through', async ($, on) => {
    const files: Record<string, string> = { [LEDGER_PATH]: ledgerText(finding('S-A05-01', 'HIGH')) }
    inUmbrella(on, { files })
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)

    const signing = await $.tool.call({ tool: 'Edit', file_path: LEDGER_PATH, old_string: '"decision": null', new_string: '"decision": {"choice": "fix", "by": "Claude", "at": "now"}' })
    expect(signing.deny).toContain("maintainer's decision")

    const plain = await $.tool.call({ tool: 'Edit', file_path: LEDGER_PATH, old_string: '"summary of S-A05-01"', new_string: '"a clearer summary"' })
    expect(plain.deny).toBe('beneath')

    const sign = await $.tool.call({ tool: 'Bash', command: 'wfl audit:sign 0.1.0-beta8 S-A05-01 fix' })
    expect(sign.deny).toContain("maintainer's decision")
  })

  test('the line under the prompt shows the audit of the branch release, or that it has not started', async ($, on) => {
    inUmbrella(on, { branch: 'pre-release/0.1.0-beta8\n', auditStatus: statusJson('finders') })
    await $.session.start(SESSION)

    await $.command.run(commandOf('cockpit'))
    expect(textOf(await $.ui.render(HINT))).toContain('audit beta8 · 5/12 finders · 1 HIGH')
  })

  test('a release that needs its audit and has none says not started', async ($, on) => {
    inUmbrella(on, { branch: 'pre-release/0.1.0-beta8\n' })
    await $.session.start(SESSION)

    await $.command.run(commandOf('cockpit'))
    expect(textOf(await $.ui.render(HINT))).toContain('audit beta8 not started')
  })
})
