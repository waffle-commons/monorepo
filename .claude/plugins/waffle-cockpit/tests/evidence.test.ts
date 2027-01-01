import { describe, expect, test } from 'claude-code/testing'

import {
  dodNameOfFolder,
  EMPTY_EVIDENCE,
  isDodName,
  isGated,
  LABS,
  LABS_GATE,
  labsRecordOf,
  lintContextOf,
  localOf,
  notDodOf,
  placeOf,
  recordOf,
  runsLabsGate,
  runsOfOutput,
  staleOf,
  stopReasonOf,
  withEdit,
  withGreen,
  withRecords,
} from '../hooks/evidence'
import { localGroup } from '../hooks/view'

const COMPONENTS = new Set(['security', 'contracts'])

describe('where an edit lands', () => {
  test('a component and its inner path; vendor, unknown dirs and the umbrella root are not components', () => {
    expect(placeOf('/work', '/work/security/src/A.php', COMPONENTS)).toEqual({ component: 'security', inner: 'src/A.php' })
    expect(placeOf('/work/', '/work/security/vendor/x/B.php', COMPONENTS)).toBeUndefined()
    expect(placeOf('/work', '/work/scripts/dod.sh', COMPONENTS)).toBeUndefined()
    expect(placeOf('/work', '/work/AGENTS.md', COMPONENTS)).toBeUndefined()
    expect(placeOf('/work', '/elsewhere/security/src/A.php', COMPONENTS)).toBeUndefined()
  })

  test('PHP and the gate configuration are gated; docs are not', () => {
    expect(isGated('src/A.php')).toBe(true)
    expect(isGated('composer.json')).toBe(true)
    expect(isGated('mago.toml')).toBe(true)
    expect(isGated('README.md')).toBe(false)
  })
})

describe('evidence', () => {
  test('an edit after the last green run is stale; a green run clears it', () => {
    let ev = withEdit(EMPTY_EVIDENCE, 'security', 10)
    ev = withEdit(ev, 'contracts', 20)
    ev = withGreen(ev, 'contracts', 30)
    expect(staleOf(ev)).toEqual(['security'])
    expect(staleOf(withEdit(ev, 'contracts', 40))).toEqual(['contracts', 'security'])
    expect(stopReasonOf(['security'])).toContain('security changed since its last green `wfl dod`')
  })
})

const PASS = '═══ Definition of Done — contracts ═══\n→ 1/5 composer mago…\n✓ mago clean (zero diagnostics)\n→ 3/5 line coverage (≥ 95%)…\n✓ coverage 98.71% (≥ 95%)\n✓ DoD PASS — contracts\n'
const FAIL = '═══ Definition of Done — security ═══\n→ 2/5 composer tests…\n! tests FAILED\n      1) RateLimiterTest::testX\n✗ DoD FAIL — security (see findings above)\n'

describe('DoD output', () => {
  test('one run per header, finished runs only', () => {
    const runs = runsOfOutput(`${PASS}${FAIL}═══ Definition of Done — http ═══\n→ 1/5 composer mago…\n`)
    expect(runs.map(run => [run.component, run.verdict])).toEqual([
      ['contracts', 'pass'],
      ['security', 'fail'],
    ])
  })

  test('records keep the coverage and the failed gates, newest per component', () => {
    const [pass, fail] = runsOfOutput(`${PASS}${FAIL}`)
    if (pass === undefined || fail === undefined) throw new Error('two runs expected')
    expect(recordOf(pass, 5)).toEqual({ component: 'contracts', verdict: 'pass', at: 5, coverage: '98.71', failed: [] })
    expect(recordOf(fail, 6).failed).toEqual(['tests'])
    const history = withRecords({}, [recordOf(fail, 6)])
    expect(withRecords(history, [{ ...recordOf(fail, 9), verdict: 'pass', failed: [] }]).security?.at).toBe(9)
  })
})

describe('the instant check', () => {
  test('clean runs say nothing', () => {
    expect(lintContextOf('security', 'src/A.php', [' INFO No issues found.\n', '\n INFO No issues found.\n'])).toBeUndefined()
  })

  test("the launcher's own notes are no finding; its failure is one", () => {
    const first = ' INFO No issues found.\n\n· downloading Mago 1.61.0 (aarch64-unknown-linux-gnu)\n'
    expect(lintContextOf('security', 'src/A.php', [first, ' INFO No issues found.\n'])).toBeUndefined()
    expect(lintContextOf('security', 'src/A.php', ['\n✗ could not download https://github.com/x\n'])).toContain('✗ could not download')
  })

  test('findings reach the model, capped', () => {
    const out = lintContextOf('security', 'src/A.php', ['warning[no-isset]: Use of isset\n  ┌─ src/A.php:12:9'], 60)
    expect(out).toContain('Mago on security/src/A.php is not clean')
    expect(out).toContain('no-isset')
    const many = Array.from({ length: 80 }, (_, i) => `error: finding ${i}`).join('\n')
    expect(lintContextOf('security', 'src/A.php', [many], 60)).toContain('20 more line(s)')
  })
})

