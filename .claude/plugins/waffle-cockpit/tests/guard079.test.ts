import { describe, expect, test } from 'claude-code/testing'

import { agentAllowListOf, blindReadVerdictOf, confinedToolVerdictOf, spawnVerdictOf } from '../hooks/agents'
import { credentialAreaOf, grepToolVerdictOf, verdictOf } from '../hooks/guard'
import { inUmbrella, ROOT, SESSION } from './fixtures'

// Cockpit 0.7.9: the residuals of the combined fix-check of 2026-12-09 on 0.7.8 (S-AG-03, S-AG-05 and S-AG-09
// FAILS), and the PHPUnit options 0.7.8 skipped. Each case below is a command or a path the verifier showed
// 0.7.8 let through, or one of the same kind.

const R = '/r'
const HOME = '/h'
const RUN = `${R}/project_system/Audits/Beta8/release-audit`
const D = 'docker exec -w /waffle-commons/http waffle-dev'

const DIRS = new Set([HOME, `${HOME}/.config`, '/tmp', R, `${R}/http`, `${R}/bench/results`])
const ctx = {
  root: R,
  home: HOME,
  secretFiles: [`${R}/workspace/.env`, `${R}/skeleton/.env`],
  pathKindOf: (path: string) => (DIRS.has(path) ? ('dir' as const) : /\.(md|log|yml|json|csv)$/.test(path) ? ('file' as const) : undefined),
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
/** The guard context the hook gives a subagent of this type (`agentContextOf`). */
const as = (type: string) => ({
  allowList: agentAllowListOf(type),
  readScope: type === 'finding-verifier' ? (path: string) => blindReadVerdictOf(type, path, R) : undefined,
})

describe('the volume ignores letter case, and so does the guard (S-AG-05, S-AG-09)', () => {
  test('a secret, a store or a folder spelled in another case is the same file', () => {
    refused(
      [
        'cat workspace/.ENV',
        'cat WORKSPACE/.env',
        'head Workspace/.Env.Local',
        'cat ~/.AWS/credentials',
        'cat ~/.Config/gh/hosts.yml',
        'cat WORKSPACE/.e*',
        'cat /R/workspace/.ENV',
        `${D} cat /waffle-commons/WORKSPACE/.ENV`,
      ],
      'secret',
    )
    refused(['grep -r KEY WORKSPACE', 'rg -uu KEY Workspace'], 'secret')
  })

  test('the blind verifier never reads a run file through another case', () => {
    const verifier = as('finding-verifier')
    refused(
      [
        'cat PROJECT_SYSTEM/Audits/Beta8/release-audit/candidates/S-AG.md',
        'head project_system/Audits/Beta8/release-audit/CANDIDATES/S-AG.md',
        'cat project_system/Audits/Beta8/release-audit/ledger.JSON',
        'cat project_system/AUDITS/Beta8/release-audit/Verdicts/fix-S-AG-03.md',
        'rg -n x PROJECT_SYSTEM/Audits',
        'cat .SCRATCH/release-audit-0.1.0-beta8/issues/01.md',
        'docker exec -w /waffle-commons waffle-dev cat PROJECT_SYSTEM/Audits/Beta8/release-audit/candidates/S-AG.md',
      ],
      '',
      verifier,
    )
    expect(blindReadVerdictOf('finding-verifier', '/R/PROJECT_SYSTEM/Audits/Beta8/release-audit/ledger.json', R)).toContain('verifies blind')
    expect(blindReadVerdictOf('finding-verifier', `${R}/Project_System/audits/x/y/Candidates/a.md`, R)).toContain('verifies blind')
    expect(blindReadVerdictOf('finding-verifier', `${RUN}/evidence/http/SUMMARY.md`, R)).toBeUndefined()
  })
})

describe('the home folder\'s credential areas are read by nobody (S-AG-05)', () => {
  test('a store no list names, in any reader, glob, copy, redirection or mount', () => {
    refused(
      [
        'cat ~/.config/github-copilot/oauth.json',
        'jq . ~/.config/github-copilot/apps.json',
        'head ~/.config/github-copilot/hosts.json',
        'tail -n 5 ~/.config/github-copilot/oauth.json',
        "sed -n p ~/.config/github-copilot/oauth.json",
        'diff ~/.config/github-copilot/oauth.json /dev/null',
        'rg -a token ~/.config/github-copilot/oauth.json',
        'grep -a gho_ ~/.config/github-copilot/auth.db',
        'cat ~/.terraform.d/credentials.tfrc.json',
        'cat ~/.m2/settings.xml',
        'cat ~/.gradle/gradle.properties',
        'cat ~/.azure/msal_token_cache.json',
        'cat ~/.oci/config',
        'cat ~/.config/hub',
        'cat ~/.claude.json',
        'cat ~/.claude/settings.json',
        'cat ~/.claude/projects/-other-project/a.jsonl',
        'cat ~/.some-new-cli/token',
        'cat $HOME/.config/anything/x.yml',
        'cat ~/Library/Keychains/login.keychain-db',
        'cat ~/Library/Containers/com.x/Data/token',
        'cat ~/Library/Application\\ Support/Code/User/globalStorage/state.vscdb',
        'cat < ~/.config/github-copilot/oauth.json',
        'cp ~/.config/github-copilot/oauth.json /tmp/x',
        'cat ~/.c*/github-copilot/oauth.json',
        'cat ~/*/github-copilot/oauth.json',
        'cat ~/Library/*/x',
        'cat /*/.config/github-copilot/oauth.json',
        'cat /?/.CONFIG/github-copilot/oauth.json',
        'cat ~/**/oauth.json',
        'cat ~/[[:punct:]]config/github-copilot/oauth.json',
        // zsh's extended operators, once `setopt extendedglob` runs: `^x` is every name but x.
        'cat ~/^x/github-copilot/oauth.json',
        'setopt extendedglob; cat /^x/.config/github-copilot/oauth.json',
        'docker run --rm -v ~/.config:/c alpine true',
        'git diff --no-index ~/.config/github-copilot/oauth.json /dev/null',
        'cat /h/x/../.config/github-copilot/oauth.json',
      ],
      'secret',
    )
  })

  test('the public ssh files, the person\'s other folders and Claude\'s own folders stay readable', () => {
    allowed([
      'cat ~/.ssh/known_hosts',
      'cat ~/.ssh/id_ed25519.pub',
      'ls ~/.config',
      'ls -la ~',
      'find ~/.config -maxdepth 1 -name gh',
      'cat ~/Git/notes.md',
      'cat ~/soak-runs/stab01/samples.csv',
      'cat ~/.claude/projects/-r/memory/MEMORY.md',
      'cat ~/.claude/plans/plan.md',
      'cat ~/.claude/skills/x/SKILL.md',
      'cat ~/Library/Logs/x.log',
      'cat ~/Git/*/README.md',
      'cat /*/h/notes.md',
      // A pattern that parts from the home folder's path reaches no area: sed addresses, git revisions, backups.
      "sed -n '/^[A-Z]/p' http/src/A.php",
      "sed -n '/[[:alpha:]]/p' http/src/A.php",
      "sed -n '/[[:space:]]$/p' http/src/A.php",
      "sed -n '/^#/p' http/src/A.php",
      'git show HEAD~1:http/src/A.php',
      'cat /tmp/x~',
    ])
  })

  test('credentialAreaOf: the area, whatever the case; Claude\'s folders and the public ssh files outside it', () => {
    expect(credentialAreaOf('/h/.config/github-copilot/oauth.json', HOME, R)).toBe('/h/.config')
    expect(credentialAreaOf('/H/.CONFIG/x', HOME, R)).toBe('/h/.CONFIG')
    expect(credentialAreaOf('/h/.netrc', HOME, R)).toBe('/h/.netrc')
    expect(credentialAreaOf('/h/Library/Application Support/x/y', HOME, R)).toBe('/h/Library/Application Support')
    expect(credentialAreaOf('/h/.claude/projects/-r/memory/x.md', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/h/.claude/projects/-R/a.jsonl', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/h/.claude/projects', HOME, R)).toBe('/h/.claude')
    expect(credentialAreaOf('/h/.claude/.credentials.json', HOME, R)).toBe('/h/.claude')
    expect(credentialAreaOf('/h/.ssh/known_hosts', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/h/.ssh/id_rsa', HOME, R)).toBe('/h/.ssh')
    expect(credentialAreaOf('/h/Git/x', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/h', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/hx/.config/x', HOME, R)).toBeUndefined()
    expect(credentialAreaOf('/h/.config/x', undefined, R)).toBeUndefined()
  })
})

describe('sed writes through no spelling an allow rule reads as a read (S-AG-03)', () => {
  test('BSD -I, GNU long-option prefixes, and a delimiter inside a bracket expression', () => {
    refused([
      "sed -n -I '' 1p AGENTS.md",
      "sed -n -I '' 's/a/b/p' http/src/Kernel.php",
      "sed -nI '' p http/src/Kernel.php",
      'sed -n -I.bak p http/src/Kernel.php',
      "sed -n --i 's/a/b/' http/src/Kernel.php",
      "sed -n --in 's/a/b/' http/src/Kernel.php",
      "sed -n --e='w /tmp/x' 1p http/src/Kernel.php",
      "sed -n --ex 'w /tmp/x' http/src/Kernel.php",
      "sed -n --fi /tmp/script.sed http/src/Kernel.php",
      "sed -n 's/[/]/x/w /tmp/x' http/src/Kernel.php",
      "sed -n '/[/]/w /tmp/x' http/src/Kernel.php",
      "sed -n 's/[[:alpha:]/]/x/w /tmp/x' http/src/Kernel.php",
      "sed -n 'y/[/]/ab/' http/src/Kernel.php",
      `${D} sed -n --e='w /waffle-commons/AGENTS.md' 1p src/A.php`,
    ])
    refused(["sed -n -I '' 1p http/src/A.php", "sed -n 's/[/]/x/w /tmp/x' http/src/A.php"], '', as('owasp-finder'))
  })

  test('bracket expressions that hold no delimiter, and a delimiter of its own, stay reads', () => {
    allowed([
      "sed -n 's/[a-z]/x/p' http/src/A.php",
      "sed -n '/[[:alpha:]]/p' http/src/A.php",
      "sed -n 's/[]x]/y/p' http/src/A.php",
      "sed -n 's|[/]|x|p' http/src/A.php",
      "sed -n 's/[\\/]/x/p' http/src/A.php",
      "sed -n -E 's/(a|b)/c/p' http/src/A.php",
      "sed -n '1,40p' http/src/A.php",
    ])
  })
})

describe('PHPUnit takes only the options 12.5 names in full, read as it reads them', () => {
  test('an abbreviated or unknown option, a short cluster, a file read from outside the component, a list written elsewhere', () => {
    refused([
      `${D} vendor/bin/phpunit --log-j=/tmp/x.xml`,
      `${D} vendor/bin/phpunit --coverage-h /tmp/cov`,
      `${D} vendor/bin/phpunit --test-files-file=/tmp/list`,
      `${D} vendor/bin/phpunit --colors /tmp/x.php`,
      `${D} vendor/bin/phpunit --list-tests-xml=/tmp/tests.xml`,
      `${D} vendor/bin/phpunit --log-junit=/tmp/a=var/b`,
      `${D} vendor/bin/phpunit -hc /tmp/evil.xml`,
      `${D} vendor/bin/phpunit --use-baseline /tmp/baseline.xml`,
      `${D} vendor/bin/phpunit --coverage-filter /tmp`,
      `${D} vendor/bin/phpunit --`,
      `${D} composer tests -- --log-j=/tmp/x.xml`,
    ])
  })

  test('the options the gates and people use stay allowed', () => {
    allowed([
      `${D} vendor/bin/phpunit --colors=always --testdox`,
      `${D} vendor/bin/phpunit --filter Foo --stop-on-failure`,
      `${D} vendor/bin/phpunit --coverage-text`,
      `${D} vendor/bin/phpunit --coverage-text=var/coverage.txt`,
      `${D} vendor/bin/phpunit --no-coverage --display-all-issues`,
      `${D} vendor/bin/phpunit -c phpunit.xml.dist --testsuite unit`,
      `${D} vendor/bin/phpunit --configuration=phpunit.xml`,
      `${D} vendor/bin/phpunit -d memory_limit=1G tests/Unit/FooTest.php`,
      `${D} vendor/bin/phpunit --log-junit var/junit.xml --coverage-html var/coverage`,
      `${D} vendor/bin/phpunit --log-junit=var/a=b`,
      `${D} vendor/bin/phpunit --list-tests-xml var/tests.xml`,
      `${D} vendor/bin/phpunit --use-baseline tests/baseline.xml`,
      `${D} vendor/bin/phpunit -h`,
    ])
  })
})

describe('the soak analyst reads and runs its analysers, nothing else (S-AG-09)', () => {
  const analyst = as('soak-analyst')

  test('reading commands, the harness analysis of a run, the gateway analysers', () => {
    allowed(
      [
        'cat bench/results/soak-mem.csv',
        'rg -n x bench/results',
        'python3 bench/soak/soak.py analyze --run-dir ~/soak-runs/stab01-20261210',
        'python3 bench/soak/soak.py analyze --run-dir=project_system/Audits/Beta8/soak/stab01-x',
        'python3 contributions/ecoshield-gateway/bench/drift.py bench/results/soak-mem.csv',
        'python3 contributions/ecoshield-gateway/bench/scripts/perf-report.py contributions/ecoshield-gateway/bench/results',
        'python3 contributions/ecoshield-gateway/bench/report.py',
        'echo x > bench/results/drift.txt',
        'wfl xref Foo',
      ],
      analyst,
    )
  })

  test('everything else: the stack, signals, requests, inline code, other subcommands and folders', () => {
    refused(
      [
        'docker restart waffle-dev',
        'kill 1',
        'curl -X POST http://localhost:8080/x',
        "python3 -c 'print(1)'",
        'python3 -m http.server',
        'python3 bench/soak/soak.py run --run-dir ~/soak-runs/x',
        'python3 bench/soak/soak.py down --run-dir ~/soak-runs/x',
        'python3 bench/soak/soak.py analyze --run-dir /tmp/x',
        'python3 bench/soak/soak.py analyze --run-dir ~/soak-runs',
        'python3 bench/soak/soak.py analyze --run-dir ~/soak-runs/x --extra',
        'python3 bench/results/x.py',
        'python3 contributions/ecoshield-gateway/bench/drift.py a.csv b.csv',
        "awk '{print}' bench/results/soak-mem.csv",
        'wfl audit:status',
      ],
      'runs only commands that read',
      analyst,
    )
  })
})

describe('a confined agent calls only its tools, and spawns nothing (S-AG-09)', () => {
  const COCKPIT = ['mcp__waffle-cockpit__xref']

  test('confinedToolVerdictOf: reading tools, Write, Bash and the cockpit\'s reading tools; never an agent, a message, a schedule or the web', () => {
    for (const type of ['finding-verifier', 'owasp-finder', 'modernization-finder', 'audit-triager', 'soak-analyst', 'waffle:finding-verifier']) {
      for (const tool of ['Agent', 'SendMessage', 'Workflow', 'CronCreate', 'Monitor', 'WebFetch', 'WebSearch', 'mcp__redis__set', 'mcp__waffle-cockpit__dod']) {
        expect([type, tool, confinedToolVerdictOf(type, tool, COCKPIT) === undefined]).toEqual([type, tool, false])
      }
      for (const tool of ['Read', 'Bash', 'Write', 'ToolSearch', 'SubagentHandback', 'StructuredOutput', 'mcp__waffle-cockpit__xref']) {
        expect([type, tool, confinedToolVerdictOf(type, tool, COCKPIT)]).toEqual([type, tool, undefined])
      }
    }
    // Others keep their tools, and so does an agent whose type cannot be told: the engine's own forks
    // (memory, an artifact's comment, a Slack thread) are such agents, and answer with these tools.
    for (const type of ['general-purpose', 'coding-worker', 'chaos-runner', 'benchmark-runner', undefined]) {
      for (const tool of ['Agent', 'Edit', 'WebFetch', 'mcp__claude-artifacts__reply_comment']) {
        expect([type, tool, confinedToolVerdictOf(type, tool, COCKPIT)]).toEqual([type, tool, undefined])
      }
    }
    expect(confinedToolVerdictOf('finding-verifier', 'Agent', COCKPIT)).toContain('works with reading tools')
  })

  test('spawnVerdictOf: a confined agent spawns nothing; others, and one whose type cannot be told, do', () => {
    for (const type of ['finding-verifier', 'owasp-finder', 'modernization-finder', 'audit-triager', 'soak-analyst', 'waffle:finding-verifier']) {
      expect([type, spawnVerdictOf(type) === undefined]).toEqual([type, false])
    }
    for (const type of ['general-purpose', 'coding-worker', 'Explore', undefined]) expect(spawnVerdictOf(type)).toBeUndefined()
  })

  test('grepToolVerdictOf: the shell search\'s rules on the path the Grep tool walks', () => {
    const guard = { ...ctx, readScope: (path: string) => blindReadVerdictOf('finding-verifier', path, R) }
    expect(grepToolVerdictOf(`${R}/http/src`, 'dir', ctx, true)).toBeUndefined()
    expect(grepToolVerdictOf('/h/.config/github-copilot/oauth.json', 'file', ctx, true)).toContain('secret')
    expect(grepToolVerdictOf(`${R}/WORKSPACE/.ENV`, 'file', ctx, true)).toContain('secret')
    expect(grepToolVerdictOf('/tmp', 'dir', ctx, true)).toContain('outside the umbrella')
    expect(grepToolVerdictOf('/tmp/push.log', 'file', ctx, true)).toBeUndefined()
    expect(grepToolVerdictOf(`${R}/notes`, 'dir', { ...ctx, realPathOf: () => '/tmp' }, true)).toContain('outside the umbrella')
    expect(grepToolVerdictOf(`${RUN}/candidates`, 'dir', guard, true)).toContain('verifies blind')
    expect(grepToolVerdictOf(`${R}/PROJECT_SYSTEM/Audits/Beta8`, 'dir', guard, true)).toContain('never reads')
    expect(grepToolVerdictOf(R, 'dir', guard, true)).toBeUndefined()
    expect(grepToolVerdictOf(`${RUN}/candidates`, 'dir', ctx, true)).toBeUndefined()
  })
})

describe('through the hooks (0.7.9)', () => {
  const HOOK_RUN = `${ROOT}/project_system/Audits/Beta8/release-audit`
  const spawn = (subagentType: string, parentAgentId?: string) => ({
    tool_use_id: `t-${subagentType}`, prompt: 'the task', description: 'a task', subagentType, provider: { plugin: 'engine', tier: 'core' as const },
    parentModel: 'claude-opus-5-5', background: true, fork: false, ...(parentAgentId === undefined ? {} : { parentAgentId }),
  })
  const stat = (kind: 'file' | 'dir', realPath: string) => ({ value: { kind, size: 1, mtimeMs: 0, isLink: false, realPath } })
  const IDS: Readonly<Record<string, string>> = { 'finding-verifier': 'a-verifier', 'soak-analyst': 'a-analyst', 'general-purpose': 'a-helper' }

  test('a confined agent spawns no agent and calls no tool outside its own; others do', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: IDS[e.subagentType] ?? 'a-other' }))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    await $.agent.spawn(spawn('finding-verifier'))
    await $.agent.spawn(spawn('soak-analyst'))
    await $.agent.spawn(spawn('general-purpose'))

    expect((await $.agent.spawn(spawn('general-purpose', 'a-verifier'))).deny).toContain('works alone')
    expect((await $.agent.spawn(spawn('fork', 'a-analyst'))).deny).toContain('works alone')
    expect((await $.agent.spawn(spawn('Explore', 'a-helper'))).deny).toBeUndefined()
    expect((await $.agent.spawn(spawn('Explore', 'a-engine-fork'))).deny).toBeUndefined()

    const call = (input: object) => $.tool.call({ tool: 'WebFetch', url: 'https://example.com', prompt: 'x', ...input })
    expect((await call({ agentId: 'a-verifier' })).deny).toContain('works with reading tools')
    expect((await call({ agentId: 'a-analyst' })).deny).toContain('works with reading tools')
    expect((await call({ agentId: 'a-helper' })).deny).toBe('beneath')
    expect((await call({})).deny).toBe('beneath')
    expect((await $.tool.call({ tool: 'mcp__waffle-cockpit__xref', symbol: 'Foo', agentId: 'a-verifier' })).deny).toBeUndefined()
    // The engine's own fork answering an artifact's comment carries an id no list names: it keeps its tools.
    expect((await $.tool.call({ tool: 'mcp__claude-artifacts__reply_comment', slug: 's', text: 'x', agentId: 'a-engine-fork' })).deny).toBe('beneath')
  })

  test('Monitor runs a shell command: the Bash guard judges it, for the main loop and every agent', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)

    const monitor = (command: string) => $.tool.call({ tool: 'Monitor', command, description: 'watch', timeout_ms: 60_000 })
    expect((await monitor('cat workspace/.env')).deny).toContain('secret')
    expect((await monitor('git push origin 0.1.0-beta8')).deny).toContain('waffle-cockpit')
    expect((await monitor('tail -f bench/results/run.log')).deny).toBe('beneath')
  })

  test('the Read tool refuses a credential area and a case-varied secret; the Grep tool gets the search rules', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: IDS[e.subagentType] ?? 'a-other' }))
    on('fs.stat', ($, e) => stat(e.path.endsWith('.json') || e.path.endsWith('.md') || e.path.endsWith('.ENV') ? 'file' : 'dir', e.path))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    await $.agent.spawn(spawn('finding-verifier'))

    const read = (file_path: string) => $.tool.call({ tool: 'Read', file_path })
    expect((await read('/home/u/.config/github-copilot/oauth.json')).deny).toContain('credentials')
    expect((await read(`${ROOT}/workspace/.ENV`)).deny).toContain('holds secrets')
    expect((await read('/home/u/.claude/projects/-work/memory/MEMORY.md')).deny).toBe('beneath')
    expect((await read(`${ROOT}/http/src/A.php`)).deny).toBe('beneath')

    // This build's tool types name no Grep tool, which the hook matches by pattern: the input is built untyped.
    const grep = (path: string | undefined, agentId?: string) => {
      const input: unknown = { tool: 'Grep', pattern: 'x', ...(path === undefined ? {} : { path }), ...(agentId === undefined ? {} : { agentId }) }
      return $.tool.call(input as Parameters<typeof $.tool.call>[0])
    }
    expect((await grep('/home/u/.config')).deny).toContain('secret')
    expect((await grep('/tmp')).deny).toContain('outside the umbrella')
    expect((await grep(`${HOOK_RUN}/candidates`, 'a-verifier')).deny).toContain('verifies blind')
    expect((await grep(undefined, 'a-verifier')).deny).toBe('beneath')
    expect((await grep('http/src')).deny).toBe('beneath')
  })

  test('guard_probe answers for a credential area', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
    await $.session.start(SESSION)

    const probe = async (input: object) => JSON.parse(String((await $.tool.call({ tool: 'mcp__waffle-cockpit__guard_probe', ...input })).result)) as object
    expect(await probe({ path: '/home/u/.config/github-copilot/oauth.json' })).toMatchObject({ tool: 'Read', verdict: 'refused' })
    expect(await probe({ command: 'cat ~/.config/github-copilot/oauth.json' })).toMatchObject({ tool: 'Bash', verdict: 'refused' })
    expect(await probe({ command: "sed -n -I '' 1p http/src/A.php", agent: 'finding-verifier' })).toMatchObject({ verdict: 'refused' })
  })
})
