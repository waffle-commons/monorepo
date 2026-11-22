import { describe, expect, test } from 'claude-code/testing'

import { failSafeVerdictOf, simpleCommandsOf, unrolledLoops, verdictOf } from '../hooks/guard'

const ctx = {
  root: '/r',
  home: '/h',
  secretFiles: ['/r/workspace/.env', '/r/skeleton/.env', '/r/workspace/config/jwt/private.pem'],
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
