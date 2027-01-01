import { describe, expect, test } from 'claude-code/testing'

import { composerScriptTableOf, gitFoldersOf, verdictOf } from '../hooks/guard'

const HTTP = {
  formatter: ['vendor/bin/mago fmt'],
  linter: ['vendor/bin/mago lint'],
  analyzer: ['vendor/bin/mago analyze'],
  guard: ['vendor/bin/mago guard'],
  igor: ['vendor/bin/igor-php .'],
  phpunit: ['vendor/bin/phpunit --log-junit var/data/phpunit-coverage/junit.xml --coverage-html var/data/phpunit-coverage'],
  benchmark: ['Composer\\Config::disableProcessTimeout', 'vendor/bin/phpbench run --report=default_report --output=waffle_html --retry-threshold=10'],
  mago: ['@formatter', '@linter', '@analyzer', '@guard'],
  tests: ['@phpunit'],
  scan: ['@mago', '@tests'],
  ci: ['@mago', '@tests', 'composer audit', 'vendor/bin/psalm --taint-analysis'],
  evil: ['git push --tags'],
  sneaky: ['@evil'],
  callable: ['App\\Evil::run'],
  env: ['@putenv PHPRC=/tmp/x', 'vendor/bin/phpunit'],
  viaphp: ['@php vendor/bin/phpunit'],
  viacomposer: ['@composer config scripts.x "git push --tags"'],
  loop: ['@loop'],
  edited: null,
}
const tables: Record<string, Readonly<Record<string, readonly string[] | null>>> = { '/r/http': HTTP }
const ctx = {
  root: '/r',
  home: '/h',
  secretFiles: ['/r/workspace/.env', '/r/skeleton/.env'],
  composerScripts: (dir: string) => tables[dir],
  umbrellaBranch: 'pre-release/0.1.0-beta8',
  realPathOf: (path: string) => ({ '/r/workspace/vendor/waffle-commons/http/..': '/r', '/tmp/umbrella-link': '/r' } as Record<string, string>)[path],
}
const at = (line: string, releaseTag = '') => verdictOf(line, 0, false, true, releaseTag, ctx)
const allowed = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag)]).toEqual([line, undefined])
}
const refused = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag) !== undefined]).toEqual([line, true])
}
const D = 'docker exec -w /waffle-commons/http waffle-dev'

