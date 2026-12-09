import { describe, expect, test } from 'claude-code/testing'

import { DYNAMIC, isSignTokenPath, PROCESS_INPUT, REDIRECT, simpleCommandsOf, verdictOf } from '../hooks/guard'

const HOME = '/h'
const ctx = { root: '/r', home: HOME, secretFiles: ['/r/workspace/.env', '/r/skeleton/.env'] }
const at = (line: string, releaseTag = '') => verdictOf(line, 0, false, true, releaseTag, ctx)

describe('the tokenizer reads a line as bash does', () => {
  test('a backslash-newline is deleted, inside a word too', () => {
    expect(simpleCommandsOf('wfl audit:si\\\ngn x')).toEqual([['wfl', 'audit:sign', 'x']])
    expect(simpleCommandsOf('git push \\\n  origin main')).toEqual([['git', 'push', 'origin', 'main']])
    expect(simpleCommandsOf("echo 'a\\\nb'")).toEqual([['echo', 'a\\\nb']])
    expect(simpleCommandsOf('echo "a\\\nb"')).toEqual([['echo', 'ab']])
  })

  test("quotes: '…', \"…\", $'…' and backslash escapes", () => {
    expect(simpleCommandsOf(`a 'x"y' "p\\$q" $'r\\x41\\n' \\$s "t\\u"`)).toEqual([['a', 'x"y', 'p$q', 'rA\n', '$s', 't\\u']])
  })

  test('expansions become DYNAMIC, $HOME stays, substitutions run as their own commands', () => {
    expect(simpleCommandsOf('wfl $a ${b} "$c" $1 $HOME ${HOME}')).toEqual([['wfl', DYNAMIC, DYNAMIC, DYNAMIC, DYNAMIC, '$HOME', '$HOME']])
    expect(simpleCommandsOf('git push origin $(echo 0.1.0-beta7)')).toEqual([['echo', '0.1.0-beta7'], ['git', 'push', 'origin', DYNAMIC]])
    expect(simpleCommandsOf('diff <(git push --tags) x')).toEqual([['git', 'push', '--tags'], ['diff', PROCESS_INPUT, 'x']])
    expect(simpleCommandsOf('tee >(git push --tags)')).toEqual([['git', 'push', '--tags'], ['tee', DYNAMIC]])
  })

  test('a redirection is its own word, also glued to the command', () => {
    expect(simpleCommandsOf('cat<.env')).toEqual([['cat', `${REDIRECT}<`, '.env']])
    expect(simpleCommandsOf('<.env cat')).toEqual([[`${REDIRECT}<`, '.env', 'cat']])
    expect(simpleCommandsOf('ls 2>/dev/null')).toEqual([['ls', `${REDIRECT}2>`, '/dev/null']])
    expect(simpleCommandsOf('echo "a<b"')).toEqual([['echo', 'a<b']])
  })

  test('a comment is dropped', () => {
    expect(simpleCommandsOf('ls # git push --tags')).toEqual([['ls']])
    expect(simpleCommandsOf('echo a#b')).toEqual([['echo', 'a#b']])
  })
})

