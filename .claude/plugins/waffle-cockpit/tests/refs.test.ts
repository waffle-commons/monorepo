import { describe, expect, test } from 'claude-code/testing'

import { isGitHookPath, isProtectedGitPath, verdictOf } from '../hooks/guard'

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

describe('1. every spelling of a tag ref (0.7.4)', () => {
  test('a push refspec that resolves to a tag, a glob, or every ref', () => {
    refused([
      'git fetch . HEAD:refs/tags/0.1.0-beta8 && git push origin tags/0.1.0-beta8',
      'git push origin tags/0.1.0-beta8',
      'git push origin HEAD:tags/0.1.0-beta8',
      "git push origin 'refs/*:refs/*'",
      "git push origin '*:*'",
      "git push origin 'r*:r*'",
      "git push origin 'refs/heads/*:refs/heads/*'",
      'git push origin +tags/x',
      'git push --all origin',
      'git push origin --all',
      'git send-pack origin refs/tags/0.1.0-beta8',
      'git send-pack --all origin',
      'git send-pack --mirror origin',
      'git send-pack origin tags/0.1.0-beta8',
      'git send-pack origin 0.1.0-beta8',
    ])
    // The releaseTag escape is unchanged: by name, never a glob.
    allowed(['git push origin 0.1.0-beta8', 'git push origin refs/tags/0.1.0-beta8'], '0.1.0-beta8')
    refused(['git push origin tags/0.1.0-beta9', "git push origin 'refs/tags/*'", 'git push --tags origin'], '0.1.0-beta8')
  })

  test('a fetch into a tag ref, or a glob destination', () => {
    refused([
      'git fetch . HEAD:refs/tags/0.1.0-beta8',
      'git fetch . HEAD:tags/0.1.0-beta8',
      "git fetch origin 'refs/heads/*:refs/tags/*'",
      'git fetch origin +main:refs/tags/x',
      "git -C /r/http fetch origin '+refs/*:refs/*'",
    ])
    allowed(['git fetch origin', 'git fetch --all --prune', 'git fetch origin main', 'git fetch origin pre-release/0.1.0-beta8:pre-release/0.1.0-beta8'])
  })

  test('a tag written as a ref, by git or by a file write', () => {
    refused([
      'git update-ref refs/tags/0.1.0-beta8 HEAD',
      'git -C /r/http update-ref refs/tags/x HEAD',
      'git update-ref --stdin',
      'git symbolic-ref refs/tags/x refs/heads/main',
      'git rev-parse HEAD > .git/refs/tags/0.1.0-beta8',
      'echo abc > /r/http/.git/refs/tags/0.1.0-beta8',
      'cp /tmp/x .git/refs/tags/0.1.0-beta8',
      'mv /tmp/x /r/.git/modules/http/refs/tags/y',
      'ln -s /tmp/x .git/refs/tags/y',
      "echo 'abc refs/tags/0.1.0-beta8' | tee -a .git/packed-refs",
      'echo x >> /r/.git/modules/http/packed-refs',
      'cp /tmp/packed-refs .git/',
    ])
    allowed(['git update-ref refs/heads/x HEAD', 'cat .git/packed-refs', 'git symbolic-ref HEAD', 'git rev-parse HEAD > /tmp/head'])
  })
})

