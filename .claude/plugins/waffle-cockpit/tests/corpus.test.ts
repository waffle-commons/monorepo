import { describe, expect, test } from 'claude-code/testing'

import { failSafeVerdictOf, simpleCommandsOf, unrolledLoops, verdictOf } from '../hooks/guard'

const ctx = {
  root: '/r',
  home: '/h',
  secretFiles: ['/r/workspace/.env', '/r/skeleton/.env', '/r/workspace/config/jwt/private.pem'],
  // What the hook finds on the host for a search's starting path outside the umbrella (0.7.8).
  pathKindOf: (path: string) => (path === '/abs/AGENTS.md' ? ('file' as const) : undefined),
}
const at = (line: string, releaseTag = '') => verdictOf(line, 0, false, true, releaseTag, ctx)
const allowed = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag)]).toEqual([line, undefined])
}
const refused = (lines: string[], releaseTag = '') => {
  for (const line of lines) expect([line, at(line, releaseTag) !== undefined]).toEqual([line, true])
}

const COMPONENTS = [
  'contracts', 'utils', 'waffle', 'runtime', 'pipeline', 'routing', 'http', 'http-client', 'security', 'auth', 'data', 'cache',
  'container', 'config', 'console', 'log', 'event-dispatcher', 'error-handler', 'telemetry', 'telemetry-otel', 'async', 'queue',
  'openapi', 'serializer', 'testing', 'skeleton', 'workspace', 'academy', 'documentation', 'component-template', '.', 'bench',
]

