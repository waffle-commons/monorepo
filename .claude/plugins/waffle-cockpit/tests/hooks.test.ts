import { describe, expect, test } from 'claude-code/testing'

import { commandOf, inUmbrella, PANE, ROOT, SESSION, textOf, until } from './fixtures'

const DOD_PASS = '═══ Definition of Done — security ═══\n→ 1/5 composer mago…\n✓ mago clean (zero diagnostics)\n→ 3/5 line coverage (≥ 95%)…\n✓ coverage 97.4% (≥ 95%)\n✓ DoD PASS — security\n'
const SANDBOX_PASS = '═══ Definition of Done — academy/sandbox ═══\n→ 1/6 composer mago…\n✓ mago clean (zero diagnostics)\n→ 3/6 line coverage (≥ 95%)…\n✓ coverage 100.00% (≥ 95%)\n✓ DoD PASS — academy/sandbox\n'

describe('Edit and Write checks', () => {
  test('an Edit that adds mixed to umbrella PHP is refused before it runs', async ($, on) => {
    inUmbrella(on)
    let isReached = false
    on('tool.call', () => {
      isReached = true
      return { result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }
    })
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/A.php`, old_string: 'int $x', new_string: 'mixed $x' })

    expect(isReached).toBe(false)
    expect(ran.deny).toContain('`mixed` is forbidden')
  })

  test('a Write that adds a token is refused, anywhere', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const token = `ghp_${'x9Y8'.repeat(9)}`
    const ran = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/docs/notes.md`, content: `token=${token}\n` })

    expect(ran.deny).toContain('a GitHub token')
  })

  test('Read of a secret file is refused', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'Read', file_path: `${ROOT}/workspace/.env` })

    expect(ran.deny).toContain('holds secrets')
  })

  test('an edit of component PHP gets Mago findings as context, and nothing when clean', async ($, on) => {
    const world = inUmbrella(on, { mago: 'warning[no-isset]: Use of isset\n' })
    on('agent.list', () => ({ value: [] }))
    on('tool.call', () => ({ result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }))
    await $.session.start(SESSION)
    await $.command.run(commandOf('cockpit'))

    const ran = await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/A.php`, old_string: 'a', new_string: 'b' })

    expect((ran.context ?? []).join('\n')).toContain('Mago on security/src/A.php is not clean')
    expect(world.runs).toContainEqual(['docker', 'exec', '-w', '/waffle-commons/security', 'waffle-dev', 'bash', 'scripts/mago-pinned.sh', 'analyze', 'src/A.php'])
  })

  test('the instant check waits until the container sees the whole file', async ($, on) => {
    const world = inUmbrella(on, { mago: 'warning[no-isset]: Use of isset\n', sizes: ['3\n', '3\n'] })
    on('agent.list', () => ({ value: [] }))
    on('tool.call', () => ({ result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }))
    await $.session.start(SESSION)
    await $.command.run(commandOf('cockpit'))

    const call = $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/A.php`, old_string: 'a', new_string: 'b' })
    await world.clock.advance(500)
    const ran = await call

    expect((ran.context ?? []).join('\n')).toContain('Mago on security/src/A.php is not clean')
    expect(world.runs.filter(argv => argv.includes('stat'))).toHaveLength(3)
  })

  test('a file the container never catches up with is not checked', async ($, on) => {
    const world = inUmbrella(on, { mago: 'warning[no-isset]: Use of isset\n', sizes: Array.from({ length: 15 }, () => '3\n') })
    on('agent.list', () => ({ value: [] }))
    on('tool.call', () => ({ result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }))
    await $.session.start(SESSION)
    await $.command.run(commandOf('cockpit'))

    const call = $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/A.php`, old_string: 'a', new_string: 'b' })
    await world.clock.advance(3_000)
    const ran = await call

    expect((ran.context ?? []).join('\n')).not.toContain('Mago on')
    expect(world.runs.some(argv => argv.includes('scripts/mago-pinned.sh'))).toBe(false)
  })
})

describe('done means evidence', () => {
  test('a stop after a component edit is held once, and lets go after a green dod', async ($, on) => {
    const world = inUmbrella(on)
    on('agent.list', () => ({ value: [] }))
    on('classic.Stop', () => ({}))
    on('tool.call', ($, e) =>
      e.tool === 'Bash'
        ? { result: { stdout: DOD_PASS, stderr: '', interrupted: false } }
        : { result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } },
    )
    await $.session.start(SESSION)

    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/A.php`, old_string: 'a', new_string: 'b' })
    const held = await $.classic.Stop({ stop_hook_active: false })
    expect(held.block).toContain('security changed since its last green `wfl dod`')
    expect((await $.classic.Stop({ stop_hook_active: false })).block).toBeUndefined()

    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/src/B.php`, old_string: 'a', new_string: 'b' })
    await $.tool.call({ tool: 'Bash', command: `${ROOT}/bin/wfl dod security` })
    await until(world, () => false, 20)
    expect((await $.classic.Stop({ stop_hook_active: false })).block).toBeUndefined()

    await $.command.run(commandOf('dod', '--history'))
    const pane = textOf(await $.ui.render(PANE))
    expect(pane).toContain('Last DoD per component')
    expect(pane).toContain('✓ security')
    expect(pane).toContain('coverage 97.4%')
  })

  test("academy's sandbox is cleared by its own run, and the labs by their answer key", async ($, on) => {
    const labs = `${ROOT}/academy/labs/composer.json`
    const world = inUmbrella(on, { components: 'security\nacademy\n', files: { [labs]: '{"scripts": {"verify": "vendor/bin/phpunit"}}' } })
    on('agent.list', () => ({ value: [] }))
    on('classic.Stop', () => ({}))
    on('tool.call', ($, e) => {
      if (e.tool !== 'Bash') return { result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }
      const stdout = e.command.includes('composer verify') ? 'OK (54 tests, 122 assertions)\n' : SANDBOX_PASS
      return { result: { stdout, stderr: '', interrupted: false } }
    })
    await $.session.start(SESSION)

    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/academy/sandbox/src/A.php`, old_string: 'a', new_string: 'b' })
    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/academy/labs/solutions/Lesson0101/A.php`, old_string: 'a', new_string: 'b' })
    await $.tool.call({ tool: 'Bash', command: `${ROOT}/bin/wfl dod academy/sandbox` })
    await until(world, () => false, 20)
    const held = await $.classic.Stop({ stop_hook_active: false })
    expect(held.block).toContain('academy/labs changed since its last green gate')
    expect(held.block).not.toContain('academy/sandbox')
    expect(held.block).toContain('composer verify')

    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/academy/labs/solutions/Lesson0101/B.php`, old_string: 'a', new_string: 'b' })
    const verified = await $.tool.call({ tool: 'Bash', command: 'docker exec -w /waffle-commons/academy/labs waffle-dev composer verify' })
    expect(verified.deny).toBeUndefined()
    await until(world, () => false, 20)
    expect((await $.classic.Stop({ stop_hook_active: false })).block).toBeUndefined()

    const history = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod_history' })
    expect(String(history.result)).toContain('"component": "academy/sandbox"')
    expect(String(history.result)).toContain('"component": "academy/labs"')
    expect(String(history.result)).toContain('"editedSinceGreen": []')
  })

  test('an edit of docs or of the umbrella holds nothing', async ($, on) => {
    inUmbrella(on)
    on('classic.Stop', () => ({}))
    on('tool.call', () => ({ result: { filePath: '', oldString: '', newString: '', originalFile: '', structuredPatch: [], userModified: false, replaceAll: false } }))
    await $.session.start(SESSION)

    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/security/README.md`, old_string: 'a', new_string: 'b' })
    await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/scripts/dod.sh`, old_string: 'a', new_string: 'b' })

    expect((await $.classic.Stop({ stop_hook_active: false })).block).toBeUndefined()
  })
})

