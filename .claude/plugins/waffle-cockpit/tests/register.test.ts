import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { commandOf, HINT, inUmbrella, PANE, ROOT, SESSION, textOf, until } from './fixtures'
import type { World } from './fixtures'

const DOD_PASS = [
  '═══ Definition of Done — contracts ═══\n→ 1/5 composer mago (must be ZERO output)…\n✓ mago clean (zero diagnostics)\n',
  '→ 2/5 composer tests…\n✓ tests green\n→ 3/5 line coverage (≥ 95%)…\n✓ coverage 97.2% (≥ 95%)\n',
  '→ 4/5 composer igor (0 KO, auditor 0.9.7)…\n✓ igor 0 KO\n→ 5/5 compare-audit skipped (pass --compare-audit to include)\n✓ DoD PASS — contracts\n',
]

/** Answers `wfl dod` with a recorded green run, in three pieces. */
function dodPasses(on: On, world: World): void {
  on('process.spawn', async function* ($, e) {
    world.runs.push([...e.argv])
    for (const text of DOD_PASS) yield { stream: 'stdout' as const, text }
    return { value: { code: 0, signal: null } }
  })
}

describe('the guard', () => {
  test('refuses host-side composer, naming the Docker way', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'Bash', command: 'composer install --working-dir=security' })

    expect(ran.deny).toContain('waffle-dev')
  })

  test('refuses a release-tag push', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'Bash', command: 'git push origin 0.1.0-beta7' })

    expect(ran.deny).toContain('LIVE release wave')
  })

  test("reads the target component's composer.json for its scripts, failing closed", async ($, on) => {
    inUmbrella(on, { files: { [`${ROOT}/security/composer.json`]: '{"scripts": {"benchmark": "vendor/bin/phpbench run", "tests": ["@phpunit"]}}' } })
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)

    const declared = await $.tool.call({ tool: 'Bash', command: 'docker exec -w /waffle-commons/security waffle-dev composer benchmark' })
    const undeclared = await $.tool.call({ tool: 'Bash', command: 'docker exec -w /waffle-commons/security waffle-dev composer nope' })
    const unread = await $.tool.call({ tool: 'Bash', command: 'docker exec -w /waffle-commons/http waffle-dev composer benchmark' })

    expect(declared.deny).toBe('beneath')
    expect(undeclared.deny).toContain('composer nope')
    expect(unread.deny).toContain('composer benchmark')
  })

  test('lets a docker exec through to the rest of the chain', async ($, on) => {
    inUmbrella(on)
    let isReached = false
    on('tool.call', () => {
      isReached = true
      return { deny: 'beneath' }
    })
    await $.session.start(SESSION)

    const ran = await $.tool.call({ tool: 'Bash', command: 'docker exec -w /waffle-commons/security waffle-dev composer mago' })

    expect(isReached).toBe(true)
    expect(ran.deny).toBe('beneath')
  })
})

describe('the lines under the prompt', () => {
  test('/cockpit refreshes them: model, repo, Waffle, context, cache, cost, limits, PR', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('cockpit'))
    const drawn = textOf(await $.ui.render(HINT))

    expect(text).toContain('ctx 58%')
    expect(drawn).toContain('Opus 5.5')
    expect(drawn).toContain('work ⎇ pre-release/0.1.0-beta7')
    expect(drawn).toContain('●3')
    expect(drawn).toContain('beta7 build')
    expect(drawn).toContain('waffle-dev ●')
    expect(drawn).toContain('igor 0.9.7')
    expect(drawn).toContain('▓▓▓▓▓▓░░░░ 58%')
    expect(drawn).toContain('116k/200k')
    expect(drawn).toContain('$4.12')
    expect(drawn).toContain('1h52')
    expect(drawn).toContain('+812')
    expect(drawn).toContain('5h ')
    expect(drawn).toContain('7d ')
    expect(drawn).toContain('PR #12 ✓ approved')
  })

  test('keep what other mods and the engine draw beneath them, after the cockpit lines', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)
    await $.command.run(commandOf('cockpit'))

    const drawn = textOf(await $.ui.render(HINT))

    // inUmbrella's ui.render hook stands for everything beneath: another mod's lines, then the engine's own.
    expect(drawn).toContain('Opus 5.5')
    expect(drawn.endsWith('engine')).toBe(true)
    // The engine draws its hint itself, live: the cockpit no longer copies it into line 4.
    expect(drawn).not.toContain('? for shortcuts')
  })

  test('a stopped container is drawn as stopped', async ($, on) => {
    inUmbrella(on, { container: 'exited\n' })
    await $.session.start(SESSION)

    await $.command.run(commandOf('cockpit'))

    expect(textOf(await $.ui.render(HINT))).toContain('waffle-dev ○ exited')
  })

  test('/cockpit hide gives the line back to the engine', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)
    await $.command.run(commandOf('cockpit'))

    await $.command.run(commandOf('cockpit', 'hide'))

    expect(textOf(await $.ui.render(HINT))).toBe('engine')
  })
})

describe('/dod', () => {
  test('streams the gate into the pane and toasts the verdict', async ($, on) => {
    const world = inUmbrella(on)
    dodPasses(on, world)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('dod', 'contracts'))
    await until(world, () => world.toasts.some(toast => toast.startsWith('DoD')))

    expect(text).toContain('contracts')
    expect(world.opened).toContain('waffle-dod')
    expect(world.runs).toContainEqual([`${ROOT}/bin/wfl`, 'dod', 'contracts'])
    expect(world.toasts).toContain('DoD PASS: contracts')

    const drawn = textOf(await $.ui.render(PANE))
    expect(drawn).toContain('contracts  PASS')
    expect(drawn).toContain('coverage 97.2%')
    expect(drawn).toContain('Send verdict to Claude')
  })

  test('--changed runs the dirty components only', async ($, on) => {
    const world = inUmbrella(on)
    dodPasses(on, world)
    await $.session.start(SESSION)

    await $.command.run(commandOf('dod', '--changed'))
    await until(world, () => world.toasts.some(toast => toast.startsWith('DoD')))

    const dods = world.runs.filter(argv => argv[1] === 'dod').map(argv => argv[2])
    expect(dods).toEqual(['security', 'http'])
  })

  test('refuses a name that is not a component', async ($, on) => {
    inUmbrella(on)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('dod', '../etc'))
    const nested = await $.command.run(commandOf('dod', 'auth/src'))

    expect(text).toContain('Not a component name')
    expect(nested.text).toContain('Not a component name: auth/src')
  })

  test("takes academy's sandbox by its path", async ($, on) => {
    const world = inUmbrella(on)
    dodPasses(on, world)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('dod', 'academy/sandbox'))
    await until(world, () => world.toasts.some(toast => toast.startsWith('DoD')))

    expect(text).toContain('Running wfl dod for academy/sandbox')
    expect(world.runs).toContainEqual([`${ROOT}/bin/wfl`, 'dod', 'academy/sandbox'])
  })

  test("names the gates of academy's root and labs, and runs none for them", async ($, on) => {
    const world = inUmbrella(on)
    dodPasses(on, world)
    await $.session.start(SESSION)

    const { text } = await $.command.run(commandOf('dod', 'academy academy/labs'))

    expect(text).toContain('wfl dod academy/sandbox')
    expect(text).toContain('composer verify')
    expect(world.runs.some(argv => argv[1] === 'dod')).toBe(false)
  })
})