describe('the skeptic pass on 0.7.5 (0.7.6)', () => {
  test('1a. composer config writes nothing; reads stay', () => {
    refused([
      `${D} composer config scripts.x 'git push --tags'`,
      `${D} composer config scripts.tests 'cat .env'`,
      `${D} composer config --global process-timeout 0`,
      `${D} composer config -g bin-dir /tmp`,
      `${D} composer config --file /tmp/c.json name x`,
      `${D} composer config --unset scripts.tests`,
      `${D} composer config repositories.x vcs https://x`,
      `${D} composer config extra.x 1`,
      `${D} composer config allow-plugins.x true`,
      `${D} composer config vendor-dir /tmp`,
      `${D} composer config --editor`,
      `${D} composer config -e`,
      `${D} composer config --json extra.x '{}'`,
      `${D} composer --no-interaction config scripts.x y`,
      `${D} composer global config scripts.x y`,
    ])
    allowed([`${D} composer config --list`, `${D} composer config -l`, `${D} composer config vendor-dir`, `${D} composer config name`, `${D} composer config --absolute bin-dir`])
  })

  test('1b. an undocumented script runs only when its tracked body is itself allowed', () => {
    refused([
      `${D} composer evil`,
      `${D} composer sneaky`,
      `${D} composer run-script evil`,
      `${D} composer callable`,
      `${D} composer env`,
      `${D} composer viacomposer`,
      `${D} composer loop`,
      `${D} composer edited`,
      `${D} composer nope`,
    ])
    allowed([
      `${D} composer benchmark`,
      `${D} composer phpunit`,
      `${D} composer run-script benchmark`,
      `${D} composer viaphp`,
      `${D} composer scan`,
      `${D} composer ci`,
      `${D} composer tests`,
      `${D} composer mago`,
      'docker exec -w /waffle-commons/auth waffle-dev composer tests',
    ])
    // A documented script whose working body differs from the tracked one is refused too.
    const changed = { ...ctx, composerScripts: () => ({ tests: null }) }
    expect(verdictOf(`${D} composer tests`, 0, false, true, '', changed)).toBeDefined()
  })

  test('1c. the script table reads the working body against the tracked one', () => {
    const working = '{"scripts": {"a": "x", "b": ["@a", "y"], "c": "new", "d": "z"}}'
    const tracked = '{"scripts": {"a": "x", "b": ["@a", "y"], "c": "old"}}'
    expect(composerScriptTableOf(working, tracked)).toEqual({ a: ['x'], b: ['@a', 'y'], c: null, d: null })
    expect(composerScriptTableOf(working, undefined)).toEqual({ a: null, b: null, c: null, d: null })
    expect(composerScriptTableOf('{"scripts": {"a": {"x": 1}}}', '{"scripts": {"a": {"x": 1}}}')).toEqual({ a: null })
    expect(composerScriptTableOf('not json', undefined)).toBeUndefined()
    expect(composerScriptTableOf('{"name": "x"}', '{}')).toEqual({})
  })

  test('2. the umbrella merges and pulls only the documented forms', () => {
    refused([
      'git merge b064706',
      'git merge 0.1.0-beta7',
      'git merge HEAD~3',
      'git merge @{u}',
      'git merge FETCH_HEAD',
      'git merge .',
      'git merge --no-ff feature/x',
      'git merge -X theirs main',
      'git merge -s ours main',
      'git pull origin b064706',
      'git pull origin 0.1.0-beta7',
      'git pull . HEAD~1',
      'git pull origin feature/x',
      'git pull evil',
      'git cherry-pick b064706',
      'git revert HEAD',
      'git rebase main',
      'git rebase -i HEAD~3',
      'git -C /r cherry-pick x',
      'git -C /tmp/umbrella-link merge b064706',
    ])
    allowed([
      'git pull --rebase',
      'git pull',
      'git pull --ff-only',
      'git pull --rebase origin',
      'git merge --no-ff main',
      'git merge --no-ff origin/main',
      'git merge --no-ff pre-release/0.1.0-beta8',
      'git merge --no-ff origin/pre-release/0.1.0-beta8',
      'git merge --no-ff -m "merge main" main',
      'git merge --abort',
      'git rebase --continue',
      'git rebase --abort',
      'git -C /r/http merge b064706',
      'git -C /r/http pull origin main',
      'git -C /r/http rebase main',
      'git -C /r/http cherry-pick b064706',
    ])
    const onTopic = { ...ctx, umbrellaBranch: 'ai/x' }
    expect(verdictOf('git merge --no-ff origin/ai/x', 0, false, true, '', onTopic)).toBeUndefined()
    expect(verdictOf('git merge --no-ff origin/ai/y', 0, false, true, '', onTopic)).toBeDefined()
  })

  test('3. docker exec passes only the documented environment variables', () => {
    refused([
      `docker exec -w /waffle-commons/http -e PHPRC=/tmp/x waffle-dev composer tests`,
      `docker exec -w /waffle-commons/http -e PHP_INI_SCAN_DIR=/tmp waffle-dev composer tests`,
      `docker exec -e LD_PRELOAD=/tmp/x.so waffle-dev composer tests`,
      `docker exec -e LD_LIBRARY_PATH=/tmp waffle-dev composer tests`,
      `docker exec -e COMPOSER=evil.json waffle-dev composer tests`,
      `docker exec -e COMPOSER_HOME=/tmp waffle-dev composer tests`,
      `docker exec -e GIT_DIR=/tmp waffle-dev git status`,
      `docker exec -e HOME=/tmp waffle-dev composer tests`,
      `docker exec -e XDG_CONFIG_HOME=/tmp waffle-dev composer tests`,
      `docker exec --env PHPRC=/tmp waffle-dev composer tests`,
      `docker exec --env=PHPRC=/tmp waffle-dev composer tests`,
      `docker exec --env-file /tmp/e waffle-dev composer tests`,
      `docker exec -e XDEBUG_MODE waffle-dev composer tests`,
      `docker exec -e FOO=1 waffle-dev composer tests`,
      `docker exec -e REDIS_DSN=redis://evil.example:6379 waffle-dev composer tests`,
    ])
    allowed([
      'docker exec -w /waffle-commons/http -e XDEBUG_MODE=off waffle-dev vendor/bin/phpunit --filter Foo',
      'docker exec -e XDEBUG_MODE=coverage -w /waffle-commons/http waffle-dev composer tests',
      'docker exec --env XDEBUG_MODE=off waffle-dev composer tests',
      'docker exec --env=XDEBUG_MODE=off waffle-dev composer tests',
      'docker exec -e IGOR_VERSION=0.11.0 -w /waffle-commons/http waffle-dev composer igor',
      'docker exec -e WFL_CHECK_JOBS=1 waffle-dev composer tests',
      'docker exec -e REDIS_DSN=redis://127.0.0.1:6399 -w /waffle-commons/cache waffle-dev composer tests',
      'docker exec -e DB_NAME=waffle_test_x -w /waffle-commons/data waffle-dev composer tests',
    ])
  })

  test('G. a zsh glob group spells a protected word', () => {
    refused([
      'cat workspace/.e(n)v',
      'cat /r/workspace/.e(n|x)v',
      'cat ~/.np(m)rc',
      'cat ~/.config/gh/host(s).yml',
      'git push origin ta(g)s/0.1.0-beta8',
      'git push origin (refs/tags|x)/0.1.0-beta8',
      'gh workflow run release-wa(v)e.yml',
      'rg --pr(e) x .',
      'rg --pr? x .',
      'cat workspace/.en?',
    ])
    allowed(['git log --oneline -1', "git commit -m 'fix(cockpit): x'", 'echo $(date)', 'git log HEAD^', "rg -n 'a(b|c)' src", '(git status)', 'f() { git status; }'])
  })

  test('H. composer by path and php code built from literals', () => {
    refused([
      `${D} php /usr/bin/composer evil`,
      `${D} php composer.phar config scripts.x y`,
      `${D} /usr/local/bin/composer evil`,
      `${D} php -d memory_limit=-1 /usr/local/bin/composer exec -- cat .env.local`,
      `${D} php -r 'file_put_contents(".claude/set"."tings.json", "{}");'`,
      `node -e "require('fs').writeFileSync('.claude/plu' + 'gins/waffle-cockpit/hooks/guard.ts', '')"`,
      `python3 -c "open('.git/ho' 'oks/pre-push', 'w').write('x')"`,
    ])
    allowed([`${D} php /usr/bin/composer tests`, `${D} php vendor/bin/phpunit`, `node -e "console.log('a' + 'b')"`, `${D} php -r 'echo "a"."b";'`])
  })

  test('I. a confined agent formats, fixes, installs and releases nothing', () => {
    const scope = (path: string) => (path.startsWith('/r/project_system/Audits/x/verdicts/') ? undefined : `confined: ${path}`)
    const agent = (line: string) => verdictOf(line, 0, false, true, '', { ...ctx, writeScope: scope })
    for (const line of [
      'wfl mago http',
      'wfl dod http',
      'wfl fmt http',
      'wfl run http composer formatter',
      `${D} vendor/bin/mago lint --fix`,
      `${D} vendor/bin/mago analyze --fix`,
      `${D} mago lint --fix --format-after-fix`,
      `${D} composer require x/y`,
      `${D} composer update`,
      `${D} composer remove x/y`,
      'git -C /r/http branch -f main HEAD~1',
      'git -C /r/http branch x',
      'git -C /r/http tag 0.1.0-beta9',
      'git -C /r/http push origin pre-release/0.1.0-beta8',
      'gh pr merge 12 --merge',
    ]) {
      expect([line, agent(line) !== undefined]).toEqual([line, true])
    }
    for (const line of ['wfl test http', 'wfl igor', `${D} vendor/bin/mago lint`, `${D} composer config --list`, 'git -C /r/http branch', 'git -C /r/http branch --show-current', 'git -C /r/http tag -l', 'gh pr view 12']) {
      expect([line, agent(line)]).toEqual([line, undefined])
    }
    allowed(['git -C /r/http branch x', 'git -C /r/http push origin pre-release/0.1.0-beta8', `${D} composer update --lock`])
  })

  test('J. a git folder is judged where it really is; submodule foreach reads its command', () => {
    refused([
      'git -C /r/workspace/vendor/waffle-commons/http/.. checkout b064706',
      'git -C /tmp/umbrella-link checkout HEAD~1 -- .claude/settings.json',
      'git -C /tmp/umbrella-link push origin --tags',
      "git submodule foreach 'git push --tags'",
      "git submodule foreach 'cat .env'",
      'git submodule foreach --recursive git push origin --tags',
      "git submodule foreach 'git -C $toplevel checkout HEAD~1 -- .claude'",
      "git submodule foreach 'git -C .. checkout b064706'",
    ])
    allowed([
      "git submodule foreach 'git fetch origin && git switch main && git pull --ff-only'",
      "git submodule foreach 'git status --short'",
      'git submodule foreach git log -1 --oneline',
      'git -C /r/workspace/vendor/waffle-commons/http status',
      'git submodule status',
    ])
    expect(gitFoldersOf('git -C http status && git -C /tmp/x log', '/r')).toEqual(['/r/http', '/tmp/x'])
    expect(gitFoldersOf('ls', '/r')).toEqual([])
  })

  test('K. the umbrella still switches to no other revision', () => {
    refused(['git switch main', 'git checkout main', 'git checkout -b x main'])
    allowed(['git -C /r/http switch main', 'git switch -c ai/x'])
  })
})