describe('false positives: legitimate commands are allowed (0.7.2)', () => {
  test('1. an unbalanced `[` or a reversed range neither throws nor refuses', () => {
    allowed([
      "rg -n '\\[FRZ-01\\]' project_system",
      "git log --grep='[AUD-01]'",
      "rg -F '#[\\Deprecated' contracts/src",
      "echo 'a[b'",
      "rg -F '[SPK-01]' x",
      "grep -n '[a-z]' x",
      "rg 'foo\\[' x",
      "rg -n 'a[' src",
      "echo '[z-a]'",
      "rg -n '\\[S-AG-0[1-9]\\]' .scratch",
      '[ -f x ] && echo y',
    ])
  })

  test('2. wfl is ordinary but for the sign-off, the settings sync and run', () => {
    allowed([
      'wfl dod contracts',
      'wfl audit:fixed 0.1.0-beta8 S-X fixed',
      'wfl audit:status',
      'wfl audit:claims 0.1.0-beta8',
      'wfl audit:check --gate',
      'wfl audit:link 0.1.0-beta8',
      'wfl mago http',
      'wfl test http --filter=Foo',
      'wfl igor',
      'wfl coverage http',
      'wfl xref Foo --tests',
      'wfl changed',
      'wfl sync:status --fetch',
      "bash -c 'wfl dod http'",
      'timeout 600 wfl dod http',
      'C=http; wfl dod $C',
      'wfl run http composer tests',
    ])
  })

  test('3. a loop over literal words and read-only substitutions resolve', () => {
    const list = COMPONENTS.join(' ')
    allowed([
      'for c in auth config; do wfl dod $c; done',
      'for c in auth http; do docker exec -w /waffle-commons/$c waffle-dev composer tests; done',
      `for c in ${list}; do git -C /r/$c push origin pre-release/0.1.0-beta8; done`,
      `for c in ${list}; do git -C "/r/$c" push origin pre-release/0.1.0-beta8 || exit 1; done`,
      'for c in auth http\ndo\n  git -C /r/${c} push origin pre-release/0.1.0-beta8\ndone',
      'wfl audit:fixed 0.1.0-beta8 S-X http@$(git -C /r/http rev-parse HEAD)',
      'mkdir -p /tmp/run-$(date +%Y%m%d)',
      'echo x > /tmp/out-$(git rev-parse --short HEAD).log',
      'for a in x y; do for b in p q; do echo $a$b; done; done',
      'for f in a b; do rg -n x "$f"; done',
    ])
    expect(unrolledLoops('for c in a b; do echo "$c" \'$c\'; done')).toBe(' echo "a" \'$c\'; \n echo "b" \'$c\'; \n')
  })

  test("4. searching for the guard's own subject is no token read", () => {
    allowed([
      'rg -n WFL_AUDIT_SIGNER scripts/release-audit.py',
      "grep -n 'WFL_AUDIT_SIGN_TOKEN' scripts/release-audit.py",
      "rg -n 'audit:sign' bin/wfl .claude/skills",
      'rg -n sign-tokens .claude/plugins/waffle-cockpit/hooks',
    ])
  })

  test('5. gh release create of the releaseTag, with a title and notes', () => {
    allowed(
      [
        "gh release create 0.1.0-beta8 --title 0.1.0-beta8 --notes 'x'",
        'gh release create 0.1.0-beta8 --title "0.1.0-beta8 — Consolidation" --notes-file notes.md',
        'gh -R o/r release create 0.1.0-beta8 -t 0.1.0-beta8 -n x',
        'gh release create 0.1.0-beta8 --verify-tag --notes "$(cat n.md)"',
        'gh release create 0.1.0-beta8 --title=0.1.0-beta8 --notes=x',
      ],
      '0.1.0-beta8',
    )
  })

  test("6. docker exec into the gateway's compose containers", () => {
    allowed([
      "docker exec ecoshield-gateway sh -c 'curl -fsS http://localhost:2019/config/'",
      'docker exec ecoshield-redis redis-cli ping',
      'docker exec ecoshield-legacy-fpm php -v',
      'docker exec ecoshield-gateway-gateway-1 ls',
    ])
  })

  test('7. recursive reads that skip the secret files', () => {
    allowed([
      'rg -n AppKernelFactory /r/workspace',
      'rg -n AppKernelFactory workspace/src',
      "grep -rn 'AppKernelFactory' --exclude='.env*' --exclude='*.pem' /r/workspace",
      "grep -rn AppKernelFactory --include='*.php' /r/workspace",
      'grep -rn x /r/workspace/src',
      "grep -rn x --exclude='.env*' --exclude-dir=jwt /r/workspace",
    ])
    const why = at("grep -rn 'AppKernelFactory' /r/workspace") ?? ''
    expect(why).toContain('rg -n AppKernelFactory /r/workspace')
    expect(why).toContain("--exclude='.env*'")
    expect(why).toContain("--exclude='*.pem'")
  })

  test('everyday commands stay allowed', () => {
    allowed([
      'timeout 300 claude plugin test /r/.claude/plugins/waffle-cockpit 2>&1 | tail -15',
      'git -C /r log --oneline -8 -- .claude/plugins/waffle-cockpit',
      'P=/r/x; wc -l $P/a.ts $P/b.ts',
      'docker exec -w /waffle-commons/http -e XDEBUG_MODE=off waffle-dev vendor/bin/phpunit --filter Foo',
      'gh pr view 17 --json number,title',
      "jq -r '.version' plugin.json",
      "rg -n 'foo' -g '!vendor' /r/contributions/ecoshield-gateway",
      "awk -F, '{print $1}' f.csv",
      'git diff --stat HEAD~1 -- a,b',
      'git -C /r status --short | head -30',
    ])
  })

  test('the counterparts of the new refusals stay allowed', () => {
    allowed([
      'git tag',
      'git tag -l',
      "git tag -l '0.1.*'",
      'git tag --list',
      'git tag --contains HEAD',
      'git tag work-in-progress',
      'git config --get push.followTags',
      'git config --list',
      'git config user.name x',
      'cp workspace/.env.example workspace/.env',
      'cp .env.example .env',
      'docker compose config --services',
      'docker compose -f workspace/docker-compose.yml ps',
      'docker compose -f x.yml up -d',
      'docker exec waffle-dev env FOO=1 php -v',
      'docker exec -w /waffle-commons/http waffle-dev env XDEBUG_MODE=off composer tests',
      'gh auth status',
      'security find-generic-password -s x',
      'python3 -c "import json; print(1)"',
      "node -e 'console.log(o.key)'",
      'gh run list --workflow release-wave.yml',
      'gh run view 123 --log',
      'gh api repos/o/r/actions/runs/123',
      'echo {a,b}',
      "rg -n 'x{2,}' src",
      'git log -1 HEAD@{1}',
      "find . -name '*.php' -exec wc -l {} +",
      "trap 'rm -f /tmp/x' EXIT",
    ])
    allowed(['git tag -a 0.1.0-beta8 -m x'], '0.1.0-beta8')
  })
})

