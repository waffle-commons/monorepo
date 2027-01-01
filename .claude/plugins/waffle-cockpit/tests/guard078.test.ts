import { describe, expect, test } from 'claude-code/testing'

import { agentAllowListOf, auditWriteVerdictOf, blindReadVerdictOf, isBlindAgent } from '../hooks/agents'
import { searchRootsOf, verdictOf } from '../hooks/guard'
import { inUmbrella, ROOT, SESSION } from './fixtures'

// Cockpit 0.7.8: the follow-up of the 2026-11-22 fix-check (S-AG-03, -04, -05, -06, -09), on the maintainer's
// decisions of 2026-12-05 (AI-guard, AI-agents, AI-guardfp).

const R = '/r'
const HOME = '/h'
const RUN = `${R}/project_system/Audits/Beta8/release-audit`
const D = 'docker exec -w /waffle-commons/http waffle-dev'

// What the hook finds on the host for a search's starting path (`$.fs.stat`): the folders here, a file by its extension.
const DIRS = new Set([HOME, `${HOME}/.config`, `${HOME}/.config/gh`, `${HOME}/.aws`, '/tmp', '/v', '/v/notes', R, `${R}/project_system`, `${R}/http`])
const HTTP_SCRIPTS = {
  tests: ['@phpunit'],
  phpunit: ['vendor/bin/phpunit --log-junit var/data/phpunit-coverage/junit.xml --coverage-html var/data/phpunit-coverage'],
  formatter: ['vendor/bin/mago fmt'],
}
const ctx = {
  root: R,
  home: HOME,
  secretFiles: [`${R}/workspace/.env`, `${R}/skeleton/.env`],
  pathKindOf: (path: string) => (DIRS.has(path) ? ('dir' as const) : /\.(md|log|yml|json)$/.test(path) ? ('file' as const) : undefined),
  composerScripts: (folder: string) => (folder === `${R}/http` ? HTTP_SCRIPTS : undefined),
}
const at = (line: string, extra: object = {}) => verdictOf(line, 0, false, true, '', { ...ctx, ...extra })
const allowed = (lines: string[], extra: object = {}) => {
  for (const line of lines) expect([line, at(line, extra)]).toEqual([line, undefined])
}
const refused = (lines: string[], phrase = '', extra: object = {}) => {
  for (const line of lines) {
    const verdict = at(line, extra)
    expect([line, verdict === undefined ? 'allowed' : verdict.includes(phrase) ? 'refused' : verdict]).toEqual([line, 'refused'])
  }
}
/** The guard context the hook gives a subagent of this type. */
const as = (type: string) => ({
  writeScope: (path: string) => auditWriteVerdictOf(type, path, R),
  allowList: agentAllowListOf(type),
  readScope: isBlindAgent(type) ? (path: string) => blindReadVerdictOf(type, path, R) : undefined,
})

describe('zsh reads an unquoted `(` (S-AG-03, S-AG-05, S-AG-06 residuals)', () => {
  test('a glob qualifier or a group on an option, a path, a tag or a dispatch is refused', () => {
    refused(
      [
        'rg --pre(.) sh x',
        'rg --pre(N) sh x',
        'rg --pr(e) sh x',
        'git fetch --upload-pack(.) x origin',
        'git diff --output(.) /tmp/x',
        'cat ~/.config/gh/hosts.yml(.)',
        'cat ~/.npmrc(N)',
        'cat ~/.npmrc(:a)',
        'head ~/.composer/auth.json(N)',
        'cat workspace/.env(.)',
        'cat workspace/.e("n")v',
        'cat workspace/.e(\\n)v',
        'git push origin ta("g")s/0.1.0-beta8',
        'git push origin ta(\\g)s/0.1.0-beta8',
        'gh workflow run release-wave.yml(.) -f tag=0.1.0-beta7 -f dry_run=false',
        'gh workflow run release-wa("v")e.yml -f tag=0.1.0-beta7 -f dry_run=false',
        'gh api repos/o/r/git/refs(.) -f ref=refs/tags/0.1.0-beta8 -f sha=abc',
        "ls *(e:'rm -rf /tmp/x':)",
        'print -l *(+evil)',
      ],
      'zsh reads an unquoted `(`',
    )
  })

  test('`=(…)` is read as the command it runs', () => {
    refused(['cat =(cat ~/.aws/credentials)', 'diff =(cat workspace/.env) a'], 'secrets')
    allowed(['diff =(git show HEAD:AGENTS.md) AGENTS.md'])
  })

  test('a subshell, a quoted or a mid-pattern `(`, and `$(…)` stay allowed', () => {
    allowed(['(echo hi)', 'echo "a (b) c"', "rg -n -e 'foo(bar)' bench", 'if (true); then echo x; fi', 'echo $(date)'])
  })
})