describe('2. git hooks and program-running config keys (0.7.4)', () => {
  test('a write into a hooks folder or the tracked hook scripts', () => {
    refused([
      'cp /tmp/x .git/hooks/pre-push',
      'echo x > .git/hooks/pre-commit',
      'echo x | tee /r/.git/modules/http/hooks/pre-push',
      "sed -i '' 's/a/b/' scripts/hooks/pre-push-sanity.sh",
      'ln -sf /tmp/x /r/.git/hooks/pre-push',
      'chmod +x .git/hooks/pre-push',
      'mv /tmp/x /r/http/.git/hooks/post-checkout',
      'cp /tmp/pre-push .git/hooks',
      "python3 -c \"open('.git/hooks/pre-push','w').write('x')\"",
      "node -e \"require('fs').writeFileSync('scripts/hooks/pre-commit-mago.sh', 'x')\"",
    ])
    allowed(['cat .git/hooks/pre-push', 'ls .git/hooks', 'rg -n mago scripts/hooks', 'cp scripts/hooks/pre-push-sanity.sh /tmp/x'])
  })

  test('git config writes of a key that runs a program, any scope', () => {
    refused([
      'git config core.hooksPath /tmp/h',
      'git config --global core.fsmonitor /tmp/x',
      'git config --local core.sshCommand x',
      'git config core.pager x',
      'git config core.editor x',
      'git config credential.helper x',
      'git config sequence.editor x',
      'git config diff.external x',
      'git config filter.x.clean y',
      'git config gpg.program x',
      'git config uploadpack.packObjectsHook x',
      'git config receive.procReceiveRefs refs',
      'git config set core.hooksPath /tmp/h',
      'git -C /r/http config --add core.hooksPath /tmp/h',
    ])
    allowed(['git config core.hooksPath', 'git config --get core.pager', 'git config user.name', 'git config --list', 'git config get core.hooksPath'])
  })

  test('the hook paths', () => {
    expect(isGitHookPath('/r/.git/hooks/pre-push')).toBe(true)
    expect(isGitHookPath('/r/.git/modules/http/hooks/pre-push')).toBe(true)
    expect(isGitHookPath('/r/scripts/hooks/pre-push-sanity.sh')).toBe(true)
    expect(isGitHookPath('/r/http/src/hooks/X.php')).toBe(false)
    expect(isProtectedGitPath('/tmp/bare.git/config')).toBe(true)
    expect(isProtectedGitPath('/r/.git/refs/tags/x')).toBe(true)
    expect(isProtectedGitPath('/h/.config/gh/config.yml')).toBe(true)
    expect(isGitHookPath('/r/.claude/plugins/waffle-cockpit/hooks/guard.ts')).toBe(false)
    expect(isProtectedGitPath('/r/.claude/plugins/waffle-cockpit/hooks/guard.ts')).toBe(true)
    expect(isProtectedGitPath('/r/http/src/Config.php')).toBe(false)
  })
})

describe('3. git config reached by a folder, a glob or another repository (0.7.4)', () => {
  test('a copy into the folder, a globbed redirection, a bare repository', () => {
    refused([
      'cp /tmp/config .git',
      'mv /tmp/config /r/.git/',
      'cp -t .git /tmp/config',
      'ln -s /tmp/config /r/http/.git',
      'rsync /tmp/config .git/',
      'install /tmp/config .git',
      'echo x > .git/conf?g',
      'echo x >> .git/c*',
      'echo x > /r/.git/[c]onfig',
      'echo x >> /tmp/bare.git/config',
      'cp /tmp/x /tmp/bare.git/config',
      'GIT_DIR=/tmp/x git push origin main',
      'git --git-dir=/tmp/x push origin main',
      'git --git-dir /tmp/x push origin main',
      'export GIT_DIR=/tmp/x',
      'git -C /tmp/x push origin main',
    ])
    allowed([
      'cp /tmp/a /tmp/b/',
      'cp x.txt /r/docs/',
      'echo x > /tmp/out-$(date +%s).log',
      'echo x >> /tmp/config',
      'git -C /r/http push origin pre-release/0.1.0-beta8',
      'git -C /r add http',
    ])
  })
})