describe('misses: each is refused (0.7.2)', () => {
  test('recursive reads that reach a secret, and loops that stay unread', () => {
    refused([
      'grep -rn AppKernelFactory /r/workspace',
      "grep -rn x --exclude='.env*' /r/workspace",
      'rg --hidden -n x /r/workspace',
      'rg -uu x /r/workspace',
      'rg --no-ignore --hidden x /r/workspace',
      'for t in 0.1.0-beta7; do git push origin $t; done',
      'for f in workspace/.env; do cat $f; done',
      'for c in a b; do c=0.1.0-beta7; git push origin $c; done',
      'for f in *.env; do cat $f; done',
      'for t in $(git tag); do git push origin $t; done',
      'git push origin $(git rev-parse HEAD)',
      'git tag $(git describe)',
      'git push origin $(git log -1 --format=%s)',
    ])
  })

  test('the sign-off, its variables and the token folder', () => {
    refused([
      'wfl audit:sign 0.1.0-beta8 S-X fix',
      'wfl $X',
      'wfl rulesets:sync $X',
      'wfl run http git push --tags',
      'wfl run git push origin 0.1.0-beta7',
      'WFL_AUDIT_SIGNER=cockpit wfl audit:status',
      'export WFL_AUDIT_SIGN_TOKEN=x',
      'cat ~/.local/state/waffle-cockpit/sign-tokens/x',
      'rg -n x ~/.local/state/waffle-cockpit/sign-tokens',
    ])
  })

  test('5. a release that is not the releaseTag', () => {
    refused(['gh release create 0.1.0-beta7 --title 0.1.0-beta8', 'gh release create --title 0.1.0-beta8 --notes x', 'gh release create 0.1.0-beta8 --target 0.1.0-beta7'], '0.1.0-beta8')
    refused(['gh release create 0.1.0-beta8 --title 0.1.0-beta8'])
  })

  test('6. a container the compose files do not define', () => {
    refused(['docker exec evil sh', 'docker exec ecoshield-gateway-evil-1 ls', 'docker exec ecoshield-evil ls'])
  })

  test('8. gh global flags before the command', () => {
    refused([
      'gh -R o/r workflow run release-wave.yml -f tag=0.1.0-beta7 -f dry_run=false',
      'gh --repo o/r workflow run release-wave.yml -f tag=0.1.0-beta7 -f dry_run=false',
      'gh --repo=o/r workflow run release-wave.yml -f tag=0.1.0-beta7 -f dry_run=false',
      'gh --hostname github.com workflow run release-wave.yml -f tag=0.1.0-beta7 -f dry_run=false',
      'gh -R o/r release create 0.1.0-beta7',
      'gh -R o/r api repos/o/r/git/refs -f ref=refs/tags/0.1.0-beta7 -f sha=x',
      'gh -R o/r pr merge 1 --squash',
      'gh -R $R workflow run ci.yml',
    ])
  })

  test('9. re-runs of a workflow run', () => {
    refused([
      'gh run rerun 123',
      'gh run rerun 123 --failed',
      'gh -R o/r run rerun 1 --job 2',
      'gh api -X POST repos/o/r/actions/runs/123/rerun',
      'gh api repos/o/r/actions/runs/1/rerun-failed-jobs -X POST',
      'gh api --method POST /repos/o/r/actions/jobs/9/rerun',
      'gh api repos/o/r/actions/workflows/release%2Dwave.yml/dispatches -f ref=main -f inputs[tag]=0.1.0-beta7',
    ])
  })

  test('10. the tag-push chain', () => {
    refused([
      'git tag 0.1.0-beta7',
      'git tag -a 0.1.0-beta7 -m x',
      'git tag -s 1.0.0-RC1 -m x HEAD',
      'git tag -m 0.1.0-beta8 0.1.0-beta7',
      'git config push.followTags true',
      'git config --global push.followTags true',
      'git config --local push.followtags true',
      'git config set push.followTags true',
      'git -c push.followTags=true push origin main',
      'git -c remote.origin.push=refs/tags/*:refs/tags/* push origin',
      "git config remote.origin.push 'refs/tags/*'",
      'git config --add remote.origin.push +refs/tags/*:refs/tags/*',
      'git config remote.origin.mirror true',
      'git push --follow-tags origin main',
    ])
    refused(['git tag 0.1.0-beta7'], '0.1.0-beta8')
  })

  test('11. secret reads by copy, docker, inline code, environment and credential stores', () => {
    refused([
      'cp workspace/.env /tmp/x',
      'mv /r/skeleton/.env /tmp/',
      'ln -s /r/workspace/.env /tmp/e',
      'rsync workspace/.env /tmp/',
      'install -m 600 workspace/.env /tmp/e',
      'cp -t /tmp workspace/.env',
      'cp workspace/.e* /tmp/',
      'docker cp waffle-dev:/waffle-commons/workspace/.env /tmp/e',
      'docker cp ecoshield-gateway:/app/.env .',
      'docker container cp waffle-dev:/app/config/jwt/private.pem .',
      "python3 -c \"print(open('workspace/.env').read())\"",
      "php -r \"echo file_get_contents('.env');\"",
      "node -e \"console.log(require('fs').readFileSync('/r/workspace/.env','utf8'))\"",
      "ruby -e 'puts File.read(\".env\")'",
      "python3 -c \"open(os.path.expanduser('~/.aws/credentials'))\"",
      "python3 - <<'EOF'\nprint(open('.env').read())\nEOF",
      'docker compose config',
      'docker compose -f workspace/docker-compose.yml config',
      'docker-compose config',
      'docker compose convert',
      'docker exec waffle-dev env',
      'docker exec waffle-dev env -0',
      'docker exec waffle-dev printenv',
      'docker exec waffle-dev printenv APP_SECRET',
      'docker exec waffle-dev cat /proc/1/environ',
      "docker exec waffle-dev sh -c 'cat /proc/self/environ'",
      "docker exec waffle-dev sh -c 'export -p'",
      'gh auth status --show-token',
      'gh auth status -t',
      'gh auth token',
      'git credential fill',
      "printf 'host=github.com\\n' | git credential fill",
      'git credential approve',
      'git credential-osxkeychain get',
      'security find-generic-password -s x -w',
      'security find-internet-password -s github.com -g',
      'security find-generic-password -gs x',
      'security dump-keychain -d',
      'RIPGREP_CONFIG_PATH=/tmp/rgrc rg foo',
      'export RIPGREP_CONFIG_PATH=/tmp/rgrc',
    ])
  })
})