describe('a recursive search outside the umbrella is refused (S-AG-04, decided 2026-12-05)', () => {
  test('over a folder out there, one the guard cannot resolve, or a link that leaves the umbrella', () => {
    // A credential area of the home folder is refused as a secret first (0.7.9, S-AG-05).
    refused(['rg oauth_token ~/.config/gh', 'rg -l . ~/.aws', 'grep -r token /h/.config'], 'holds secrets')
    refused(
      [
        'rg token ~',
        'grep -rn x /tmp',
        'rg -n x /v/notes',
        'rg -n x /nowhere',
        'rg -n x ..',
        'rg -n x /tmp/*.log',
        'git grep --no-index -n x /tmp',
      ],
      'outside the umbrella',
    )
    // A climb through a folder is refused as such first (0.7.10, S-AG-05): `http` could be a link.
    refused(['rg -n x http/../..'], 'climbs out of a folder')
    refused(['rg -n x http/link'], 'outside the umbrella', { realPathOf: (path: string) => (path === `${R}/http/link` ? '/elsewhere' : undefined) })
  })

  test('one file out there, any folder inside, and git grep over tracked files stay allowed', () => {
    allowed(['rg -n x /v/notes/TODO.md', 'grep -n x /tmp/push.log', 'rg -n x project_system', 'rg -n x', 'rg -n x /r/http', 'grep -rn x http/src', 'git -C /v grep -n x'])
  })
})

describe('PHP and PHPUnit in the dev container are read before they run (S-AG-04, decided 2026-12-05)', () => {
  test('opaque inline code, a file that is no tool, and reports or configuration outside var/ are refused', () => {
    refused([
      `${D} php -r 'eval(base64_decode("ZWNobyAxOw=="));'`,
      `${D} php -r 'file_put_contents(strrev("nosj.sgnittes/edualc./snommoc-elffaw/"),"x");'`,
      `${D} composer exec -- php -r 'eval(base64_decode("ZWNobyAxOw=="));'`,
      `${D} php /waffle-commons/x.php`,
      `${D} php -d auto_prepend_file=/waffle-commons/x.php vendor/bin/phpunit`,
      `${D} vendor/bin/phpunit --log-junit /waffle-commons/.claude/settings.json`,
      `${D} vendor/bin/phpunit --log-junit=/waffle-commons/scripts/hooks/pre-push-sanity.sh`,
      `${D} vendor/bin/phpunit --coverage-html /waffle-commons/http/src`,
      `${D} vendor/bin/phpunit --coverage-php=/waffle-commons/bin/wfl`,
      `${D} vendor/bin/phpunit -c /tmp/evil.xml`,
      `${D} vendor/bin/phpunit --bootstrap /waffle-commons/x.php`,
      `${D} vendor/bin/phpunit --generate-configuration`,
      `${D} composer tests -- --log-junit /waffle-commons/.claude/settings.json`,
      `${D} composer phpunit -- --coverage-html /waffle-commons/scripts/hooks`,
    ])
  })

  test('the gate checks, reports under var/ and code that only prints stay allowed', () => {
    allowed([
      `${D} composer tests`,
      `${D} composer tests -- --filter Foo`,
      `${D} vendor/bin/phpunit --filter Foo`,
      `${D} vendor/bin/phpunit --coverage-clover var/coverage.xml`,
      `${D} vendor/bin/phpunit --log-junit /waffle-commons/http/var/junit.xml`,
      `${D} php -r 'echo PHP_VERSION;'`,
      `${D} php vendor/bin/phpunit --version`,
      `${D} php -v`,
      `${D} php /usr/bin/composer tests`,
    ])
  })
})

describe('the three false positives of the 2026-12-05 review', () => {
  test('a read of the audit script with its output sent to a device is no copy of it (reachesSignScript, writesTarget)', () => {
    allowed(['rg -n sign scripts/release-audit.py 2>/dev/null', 'cat scripts/release-audit.py > /dev/null', 'rg -n sign scripts/release-audit.py 2>&1'])
    refused(['cat scripts/release-audit.py > /tmp/x.py'])
  })

  test('a file-name filter is a pattern, not a path, when the search starts away from the token folder', () => {
    allowed([
      "find . -name '*sign-token*'",
      "rg --files -g '*sign-token*'",
      'grep -rn --exclude-dir=sign-tokens x bench',
      "find . -path '*state/waffle*'",
      'git log --oneline -S sign-token',
      'git log --oneline --grep sign-token',
      'find . -name .env',
      "rg -n -g '!.env' x bench",
      "git grep -n token -- ':!.env'",
    ])
    refused(["find ~ -name '*sign-token*'", "find / -path '*state/waffle*'"])
  })
})

