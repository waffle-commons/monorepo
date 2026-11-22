import { describe, expect, test } from 'claude-code/testing'

import { auditWriteVerdictOf } from '../hooks/agents'
import { inUmbrella, ROOT, SESSION } from './fixtures'

const RUN = `${ROOT}/project_system/Audits/Beta8/release-audit`

describe('the audit agents write only their run files (S-AG-09)', () => {
  test('candidates, verdicts, ledger parts, claims and the run reports pass', () => {
    for (const type of ['owasp-finder', 'finding-verifier', 'modernization-finder', 'audit-triager', 'waffle:owasp-finder']) {
      for (const path of [
        `${RUN}/candidates/S-A01.md`,
        `${RUN}/verdicts/S-A01.md`,
        `${RUN}/verdicts/fix-S-A01-01.md`,
        `${RUN}/ledger.parts/01.json`,
        `${RUN}/claims/S-A01.md`,
        `${RUN}/ledger.json`,
        `${RUN}/consolidated.md`,
        `${RUN}/roadmap-proposal.md`,
        'project_system/Audits/Beta8/pilot/candidates/S-B1.md',
      ]) {
        expect(auditWriteVerdictOf(type, path, ROOT)).toBeUndefined()
      }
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
      expect(auditWriteVerdictOf('owasp-finder', path, ROOT)).toContain("writes only its run's files")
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
    expect(outside.deny).toContain("owasp-finder writes only its run's files")

    const inside = await $.tool.call({ tool: 'Write', file_path: `${RUN}/candidates/S-AG.md`, content: 'Status: complete\n', agentId: 'a-finder' })
    expect(inside.deny).toBe('beneath')

    const coder = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/security/src/A.php`, content: '<?php\n', agentId: 'a-coder' })
    expect(coder.deny).toBe('beneath')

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