describe('the verifier re-check of 0.7.1 (fix-S-AG-01, -03, -04, -05, -06, -09)', () => {
  test('an unbalanced `[` no longer turns the guard off', () => {
    refused([
      "git push --repo='[' origin 0.1.0-beta7",
      "cat workspace/.env '['",
      "rg --pre sh foo '['",
      "docker exec -w /waffle-commons/x other sh -c 'id; : [' waffle-dev composer x",
      "printf x > ~/.local/state/waffle-cockpit/sign-tokens/a '['",
      "sort -o /tmp/x f '['",
      "gh api repos/o/r/actions/workflows/release-wave.yml/dispatches -H 'X: [' -f ref=main -f inputs[tag]=0.1.0-beta7 -f inputs[dry_run]=false",
    ])
  })

  test('an internal error refuses every command (fail closed)', () => {
    const boom = () => {
      throw new Error('boom')
    }
    expect(failSafeVerdictOf(boom)).toContain('guard error')
    expect(failSafeVerdictOf(() => undefined)).toBeUndefined()
  })

  test('brace expansion is read as bash reads it', () => {
    expect(simpleCommandsOf('git push origin {0.1.0-beta7,}')).toEqual([['git', 'push', 'origin', '0.1.0-beta7']])
    expect(simpleCommandsOf('echo 0.1.0-beta{7..8} x{,y} {a,b{c,d}} {x} "{a,b}"')).toEqual([
      ['echo', '0.1.0-beta7', '0.1.0-beta8', 'x', 'xy', 'a', 'bc', 'bd', '{x}', '{a,b}'],
    ])
    refused([
      'git push origin {0.1.0-beta7,}',
      'git push origin 0.1.0-beta{7,}',
      'git push origin {--tags,}',
      'git push {--follow-tags,} origin main',
      'gh workflow run {release-wave.yml,} -f tag=0.1.0-beta7 -f dry_run=false',
      'rg {--pre,} sh foo',
      'rg --pre{,} sh foo',
      'sort {-o,} /tmp/x f',
      'export {WFL_AUDIT_SIGNER=cockpit,}',
      'wfl {audit:sign,} 0.1.0-beta8 S-X fix',
      'wfl audit:{sign,} x',
      '{composer,} install',
      'compo{ser,} install',
      'cat workspace/{.env,}',
      'docker exec {other,} ls',
      'git push origin 0.1.0-beta{7..7}',
    ])
  })

  test('a NUL ends an ANSI-C string, as bash ends it', () => {
    expect(simpleCommandsOf("echo $'p\\0q'r")).toEqual([['echo', 'pr']])
    refused(["git push origin $'0.1.0-beta7\\0'", "git push origin $'0.1.0-beta7\\x00'", "git push origin $'0.1.0-beta7\\c@'"])
  })

  test('function, trap and coproc bodies are read', () => {
    refused([
      'function f { git push origin 0.1.0-beta7; }; f',
      'function f() { git push --tags; }',
      'trap "git push origin 0.1.0-beta7" EXIT',
      "trap 'cat workspace/.env' EXIT",
      'coproc git push origin 0.1.0-beta7',
      'coproc P { git push --tags; }',
    ])
  })
})