describe('fail closed: the guarded commands refuse words the guard cannot read (S-AG-01, -03, -05, -06)', () => {
  test("each fix-check's bypass is refused", () => {
    for (const line of [
      // A backslash-newline inside a word.
      'wfl audit:si\\\ngn 0.1.0-beta8 S-X fix',
      'WFL_AUDIT_SIG\\\nNER=cockpit wfl audit:status',
      'rg --pr\\\ne sh foo',
      'cat workspace/.e\\\nnv',
      'gh workflow run release-wa\\\nve.yml -f tag=0.1.0-beta7 -f dry_run=false',
      'git push origin 0.1.0-be\\\nta7',
      'git push origin --ta\\\ngs',
      // Variables and substitutions.
      'a=audit:sign; wfl $a 0.1.0-beta8 S-X fix',
      'S=sign; python3 scripts/release-audit.py $S x',
      'p=scripts/release-audit.py; python3 $p sign x',
      'python3 scripts/release-audit$(echo .py) sign x',
      'V=WFL_AUDIT_SIGNER; export $V=cockpit',
      'T=WFL_AUDIT_SIGN_TOKEN; export $T=abc',
      'declare -x "$V=cockpit"',
      'printf -v "$V" cockpit',
      'printf -v WFL_AUDIT_SIGNER cockpit',
      'read WFL_AUDIT_SIGN_TOKEN < /tmp/t',
      'git push origin $(echo 0.1.0-beta7)',
      'git push origin `echo 0.1.0-beta7`',
      'git $(echo push) origin --tags',
      'g=git; $g push --tags',
      'git push "$R" main',
      'rg $(echo --pre) sh foo',
      'P=--pre; rg $P sh foo',
      'cat $(echo workspace/.env)',
      'cat `echo workspace/.env`',
      'F=workspace/.env; cat $F',
      'cat < "$F"',
      'W=release-wave.yml; gh workflow run $W -f tag=0.1.0-beta7 -f dry_run=false',
      'gh workflow run $(echo release-wave.yml) -f tag=0.1.0-beta7 -f dry_run=false',
      'gh $(echo workflow) run release-wave.yml',
      'docker exec $C cat .env',
      'docker exec waffle-dev $CMD',
      // Through eval, shells, xargs, env -S, source, find -exec, a here-doc fed to a shell.
      "bash -c 'git push origin feature'",
      "sh -c 'gh api repos/o/r/actions/workflows/release-wave.yml/dispatches -f ref=main'",
      'eval git push origin feature',
      'eval "$X"',
      "env -S 'git push origin feature'",
      'echo release-wave.yml | xargs gh workflow run -f tag=0.1.0-beta7 -f dry_run=false',
      'echo workspace/.env | xargs cat',
      'source /tmp/forge.sh',
      '. ./x.sh',
      'find . -name .env -exec cat {} \\;',
      "find . -exec git push origin {} \\;",
      "bash <<'EOF'\ngit push --tags\nEOF",
      'echo "git push --tags" | sh',
      'bash -s < /tmp/x',
      "alias p='git push --tags'",
      '{ git push --tags; }',
      'if true; then git push --tags; fi',
      '2>/dev/null git push --tags',
      'git push -n $X',
      'git tag -m x $T',
      'gh release create $T --notes x',
    ]) {
      expect([line, at(line) !== undefined]).toEqual([line, true])
    }
  })

  test('ordinary commands stay allowed', () => {
    for (const line of [
      'git log',
      'git log --oneline -12',
      'git -C x status',
      'git -C /r diff --stat HEAD~1',
      'rg -n foo',
      "rg -n 'foo$' src",
      'rg -n "foo$" src',
      'docker exec -w /waffle-commons/http waffle-dev composer tests',
      "docker exec waffle-dev sh -c 'php -v | head -1; php -m'",
      "set -e\ngit -C /r commit -F - <<'EOF'\nfix(cockpit): S-AG-03 follow-up\n\nCo-Authored-By: x\nEOF\ngit -C /r log -1",
      "python3 - <<'EOF'\nprint(1)\nEOF",
      'ls 2>/dev/null',
      'echo "$HOME"',
      'cat $HOME/notes.md',
      'echo $PATH',
      'export PATH="$PATH:/x"',
      'git push origin pre-release/0.1.0-beta8',
      "awk '{print $1}' f",
      "sed -n '$p' f",
      'bash scripts/list-components.sh',
      'wfl dod contracts',
      'X=$(git rev-parse HEAD) && echo "$X"',
      'printf "%s\\n" "$X"',
      'for c in a b; do echo "$c"; done',
      'gh pr view 12 --json number',
      "gh pr create --title x --body \"$(cat <<'EOF'\nbody\nEOF\n)\"",
      "git -C /r commit -m \"$(cat <<'EOF'\nfix: S-AG-03\nEOF\n)\"",
      'gh pr merge 12 --merge --body "$X"',
      'gh api repos/o/r/pulls/12',
      'gh workflow run ci.yml',
    ]) {
      expect([line, at(line)]).toEqual([line, undefined])
    }
  })
})