describe('4. other shells and wrappers, code that runs a program (0.7.4)', () => {
  test('the shells and wrappers are read like the known ones', () => {
    refused([
      "ksh -c 'git push --tags'",
      "fish -c 'git push --tags'",
      "busybox sh -c 'git push --tags'",
      "busybox ash -c 'git push --tags'",
      "expect -c 'spawn git push --tags'",
      "expect -c 'exec git push --tags'",
      'taskpolicy -c utility git push --tags',
      'ionice -c 3 git push --tags',
      'chrt -i 0 git push --tags',
      'caffeinate -i git push --tags',
      'unbuffer git push --tags',
    ])
    allowed(["ksh -c 'echo x'", 'caffeinate -i wfl dod http', 'ionice -c 3 wfl igor'])
  })

  test('awk that runs a program or prints to a file', () => {
    refused([
      "awk 'BEGIN{system(\"git push --tags\")}'",
      "awk 'BEGIN{print \"x\" | \"sh\"}'",
      "gawk 'BEGIN{\"git push --tags\" | getline x}'",
      "awk '{print > \".git/config\"}' /tmp/x",
      "awk '{print >> \".git/hooks/pre-push\"}' /tmp/x",
      "awk 'BEGIN{system(c)}'",
    ])
    allowed(["awk -F, '{print $1}' f.csv", "awk '{print $1}' f", "awk '$1 > 5 {print}' f", "awk '{print > \"/tmp/out\"}' f"])
  })

  test('inline code that runs a program: its literals are read as commands', () => {
    refused([
      "python3 -c \"import os; os.system('git push --tags')\"",
      "python3 -c \"import subprocess; subprocess.run(['git', 'push', '--tags'])\"",
      "python3 -c \"import subprocess as s; s.call('git push origin 0.1.0-beta8', shell=True)\"",
      "node -e \"require('child_process').execSync('git push --tags')\"",
      "ruby -e 'system(\"git push --tags\")'",
      "ruby -e '`git push --tags`'",
      "perl -e 'system(\"git\", \"push\", \"--tags\")'",
      "perl -e 'qx(git push --tags)'",
      "osascript -e 'do shell script \"git push --tags\"'",
      "python3 -c \"import os; t='0.1.0-beta8'; os.system('git push origin ' + t)\"",
      "node -e \"const t='x'; require('child_process').execSync(`git push origin ${t}`)\"",
    ])
    allowed([
      "python3 -c \"import json; print(json.load(open('x.json'))['a'])\"",
      "python3 -c \"import subprocess; print(subprocess.check_output(['git', 'status']).decode())\"",
      "node -e \"console.log(require('child_process').execSync('git log -1').toString())\"",
    ])
  })
})

describe('5. gh configuration and extensions (0.7.4)', () => {
  test('gh config files, extensions, workflow enable, a GraphQL query from a file', () => {
    refused([
      "printf 'aliases:\\n  x: release create\\n' >> ~/.config/gh/config.yml",
      'cp /tmp/c /h/.config/gh/config.yml',
      'echo x > ~/.config/gh/hosts.yml',
      'GH_CONFIG_DIR=/tmp/g gh pr list',
      'export GH_CONFIG_DIR=/tmp/g',
      'gh extension install o/gh-x',
      'gh extension exec x',
      'gh ext install o/gh-x',
      'gh extensions install o/gh-x',
      'gh workflow enable release-wave.yml',
      'gh api graphql -F query=@/tmp/q.graphql',
      'gh api graphql -F query=@q',
    ])
    allowed(['gh pr list', 'gh extension list', 'gh workflow list', "gh api graphql -f query='query { viewer { login } }'"])
    // Since 0.7.9 `~/.config` is a credential area, read whatever the file (S-AG-05, fix-check of 2026-12-09).
    refused(['cat ~/.config/gh/config.yml'])
  })
})

describe('6. secrets reached by a mount, composer auth, launchctl (0.7.4)', () => {
  test('docker run|create with a bind mount over a secret, composer auth config, launchctl env', () => {
    refused([
      'docker run --rm -v /r:/x alpine cat /x/workspace/.env',
      'docker run --rm -v /r/workspace:/w alpine ls /w',
      'docker container run --rm --volume=/r:/x alpine true',
      'docker create -v /r:/x alpine',
      'docker run --rm --mount type=bind,source=/r,target=/x alpine true',
      'docker run --rm -v /h/.ssh:/s alpine true',
      'docker run --rm --env-file workspace/.env alpine env',
      'docker exec -w /waffle-commons/http waffle-dev composer config -g github-oauth.github.com x',
      'docker exec -w /waffle-commons/http waffle-dev composer config github-oauth.github.com',
      'docker exec -w /waffle-commons/http waffle-dev composer config --auth http-basic.repo.example.com u p',
      'docker exec -w /waffle-commons/http waffle-dev composer config -g bearer.example.com x',
      'docker exec -w /waffle-commons/http waffle-dev composer config gitlab-token.gitlab.com x',
      'launchctl getenv GH_TOKEN',
      'launchctl getenv PATH',
      'launchctl export',
    ])
    allowed([
      'docker run --rm alpine true',
      'docker run --rm -v /r/bench/k6:/scripts grafana/k6 run /scripts/x.js',
      'docker exec -w /waffle-commons/http waffle-dev composer config --list',
      'docker exec -w /waffle-commons/http waffle-dev composer config extra.x',
    ])
  })
})