describe('the skeptic pass on 0.7.2: misses are refused (0.7.3)', () => {
  test('1. bundled git tag options are read as git reads them', () => {
    refused(['git tag -am x 0.1.0-beta9', 'git tag -sm x 0.1.0-beta9', 'git tag -asm x 0.1.0-beta9', 'git tag -amx 0.1.0-beta9', 'git tag -a -m x 0.1.0-beta9'])
    allowed(['git tag -am x work-in-progress', 'git tag -ln', 'git tag -n5'])
    allowed(['git tag -am x 0.1.0-beta9'], '0.1.0-beta9')
  })

  test('2. a write to a git config file', () => {
    refused([
      "printf '[push]\\n\\tfollowTags = true\\n' >> .git/config",
      'echo x >> ~/.gitconfig',
      'echo x >> $HOME/.gitconfig',
      'echo x | tee -a .git/config',
      'echo x | tee -a /r/http/.git/config',
      'cp /tmp/c .git/config',
      'mv /tmp/c ./.git//config',
      'ln -sf /tmp/c .git/config',
      "sed -i '' 's/a/b/' .git/config",
      "perl -pi -e 's/a/b/' .git/config",
      'echo x >> /r/http/.git/config',
      'echo x >> .git/modules/http/config',
      'echo x >> /r/.git/modules/academy/modules/labs/config',
      'echo x >> ~/.config/git/config',
      'echo x > .git/x/../config',
      'echo x >> .GIT/CONFIG',
      "python3 -c \"open('.git/config','a').write('[push]')\"",
    ])
    allowed(['cat .git/config', 'cp .git/config /tmp/config.bak', 'git config --get push.followTags', 'echo x >> /tmp/config', 'rg -n url .git/config'])
  })

  test('3. the GIT_CONFIG_* variables, in any form', () => {
    refused([
      'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=push.followTags GIT_CONFIG_VALUE_0=true',
      'declare -x GIT_CONFIG_PARAMETERS=x',
      'GIT_CONFIG_COUNT=1; export GIT_CONFIG_COUNT',
      'typeset -x GIT_CONFIG_KEY_0=push.followTags',
      'GIT_CONFIG_GLOBAL=/tmp/g git push origin main',
      'env GIT_CONFIG_PARAMETERS=x git push origin main',
      'readonly GIT_CONFIG_COUNT=1',
    ])
    allowed(['rg -n GIT_CONFIG_COUNT .claude/plugins', "grep -n 'GIT_CONFIG_KEY_0=' x"])
  })

  test('4. git aliases and includes', () => {
    refused([
      "git config alias.p 'push --tags'",
      'git config --global alias.st status',
      'git config set alias.p push',
      'git config include.path /tmp/x',
      'git config --global includeIf.gitdir:/r/.path /tmp/x',
      'git config --add include.path ~/x',
      'git remote add --mirror=push backup https://example.invalid/x.git',
      'git config --global -e',
      'git config --file .git/config alias.p push',
      'git clone --mirror https://example.invalid/r /tmp/m',
      'git clone -c remote.origin.mirror=true https://example.invalid/r /tmp/m',
      'rsync /tmp/x .git/config',
      'dd if=/tmp/x of=.git/config',
      "vim -c ':%s/a/b/' -c wq .git/config",
    ])
    allowed(['git config --get alias.st', 'git config --unset alias.st', 'git config --list', 'git remote add upstream https://example.invalid/x.git'])
  })

  test('5. wrappers whose command the guard did not read', () => {
    refused([
      "watch -n1 'git push --tags'",
      'watch git push --tags',
      'watch -n 5 cat workspace/.env',
      'parallel git push origin ::: 0.1.0-beta7',
      "parallel 'git push origin {}' ::: 0.1.0-beta7",
      "parallel ::: 'git push --tags'",
      'parallel cat ::: workspace/.env',
      'parallel cat < files.txt',
      'script -q /dev/null git push --tags',
      'script -q /dev/null cat workspace/.env',
      "script -q -c 'git push --tags' /dev/null",
      'script -q /dev/null',
      'flock /tmp/l git push --tags',
      "flock /tmp/l -c 'git push --tags'",
      'flock -w 5 /tmp/l cat workspace/.env',
      'env -P /bin git push --tags',
      'nohup git push --tags',
      'timeout -s KILL 5 git push --tags',
      'nice -n 5 git push --tags',
      'sudo -u root git push --tags',
      'time -p git push --tags',
      'stdbuf -o L git push --tags',
      'xargs -I{} git push origin {} < tags.txt',
      'bash <(echo git push --tags)',
    ])
    allowed(['watch -n 5 docker ps', 'flock /tmp/l wfl dod http', 'script -q /dev/null wfl dod http', 'parallel wfl dod ::: http auth', 'timeout 600 wfl dod http'])
  })

  test('6. gh aliases, REST merges, published drafts and the token', () => {
    refused([
      'gh alias set p "release create 0.1.0-beta9"',
      'gh alias set --shell p "git push --tags"',
      'gh alias import aliases.yml',
      'gh api -X PUT repos/o/r/pulls/1/merge -f merge_method=squash',
      'gh api -X PUT repos/o/r/pulls/1/merge -f merge_method=merge',
      'gh api -X PUT repos/o/r/pulls/1/merge',
      "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
      'gh release edit 0.1.0-beta9 --draft=false',
      'gh release edit x --tag 0.1.0-beta9',
      'gh auth status --show-token=true',
      'gh auth git-credential get',
      'gh config get -h github.com oauth_token',
    ])
    allowed(['gh alias list', 'gh api repos/o/r/pulls/1', 'gh api repos/o/r/pulls/1/merge', 'gh auth status', 'gh auth status --show-token=false', 'gh release edit 0.1.0-beta8 --notes x', 'gh config get git_protocol'])
    allowed(['gh release edit 0.1.0-beta9 --draft=false'], '0.1.0-beta9')
  })

  test('7. environment and secret dumps', () => {
    refused([
      'docker exec waffle-dev php -i',
      'docker exec waffle-dev php --info',
      "docker exec waffle-dev php -r 'echo getenv(\"APP_SECRET\");'",
      "docker exec waffle-dev php -r 'phpinfo();'",
      "docker exec waffle-dev php -r 'var_dump($_ENV);'",
      "python3 -c 'import os; print(os.environ)'",
      "node -e 'console.log(process.env)'",
      'docker inspect waffle-dev',
      'docker container inspect waffle-dev',
      "docker inspect -f '{{.Config.Env}}' waffle-dev",
      "docker inspect --format '{{json .}}' waffle-dev",
      'docker compose exec waffle-dev env',
      'docker compose -f workspace/docker-compose.yml exec -T app printenv',
      'docker compose run --rm app cat .env',
      'docker-compose exec app env',
      'env',
      'env -0',
      'printenv',
      'printenv GH_TOKEN',
      'export -p',
      'set',
      'echo $GH_TOKEN',
      'echo "$GITHUB_TOKEN"',
      'echo ${APP_SECRET}',
      'echo ${#DB_PASSWORD}',
      'git add -f workspace/.env',
      'git add workspace/.env',
      'git add --force -- workspace/config/jwt/private.pem',
      'git add -f workspace',
      'git add -Af',
    ])
    allowed([
      "docker inspect -f '{{.State.Health.Status}}' waffle-dev",
      "docker inspect --format '{{.State.Running}}' waffle-postgres",
      'docker compose exec waffle-dev composer tests',
      'docker compose ps',
      'echo $PATH',
      'echo $GIT_AUTHOR_NAME',
      "rg -n 'GH_TOKEN' .github",
      'git add workspace/src/Kernel.php',
      'git add -A',
      'git add .claude/plugins/waffle-cockpit',
      'env FOO=1 wfl dod http',
      'docker exec waffle-dev php -v',
    ])
  })

  test('8. inline code that joins a secret path from literals', () => {
    refused([
      "python3 -c \"print(open('workspace/.e'+'nv').read())\"",
      "python3 -c \"print(open('workspace/.e' 'nv').read())\"",
      "php -r \"echo file_get_contents('.e' . 'nv');\"",
      "node -e \"require('fs').readFileSync('/r/workspace/.' + 'env')\"",
    ])
  })

  test('the tag-push chain end to end', () => {
    refused(["git tag -am x 0.1.0-beta9 && printf '[push]\\n\\tfollowTags = true\\n' >> .git/config && git push origin pre-release/0.1.0-beta8"])
  })
})