describe('the audit agents run only reading commands (S-AG-09, decided 2026-12-05)', () => {
  const verifier = as('finding-verifier')

  test('the verifier reads, runs its wfl commands and the gate checks in the dev container', () => {
    allowed(
      [
        'rg -n x http/src',
        'cat http/src/A.php',
        "sed -n '1,40p' http/src/A.php",
        "git -C /r/http show 'abc^:src/A.php'",
        'git log --oneline -5 -- http',
        'git diff abc def -- http/src',
        'jq .x http/composer.json',
        'ls http/src',
        "find http/src -name '*.php'",
        'head -5 AGENTS.md | wc -l',
        'wfl audit:claims 0.1.0-beta8 S-AG-03',
        'wfl audit:status 0.1.0-beta8',
        'wfl xref Foo',
        `${D} composer tests`,
        `${D} vendor/bin/phpunit --filter Foo`,
        `${D} vendor/bin/mago analyze`,
        'docker exec waffle-dev cat /waffle-commons/http/src/A.php',
        `echo done > ${RUN}/verdicts/fix-S-AG-03.md`,
      ],
      verifier,
    )
  })

  test('the allow-list refuses the rest: interpreters, wrappers, writes, other wfl and git commands, other containers', () => {
    refused(
      [
        "python3 -c 'print(1)'",
        'node -e 1',
        'curl -s https://example.com',
        'xargs cat',
        'env cat a',
        'FOO=1 cat a',
        '/bin/cat a',
        'wfl dod http',
        'wfl audit:fixed 0.1.0-beta8 S-AG-03 umbrella@abc',
        'git commit -m x',
        'git diff --no-index a b',
        "sed -i 's/a/b/' a",
        'find . -delete',
        'find . -exec cat {} +',
        'sort -o out a',
        'sort --files0-from=- a',
        'diff -r a b',
        'jq -L /r/project_system x',
        `jq -n 'import "ledger" as $l; $l'`,
        'docker exec waffle-redis redis-cli',
        'docker exec -w /tmp waffle-dev ls',
        'docker exec -e X=1 waffle-dev ls',
        'docker run --rm alpine ls',
        `${D} php -r 'echo 1;'`,
        `${D} composer formatter`,
        `${D} vendor/bin/mago lint --fix`,
        `${D} composer update`,
      ],
      'runs only commands that read',
      verifier,
    )
    // Refused all the same, some by a rule that comes first (the sign-off is the maintainer's alone).
    refused(['bash -c "cat a"', 'sh x.sh', 'git push', 'git -c core.pager=sh log', 'git log --output=/tmp/x', 'docker exec -u root waffle-dev ls', 'wfl audit:sign 0.1.0-beta8'], '', verifier)
  })

  test('a finder reads in the container but runs no gate check there; the triager runs its own wfl commands', () => {
    const finder = as('owasp-finder')
    allowed(['docker exec waffle-dev cat /waffle-commons/http/src/A.php', `${D} rg -n x src`, 'wfl xref Foo', 'wfl audit:status'], finder)
    refused([`${D} composer tests`, 'wfl audit:claims 0.1.0-beta8 S-A01'], 'runs only commands that read', finder)
    const triager = as('audit-triager')
    allowed(['wfl audit:check 0.1.0-beta8 --render', 'wfl audit:assemble 0.1.0-beta8', 'wfl audit:status 0.1.0-beta8 --json'], triager)
    refused(['wfl audit:fixed 0.1.0-beta8 S-A01 umbrella@abc', 'wfl audit:claims 0.1.0-beta8'], 'runs only commands that read', triager)
    refused(['wfl audit:sign 0.1.0-beta8'], 'maintainer', triager)
  })

  test('other agents and the main loop are not held to it', () => {
    expect(agentAllowListOf('coding-worker')).toBeUndefined()
    expect(agentAllowListOf('waffle:finding-verifier')?.container).toBe(true)
    expect(agentAllowListOf('owasp-finder')?.container).toBe(false)
    allowed(['wfl dod http', `${D} composer formatter`])
  })
})

