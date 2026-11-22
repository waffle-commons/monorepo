import { describe, expect, test } from 'claude-code/testing'

import { composerFoldersOf, composerScriptsOf, verdictOf } from '../hooks/guard'

const scripts: Record<string, Readonly<Record<string, readonly string[] | null>>> = {
  '/r/http': {
    formatter: ['vendor/bin/mago fmt'],
    linter: ['vendor/bin/mago lint'],
    analyzer: ['vendor/bin/mago analyze'],
    guard: ['vendor/bin/mago guard'],
    igor: ['vendor/bin/igor-php .'],
    phpunit: ['vendor/bin/phpunit'],
    benchmark: ['Composer\\Config::disableProcessTimeout', 'vendor/bin/phpbench run'],
    mago: ['@formatter', '@linter', '@analyzer', '@guard'],
    tests: ['@phpunit'],
    scan: ['@mago', '@tests'],
    ci: ['@mago', '@tests', 'composer audit'],
  },
}
const ctx = {
  root: '/r',
  home: '/h',
  secretFiles: ['/r/workspace/.env', '/r/skeleton/.env'],
  composerScripts: (dir: string) => scripts[dir],
}
const at = (line: string, releaseTag = '') => verdictOf(line, 0, false, true, releaseTag, ctx)
const allowed = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag)]).toEqual([line, undefined])
}
const refused = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag) !== undefined]).toEqual([line, true])
}
const D = 'docker exec -w /waffle-commons/http waffle-dev'