describe("academy's repositories", () => {
  const WITH_ACADEMY = new Set(['security', 'academy'])

  test('each is a place of its own, named by its path', () => {
    expect(placeOf('/work', '/work/academy/sandbox/src/Kernel.php', WITH_ACADEMY)).toEqual({ component: 'academy/sandbox', inner: 'src/Kernel.php' })
    expect(placeOf('/work', '/work/academy/labs/solutions/Lesson0101/A.php', WITH_ACADEMY)).toEqual({ component: LABS, inner: 'solutions/Lesson0101/A.php' })
    expect(placeOf('/work', '/work/academy/sandbox/vendor/x/B.php', WITH_ACADEMY)).toBeUndefined()
    expect(placeOf('/work', '/work/academy/README.md', WITH_ACADEMY)).toEqual({ component: 'academy', inner: 'README.md' })
    expect(placeOf('/work', '/work/security/sandbox/A.php', WITH_ACADEMY)).toEqual({ component: 'security', inner: 'sandbox/A.php' })
  })

  test("wfl dod takes them by their path; no other nested name", () => {
    expect(isDodName('academy/sandbox')).toBe(true)
    expect(isDodName('security')).toBe(true)
    expect(isDodName('auth/src')).toBe(false)
    expect(isDodName('academy/../auth')).toBe(false)
    expect(isDodName('academy/sandbox/src')).toBe(false)
    expect(isDodName('../etc')).toBe(false)
    expect(dodNameOfFolder('academy/sandbox/src')).toBe('academy/sandbox')
    expect(dodNameOfFolder('academy')).toBe('academy')
    expect(dodNameOfFolder('security/src')).toBe('security')
    expect(dodNameOfFolder('')).toBe('')
  })

  test("a sandbox run is the sandbox's own: an edit of the labs stays stale", () => {
    const [run] = runsOfOutput('═══ Definition of Done — academy/sandbox ═══\n→ 1/6 composer mago…\n✓ mago clean (zero diagnostics)\n✓ DoD PASS — academy/sandbox\n')
    expect([run?.component, run?.verdict]).toEqual(['academy/sandbox', 'pass'])
    const edited = withEdit(withEdit(EMPTY_EVIDENCE, 'academy/sandbox', 10), LABS, 11)
    expect(staleOf(withGreen(edited, 'academy/sandbox', 20))).toEqual([LABS])
  })

  test("wfl dod is not the gate of academy's root nor of its labs", () => {
    expect(notDodOf('academy')).toContain('wfl dod academy/sandbox')
    expect(notDodOf(LABS)).toContain(LABS_GATE)
    expect(notDodOf('academy/sandbox')).toBeUndefined()
    expect(notDodOf('security')).toBeUndefined()
  })

  test("the reminder names the labs' answer key for the labs, and wfl dod for the rest", () => {
    const both = stopReasonOf([LABS, 'security'])
    expect(both).toContain('academy/labs, security changed since their last green gate')
    expect(both).toContain('`bin/wfl dod <component>` (absolute path; or the mcp__waffle-cockpit__dod tool) for security')
    expect(both).toContain(`, and the labs' answer key (\`${LABS_GATE}\`) for academy/labs and report the verdict`)
    expect(stopReasonOf([LABS])).not.toContain('bin/wfl dod')
    expect(stopReasonOf(['security'])).not.toContain(LABS_GATE)
  })

  test("the labs' answer key: a clean OK passes, anything else fails, and no verdict at all records nothing", () => {
    expect(runsLabsGate('docker exec -w /waffle-commons/academy/labs waffle-dev composer verify 2>&1 | tail -4')).toBe(true)
    expect(runsLabsGate('docker exec -w /waffle-commons/academy/labs waffle-dev composer tests')).toBe(false)
    expect(runsLabsGate('docker exec -w /waffle-commons/academy/sandbox waffle-dev composer verify')).toBe(false)
    expect(labsRecordOf('\u001b[30;42mOK (54 tests, 122 assertions)\u001b[0m\n', false, 7)).toEqual({ component: LABS, verdict: 'pass', at: 7, coverage: '', failed: [] })
    expect(labsRecordOf('OK, but there were issues!\nTests: 54, Assertions: 122, Deprecations: 1.\n', false, 7)?.verdict).toBe('fail')
    expect(labsRecordOf('ERRORS!\nTests: 54, Assertions: 4, Errors: 50.\n', false, 7)?.failed).toEqual(['answer key'])
    expect(labsRecordOf('OK (54 tests, 122 assertions)\n', true, 7)?.verdict).toBe('fail')
    expect(labsRecordOf('error[parse-error]: Unexpected token\n', true, 7)?.verdict).toBe('fail')
    expect(labsRecordOf(' INFO No issues found.\n', false, 7)).toBeUndefined()
  })

  test('the instant check names the full run a nested repository takes', () => {
    const many = Array.from({ length: 80 }, (_, i) => `error: finding ${i}`).join('\n')
    expect(lintContextOf('academy/sandbox', 'src/A.php', [many], 60)).toContain('`docker exec -w /waffle-commons/academy/sandbox waffle-dev composer mago`')
    expect(lintContextOf('security', 'src/A.php', [many], 60)).toContain('`wfl mago security`')
  })
})

describe('local-only and backup', () => {
  test('the script output', () => {
    expect(localOf('local-only 91\nbackup-age-s 21600\n')).toEqual({ localOnly: 91, backupAgeS: 21600 })
    expect(localOf('local-only 0\nbackup-age-s none\n')).toEqual({ localOnly: 0, backupAgeS: null })
  })

  test('the segment: hidden when all is pushed, then dim, yellow, red with age', () => {
    const text = (n: number | null, age: number | null) =>
      localGroup(n, age, 24)
        .map(segment => segment.text)
        .join('')
    expect(text(0, 100)).toBe('')
    expect(text(91, null)).toBe('⇡91 · no backup')
    expect(text(91, 6 * 3600)).toBe('⇡91 · backup 6h00 ago')
    expect(localGroup(91, 30 * 3600, 24).at(-1)?.tone).toBe('yellow')
    expect(localGroup(91, 80 * 3600, 24).at(-1)?.tone).toBe('red')
  })
})
