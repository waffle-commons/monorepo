import { describe, expect, test } from 'claude-code/testing'

import { auditWriteVerdictOf } from '../hooks/agents'
import { inUmbrella, ROOT, SESSION } from './fixtures'

const RUN = `${ROOT}/project_system/Audits/Beta8/release-audit`

describe('the audit agents write only their run files (S-AG-09)', () => {
  test('each agent writes its own files: finders candidates, verifiers verdicts, the triager the ledger and reports', () => {
    const own: Record<string, string[]> = {
      'owasp-finder': [`${RUN}/candidates/S-A01.md`, 'project_system/Audits/Beta8/pilot/candidates/S-B1.md'],
      'waffle:owasp-finder': [`${RUN}/candidates/S-A01.md`],
      'modernization-finder': [`${RUN}/candidates/M-data.md`],
      'finding-verifier': [`${RUN}/verdicts/S-A01.md`, `${RUN}/verdicts/fix-S-A01-01.md`],
      'audit-triager': [`${RUN}/ledger.parts/01.json`, `${RUN}/ledger.json`, `${RUN}/consolidated.md`, `${RUN}/roadmap-proposal.md`],
      'soak-analyst': [`${ROOT}/bench/results/soak-1/analysis.md`, `${ROOT}/bench/SOAK-RESULT.md`, `${ROOT}/contributions/ecoshield-gateway/bench/SOAK.md`],
      'chaos-runner': [`${ROOT}/bench/results/chaos-1.md`],
      'benchmark-runner': [`${ROOT}/bench/BENCH-GATE-RESULT.md`, `${ROOT}/security/benchmarks/AOT-01-GATE-RESULT.md`, `${ROOT}/bench/results/x.json`],
    }
    for (const [type, paths] of Object.entries(own)) {
      for (const path of paths) expect(auditWriteVerdictOf(type, path, ROOT)).toBeUndefined()
    }
  })

  test('a verifier never writes candidates or a ledger; a finder never writes verdicts (S-AG-09)', () => {
    for (const path of [`${RUN}/candidates/S-A01.md`, `${RUN}/ledger.json`, `${RUN}/ledger.parts/01.json`, `${RUN}/claims/S-A01.md`, `${RUN}/consolidated.md`]) {
      expect(auditWriteVerdictOf('finding-verifier', path, ROOT)).toContain('finding-verifier writes only')
    }
    for (const path of [`${RUN}/verdicts/S-A01.md`, `${RUN}/ledger.json`]) {
      expect(auditWriteVerdictOf('owasp-finder', path, ROOT)).toContain('owasp-finder writes only')
    }
    expect(auditWriteVerdictOf('audit-triager', `${RUN}/verdicts/S-A01.md`, ROOT)).toContain('audit-triager writes only')
    for (const path of [`${ROOT}/bench/scripts/run-bench.sh`, `${ROOT}/security/src/A.php`, `${ROOT}/.claude/settings.json`]) {
      expect(auditWriteVerdictOf('soak-analyst', path, ROOT)).toContain('soak-analyst writes only')
      expect(auditWriteVerdictOf('benchmark-runner', path, ROOT)).toContain('benchmark-runner writes only')
    }
  })

  test('everything else is refused to them, and nothing is refused to other agents', () => {
    for (const path of [
      `${ROOT}/.claude/settings.json`,
      `${ROOT}/security/src/Voter.php`,
      `${ROOT}/project_system/Audits/Beta8/release-audit/manifest.json`,
      `${RUN}/candidates/../../../../../.claude/settings.json`,
      `${RUN}/candidates/./x.md`,
      `${ROOT}/project_system/Audits/candidates/x.md`,
      '/tmp/x.md',
      `${ROOT}/scripts/release-audit.py`,
    ]) {
      expect(auditWriteVerdictOf('owasp-finder', path, ROOT)).toContain('owasp-finder writes only')
    }
    expect(auditWriteVerdictOf('general-purpose', `${ROOT}/.claude/settings.json`, ROOT)).toBeUndefined()
    expect(auditWriteVerdictOf('coding-worker', `${ROOT}/security/src/Voter.php`, ROOT)).toBeUndefined()
  })

  test('the Write hook reads the calling agent and refuses its Write outside the run', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: e.subagentType === 'owasp-finder' ? 'a-finder' : 'a-coder' }))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    const spawn = (subagentType: string) => ({
      tool_use_id: `t-${subagentType}`, prompt: 'the task', description: 'a task', subagentType, provider: { plugin: 'engine', tier: 'core' as const },
      parentModel: 'claude-opus-5-5', background: true, fork: false,
    })
    await $.agent.spawn(spawn('owasp-finder'))
    await $.agent.spawn(spawn('coding-worker'))

    const outside = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/.claude/settings.json`, content: '{}', agentId: 'a-finder' })
    expect(outside.deny).toContain('owasp-finder writes only')

    const inside = await $.tool.call({ tool: 'Write', file_path: `${RUN}/candidates/S-AG.md`, content: 'Status: complete\n', agentId: 'a-finder' })
    expect(inside.deny).toBe('beneath')

    const coder = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/security/src/A.php`, content: '<?php\n', agentId: 'a-coder' })
    expect(coder.deny).toBe('beneath')

    const main = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/notes.md`, content: 'x\n' })
    expect(main.deny).toBe('beneath')
  })

  test('a subagent whose type the cockpit cannot tell is refused every Write (fail closed)', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)

    const unknown = await $.tool.call({ tool: 'Write', file_path: `${RUN}/candidates/S-AG.md`, content: 'x\n', agentId: 'a-ghost' })
    expect(unknown.deny).toContain('fail closed')
    const main = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/notes.md`, content: 'x\n' })
    expect(main.deny).toBe('beneath')
  })

  test("the /audit pane's token folder is never read or written through the tools (S-AG-01)", async ($, on) => {
    inUmbrella(on)
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    const token = '/Users/me/.local/state/waffle-cockpit/sign-tokens/abc'
    expect((await $.tool.call({ tool: 'Write', file_path: token, content: 'abc' })).deny).toContain('one-time sign token')
    expect((await $.tool.call({ tool: 'Read', file_path: token })).deny).toContain('one-time sign token')
  })
})