describe('the model-callable tools', () => {
  test('dod answers a structured verdict and records it', async ($, on) => {
    inUmbrella(on)
    on('process.spawn', async function* () {
      yield { stream: 'stdout' as const, text: DOD_PASS }
      return { value: { code: 0, signal: null } }
    })
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod', components: ['security'] })
    const history = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod_history' })

    expect(String(ran.result)).toContain('"verdict": "pass"')
    expect(String(ran.result)).toContain('wfl dod security: PASS (coverage 97.4%')
    expect(String(history.result)).toContain('"component": "security"')
  })

  test('dod refuses a name that is not a component', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod', components: ['../etc'] })
    const nested = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod', components: ['auth/src'] })

    expect(String(ran.result)).toContain('Not valid: ../etc')
    expect(String(nested.result)).toContain('Not valid: auth/src')
  })

  test("dod takes academy's sandbox by its path, and names the labs' answer key without a run", async ($, on) => {
    const world = inUmbrella(on, { components: 'security\nacademy\n' })
    on('process.spawn', async function* ($, e) {
      world.runs.push([...e.argv])
      yield { stream: 'stdout' as const, text: SANDBOX_PASS }
      return { value: { code: 0, signal: null } }
    })
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod', components: ['academy/sandbox', 'academy/labs'] })
    const history = await $.tool.call({ tool: 'mcp__waffle-cockpit__dod_history' })

    expect(world.runs).toContainEqual([`${ROOT}/bin/wfl`, 'dod', 'academy/sandbox'])
    expect(world.runs.some(argv => argv.includes('academy/labs'))).toBe(false)
    expect(String(ran.result)).toContain('wfl dod academy/sandbox: PASS')
    expect(String(ran.result)).toContain('composer verify')
    expect(String(history.result)).toContain('"component": "academy/sandbox"')
    expect(String(history.result)).not.toContain('"component": "academy/labs"')
  })
})

describe('the local-only segment', () => {
  test('shows the commits on no remote and the backup age', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    await $.command.run(commandOf('cockpit'))

    expect(textOf(await $.ui.render({ ...PANE, component: 'PromptHint', requestId: 'prompt-hint', props: { isDraft: false, isWorking: false, hint: '' } }))).toContain('⇡91 · backup 2h00 ago')
  })
})

describe('git config files (0.7.3)', () => {
  test('an Edit or Write of a git config file is refused', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    for (const file_path of [`${ROOT}/.git/config`, `${ROOT}/http/.git/config`, `${ROOT}/.git/modules/http/config`, '/h/.gitconfig']) {
      const ran = await $.tool.call({ tool: 'Write', file_path, content: '[push]\n\tfollowTags = true\n' })
      expect(ran.deny).toContain('git config')
    }
  })
})