describe('sed writes and runs only through the words it is given (S-AG-03, -09)', () => {
  test('w, W and e with the file attached, or as a flag of s', () => {
    for (const line of [
      "sed -n '1w/tmp/x' f",
      "sed -n 's/a/b/w/tmp/x' f",
      "sed -n '/x/wout' f",
      "sed -n '$W/tmp/x' f",
      "sed -n 's/a/b/gw out' f",
      "sed -n '1e id' f",
      "sed -n 's/a/b/e' f",
      "sed -ne '1w /tmp/x' -e p f",
      "sed -n -e p -e '1w/tmp/x' f",
      "sed -n --expr='1w/tmp/x' f",
      "sed -n '1{w/tmp/x\n}' f",
      "sed -n '1!w/tmp/x' f",
    ]) {
      expect([line, at(line) !== undefined]).toEqual([line, true])
    }
    for (const line of ["sed -n '/ e /p' f", "sed -n '/wait/p' f", "sed -n 's/we/us/p' f", "sed -n '1,40p' f", "sed -n '/world/p' f", "sed -n '$p' f", "sed 's/a/b/g' f"]) {
      expect([line, at(line)]).toEqual([line, undefined])
    }
  })

  test("sed's r reads a file: a secret one is refused", () => {
    expect(at("sed 'r workspace/.env' f")).toContain('holds secrets')
  })
})

describe('secret reads: glued redirections, more stores, before the first scan (S-AG-05)', () => {
  test('a redirection glued to the reader', () => {
    for (const line of ['cat<workspace/.env', 'head<workspace/.env', '<workspace/.env cat', 'cat 0<workspace/.env']) {
      expect(at(line)).toContain('holds secrets')
    }
  })

  test('the stores the list missed', () => {
    for (const line of [
      'cat ~/.config/git/credentials',
      'cat ~/.ssh/my_key',
      'cat ~/.ssh/github',
      'cat ~/.cargo/credentials.toml',
      'cat ~/.cargo/credentials',
      'cat ~/.gem/credentials',
      'cat ~/.vault-token',
      'cat workspace/.envrc',
      'grep -f workspace/.env x',
    ]) {
      expect(at(line)).toContain('secret')
    }
    for (const line of ['cat ~/.ssh/known_hosts', 'cat ~/.ssh/config', 'cat ~/.ssh/id_ed25519.pub', 'cat ~/.ssh/github.pub']) {
      expect([line, at(line)]).toEqual([line, undefined])
    }
  })

  test('before the first scan, a recursive read in or around the umbrella is refused', () => {
    const early = (line: string) => verdictOf(line, 0, false, true, '', { root: '/r', home: HOME })
    for (const line of ['grep -r KEY /r/workspace', 'grep -r KEY .', 'grep -r KEY /']) {
      expect(early(line)).toContain('secret')
    }
    // Since 0.7.8 (decided 2026-12-05) a recursive search over a folder outside the umbrella is refused, scan or not.
    expect(early('grep -r KEY /tmp/elsewhere')).toContain('outside the umbrella')
    expect(early('grep KEY /tmp/elsewhere/a.txt')).toBeUndefined()
  })
})

describe('the release wave through gh api (S-AG-06)', () => {
  const API = 'repos/o/r/actions/workflows/release-wave.yml/dispatches'

  test('a LIVE dispatch through the REST endpoint is refused, in any spelling of POST and of its fields', () => {
    for (const line of [
      `gh api ${API} -XPOST -fref=main -finputs[tag]=0.1.0-beta7 -finputs[dry_run]=false`,
      `gh api ${API} -X POST -f ref=main -f 'inputs[tag]=0.1.0-beta7'`,
      `gh api --method=post /${API} --raw-field ref=main --raw-field=inputs[tag]=0.1.0-beta7 --field inputs[dry_run]=false`,
      `gh api ${API} -f ref=main -F 'inputs[dry_run]=@/tmp/x' -f inputs[tag]=0.1.0-beta7`,
      `gh api ${API} --input /tmp/body.json`,
      `gh api repos/o/r/actions/workflows/12345/dispatches -f ref=main -f inputs[tag]=0.1.0-beta7`,
      `gh api ${API} -f ref=feature -f inputs[tag]=0.1.0-beta7 -f inputs[dry_run]=true`,
      `gh api -iXPOST ${API} -fref=main`,
      `gh api https://api.github.com/${API} -f ref=main -f inputs[tag]=0.1.0-beta7`,
      'gh api repos/o/r/git/refs -f ref=refs/tags/0.1.0-beta7 -f sha=abc',
      'gh api repos/o/r/releases -f tag_name=0.1.0-beta7',
      `gh api graphql -f query='mutation { createRef(input: {}) { ref { name } } }'`,
    ]) {
      expect([line, at(line) !== undefined]).toEqual([line, true])
    }
    expect(at(`gh api ${API} -XPOST -fref=main -finputs[tag]=0.1.0-beta7 -finputs[dry_run]=false`)).toContain('release wave')
  })

  test('a dry run, the releaseTag, a read and another workflow pass', () => {
    expect(at(`gh api ${API} -f ref=main -f inputs[tag]=0.1.0-beta7 -f inputs[dry_run]=true`)).toBeUndefined()
    expect(at(`gh api ${API} -f ref=main -f inputs[tag]=0.1.0-beta8 -f inputs[dry_run]=false`, '0.1.0-beta8')).toBeUndefined()
    expect(at(`gh api ${API} -f ref=main -f inputs[tag]=0.1.0-beta7 -f inputs[dry_run]=false`, '0.1.0-beta8')).toBeDefined()
    expect(at('gh release create 0.1.0-beta8 --notes "$(cat n.md)"', '0.1.0-beta8')).toBeUndefined()
    expect(at('gh api repos/o/r/actions/workflows/ci.yml/dispatches -f ref=main')).toBeUndefined()
    expect(at('gh api repos/o/r/actions/workflows/release-wave.yml')).toBeUndefined()
    expect(at('gh api repos/o/r/releases/latest')).toBeUndefined()
    expect(at("gh api graphql -f query='{ viewer { login } }'")).toBeUndefined()
  })
})

