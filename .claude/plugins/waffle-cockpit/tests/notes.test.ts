import { describe, expect, test } from 'claude-code/testing'

import { verdictOf } from '../hooks/guard'
import { optionsOf } from '../hooks/options'
import { inUmbrella, ROOT, SESSION } from './fixtures'

// Cockpit 0.7.12: the person names ONE repository outside the umbrella Claude may push (the `notesRepo` option,
// a notes vault). Since 0.7.4 every push from outside was refused, as the guard had not read what the
// repository's configuration makes a push send; it now reads it, and a plain push goes.

const R = '/Users/dev/waffle-commons'
const NOTES = '/Users/dev/notes'
const PLAIN = { 'core.bare': 'false', 'remote.origin.url': 'git@github.com:someone/notes.git', 'remote.origin.fetch': '+refs/heads/*:refs/remotes/origin/*', 'branch.main.remote': 'origin', 'branch.main.merge': 'refs/heads/main' }

/** What `git config --list -z` prints for these settings; one set to undefined has no `=` in the file. */
const listed = (settings: Record<string, string | undefined>) => Object.entries(settings).map(([key, value]) => (value === undefined ? `${key}\0` : `${key}\n${value}\0`)).join('')

const at = (line: string, config: string | undefined = listed(PLAIN), extra: object = {}) =>
  verdictOf(line, 0, false, true, '', { root: R, home: '/Users/dev', secretFiles: [], notesRepo: { path: NOTES, config }, ...extra })

describe('a plain push of the notes repository (the notesRepo option)', () => {
  test('goes, alone, after a commit, piped or quiet', () => {
    for (const line of [
      `git -C ${NOTES} push`,
      `git -C ${NOTES} push --quiet`,
      `git -C ${NOTES} push --dry-run --porcelain`,
      `git -C ${NOTES} push 2>&1 | tail -5`,
      `git -C ${NOTES} pull --rebase && git -C ${NOTES} push`,
      `git -C ${NOTES} commit -m "notes: push the plan" && git -C ${NOTES} push`,
      `git -C "${NOTES}" push`,
    ]) expect([line, at(line)]).toEqual([line, undefined])
  })

  test('is all that goes: no remote, no ref, no tag, nothing forced, deleted or configured on the way', () => {
    for (const line of [
      `git -C ${NOTES} push origin main`,
      `git -C ${NOTES} push origin main:other`,
      `git -C ${NOTES} push git@github.com:waffle-commons/monorepo.git main`,
      `git -C ${NOTES} push --tags`,
      `git -C ${NOTES} push --follow-tags`,
      `git -C ${NOTES} push origin 0.1.0-beta8`,
      `git -C ${NOTES} push --force`,
      `git -C ${NOTES} push --force-with-lease`,
      `git -C ${NOTES} push -uf origin main`,
      `git -C ${NOTES} push --delete origin main`,
      `git -C ${NOTES} push --mirror`,
      `git -C ${NOTES} push --all`,
      `git -C ${NOTES} push --no-verify`,
      `git -C ${NOTES} push --recurse-submodules=on-demand`,
      `git -C ${NOTES} push --receive-pack=/tmp/x`,
      `git -C ${NOTES} -c push.followTags=true push`,
      `git -C ${NOTES} -c remote.origin.url=git@github.com:waffle-commons/monorepo.git push`,
      `git --git-dir=${NOTES}/.git push`,
      `git -C ${NOTES} send-pack origin`,
      `GIT_DIR=/tmp/x git -C ${NOTES} push`,
      `docker exec waffle-dev git -C ${NOTES} push`,
    ]) expect([line, at(line) === undefined ? 'allowed' : 'refused']).toEqual([line, 'refused'])
    expect(at(`git -C ${NOTES} push origin main`)).toContain('plain push only')
  })

  test('another repository outside the umbrella stays refused, and so does a folder that only starts like it', () => {
    for (const line of ['git -C /Users/dev/other push', `git -C ${NOTES}-old push`, `git -C ${NOTES}/sub push`, `git -C ${NOTES}/.. push`]) {
      expect([line, at(line)?.includes('outside the umbrella')]).toEqual([line, true])
    }
  })

  test('without the option, a push from outside is refused as before', () => {
    expect(at(`git -C ${NOTES} push`, listed(PLAIN), { notesRepo: undefined })).toContain('outside the umbrella')
  })

  test('a configuration that sends more, or elsewhere, is refused by the setting that does it', () => {
    const cases: [string, string | undefined][] = [
      ['push.followTags', 'true'],
      ['push.followtags', undefined],
      ['remote.origin.push', '+refs/*:refs/*'],
      ['remote.a=b.push', 'refs/tags/*:refs/tags/*'],
      ['remote.origin.mirror', 'true'],
      ['push.default', 'matching'],
      ['push.recurseSubmodules', 'on-demand'],
      ['remote.release.url', 'https://github.com/waffle-commons/monorepo.git'],
      ['remote.origin.pushurl', 'git@github.com:Waffle-Commons/http.git'],
      ['remote.pushDefault', 'git@github.com:waffle-commons/monorepo.git'],
      ['branch.main.pushRemote', 'git@github.com:waffle-commons/monorepo.git'],
      ['url.git@github.com:waffle-commons/.insteadOf', 'git@github.com:someone/'],
      ['remote.origin.pushurl', 'ext::sh -c x'],
    ]
    for (const [key, value] of cases) {
      expect([key, at(`git -C ${NOTES} push`, listed({ ...PLAIN, [key]: value }))?.includes(key)]).toEqual([key, true])
    }
  })

  test('a setting that adds nothing to a push is no reason to refuse it', () => {
    const harmless = { 'push.followTags': 'false', 'push.default': 'simple', 'push.recurseSubmodules': 'check', 'push.autoSetupRemote': 'true', 'alias.st': 'status', 'url.git@github.com:.insteadOf': 'https://github.com/', 'user.name': 'waffle-commons fan' }
    expect(at(`git -C ${NOTES} push`, listed({ ...PLAIN, ...harmless }))).toBeUndefined()
  })

  test('a configuration git could not read is refused (fail closed)', () => {
    const verdict = verdictOf(`git -C ${NOTES} push`, 0, false, true, '', { root: R, secretFiles: [], notesRepo: { path: NOTES, config: undefined } })
    expect(verdict).toContain('could not read the git configuration')
  })
})

