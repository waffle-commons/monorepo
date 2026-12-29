import { describe, expect, test } from 'claude-code/testing'

import { agentAllowListOf } from '../hooks/agents'
import { verdictOf } from '../hooks/guard'

// Cockpit 0.7.13: since 2026-12-28 every repository runs Mago and igor-php through `scripts/<tool>-pinned.sh`, which
// checks the program against a SHA-256 before running it. The guard reads such a launcher as the tool it runs: the
// audit's agents run the gate checks through it, a confined agent formats nothing with it, and it runs on no host.

const R = '/Users/hs/Git/waffle-commons'
const D = 'docker exec -w /waffle-commons/http waffle-dev'
const MAGO = 'bash scripts/mago-pinned.sh'
const SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  formatter: [`${MAGO} fmt`],
  linter: [`${MAGO} lint`],
  analyzer: [`${MAGO} analyze`],
  guard: [`${MAGO} guard`],
  igor: ['bash scripts/igor-pinned.sh .'],
  mago: ['@formatter', '@linter', '@analyzer', '@guard'],
}
const ctx = { root: R, home: '/Users/hs', secretFiles: [], composerScripts: (dir: string) => (dir === `${R}/http` ? SCRIPTS : undefined) }
const at = (line: string, extra: object = {}) => verdictOf(line, 0, false, true, '', { ...ctx, ...extra })
const allowed = (lines: string[], extra: object = {}) => {
  for (const line of lines) expect([line, at(line, extra)]).toEqual([line, undefined])
}
const refused = (lines: string[], phrase: string, extra: object = {}) => {
  for (const line of lines) {
    const verdict = at(line, extra)
    expect([line, verdict === undefined ? 'allowed' : verdict.includes(phrase) ? 'refused' : verdict]).toEqual([line, 'refused'])
  }
}
const VERIFIER = { allowList: agentAllowListOf('finding-verifier') }
const CONFINED = { writeScope: (path: string) => (path.startsWith(`${R}/bench/results/`) ? undefined : `confined: ${path}`) }

describe('a pinned launcher is read as the tool it runs', () => {
  test("the audit's agents run the gate checks through it, and nothing that rewrites the code", () => {
    allowed(
      [
        `${D} composer linter`,
        `${D} composer analyzer`,
        `${D} composer guard`,
        `${D} composer igor`,
        `${D} ${MAGO} lint src/A.php`,
        `${D} ${MAGO} analyze`,
        `${D} bash ./scripts/mago-pinned.sh guard`,
        `${D} bash /waffle-commons/http/scripts/mago-pinned.sh lint`,
        `${D} bash scripts/igor-pinned.sh .`,
      ],
      VERIFIER,
    )
    refused(
      [
        `${D} composer formatter`,
        `${D} composer mago`,
        `${D} ${MAGO}`,
        `${D} ${MAGO} fmt`,
        `${D} ${MAGO} lint --fix`,
        `${D} bash scripts/igor-pinned.sh /tmp`,
        `${D} bash scripts/other.sh lint`,
        // A script of that name elsewhere, and a shell option, which may run a file of its own first.
        `${D} bash /tmp/scripts/mago-pinned.sh lint`,
        `${D} bash mago-pinned.sh lint`,
        `${D} bash -i scripts/mago-pinned.sh lint`,
        `${D} bash --rcfile project_system/x.md -i scripts/mago-pinned.sh lint`,
        `${D} sh -c '${MAGO} lint'`,
      ],
      'runs only commands that read',
      VERIFIER,
    )
  })

  test('a confined agent formats and fixes nothing through it, however it is spelled', () => {
    refused(
      [
        `${D} ${MAGO} fmt`,
        `${D} ${MAGO} format src`,
        `${D} ${MAGO} lint --fix`,
        `${D} bash -x scripts/mago-pinned.sh fmt`,
        `${D} bash -eo pipefail ./scripts/mago-pinned.sh fmt`,
        `${D} bash -o pipefail -- scripts/mago-pinned.sh fmt`,
        `${D} sh scripts/mago-pinned.sh fmt`,
        `${D} scripts/mago-pinned.sh fmt`,
        `${D} env bash scripts/mago-pinned.sh fmt`,
        `${D} sh -c '${MAGO} fmt'`,
        `wfl run http ${MAGO} fmt`,
        `${D} composer formatter`,
      ],
      'a formatter',
      CONFINED,
    )
    allowed([`${D} ${MAGO} lint`, `${D} ${MAGO} fmt --check`, `${D} composer linter`, `${D} bash scripts/igor-pinned.sh .`], CONFINED)
  })

  test('it runs on no host, as the tool does not', () => {
    refused(
      [
        `bash ${R}/http/scripts/mago-pinned.sh lint`,
        `${R}/http/scripts/mago-pinned.sh lint`,
        'bash scripts/igor-pinned.sh .',
        `env X=1 bash -e ${R}/http/scripts/mago-pinned.sh fmt`,
      ],
      'would run on the host',
    )
    allowed([
      `${D} ${MAGO} fmt`,
      `${D} composer mago`,
      `wfl run http ${MAGO} lint`,
      // Reading, checking the syntax of, comparing and committing the script run nothing of it.
      `cat ${R}/http/scripts/mago-pinned.sh`,
      `bash -n ${R}/http/scripts/mago-pinned.sh`,
      `diff ${R}/http/scripts/mago-pinned.sh ${R}/utils/scripts/mago-pinned.sh`,
      `git -C ${R}/http add scripts/mago-pinned.sh`,
    ])
  })
})