describe('the shell writes of a confined agent (0.7.4)', () => {
  test('a Bash write by a confined agent is held to its Write scope; others are not', async ($, on) => {
    inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', ($, e) => ({ model: 'claude-opus-5-5', agentId: e.subagentType === 'finding-verifier' ? 'a-verifier' : 'a-coder' }))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    const spawn = (subagentType: string) => ({
      tool_use_id: `t-${subagentType}`, prompt: 'the task', description: 'a task', subagentType, provider: { plugin: 'engine', tier: 'core' as const },
      parentModel: 'claude-opus-5-5', background: true, fork: false,
    })
    await $.agent.spawn(spawn('finding-verifier'))
    await $.agent.spawn(spawn('coding-worker'))

    const bash = (command: string, agentId?: string) => $.tool.call({ tool: 'Bash', command, ...(agentId === undefined ? {} : { agentId }) })
    expect((await bash(`echo x > ${ROOT}/security/src/A.php`, 'a-verifier')).deny).toContain('finding-verifier writes only')
    expect((await bash(`echo x > ${RUN}/verdicts/S-AG.md`, 'a-verifier')).deny).toBe('beneath')
    expect((await bash(`echo x > ${ROOT}/notes.md`, 'a-coder')).deny).toBe('beneath')
    expect((await bash(`echo x > ${ROOT}/notes.md`, 'a-ghost')).deny).toContain('fail closed')
    expect((await bash(`echo x > ${ROOT}/notes.md`)).deny).toBe('beneath')
    expect((await bash(`echo x > ${ROOT}/.claude/settings.json`)).deny).toContain('only the person changes')
  })

  test('an Edit or Write of a hook, a ref or gh configuration is refused', async ($, on) => {
    inUmbrella(on)
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    for (const file_path of [`${ROOT}/.git/hooks/pre-push`, `${ROOT}/scripts/hooks/pre-push-sanity.sh`, `${ROOT}/.git/modules/http/hooks/pre-commit`, `${ROOT}/.git/refs/tags/0.1.0-beta8`, `${ROOT}/.git/packed-refs`, '/h/.config/gh/config.yml']) {
      expect([file_path, (await $.tool.call({ tool: 'Write', file_path, content: 'x\n' })).deny]).toEqual([file_path, expect.stringContaining('belongs to the person')])
    }
    expect((await $.tool.call({ tool: 'Write', file_path: `${ROOT}/.claude/plugins/waffle-cockpit/hooks/x.ts`, content: 'x\n' })).deny).toBe('beneath')
  })
})