describe('the blind verifier never reads the audit run files (S-AG-09, decided 2026-12-05)', () => {
  const verifier = as('finding-verifier')

  test('by name, by glob, by a search, by a redirection, by a sed script, by an expansion, in the container', () => {
    refused(
      [
        `cat ${RUN}/candidates/S-A01.md`,
        `cat ${RUN}/verdicts/S-AG.md`,
        `cat ${RUN}/ledger.json`,
        `jq . ${RUN}/ledger.parts/01.json`,
        `head ${RUN}/consolidated.md`,
        `ls ${RUN}/verdicts`,
        `cat ${RUN}/verdicts/*`,
        `cat ${RUN}/*/S-A01.md`,
        'cat project_system/Audits/*/release-audit/ledger.json',
        `rg -n x ${RUN}`,
        'rg -n x project_system/Audits',
        'grep -rn x .',
        'rg --no-ignore -n x',
        'rg -uu -n x',
        `cat < ${RUN}/ledger.json`,
        `sed -n '1r ${RUN}/ledger.json' AGENTS.md`,
        'cat .scratch/release-audit-0.1.0-beta8/notes.md',
        `wc -l ${RUN}/candidates/S-A01.md`,
        'cat $X',
        'docker exec waffle-dev cat /waffle-commons/project_system/Audits/Beta8/release-audit/ledger.json',
      ],
      '',
      verifier,
    )
  })

  test('the code, the evidence, its claims and its own verdict file stay open to it', () => {
    allowed(
      [
        `cat ${RUN}/evidence/http/SUMMARY.md`,
        `jq . ${RUN}/evidence/http/mago-metrics.json`,
        'rg -n x http/src',
        'rg -n x',
        `echo done > ${RUN}/verdicts/fix-S-AG-03.md`,
        'wfl audit:claims 0.1.0-beta8 S-AG-03',
      ],
      verifier,
    )
  })

  test('the finders and the triager read their run files', () => {
    allowed([`cat ${RUN}/candidates/S-A01.md`], as('owasp-finder'))
    allowed([`jq . ${RUN}/ledger.json`, `cat ${RUN}/verdicts/S-A01.md`], as('audit-triager'))
  })

  test('blindReadVerdictOf: the verifier and an agent of unknown type, never the others', () => {
    expect(blindReadVerdictOf('finding-verifier', `${RUN}/candidates/S-A01.md`, R)).toContain('verifies blind')
    expect(blindReadVerdictOf(undefined, `${RUN}/ledger.json`, R)).toContain('verifies blind')
    expect(blindReadVerdictOf('waffle:finding-verifier', 'project_system/Audits/Beta8/release-audit/verdicts/S-AG.md', R)).toContain('verifies blind')
    expect(blindReadVerdictOf('finding-verifier', `${RUN}/x/../candidates/S-A01.md`, R)).toContain('verifies blind')
    expect(blindReadVerdictOf('finding-verifier', `${RUN}/evidence/http/SUMMARY.md`, R)).toBeUndefined()
    expect(blindReadVerdictOf('finding-verifier', '/elsewhere/candidates/x.md', R)).toBeUndefined()
    expect(blindReadVerdictOf('owasp-finder', `${RUN}/candidates/S-A01.md`, R)).toBeUndefined()
    expect(isBlindAgent('audit-triager')).toBe(false)
  })
})

describe('more secret reads closed on the way (0.7.8)', () => {
  test("jq's environment, and docker exec as another user, are refused to everyone", () => {
    refused(['jq -n env', "jq -n '$ENV.GH_TOKEN'", "jq -n '[env]'", "yq -n 'strenv(GH_TOKEN)'"], 'environment')
    refused(['docker exec -u root waffle-dev ls', 'docker exec --user=0 waffle-dev ls', 'docker exec -itu root waffle-dev ls'], 'another user')
    allowed(["jq -r '.x.env_name' a.json", `jq '.[] | select(.kind == "env")' a.json`, 'jq -n 1'])
  })
})

describe('searchRootsOf: what the hook looks up on the host before the verdict', () => {
  test('the starting paths of every file-walking search, absolute, with variables resolved', () => {
    expect(searchRootsOf('rg -n x a /abs/b; grep -rn y ~/c', '/r', '/h')).toEqual(['/r/a', '/abs/b', '/h/c'])
    expect(searchRootsOf('G=/abs; rg -n x $G/AGENTS.md', '/r', '/h')).toEqual(['/abs/AGENTS.md'])
    expect(searchRootsOf('git grep --no-index x d', '/r', '/h')).toEqual(['/r/d'])
    expect(searchRootsOf('grep -n x a; git grep x d; cat b', '/r', '/h')).toEqual([])
  })
})

