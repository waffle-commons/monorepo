import { describe, expect, test } from 'claude-code/testing'

import { agentAllowListOf, blindReadVerdictOf } from '../hooks/agents'
import { aliasRootOf, climbsOutOf, credentialAreaOf, folded, verdictOf } from '../hooks/guard'

// Cockpit 0.7.10: the fix-check of 2026-12-09 on 0.7.9 (S-AG-03, S-AG-05 and S-AG-09 FAILS), and the routes of
// the same kinds found while closing them: other spellings of a path (firmlinks, mounted volumes, the kernel's
// prefixes, the letters the volume folds, `~user`, a climb through a link), links and copies that expose a
// credential area, a reader's program or module, and the copies of the run files a blind agent could read.

const HOME = '/Users/hs'
const R = `${HOME}/Git/waffle-commons`
const RUN = `${R}/project_system/Audits/Beta8/release-audit`
const PROJECT = R.replace(/[^A-Za-z0-9]/g, '-')

const DIRS = new Set([HOME, `${HOME}/Library`, '/tmp', R, `${R}/http`, `${R}/http/src`])
const ctx = {
  root: R,
  home: HOME,
  secretFiles: [`${R}/workspace/.env`],
  pathKindOf: (path: string) => (DIRS.has(path) ? ('dir' as const) : /\.(md|log|yml|json|php|h|ts)$/.test(path) ? ('file' as const) : undefined),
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
const VERIFIER = as('finding-verifier')

describe('names compare as the volume compares them (S-AG-05, S-AG-09)', () => {
  test('folded follows APFS: full case folding, normalization ignored (measured 2026-12-09)', () => {
    expect(folded('Keychainſ')).toBe('keychains') // the long s
    expect(folded('Keychains')).toBe('keychains') // the Kelvin sign
    expect(folded('Straße')).toBe('strasse') // the sharp s
    expect(folded('ẞ')).toBe('ss') // the capital sharp s
    expect(folded('waﬀle')).toBe('waffle') // the ff ligature
    expect(folded('PROJECT_SYSTEM')).toBe('project_system')
    // The volume keeps the dotless i and the dotted capital I apart from i, and so does the fold.
    expect(folded('ı')).not.toBe('i')
    expect(folded('İ')).not.toBe('i')
  })

  test('a credential area spelled with letters the volume folds is the same area', () => {
    refused([
      `cat ${HOME}/Library/Keychainſ/login.keychain-db`,
      'cat ~/Library/Cookieſ/x',
      'cat ~/Library/Containerſ/x',
      `cat /Users/hſ/.gemini/oauth-token`,
      'cat /USERS/HS/.GEMINI/oauth-token',
      `head ${HOME}/.ſsh/id_ed25519`,
    ])
    expect(credentialAreaOf(`/Users/hſ/.gemini/x`, HOME, R)).toBe(`${HOME}/.gemini`)
    // `hß` folds to `hss`, another folder than `hs` on the volume as in the guard.
    expect(credentialAreaOf(`/Users/hß/.gemini/x`, HOME, R)).toBeUndefined()
    // Claude's own folders stay readable, whatever the spelling of their way.
    expect(credentialAreaOf(`${HOME}/.claude/projects/${PROJECT}/memory/MEMORY.md`, HOME, R)).toBeUndefined()
    expect(credentialAreaOf(`/USERS/hs/.claude/skills/x/SKILL.md`, HOME, R)).toBeUndefined()
  })

  test('a tilde with a name is a named directory the guard cannot resolve', () => {
    // zsh reads `~name` as a user's home folder, a `hash -d` entry or any parameter that holds a path: `~HOME` is the home folder.
    refused(['cat ~hs/.gemini/oauth-token', 'cat ~HS/.gemini/oauth-token', 'head ~hſ/.gemini/x', 'cat ~HOME/.gemini/x', 'cat ~hs/Git/waffle-commons/AGENTS.md'], 'named directory')
    // The directory stack (`~-` is the previous folder, `~+1` the first entry) may be any folder.
    refused(['cat ~-/x', 'cat ~+1/x'], 'named directory')
    allowed(['cat ~/Git/waffle-commons/AGENTS.md', 'cat AGENTS.md'])
  })
})

describe('another spelling of a path is the same path (S-AG-05, S-AG-09)', () => {
  test('the kernel prefixes, the firmlinks and the mounted volumes name what they name elsewhere', () => {
    refused(
      [
        `cat /System/Volumes/Data${HOME}/.gemini/oauth-token`,
        `cat /Volumes/Mac${HOME}/.gemini/oauth-token`,
        'cat /.vol/16777220/132734594',
        `cat /.nofollow${HOME}/.gemini/x`,
        `cat /.resolve/1${HOME}/.gemini/x`,
        'cat /System/Volumes/Data/Users/*/.gemini/x',
        `head -c 9 /SYSTEM/volumes/Data${HOME}/x`,
        `cat /Volumeſ/Mac${HOME}/.gemini/x`,
        `jq . /System/Volumes/Data${HOME}/.docker/config.json`,
        `cp -R /System/Volumes/Data${HOME}/Git /tmp/g`,
        'ln -sf /System/Volumes/Data/Users /tmp/u',
        'docker exec -w /waffle-commons/http waffle-dev cat /proc/self/root/root/.ssh/id_ed25519',
      ],
      'another spelling',
    )
    allowed([
      `cat ${R}/AGENTS.md`,
      'cat /System/Library/CoreServices/SystemVersion.plist',
      'ls /Volumes',
      'cat /tmp/x',
      'cat /usr/include/stdio.h',
      // A container's `/proc` stays readable, but for the entries that reach other files.
      'docker exec -w /waffle-commons/http waffle-dev cat /proc/meminfo',
      'docker exec -w /waffle-commons/http waffle-dev head /proc/1/status',
    ])
  })

  test('a wildcard at the root may match another spelling: what follows it decides', () => {
    refused([`cat /*/Volumes/Data${HOME}/.gemini/x`, `cat /.*/1${HOME}/.gemini/x`, 'cat /.v?l/16777220/132734594', `cat /**/.gemini/x`], 'secret')
    allowed(['cat /*/include/stdio.h', 'cat /usr/*/stdio.h'])
  })

  test('aliasRootOf names the spelling', () => {
    expect(aliasRootOf('/System/Volumes/Data/Users/x')).toBe('/System/Volumes')
    expect(aliasRootOf('/.vol/1/2')).toBe('/.vol')
    expect(aliasRootOf('/Volumes/Mac/x')).toBe('/Volumes')
    expect(aliasRootOf('/proc/self/root/waffle-commons/x')).toBe('/proc')
    expect(aliasRootOf('/proc/meminfo')).toBeUndefined()
    // A wildcard root is read with the rest of its path, by the checks that read globs.
    expect(aliasRootOf('/*/x')).toBeUndefined()
    expect(aliasRootOf('//System//Volumes/Data')).toBe('/System/Volumes')
    expect(aliasRootOf('/System/Library/x')).toBeUndefined()
    expect(aliasRootOf('/Users/x/.gemini')).toBeUndefined()
    expect(aliasRootOf('/tmp/x')).toBeUndefined()
    // The Read tool's check sees them as the shell's does.
    expect(credentialAreaOf(`/System/Volumes/Data${HOME}/.gemini/x`, HOME, R)).toBe('/System/Volumes')
  })

  test('a climb out of a folder follows the links on the way, so the guard cannot tell where it lands', () => {
    // `workspace/vendor/waffle-commons/async` links to `../../../async`: four `..` from it reach the home folder.
    refused(['cat workspace/vendor/waffle-commons/async/../../../../.gemini/oauth-token', `head ${R}/http/../AGENTS.md`, 'jq . x/../y.json'], 'climbs out of a folder')
    allowed(['cat ../waffle-commons/AGENTS.md', 'cat ./AGENTS.md', `cat ${R}/AGENTS.md`])
    expect(climbsOutOf('a/../b')).toBe(true)
    expect(climbsOutOf('/x/y/../z')).toBe(true)
    expect(climbsOutOf('../../x')).toBe(false)
    expect(climbsOutOf('./../x')).toBe(false)
    expect(climbsOutOf('origin/main..HEAD')).toBe(false)
  })
})

describe('a link or a copy that would expose a credential area (S-AG-05)', () => {
  test('a link to a folder that holds one, or to another spelling, makes a second name for it', () => {
    refused(
      [
        'ln -s / /tmp/r',
        'ln -s ~ /tmp/h',
        `ln -s ${HOME} /tmp/h`,
        'ln -s ~/Library /tmp/l',
        'ln -s /Users /tmp/u',
        'ln -s Library ~/l',
        // A relative target resolves from the link's own folder, through links the guard does not see.
        'ln -s .. /tmp/x',
        `ln -sf ../../.. ${R}/x`,
      ],
      'second spelling',
    )
    allowed(['ln -s AGENTS.md /tmp/a.md', 'ln -s /usr/local/bin/jq /tmp/jq', `ln -s ${R}/http /tmp/http`])
  })

  test('a recursive copy, a move or an archive of a folder that holds one', () => {
    refused(
      [
        'cp -r ~/Library /tmp/l',
        'ditto ~/Library /tmp/l',
        'zip -r /tmp/h.zip ~/Library',
        'rsync -a ~/Library/ /tmp/l/',
        'tar -cf /tmp/l.tar ~/Library',
        'cp -r ~/Lib* /tmp/l',
        'cp -r /Users /tmp/u',
      ],
      'takes a folder that holds',
    )
    allowed(['cp -r http /tmp/http-copy', 'cp AGENTS.md /tmp/a.md', 'cp ~/Library/Preferences/x.plist /tmp/x.plist'])
  })
})

describe('a reader that runs a program, loads a module or writes through a short option (S-AG-03, S-AG-05)', () => {
  test('rg runs `--hostname-bin` for its hyperlinks', () => {
    refused(['rg --hostname-bin=/usr/bin/whoami --hyperlink-format=default -n x AGENTS.md', 'rg --hostname-bin /bin/pwd -n x AGENTS.md'], 'runs a program')
    allowed(['rg --hyperlink-format=default -n x AGENTS.md', 'rg --hidden -n x AGENTS.md'])
  })

  test('GNU and BSD sort take any unique prefix of `--output`', () => {
    refused(['sort --o=/tmp/x AGENTS.md', 'sort --ou=/tmp/x AGENTS.md', 'sort --out /tmp/x AGENTS.md'], 'writes a file')
    allowed(['sort -u AGENTS.md', 'sort --unique AGENTS.md'])
  })

  test('a JSON query module reads a file the program names', () => {
    refused(
      [
        `jq -n -L${HOME}/.docker 'import "config" as $c; $c'`,
        `jq -n 'import "config" as $c {search: "~/.docker"}; $c'`,
        `jq -n 'include "x"; .'`,
        'jq -L /tmp -n .',
        'jq -nL/tmp .',
        'jq --library-path=/tmp -n .',
        `yq -n 'load("/tmp/x.yaml")'`,
        `jq -n -f /tmp/prog.jq`,
        `jq -n '# a comment\nimport "x" as $x; $x'`,
        `gojq -n 'import "c" as $c; $c'`,
      ],
      'module',
    )
    allowed(['jq .imports composer.json', "jq -r '.name' composer.json", 'jq -r .include composer.json'])
  })
})

describe('a blind agent reads nothing that may hold copies of the run files (S-AG-09)', () => {
  test('another spelling of the umbrella, or a climb, reaches the run files', () => {
    refused(
      [
        `cat /System/Volumes/Data${RUN}/ledger.json`,
        `cat /Volumes/Mac${RUN}/ledger.json`,
        `cat /.nofollow${RUN}/ledger.json`,
        `cat ${RUN}/ledger.jſon`,
        `cat ${R}/project_ſystem/Audits/Beta8/release-audit/verdicts/fix-S-AG-03.md`,
        `head ${R.toUpperCase()}/PROJECT_SYSTEM/AUDITS/BETA8/RELEASE-AUDIT/LEDGER.JSON`,
        'docker exec -w /waffle-commons/http waffle-dev cat /proc/self/root/waffle-commons/project_system/Audits/Beta8/release-audit/ledger.json',
      ],
      '',
      VERIFIER,
    )
    refused(['cat workspace/vendor/waffle-commons/async/../project_system/Audits/Beta8/release-audit/ledger.json'], 'climbs out of a folder', VERIFIER)
  })

  test('the session transcripts, the memory, the notes, the vault and the temporary folders hold copies', () => {
    refused(
      [
        `cat ${HOME}/.claude/projects/${PROJECT}/abc.jsonl`,
        `cat ${HOME}/.claude/projects/${PROJECT}/memory/MEMORY.md`,
        'cat /private/tmp/claude-501/x/tasks/a.output',
        'cat /tmp/claude-501/x/scratchpad/notes.txt',
        `cat ${R}/project_system/Notes/beta8/cockpit.md`,
        `cat ${R}/project_system/TODOs/x.md`,
        `cat ${HOME}/Git/vault/TODO.md`,
        'cat /var/folders/x/y',
      ],
      'verifies blind',
      VERIFIER,
    )
  })

  test('the code, the system files, the engine docs and a search pattern stay readable', () => {
    allowed(
      [
        `cat ${R}/.claude/plugins/waffle-cockpit/hooks/guard.ts`,
        `rg -n '/tmp/' ${R}/http/src`,
        `rg -n -e '/Users/x' ${R}/http/src`,
        'cat /usr/include/stdio.h',
        'head -5 /private/tmp/claude-501/bundled-skills/2.1/x/plugin-authoring/types/claude-code.d.ts',
      ],
      VERIFIER,
    )
  })

  test('the Read tool gets the same verdicts', () => {
    const read = (path: string) => blindReadVerdictOf('finding-verifier', path, R)
    expect(read(`/System/Volumes/Data${RUN}/ledger.json`)).toBeDefined()
    expect(read(`${RUN}/ledger.jſon`)).toBeDefined()
    expect(read(`${R}/workspace/vendor/waffle-commons/async/../project_system/x.md`)).toBeDefined()
    expect(read(`${HOME}/.claude/projects/${PROJECT}/abc.jsonl`)).toBeDefined()
    expect(read(`${R}/project_system/Notes/x.md`)).toBeDefined()
    expect(read('/private/tmp/claude-501/x/tasks/a.output')).toBeDefined()
    expect(read(`${R}/http/src/A.php`)).toBeUndefined()
    expect(read('/usr/include/stdio.h')).toBeUndefined()
    expect(read(`${R}/.claude/plugins/waffle-cockpit/hooks/agents.ts`)).toBeUndefined()
    // The other agents are not blind: the triager reads the ledger it writes.
    expect(blindReadVerdictOf('audit-triager', `${RUN}/ledger.json`, R)).toBeUndefined()
  })
})