describe("the /audit pane's token folder, in any spelling (S-AG-01)", () => {
  test('a shell command that names or reaches it is refused', () => {
    for (const line of [
      'mkdir -p /tmp/fake/.local/state/waffle-cockpit/sign-token{s,}',
      'd=waffle-cockpit; mkdir -p ~/.local/state/$d/sign-tokens',
      'mkdir -p ~/.lo""cal/state/x',
      "chmod 700 ~/.local/sta'te'/waffle-cockpit",
      'cp /tmp/t ~/.l*/s*/w*/s*/',
      'echo x > ~/.local/state/waffle-cockpit/sign-tokens/abc',
      'echo x | tee ~/.local/state/waffle-cockpit/sign-toke\\\nns/abc',
      'd=$(pwd); mkdir -p "$d/x"',
      'd=~/.local/state/waffle-cockpit; mkdir -p "$d/sign-tokens"',
      'd=/h/.local/state/waffle-cockpit; mkdir -p "$d/x"',
      'echo x > "$F"',
      "python3 -c \"import os; os.makedirs(os.path.expanduser('~/.local/state/waffle-cockpit/sign-tokens'))\"",
      "node -e \"require('fs').mkdirSync(process.env.HOME + '/.local/state/waffle-cockpit/sign-tokens')\"",
      "php -r \"mkdir(getenv('HOME').'/.local/state/waffle-cockpit/sign-tokens');\"",
      "python3 - <<'EOF'\nimport os\nos.makedirs(os.path.expanduser('~/.local/state/waffle-cockpit/sign-tokens'))\nEOF",
      "cat > /tmp/f.py <<'EOF'\nopen('/h/.local/state/waffle-cockpit/sign-tokens/x', 'w')\nEOF",
      'WFL_AUDIT_SIGN_SESSION=x wfl audit:status',
      'export WFL_AUDIT_SIGN_SESSION=x',
    ]) {
      expect([line, at(line) !== undefined]).toEqual([line, true])
    }
  })

  test('the Read, Write and Edit check reads the path normalised and in any case', () => {
    for (const path of [
      '/h/.local/state/waffle-cockpit/sign-tokens/abc',
      '/h/.local/state/waffle-cockpit//sign-tokens/abc',
      '/h/.local/state/waffle-cockpit/./sign-tokens/abc',
      '/h/.local/state/x/../waffle-cockpit/sign-tokens',
      '/h/.LOCAL/STATE/Waffle-Cockpit/Sign-Tokens/abc',
    ]) {
      expect(isSignTokenPath(path)).toBe(true)
    }
    expect(isSignTokenPath('/r/.claude/plugins/waffle-cockpit/hooks/guard.ts')).toBe(false)
    expect(isSignTokenPath('/r/docs/design-tokens.md')).toBe(false)
  })
})