describe('the notesRepo option', () => {
  test('is a full path in its plain form, or unset', () => {
    expect(optionsOf({ notesRepo: NOTES }).notesRepo).toBe(NOTES)
    expect(optionsOf({ notesRepo: `${NOTES}/` }).notesRepo).toBe(NOTES)
    expect(optionsOf({ notesRepo: '~/notes' }).notesRepo).toBe('~/notes')
    for (const value of ['', '/', '~', '~/', 'notes', './notes', '/a/../b', '/a/./b', '//a', '/a//b', 7, true]) expect([value, optionsOf({ notesRepo: value }).notesRepo]).toEqual([value, ''])
  })
})

/** The notes repository as a link to `/real/notes`, with a plain configuration. */
const LINKED = { realPaths: { '/home/notes': '/real/notes' }, gitConfig: { '/real/notes': listed(PLAIN) } }

/** What `fs.stat` answers for a folder that is where it says. */
const folder = (path: string) => ({ value: { kind: 'dir' as const, size: 1, mtimeMs: 0, isLink: false, realPath: path } })

describe('through the hook', () => {
  test('the main loop pushes the named repository, a subagent does not', { options: { notesRepo: '/home/notes' } }, async ($, on) => {
    const world = inUmbrella(on, LINKED)
    on('agent.list', () => ({ value: [] }))
    on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a-coder' }))
    on('fs.stat', ($, e) => folder(e.path))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)
    await $.agent.spawn({
      tool_use_id: 't-coder', prompt: 'the task', description: 'a task', subagentType: 'coding-worker', provider: { plugin: 'engine', tier: 'core' },
      parentModel: 'claude-opus-5-5', background: true, fork: false,
    })

    const bash = (command: string, agentId?: string) => $.tool.call({ tool: 'Bash', command, ...(agentId === undefined ? {} : { agentId }) })
    expect((await bash('git -C /home/notes push')).deny).toBe('beneath')
    expect((await bash('git -C /home/notes push --tags')).deny).toContain('plain push only')
    expect((await bash('git -C /home/other push')).deny).toContain('outside the umbrella')
    expect((await bash('git -C /home/notes push', 'a-coder')).deny).toContain('outside the umbrella')
    expect((await bash(`git -C ${ROOT}/http push`)).deny).toBe('beneath')
    // Its configuration is read where the folder really is, fresh for each of the main loop's four pushes.
    expect(world.runs.filter(argv => argv[3] === 'config')).toEqual(Array(4).fill(['git', '-C', '/real/notes', 'config', '--list', '-z']))
  })

  test('by default no repository outside the umbrella is pushed', async ($, on) => {
    inUmbrella(on)
    on('fs.stat', ($, e) => folder(e.path))
    on('tool.call', () => ({ deny: 'beneath' }))
    await $.session.start(SESSION)

    expect((await $.tool.call({ tool: 'Bash', command: 'git -C /home/notes push' })).deny).toContain('outside the umbrella')
  })
})