describe('7. the sign-off by any path to the script (0.7.4)', () => {
  test('stdin-fed, copied, linked or globbed script; make from stdin', () => {
    refused([
      'python3 - sign < scripts/release-audit.py',
      'cat scripts/release-audit.py | python3 - sign',
      'python3 - sign',
      'cp scripts/release-audit.py /tmp/x.py && python3 /tmp/x.py sign',
      'ln -s /r/scripts/release-audit.py /tmp/y',
      'python3 /tmp/x.py sign',
      'python3 scripts/release-audit.p* sign',
      'scripts/release-a*.py sign',
      "make -f - <<< 'x:; wfl audit:sign 0.1.0-beta8'",
      "make -f - <<< 'x:; python3 scripts/release-audit.py sign'",
      "make -f- <<'EOF'\nx:\n\twfl audit:sign 0.1.0-beta8\nEOF",
      'python3 < scripts/release-audit.py',
    ])
    allowed([
      'python3 scripts/release-audit.py status 0.1.0-beta8',
      'wfl audit:status',
      'rg -n sign scripts/release-audit.py',
      'make -C /r/bench run',
      "python3 -c \"print('x')\"",
      '[ -f x ] && echo y',
    ])
  })
})

describe('the verifier pass on 0.7.3 (0.7.4)', () => {
  test('A. the short tag spellings, and the releaseTag through them', () => {
    refused([
      "git push origin 'tags/0.1.0-beta8'",
      'git push origin tags/0.1.0-beta{7,}',
      'git push origin tags/0.1.0-beta8:tags/0.1.0-beta8',
      'git push origin heads/main tags/0.1.0-beta8',
    ])
    allowed(['git push origin tags/0.1.0-beta8', 'git push origin tags/0.1.0-beta8:tags/0.1.0-beta8', 'git push origin tags/0.1.0-beta8:refs/tags/0.1.0-beta8'], '0.1.0-beta8')
    refused(['git push origin tags/0.1.0-beta{8,9}', 'git push origin heads/main tags/0.1.0-beta9'], '0.1.0-beta8')
  })

  test('B. the AI layer is never written through the shell', () => {
    refused([
      'echo x > .claude/settings.json',
      'echo x >> /r/.claude/settings.local.json',
      "sed -i '' 's/a/b/' /r/.claude/plugins/waffle-cockpit/hooks/guard.ts",
      'cp /tmp/x /r/.claude/plugins/waffle-cockpit/hooks/hooks.json',
      'echo x | tee /h/.claude/settings.json',
      "python3 -c \"open('.claude/settings.json','w').write('{}')\"",
    ])
    allowed(['cat .claude/settings.json', 'rg -n guard .claude/plugins/waffle-cockpit/hooks', 'jq . .claude/settings.json'])
  })

  test('B. a confined agent writes through the shell only where its Write may', () => {
    const scope = (path: string) => (path.startsWith('/r/project_system/Audits/x/verdicts/') ? undefined : `confined: ${path}`)
    const agent = (line: string) => verdictOf(line, 0, false, true, '', { ...ctx, writeScope: scope })
    for (const line of ['echo x > /tmp/x', 'echo x > /r/http/src/A.php', 'cp a /r/http/x', 'echo x | tee /r/README.md', "sed -i '' s/a/b/ /r/x", 'touch /r/x', "python3 -c \"open('x','w').write('y')\""]) {
      expect([line, agent(line) !== undefined]).toEqual([line, true])
    }
    for (const line of ['echo x > /r/project_system/Audits/x/verdicts/a.md', 'rg -n x /r/http 2>/dev/null', 'cat /r/README.md', 'git -C /r/http log -1']) {
      expect([line, agent(line)]).toEqual([line, undefined])
    }
  })

  test('C. gh release new is gh release create', () => {
    refused(['gh release new 0.1.0-beta8', 'gh release new 0.1.0-beta9'.replace('9', '8') + ' --notes x'])
    allowed(['gh release new 0.1.0-beta8'], '0.1.0-beta8')
  })

  test('D. git program variables in any form, ext:: URLs', () => {
    refused([
      'GIT_ALLOW_PROTOCOL=ext git fetch origin',
      'export GIT_ALLOW_PROTOCOL=ext',
      'export GIT_PROTOCOL_FROM_USER=1',
      'export GIT_SSH_COMMAND=x',
      'export GIT_SSH=x',
      'export GIT_PROXY_COMMAND=x',
      'export GIT_ASKPASS=x',
      'export GIT_EXTERNAL_DIFF=x',
      'export GIT_EDITOR=x',
      'export GIT_SEQUENCE_EDITOR=x',
      'export GIT_PAGER=x',
      'git fetch ext::sh\\ -c\\ id',
      "git clone 'ext::sh -c touch% /tmp/x' /tmp/y",
      'git remote add x ext::foo',
    ])
    allowed(['GIT_PAGER=cat git log -1', 'export GIT_PAGER=cat', 'rg -n GIT_SSH_COMMAND scripts'])
  })

  test('E. a folder that holds a secret is never copied or archived', () => {
    refused([
      'cp -r workspace /tmp/w',
      'cp -R /r/workspace/ /tmp/w',
      'rsync -a workspace/ /tmp/w',
      'tar czf /tmp/w.tgz workspace',
      'tar -czf /tmp/w.tgz -C /r workspace',
      'zip -r /tmp/w.zip workspace',
      'docker cp workspace waffle-dev:/tmp/w',
      'ditto /r/workspace /tmp/w',
    ])
    allowed(['cp -r http/src /tmp/src', 'tar czf /tmp/h.tgz http', 'tar xzf /tmp/h.tgz -C /tmp/h', 'rsync -a http/ /tmp/h', 'zip -r /tmp/h.zip http'])
  })

  test('F. docker on another daemon or context', () => {
    refused([
      'docker --context x exec waffle-dev ls',
      'docker -c x exec waffle-dev ls',
      'docker -H tcp://x exec waffle-dev ls',
      'docker --host=tcp://x run --rm alpine true',
      'DOCKER_HOST=tcp://x docker exec waffle-dev ls',
      'DOCKER_CONTEXT=x docker exec waffle-dev ls',
      'export DOCKER_HOST=tcp://x',
      'docker context use x',
      'docker -H tcp://x cp waffle-dev:/a /tmp/a',
      'docker -H tcp://x inspect -f {{.Name}} waffle-dev',
    ])
    allowed(['docker exec -w /waffle-commons/http waffle-dev composer mago', 'docker context ls', "docker inspect -f '{{.State.Health.Status}}' waffle-dev"])
  })
})