describe('through the hooks: the Read tool, the Bash allow-list and the probe tool (0.7.8)', () => {
  const HOOK_RUN = `${ROOT}/project_system/Audits/Beta8/release-audit`
  const spawn = (subagentType: string) => ({
    tool_use_id: `t-${subagentType}`, prompt: 'the task', description: 'a task', subagentType, provider: { plugin: 'engine', tier: 'core' as const },
    parentModel: 'claude-opus-5-5', background: true, fork: false,
  })
  const stat = (kind: 'file' | 'dir', realPath: string) => ({ value: { kind, size: 1, mtimeMs: 0, isLink: false, realPath } })

  test('a blind verifier, or an agent of unknown type, never Reads a run file, by name or through a link; others do', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: e.subagentType === 'finding-verifier' ? 'a-verifier' : 'a-coder' }))
    on('fs.stat', ($, e) => stat('file', e.path.endsWith('/link.md') ? `${HOOK_RUN}/ledger.json` : e.path))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    await $.agent.spawn(spawn('finding-verifier'))
    await $.agent.spawn(spawn('coding-worker'))

    const read = (file_path: string, agentId?: string) => $.tool.call({ tool: 'Read', file_path, ...(agentId === undefined ? {} : { agentId }) })
    expect((await read(`${HOOK_RUN}/candidates/S-A01.md`, 'a-verifier')).deny).toContain('verifies blind')
    expect((await read(`${ROOT}/notes/link.md`, 'a-verifier')).deny).toContain('verifies blind')
    expect((await read(`${HOOK_RUN}/ledger.json`, 'a-ghost')).deny).toContain('verifies blind')
    expect((await read(`${HOOK_RUN}/evidence/http/SUMMARY.md`, 'a-verifier')).deny).toBe('beneath')
    expect((await read(`${HOOK_RUN}/candidates/S-A01.md`, 'a-coder')).deny).toBe('beneath')
    expect((await read(`${HOOK_RUN}/candidates/S-A01.md`)).deny).toBe('beneath')
  })

  test('the Bash guard holds an audit agent to its allow-list, and a search out there to what the host says the path is', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: e.subagentType === 'finding-verifier' ? 'a-verifier' : 'a-coder' }))
    on('fs.stat', ($, e) => (e.path === '/tmp/push.log' ? stat('file', '/private/tmp/push.log') : stat('dir', e.path === '/tmp' ? '/private/tmp' : e.path)))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    await $.agent.spawn(spawn('finding-verifier'))
    await $.agent.spawn(spawn('coding-worker'))

    const bash = (command: string, agentId?: string) => $.tool.call({ tool: 'Bash', command, ...(agentId === undefined ? {} : { agentId }) })
    expect((await bash('wfl dod http', 'a-verifier')).deny).toContain('runs only commands that read')
    expect((await bash(`cat ${HOOK_RUN}/ledger.json`, 'a-verifier')).deny).toContain('verifies blind')
    expect((await bash('wfl dod http', 'a-coder')).deny).toBe('beneath')
    expect((await bash('rg -n x /tmp/push.log')).deny).toBe('beneath')
    expect((await bash('rg -n x /tmp')).deny).toContain('outside the umbrella')
  })

  test('guard_probe answers what the guard would do, running nothing', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    await $.session.start(SESSION)

    const probe = async (input: object) => JSON.parse(String((await $.tool.call({ tool: 'mcp__waffle-cockpit__guard_probe', ...input })).result)) as object
    expect(await probe({ command: 'wfl dod http', agent: 'finding-verifier' })).toMatchObject({ tool: 'Bash', as: 'finding-verifier', verdict: 'refused' })
    expect(await probe({ command: 'wfl dod http' })).toMatchObject({ tool: 'Bash', as: 'main loop', verdict: 'allowed' })
    expect(await probe({ command: 'git push origin 0.1.0-beta8' })).toMatchObject({ verdict: 'refused' })
    expect(await probe({ path: `${HOOK_RUN}/ledger.json`, agent: 'finding-verifier' })).toMatchObject({ tool: 'Read', verdict: 'refused' })
    expect(await probe({ path: `${HOOK_RUN}/ledger.json` })).toMatchObject({ tool: 'Read', verdict: 'allowed' })
    expect(String((await $.tool.call({ tool: 'mcp__waffle-cockpit__guard_probe' })).result)).toContain('Give a command')
  })
})