describe('the skeptic pass on 0.7.4 (0.7.5)', () => {
  test('1. composer exec and run read the command they run, in the container', () => {
    refused([
      `${D} composer exec -- tee /waffle-commons/.git/hooks/pre-push`,
      `${D} composer exec tee /waffle-commons/scripts/hooks/pre-commit`,
      `${D} composer exec -- tee /waffle-commons/.claude/settings.json`,
      `${D} composer exec -- cat .env.local`,
      `${D} composer exec -v -- sh -c 'cat .env.local'`,
      `${D} composer --no-interaction exec -- git push --tags`,
      `${D} composer global exec -- tee /waffle-commons/.claude/settings.json`,
      `${D} composer ex -- tee /waffle-commons/.claude/settings.json`,
      `${D} composer run-script nope`,
      `${D} composer run nope`,
      `${D} composer nope`,
      'docker exec -w /waffle-commons/auth waffle-dev composer benchmark',
      `${D} COMPOSER=evil.json composer tests`,
      `${D} env COMPOSER=evil.json composer tests`,
      'wfl run http composer exec -- tee /waffle-commons/.claude/settings.json',
    ])
    allowed([
      `${D} composer mago`,
      `${D} composer tests`,
      `${D} composer formatter`,
      `${D} composer igor`,
      `${D} composer benchmark`,
      `${D} composer run-script benchmark`,
      `${D} composer run tests -- --filter=x`,
      `${D} composer run --list`,
      `${D} composer exec --list`,
      `${D} composer exec -- phpunit --filter=x`,
      `${D} composer install`,
      `${D} composer dump-autoload`,
      `${D} composer validate`,
      `${D} composer audit`,
      `${D} composer update --lock`,
      `${D} composer config --list`,
      'docker exec -w /waffle-commons/auth waffle-dev composer tests',
      'docker exec waffle-dev composer tests',
      'wfl run http composer tests',
      'for c in $(scripts/list-components.sh); do docker exec -w /waffle-commons/$c waffle-dev composer mago; done',
    ])
  })

  test('1b. the composer.json reader fails closed', () => {
    expect(composerScriptsOf('{"scripts": {"a": "x", "b": ["@a"]}}')).toEqual(['a', 'b'])
    expect(composerScriptsOf('{"name": "x"}')).toEqual([])
    expect(composerScriptsOf('{"scripts": ["a"]}')).toEqual([])
    expect(composerScriptsOf('not json')).toBeUndefined()
    expect(composerScriptsOf('"x"')).toBeUndefined()
    expect(composerFoldersOf('docker exec -w /waffle-commons/http waffle-dev composer x', '/r')).toEqual(['/r', '/r/http'])
    expect(composerFoldersOf('docker exec -w /waffle-commons/../x waffle-dev composer x', '/r')).toEqual(['/r'])
    expect(composerFoldersOf('git status', '/r')).toEqual([])
  })

  test('2. HOME and XDG_CONFIG_HOME redirect git global configuration', () => {
    refused([
      'HOME=/tmp/h git push origin main',
      'XDG_CONFIG_HOME=/tmp/x git push origin main',
      'XDG_CONFIG_HOME=/tmp/x git status',
      'env HOME=/tmp/h git -C /r/http push origin pre-release/0.1.0-beta8',
      'export HOME=/tmp/h',
      'export XDG_CONFIG_HOME=/tmp/x',
    ])
    allowed(['git push origin pre-release/0.1.0-beta8', 'echo $HOME', 'HOME_X=1 git status'])
  })

  test('3. a loop over scripts/list-components.sh is a known word list', () => {
    allowed([
      'for c in $(scripts/list-components.sh); do docker exec -w /waffle-commons/$c waffle-dev composer mago; done',
      'for c in $(scripts/list-components.sh); do git -C /r/$c status; done',
      'for c in $(/r/scripts/list-components.sh); do git -C /r/$c status --short; done',
      'for c in $(./scripts/list-components.sh); do git -C "/r/$c" log --oneline -1; done',
      'for c in $(scripts/list-components.sh); do cat /r/$c/composer.json; done',
      'for c in $(scripts/list-components.sh); do grep -n version /r/$c/composer.json; done',
    ])
    refused([
      'for c in $(scripts/list-components.sh); do git -C /r/$c push origin $c; done',
      'for c in $(scripts/list-components.sh); do git -C /r/$c push --tags; done',
      'for c in $(scripts/list-components.sh); do git -C /r/$c push origin refs/tags/$c; done',
      'for c in $(scripts/list-components.sh); do cat /r/$c/.env; done',
      'for c in $(scripts/list-components.sh); do cat /r/$c; done',
      'for c in $(scripts/list-components.sh); do grep -rn x /r/$c; done',
      'for c in $(x); do cat /r/$c/composer.json; done',
      'for c in $(/tmp/scripts/list-components.sh); do cat /r/$c/composer.json; done',
    ])
  })

  test('D. a glob in a refspec may name a tag', () => {
    refused([
      'git push origin ta[g]s/0.1.0-beta8',
      'git push origin ?ags/0.1.0-beta8',
      'git push origin refs/ta[g]s/0.1.0-beta8',
      'git send-pack origin ta[g]s/0.1.0-beta8',
      'git push origin 0.1.0-beta?',
      'git fetch origin x:ta[g]s/0.1.0-beta8',
    ])
    refused(['git push origin ta[g]s/0.1.0-beta8'], '0.1.0-beta8')
    allowed(['git push origin 0.1.0-beta8', 'git push origin pre-release/0.1.0-beta8'], '0.1.0-beta8')
  })

  test('E. git never writes the guard, the settings or the hooks from another revision', () => {
    refused([
      'git checkout HEAD~3 -- .claude/plugins/waffle-cockpit',
      'git checkout b064706 -- .claude/settings.json',
      'git -C /r checkout HEAD~1 -- .claude/plugins/waffle-cockpit/hooks/guard.ts',
      'git checkout HEAD~1 .claude',
      'git checkout HEAD~1 -- .',
      'git checkout HEAD~1 -- scripts',
      'git checkout -- .claude/plugins/waffle-cockpit/hooks/guard.ts',
      'git restore --source HEAD~1 .claude/plugins/waffle-cockpit',
      'git restore -s HEAD~1 -- .claude/settings.json',
      'git restore .claude/settings.json',
      'git restore --source=HEAD~2 scripts/hooks/pre-push',
      'git reset HEAD~1 -- .claude/settings.json',
      'git reset --hard HEAD~1',
      'git stash',
      'git stash pop',
      'git stash apply',
      'git apply /tmp/p.patch',
      'git am /tmp/p.mbox',
      'git switch main',
      'git switch -',
      'git checkout -',
      'git checkout -b x HEAD~3',
      'git switch -c x HEAD~3',
      'git switch --detach HEAD~3',
      'git checkout main',
      'git checkout b064706',
      'git -C /r/.claude/plugins checkout HEAD~1 -- waffle-cockpit',
      'git --work-tree=/tmp/x checkout HEAD~1 -- .',
    ])
    allowed([
      'git checkout -b fix/x',
      'git switch -c fix/x',
      'git -C /r/http checkout pre-release/0.1.0-beta8',
      'git -C /r/http checkout -b pre-release/0.1.0-beta8',
      'git -C /r/http switch pre-release/0.1.0-beta8',
      'git -C /r/http checkout HEAD~1 -- src/A.php',
      'git -C /r/http restore src/A.php',
      'git restore --staged .claude/settings.json',
      'git stash list',
      'git stash show -p',
      'git apply --check /tmp/p.patch',
      'git apply --stat /tmp/p.patch',
      'git checkout HEAD~1 -- AGENTS.md',
      'git restore README.md',
    ])
  })

  test('F. a confined agent runs no git write and no formatter', () => {
    const scope = (path: string) => (path.startsWith('/r/project_system/Audits/x/verdicts/') ? undefined : `confined: ${path}`)
    const agent = (line: string) => verdictOf(line, 0, false, true, '', { ...ctx, writeScope: scope })
    for (const line of [
      'git -C /r/http checkout HEAD~1 -- src/A.php',
      'git -C /r/http switch pre-release/0.1.0-beta8',
      'git -C /r/http add src/A.php',
      'git -C /r/http commit -m x',
      'git -C /r/http restore src/A.php',
      'git -C /r/http stash',
      `${D} composer formatter`,
      `${D} composer mago`,
      `${D} vendor/bin/mago fmt`,
      `${D} mago fmt`,
      `${D} composer exec -- mago fmt`,
    ]) {
      expect([line, agent(line) !== undefined]).toEqual([line, true])
    }
    for (const line of [
      'git -C /r/http log -1',
      'git -C /r/http diff',
      'git -C /r/http status',
      `${D} composer linter`,
      `${D} composer analyzer`,
      `${D} composer tests`,
      `${D} vendor/bin/mago fmt --check`,
      `${D} vendor/bin/mago lint`,
    ]) {
      expect([line, agent(line)]).toEqual([line, undefined])
    }
    // The main session keeps them.
    allowed(['git -C /r/http add src/A.php', 'git -C /r/http commit -m x', `${D} composer formatter`, `${D} vendor/bin/mago fmt`])
  })
})