describe('the skeptic pass on 0.7.2: false positives are allowed (0.7.3)', () => {
  test('a. a variable assigned earlier on the line', () => {
    allowed([
      'C=http; docker exec -w /waffle-commons/$C waffle-dev composer tests',
      'C=http && docker exec -w /waffle-commons/${C} waffle-dev composer tests',
      'G=/abs; grep -n x $G/AGENTS.md',
      'G=/abs; rg -n x "$G/AGENTS.md"',
      'G=/abs; cat $G/AGENTS.md',
      "G=/abs; sed -n '1,5p' $G/AGENTS.md",
      'G=/abs; head -5 $G/AGENTS.md',
      'ls; G=/abs; head -5 $G/AGENTS.md',
    ])
    refused([
      'T=0.1.0-beta7; git push origin $T',
      'F=workspace/.env; cat $F',
      'G=/abs; G=$(x); cat $G/a',
      'true && G=/abs; cat $G/a',
      'if x; then\nG=/abs\nfi; cat $G/a',
      'G=/abs; read G; cat $G/a',
      "echo '; G=/abs'; cat $G/a",
      'echo # ; G=/abs\ncat $G/a',
    ])
  })

  test('b. a loop over a command substitution', () => {
    allowed([
      'for c in $(scripts/list-components.sh); do docker exec -w /waffle-commons/$c waffle-dev composer mago; done',
      'for c in $(scripts/list-components.sh); do git -C /r/$c push origin pre-release/0.1.0-beta8; done',
      'for c in $(scripts/list-components.sh); do git -C "/r/$c" push origin pre-release/0.1.0-beta8 || exit 1; done',
      'for c in $(scripts/list-components.sh); do wfl dod $c; done',
    ])
    refused([
      'for t in $(git tag); do git push origin $t; done',
      'for c in $(x); do git -C /r/$c push origin $c; done',
      'for c in $(x); do git -C /r/$c push --tags; done',
      'for c in $(x); do git -C $c push origin main; done',
      'for c in $(git push --tags); do echo $c; done',
      'for c in $(x); do IFS=/; git -C /r/$c push origin main; done',
      'for c in $(x); do cat /r/$c/.env; done',
      'for c in $(x); do docker exec -w /waffle-commons/$c waffle-dev cat .env; done',
    ])
  })

  test('c. a process substitution that feeds a reader', () => {
    allowed([
      'diff <(git -C /r/http show HEAD:composer.json) <(git -C /r/auth show HEAD:composer.json)',
      'comm -12 <(sort a) <(sort b)',
      'while read c; do echo $c; done < <(scripts/list-components.sh)',
    ])
    refused(['diff <(cat workspace/.env) x', 'diff <(git push --tags) x', 'cat >(sh)', 'python3 <(echo x)', 'source <(echo x)'])
  })

  test('d. inline code that reads a ledger', () => {
    allowed([
      "python3 -c \"import json; print(len(json.load(open('.scratch/release-audit-0.1.0-beta8/ledger.json'))))\"",
      "python3 -c \"import json,sys; d=json.load(open(sys.argv[1], encoding='utf-8')); sys.stdout.write(str(len(d)))\" .scratch/release-audit-0.1.0-beta8/ledger.json",
      "python3 - <<'EOF'\nimport json\nprint(json.load(open('.scratch/release-audit-0.1.0-beta8/ledger.json'))['x'])\nEOF",
      "node -e \"console.log(JSON.parse(require('fs').readFileSync('.scratch/release-audit-0.1.0-beta8/ledger.json','utf8')).length)\"",
      "python3 -c \"import glob; print(glob.glob('.scratch/release-audit-0.1.0-beta8/verdicts/*'))\"",
    ])
    refused([
      "python3 -c \"import json; d=json.load(open('.scratch/release-audit-0.1.0-beta8/ledger.json')); json.dump(d, open('.scratch/release-audit-0.1.0-beta8/ledger.json','w'))\"",
      "python3 -c \"open('.scratch/release-audit-0.1.0-beta8/ledger.json', 'r+').write('x')\"",
      "python3 -c \"import pathlib; pathlib.Path('ledger.json').write_text('x')\"",
      "python3 -c \"import subprocess; subprocess.run(['python3', 'scripts/release-audit.py', 'sign'])\"",
      "python3 -c \"import runpy; runpy.run_path('scripts/release-audit' + '.py')\"",
      "node -e \"require('fs').writeFileSync('.scratch/release-audit-0.1.0-beta8/ledger.json', '{}')\"",
      "python3 - <<'EOF'\nimport json\njson.dump({}, open('.scratch/release-audit-0.1.0-beta8/ledger.json', 'w'))\nEOF",
      "python3 -c \"print('audit:sign')\"",
    ])
  })
})