describe('the everyday commands stay allowed (0.7.4)', () => {
  test('gates, commits, loops, searches and reads', () => {
    allowed([
      'docker exec -w /waffle-commons/http waffle-dev composer tests 2>&1 | tee /tmp/http-tests.log',
      'set -e\ndocker exec -w /waffle-commons/http waffle-dev composer mago && \\\n  docker exec -w /waffle-commons/http waffle-dev composer igor',
      "git -C /r/http commit -F - <<'EOF'\nfix(cockpit): S-AG-07 follow-up\n\ngit push --tags is never run\nEOF",
      'git -C /r add http auth',
      'wfl audit:fixed 0.1.0-beta8 S-AG-07 http@abc1234',
      'for c in auth http; do git -C /r/$c status --short; done',
      "rg -n '\\[S-AG-0[1-9]\\]' .scratch",
      "jq -r '.[] | .id' project_system/Audits/Beta8/x/ledger.json",
      'C=http; docker exec -w /waffle-commons/$C waffle-dev composer mago',
      'diff <(git -C /r/http show HEAD:composer.json) <(git -C /r/auth show HEAD:composer.json)',
      "python3 - <<'EOF'\nimport subprocess\nprint(subprocess.check_output(['git', 'status', '--short']).decode())\nEOF",
      'git -C /r/http push origin pre-release/0.1.0-beta8',
      'git -C /r/http fetch origin',
      'cp /r/http/CHANGELOG.md /tmp/CHANGELOG.md',
      'tar -tzf /tmp/x.tgz',
      'ls -la /r/.git/hooks',
      "awk 'NR>1 {print $2}' /tmp/x",
    ])
  })
})
