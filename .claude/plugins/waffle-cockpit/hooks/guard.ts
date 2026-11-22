/**
 * The Bash guard: the few rules a glob permission rule cannot express,
 * because they need the command's words rather than its prefix.
 *
 * - PHP tooling runs in Docker, never on the host (CLAUDE.md).
 * - `git submodule update --remote` is never a "sync" (AGENTS.md §6).
 * - Release tags are live: pushing one, or creating a GitHub release, fires
 *   the LIVE release wave (AGENTS.md §6). The one exception is the version the
 *   person names in the `releaseTag` option: pushed by name, never in bulk,
 *   forced or deleted. A `v` prefix, or moving or deleting a release tag, is
 *   always refused.
 * - Pushes are never forced: `-f`, `--force`, `--force-with-lease` or a `+`
 *   refspec (AGENTS.md §6).
 * - A push deletes a remote ref only through `--delete`, the spelling the
 *   permission rules ask the person about: `:ref`, `-d`, a prefix such as
 *   `--del`, and `--prune` are refused (AGENTS.md §6).
 * - Push options are read as git reads them: a short cluster's letters (`-uf`
 *   is `-u -f`) and the long option a prefix expands to (`--tag` is `--tags`,
 *   `--m` is `--mirror`).
 * - Merges are merge commits: a squash or rebase merge orphans the gitlink the
 *   release wave checks (AGENTS.md §6).
 * - No `cd` / `pushd` / `popd` on the host: the Bash tool's working directory
 *   persists and is shared with the person's `!` commands, so every path is
 *   absolute (`git -C`, `docker exec -w`). Inside the container it is harmless.
 * - A heredoc's start line never ends in `\`: the continuation joins the next
 *   line to the command and the heredoc swallows the wrong text (it ate a commit
 *   subject once). One heredoc command per line, chained with `set -e`.
 * - Secret files (`.env`, keys, certificates' private halves, the credential
 *   stores in the home folder) are never read through the shell: a Read deny
 *   rule does not cover `cat`. The rule reads a word after a redirection
 *   (`cat <.env`), a glob that matches one (`cat .e*`), and a recursive reader
 *   (`grep -r`, `rg -uu`, `git grep --no-index`) rooted at a folder that holds one.
 * - Allow-listed readers never run a program or write a file: `rg --pre`,
 *   `git fetch --upload-pack`, `git grep -O`, `git diff --output`, an exec key
 *   in `git -c`, `sort -o`, `uniq <in> <out>`, `sed` `w`/`e` and `sed -n -i`.
 * - `docker exec` reaches only the containers this repository's compose files
 *   define, never `--privileged`.
 * - The release wave is dispatched (`gh workflow run release-wave.yml`) as an
 *   explicit dry run, or LIVE only for the `releaseTag` version.
 * - A release audit's decisions are the maintainer's: `wfl audit:sign`, and the
 *   script behind it, are never Claude's to run, whatever wraps them; Claude
 *   never sets the pane's `WFL_AUDIT_SIGNER` or `WFL_AUDIT_SIGN_TOKEN`, never
 *   touches the pane's token folder, never writes a ledger through the shell,
 *   and never names either in inline code (the release-audit skill). The
 *   person decides in /audit, or types it in their own terminal.
 *
 * The guard only ever denies. Everything it lets through still meets the
 * permission rules in .claude/settings.json. It is a guard rail, not a sandbox:
 * it reads words, and a determined program can still spell around it.
 */

/** PHP tools that must run inside `waffle-dev`. */
const HOST_PHP = new Set(['php', 'composer', 'phpunit', 'mago', 'igor-php', 'pie'])

/**
 * Words that run the command after them, each with its options that take a separate value
 * (`nice -n 5`, `env -u NAME`, `timeout -s KILL 60`). An option that holds its value (`-n5`,
 * `--adjustment=5`, `-oL`) is one word.
 */
const WRAPPERS: Readonly<Record<string, ReadonlySet<string>>> = {
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
  command: new Set(),
  exec: new Set(['-a']),
  time: new Set(['-f', '--format', '-o', '--output']),
  nohup: new Set(),
  nice: new Set(['-n', '--adjustment']),
  builtin: new Set(),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  gtimeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  stdbuf: new Set(['-i', '-o', '-e', '--input', '--output', '--error']),
  gstdbuf: new Set(['-i', '-o', '-e', '--input', '--output', '--error']),
  caffeinate: new Set(['-t', '-w']),
  xargs: new Set(['-I', '-i', '-L', '-l', '-n', '-P', '-s', '-E', '-e', '-d', '-a', '--arg-file', '--delimiter', '--max-args', '--max-procs', '--max-chars', '--replace']),
  sudo: new Set(['-u', '--user', '-g', '--group', '-C', '-h', '--host', '-p', '--prompt', '-U', '--other-user', '-r', '--role', '-t', '--type', '-D', '--chdir']),
  doas: new Set(['-u', '-C']),
  unbuffer: new Set(),
  chronic: new Set(),
}

/** Wrappers whose first plain word is their own argument, not the command: `timeout 60 git push`. */
const WRAPPER_TAKES_ONE = new Set(['timeout', 'gtimeout'])

/** Shells whose `-c` argument is itself a command line. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash'])

/** Shell options that take a separate value. */
const SHELL_OPTION_WITH_VALUE = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file'])

/** A version tag as the release wave cuts it: `0.1.0-beta7`, `1.0.0-RC1`, `1.0.0`. */
const VERSION_TAG = /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/

/** `docker exec` options that take a separate value. */
const DOCKER_EXEC_OPTION_WITH_VALUE = new Set(['-e', '--env', '--env-file', '-u', '--user', '-w', '--workdir', '--detach-keys'])

/** Git's global options that take a separate value. */
const GIT_OPTION_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'])

/** Commands that read, copy or ship a file named among their arguments. */
const FILE_READERS = new Set([
  'cat', 'less', 'more', 'most', 'head', 'tail', 'bat', 'batcat', 'grep', 'egrep', 'fgrep', 'ggrep', 'zgrep', 'rg', 'ag', 'ack', 'ugrep',
  'sed', 'gsed', 'awk', 'gawk', 'mawk', 'nawk', 'cut', 'sort', 'uniq', 'paste', 'column', 'fold', 'fmt', 'pr', 'rev', 'expand',
  'unexpand', 'look', 'comm', 'join', 'split', 'csplit', 'cmp', 'sdiff', 'diff3', 'colordiff', 'iconv', 'dd',
  'view', 'vi', 'vim', 'nvim', 'nano', 'ed', 'ex', 'emacs', 'code', 'open',
  'zcat', 'zless', 'zmore', 'bzcat', 'xzcat', 'gunzip', 'bzip2', 'xz', 'unzip', '7z', 'cpio',
  'scp', 'rsync', 'base64', 'xxd', 'od', 'hexdump', 'strings', 'openssl', 'curl', 'wget', 'jq', 'yq', 'tar',
  'zip', 'gzip', 'source', '.', 'diff', 'nl', 'tac', 'pbcopy', 'python', 'python3', 'node', 'ruby', 'perl', 'lua', 'php',
])

/** The grep family: its first operand is a pattern, not a file, unless `-e` or `-f` gives one. */
const GREPS = new Set(['grep', 'egrep', 'fgrep', 'ggrep', 'zgrep', 'rg', 'ag', 'ack', 'ugrep'])

/**
 * A file that holds secrets: `.env` and its variants (but not the committed
 * `.example`, `.dist`, `.sample` or `.template`), private keys and key stores,
 * SSH identities, and the credential stores tools keep in the home folder
 * (gh, Composer, npm, PyPI, AWS, Docker, git, kube, netrc, pgpass, Claude).
 */
const SECRET_FILE = new RegExp(
  '(^|/)(' +
    [
      '\\.env(\\.(?!example$|dist$|sample$|template$)[\\w.-]+)?',
      '[^/]+\\.(pem|key|p12|pfx|jks|keystore)',
      'id_(rsa|dsa|ecdsa|ed25519)(?!\\.pub$)[^/]*',
      '\\.(netrc|npmrc|pypirc|pgpass|my\\.cnf|git-credentials|yarnrc\\.yml)',
      '\\.aws/(credentials|config)',
      '\\.docker/config\\.json',
      '\\.config/gh/hosts\\.ya?ml',
      '(\\.composer|\\.config/composer)/auth\\.json',
      '\\.kube/config',
      '\\.gnupg/[^/]+',
      '\\.claude/\\.credentials\\.json',
      '\\.config/gcloud/[^/]+\\.(json|db)',
    ].join('|') +
    ')$',
)

/** The credential stores a home folder holds, for a glob or a recursive read rooted there. */
const HOME_SECRETS = [
  '.netrc', '.npmrc', '.pypirc', '.pgpass', '.git-credentials', '.aws/credentials', '.docker/config.json',
  '.config/gh/hosts.yml', '.composer/auth.json', '.config/composer/auth.json', '.kube/config', '.ssh/id_rsa', '.ssh/id_ed25519',
  '.claude/.credentials.json',
]

/** Secret names a glob is tried against when the guard knows no files: one of each kind. */
const SECRET_SAMPLES = ['.env', '.env.local', '.env.prod', 'server.pem', 'server.key', 'cert.p12', 'keystore.jks', 'id_rsa', 'id_ed25519', '.npmrc', '.netrc']

/** A redirection's operator at the start of a word: `<`, `0<`, `>`, `2>>`, `&>`, `<>`, `>|`. */
const REDIRECTION = /^(\d*|&)(<>|<|>>|>\||>)&?/

/** A word with its redirection operator taken off: `<.env` is `.env`. */
const withoutRedirection = (word: string) => (word.startsWith('<<') ? word : word.replace(REDIRECTION, ''))

/** Whether a word names a secret file: `x.pem`, `@x.pem` (curl), `file=@.env`, `--key=x.pem`, `<.env`. */
export function isSecretPath(word: string): boolean {
  const path = withoutRedirection(word).replace(/^[^=]*=/, '').replace(/^@/, '')
  return path !== '' && SECRET_FILE.test(path)
}

/**
 * What the guard knows of the machine it runs on. Each part is optional: without
 * `root` relative paths are not resolved, without `secretFiles` a glob is tried
 * against one secret name of each kind.
 */
export type GuardContext = {
  /** The umbrella checkout: relative paths resolve against it (the guard refuses `cd`). */
  root?: string
  /** The person's home folder: `~` and `$HOME` resolve to it, and it holds the credential stores. */
  home?: string
  /** The secret files under the umbrella, absolute; undefined before the first scan. */
  secretFiles?: readonly string[]
}

/** How deep the guard is in a command line, where it runs, and what it knows. */
type Ctx = {
  depth: number
  isInContainer: boolean
  isStrict: boolean
  releaseTag: string
  guard: GuardContext
  /** The folder relative paths resolve against; undefined when unknown. */
  cwd: string | undefined
}

/** The containers this repository's compose files define (workspace/, skeleton/, bench/): the only ones `docker exec` reaches. */
const DEV_CONTAINERS = new Set([
  'waffle-dev', 'waffle-downstream', 'legacy-backend', 'waffle-redis', 'waffle-postgres', 'waffle-mongo', 'waffle-mysql', 'waffle-mariadb',
  'waffle-app-dev', 'waffle-app-prod',
  'engine-a', 'engine-a-mem', 'engine-b', 'engine-b-dyn', 'engine-c', 'engine-c-mem', 'engine-d', 'engine-d-mem', 'bench-postgres', 'bench-k6',
  'rolling-app-1', 'rolling-app-2', 'rolling-lb',
])

/** `docker` options before the subcommand that take a separate value. */
const DOCKER_OPTION_WITH_VALUE = new Set(['-c', '--context', '-H', '--host', '--config', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey'])

/** The folder the pane keeps its one-time sign tokens in, under the home folder; Claude never names it. */
export const SIGN_TOKEN_DIR = '.local/state/waffle-cockpit/sign-tokens'

/** A path with `.` and `..` resolved and no trailing slash. */
function normalized(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return `/${out.join('/')}`
}

/** A word as an absolute path on the host, or undefined when it cannot be resolved. */
function absoluteOf(word: string, ctx: Ctx): string | undefined {
  const { home, root } = ctx.guard
  let path = word
  if (home !== undefined) path = path.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, home)
  if (ctx.isInContainer && root !== undefined) path = path.replace(/^\/waffle-commons(?=\/|$)/, root)
  if (path.startsWith('/')) return normalized(path)
  return ctx.cwd === undefined || /^[~$]/.test(path) ? undefined : normalized(`${ctx.cwd}/${path}`)
}

const dirnameOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 1))

/** Whether a folder is, or holds, another: `/` holds everything. */
const holds = (folder: string, path: string) => folder === '/' || path === folder || path.startsWith(`${folder}/`)

/** Whether a word holds a glob the shell expands: `*`, `?`, `[…]`, `{a,b}`. */
const isGlob = (word: string) => /[*?[]|\{[^}]*,/.test(word)

/**
 * A shell glob as a regular expression. A segment that starts with a wildcard does not match a
 * leading dot, as the shell expands it; `isDotted` lets it (fnmatch, as `--include` reads it).
 */
function globRegexOf(glob: string, isDotted = false): RegExp {
  const escape = (c: string) => c.replace(/[.+^$()|\\/]/g, '\\$&')
  const segments = glob.split('/').map(segment => {
    let out = !isDotted && /^[*?[]/.test(segment) ? '(?!\\.)' : ''
    for (let i = 0; i < segment.length; i++) {
      const c = segment[i] ?? ''
      if (c === '*') out += '[^/]*'
      else if (c === '?') out += '[^/]'
      else if (c === '[' && segment.indexOf(']', i + 2) !== -1) {
        const close = segment.indexOf(']', i + 2)
        out += `[${segment.slice(i + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`
        i = close
      } else if (c === '{' && segment.indexOf('}', i) !== -1) {
        const close = segment.indexOf('}', i)
        out += `(?:${segment.slice(i + 1, close).split(',').map(alt => [...alt].map(escape).join('')).join('|')})`
        i = close
      } else out += escape(c)
    }
    return out
  })
  try {
    return new RegExp(`^${segments.join('/')}$`)
  } catch {
    return new RegExp(`^${[...glob].map(escape).join('')}$`)
  }
}

/** The secret file a glob word expands to, as far as the guard can tell, or undefined. */
function globSecretOf(word: string, ctx: Ctx): string | undefined {
  const glob = withoutRedirection(word).replace(/^[^=]*=/, '').replace(/^@/, '')
  if (!isGlob(glob)) return undefined
  const path = absoluteOf(glob, ctx)
  const { home, root, secretFiles } = ctx.guard
  if (path === undefined || root === undefined || secretFiles === undefined) {
    const last = globRegexOf(glob.slice(glob.lastIndexOf('/') + 1))
    const sample = SECRET_SAMPLES.find(name => last.test(name) && isSecretPath(`${glob.slice(0, glob.lastIndexOf('/') + 1)}${name}`))
    return sample === undefined ? undefined : glob
  }
  const re = globRegexOf(path)
  const known = secretFiles.find(file => re.test(file))
  if (known !== undefined) return glob
  return home !== undefined && HOME_SECRETS.some(name => re.test(`${home}/${name}`)) ? glob : undefined
}

/** The secret files a read rooted at a folder reaches, filtered by name; the folder itself before the first scan. */
function exposedUnder(folder: string, ctx: Ctx, isNamed: (name: string) => boolean): string | undefined {
  const { home, root, secretFiles } = ctx.guard
  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const file = secretFiles?.find(f => holds(folder, f) && isNamed(name(f)))
  if (file !== undefined) return file
  if (secretFiles === undefined && root !== undefined && holds(folder, root)) return root
  if (home !== undefined) {
    const stored = HOME_SECRETS.map(s => `${home}/${s}`).find(f => holds(folder, f) && isNamed(name(f)))
    if (stored !== undefined) return stored
  }
  return undefined
}

const DOCKER_HINT = 'run it in the dev container: `wfl run <component> <command…>` or `docker exec -w /waffle-commons/<component> waffle-dev <command…>`'

/**
 * The command line with every heredoc body taken out, so a commit message or
 * a script fed on stdin is never read as commands. A body runs from the line
 * after its `<<TAG` (`<<-TAG`, `<<'TAG'`, `<<"TAG"`) to the line that holds
 * TAG alone (leading tabs allowed after `<<-`); a here-string (`<<<`) has none.
 */
export function withoutHeredocBodies(line: string): string {
  const out: string[] = []
  const pending: { tag: string; isIndented: boolean }[] = []
  for (const row of line.split('\n')) {
    const open = pending[0]
    if (open !== undefined) {
      if ((open.isIndented ? row.replace(/^\t+/, '') : row) === open.tag) pending.shift()
      continue
    }
    out.push(row)
    for (const match of row.matchAll(/(?<!<)<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/g)) {
      pending.push({ tag: match[3] ?? '', isIndented: match[1] === '-' })
    }
  }
  return out.join('\n')
}

/** Why a heredoc start line is refused: it ends in a `\` continuation. */
export function heredocVerdictOf(line: string): string | undefined {
  const bad = withoutHeredocBodies(line)
    .split('\n')
    .find(row => /(?<!<)<<-?\s*['"]?[A-Za-z_][A-Za-z0-9_]*['"]?.*\\\s*$/.test(row))
  if (bad === undefined) return undefined
  return 'a heredoc start line ends in `\\`: the continuation joins the next line to the command, so the heredoc swallows the wrong text (it ate a commit subject on 2026-10-07). Put each heredoc command on its own line and chain them with `set -e`.'
}

/**
 * Splits a command line into simple commands, each a list of words, with
 * quotes and escapes resolved. Operators (`;` `&&` `||` `|` `&`, newlines),
 * subshell parentheses and command substitutions end a simple command.
 */
export function simpleCommandsOf(line: string): string[][] {
  const commands: string[][] = []
  let words: string[] = []
  let word = ''
  let hasWord = false

  const endWord = () => {
    if (hasWord) words.push(word)
    word = ''
    hasWord = false
  }
  const endCommand = () => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }

  for (let i = 0; i < line.length; i++) {
    const c = line[i] ?? ''

    if (c === "'") {
      const close = line.indexOf("'", i + 1)
      word += close === -1 ? line.slice(i + 1) : line.slice(i + 1, close)
      hasWord = true
      i = close === -1 ? line.length : close
    } else if (c === '"') {
      i++
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < line.length) i++
        word += line[i] ?? ''
        i++
      }
      hasWord = true
    } else if (c === '\\' && i + 1 < line.length) {
      word += line[i + 1] ?? ''
      hasWord = true
      i++
    } else if (c === ' ' || c === '\t') {
      endWord()
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')' || c === '`') {
      endCommand()
    } else if (c === '$' && line[i + 1] === '(') {
      endCommand()
      i++
    } else {
      word += c
      hasWord = true
    }
  }
  endCommand()

  return commands
}

/**
 * The words after leading `VAR=value` assignments and wrapper commands, with each wrapper's
 * options and their values skipped; `env -S '<words>'` runs the words it splits.
 */
function commandWordsOf(words: string[]): string[] {
  let i = 0
  while (i < words.length) {
    const w = words[i] ?? ''
    const name = w.slice(w.lastIndexOf('/') + 1)
    const valued = WRAPPERS[name]
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      i++
    } else if (valued !== undefined) {
      i++
      while (i < words.length && (words[i] ?? '').startsWith('-') && words[i] !== '--') {
        const option = words[i] ?? ''
        if (name === 'env' && (option === '-S' || option === '--split-string')) {
          return commandWordsOf([...(simpleCommandsOf(words[i + 1] ?? '')[0] ?? []), ...words.slice(i + 2)])
        }
        i += valued.has(option) ? 2 : 1
      }
      if (words[i] === '--') i++
      if (WRAPPER_TAKES_ONE.has(name) && i < words.length) i++
    } else {
      break
    }
  }

  return words.slice(i)
}

const basenameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Whether a push refspec only ever names the authorised release tag: `T`, `refs/tags/T`, `T:refs/tags/T`. */
function isReleaseTagSpec(spec: string, releaseTag: string): boolean {
  return releaseTag !== '' && spec.split(':').every(side => side.replace(/^refs\/tags\//, '') === releaseTag)
}

/** The `git push` options the push rules read, spelled in full. */
const PUSH_OPTIONS = ['--delete', '--prune', '--tags', '--follow-tags', '--mirror', '--force', '--force-with-lease']

/** The short `git push` options the push rules read, by letter. */
const PUSH_LETTERS: Readonly<Record<string, string>> = { d: '--delete', f: '--force' }

/**
 * The options of `PUSH_OPTIONS` a `git push` word turns on, as git reads it.
 * A short cluster sets each letter up to an `o`, which takes the rest as its
 * value: `-uf` is `-u -f`, `-od` is `-o d`. A long word is every option it is
 * a prefix of: `--tag` is `--tags`, `--m` is `--mirror`. Git stops on a prefix
 * two options share (`--fo`), so reading it as both refuses nothing git runs.
 */
function pushOptionsOf(word: string): string[] {
  if (/^-[^-]/.test(word)) return [...(word.slice(1).split('o')[0] ?? '')].flatMap(letter => PUSH_LETTERS[letter] ?? [])
  const name = word.replace(/=.*$/s, '')
  return word.startsWith('--') && name.length > 2 ? PUSH_OPTIONS.filter(option => option.startsWith(name)) : []
}

/** Whether a `git push` word turns on one of the options. */
const turnsOn = (word: string, ...options: string[]) => pushOptionsOf(word).some(option => options.includes(option))

/** What the tag refusal tells Claude it may do instead. */
function tagHintOf(releaseTag: string): string {
  return releaseTag === ''
    ? 'Release tags are pushed by the human, or by Claude once the person sets the cockpit\'s `releaseTag` option to that version.'
    : `Only \`${releaseTag}\` (the cockpit's \`releaseTag\`) may be pushed, by name, never forced or deleted.`
}

/** Why `git <args>` is refused, or undefined. */
function gitVerdictOf(args: string[], releaseTag: string): string | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) {
    i += GIT_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  }
  const sub = args[i]
  const rest = args.slice(i + 1)

  if (sub === 'submodule' && rest[0] === 'update' && rest.includes('--remote')) {
    return 'never "sync" with `git submodule update --remote`: it detaches every submodule from its pre-release branch (AGENTS.md §6). Use `wfl sync:status` (read-only).'
  }

  if (sub === 'push') {
    const specs = rest.filter(a => !a.startsWith('-')).slice(1) // the first non-option word is the remote
    const tagFlags = rest.filter(a => turnsOn(a, '--tags', '--follow-tags', '--mirror'))
    const isDelete = rest.some(a => turnsOn(a, '--delete'))
    const tagRefs = specs.filter(spec => spec.split(':').some(side => side.replace(/^\+/, '').startsWith('refs/tags/') || VERSION_TAG.test(side.replace(/^\+/, ''))))
    const refused = [...tagFlags, ...tagRefs.filter(spec => isDelete || !isReleaseTagSpec(spec, releaseTag))]

    if (refused.length > 0) {
      return `tags are live: pushing ${refused.join(' ')} fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`
    }

    const forced = [...rest.filter(a => turnsOn(a, '--force', '--force-with-lease')), ...specs.filter(spec => spec.startsWith('+'))]
    if (forced.length > 0) {
      return `\`${forced.join(' ')}\`: pushes are never forced: a forced push rewrites history on the remote, and the permission rules deny it (AGENTS.md §6). Ask the person.`
    }

    // The ask rule matches the `--delete` word alone: any other spelling of a delete would run unasked.
    const deletes = [...rest.filter(a => a !== '--delete' && turnsOn(a, '--delete', '--prune')), ...specs.filter(spec => /^:./.test(spec))]
    if (deletes.length > 0) {
      return `\`${deletes.join(' ')}\`: a push deletes remote refs only through \`--delete\`, the spelling the permission rules ask the person about. Name each ref with \`git push <remote> --delete <ref>\` (AGENTS.md §6).`
    }
  }

  if (sub === 'tag') {
    const versions = rest.filter(a => VERSION_TAG.test(a))
    const prefixed = versions.find(a => a.startsWith('v'))
    if (prefixed !== undefined) {
      return `\`${prefixed}\`: release tags carry no \`v\` prefix, and the release wave's tag gate rejects one (AGENTS.md §5b).`
    }
    const movesOrDeletes = rest.some(a => a === '--delete' || a === '--force' || /^-[A-Za-z]*[df][A-Za-z]*$/.test(a))
    if (movesOrDeletes && versions.length > 0) {
      return `release tags are never moved or deleted: \`${versions.join(' ')}\` may already have fired the wave (AGENTS.md §6). Ask the person.`
    }
  }

  if (sub === 'merge' && rest.includes('--squash')) {
    return 'merges are merge commits, never squash: a squash orphans the commit the umbrella gitlink pins, and the release wave exits 3 (AGENTS.md §6).'
  }

  return undefined
}

/**
 * The script a shell runs: the first word after its options when one of them
 * is `-c`, alone or in a cluster (`-lc`, `-ec`, `-eo pipefail -c`). Undefined
 * when the shell runs no `-c` script.
 */
function shellScriptOf(args: string[]): string | undefined {
  let runsScript = false
  let i = 0
  while (i < args.length) {
    const a = args[i] ?? ''
    if (a === '--') {
      i++
      break
    }
    if (SHELL_OPTION_WITH_VALUE.has(a)) {
      i += 2
    } else if (/^[-+][A-Za-z]+$/.test(a)) {
      if (a.startsWith('-') && a.includes('c')) runsScript = true
      i += /[oO]$/.test(a) ? 2 : 1 // `-eo pipefail`: the cluster's last option takes the next word
    } else if (a.startsWith('--')) {
      i++
    } else {
      break
    }
  }

  return runsScript ? args[i] : undefined
}

/** What a `docker [options] [container] exec [options] <container> <command…>` runs, or undefined. */
function dockerExecOf(args: string[]): { container: string; command: string[]; workdir: string | undefined; isPrivileged: boolean } | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += DOCKER_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  if (args[i] === 'container') i++
  if (args[i] !== 'exec') return undefined
  i++
  let workdir: string | undefined
  let isPrivileged = false
  while (i < args.length && (args[i] ?? '').startsWith('-')) {
    const a = args[i] ?? ''
    if (a === '--privileged' || (a.startsWith('--privileged=') && a !== '--privileged=false')) isPrivileged = true
    if (a === '-w' || a === '--workdir') workdir = args[i + 1]
    else if (a.startsWith('--workdir=')) workdir = a.slice('--workdir='.length)
    i += DOCKER_EXEC_OPTION_WITH_VALUE.has(a) ? 2 : 1
  }
  return { container: args[i] ?? '', command: args.slice(i + 1), workdir, isPrivileged }
}

/** Why a `docker exec` is refused for its container or its privileges, or undefined. */
function dockerVerdictOf(exec: { container: string; isPrivileged: boolean }): string | undefined {
  if (!DEV_CONTAINERS.has(exec.container)) {
    return `\`docker exec ${exec.container}\`: Claude runs commands only in the containers this repository's compose files define (waffle-dev, waffle-redis, waffle-postgres, … in workspace/, skeleton/ and bench/): the allow rules cannot pin the container name. Ask the person.`
  }
  if (exec.isPrivileged) return '`docker exec --privileged` lifts the container\'s confinement: Claude never runs one. Ask the person.'
  return undefined
}

/** Whether a long option word is the option or a prefix git and GNU tools expand to it (`--upl`, `--out`), at least `--` and two letters. */
function spells(word: string, option: string): boolean {
  const name = word.replace(/=.*$/s, '')
  return name.length >= 4 && option.startsWith(name)
}

/**
 * Whether a short option cluster turns on a letter before an option that takes the rest as its
 * value: `-uo` turns on `o`; `-ko` does not, when `k` takes a value.
 */
function clusterHas(word: string, letter: string, valued: string): boolean {
  if (!/^-[^-]/.test(word)) return false
  for (const c of word.slice(1)) {
    if (c === letter) return true
    if (valued.includes(c)) return false
  }
  return false
}

/** Git config keys that name a program git runs, or rewrite where it fetches from. */
const GIT_EXEC_KEY = /^(core\.(pager|sshcommand|fsmonitor|editor|hookspath|askpass|gitproxy|alternaterefscommand)|diff\.external|sequence\.editor|ssh\.variant|(alias|pager|filter|credential|include|includeif|uploadpack|url|protocol|difftool|mergetool|man|browser|instaweb|sendemail|gpg)\..*|.*\.(textconv|command|cmd|program|helper|driver|clean|smudge|process|uploadpack|receivepack|proxy|vcs))$/i

/** The pagers `GIT_PAGER` / `PAGER` may name: the rest would run a program. */
const SAFE_PAGERS = new Set(['', 'cat', 'less', 'more'])

/** Git environment variables that name a program git runs, or config it reads. */
const GIT_EXEC_ENV = /^(GIT_(SSH|SSH_COMMAND|EXTERNAL_DIFF|ASKPASS|EDITOR|SEQUENCE_EDITOR|EXEC_PATH|PROXY_COMMAND|TEMPLATE_DIR|CONFIG|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_PARAMETERS)|SSH_ASKPASS)=/

/** Why a git command line runs a program or writes a file through an option, or undefined. */
function gitExecVerdictOf(words: string[], args: string[]): string | undefined {
  const exec = (what: string) =>
    `\`${what}\` makes git run a program or write a file, which the allow rules present as a read: Claude never passes it. Ask the person.`
  const envWord = words.find(w => GIT_EXEC_ENV.test(w) || (/^(GIT_PAGER|PAGER)=/.test(w) && !SAFE_PAGERS.has(w.slice(w.indexOf('=') + 1))))
  if (envWord !== undefined) return exec(envWord)
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) {
    const a = args[i] ?? ''
    if (a === '-c' && GIT_EXEC_KEY.test((args[i + 1] ?? '').replace(/=.*$/s, ''))) return exec(`-c ${args[i + 1] ?? ''}`)
    if (a === '--config-env' || a.startsWith('--config-env=') || a === '--exec-path' || a.startsWith('--exec-path=')) return exec(a)
    i += GIT_OPTION_WITH_VALUE.has(a) ? 2 : 1
  }
  const sub = args[i]
  for (const a of args.slice(i + 1)) {
    if (a === '--') break
    if (['--upload-pack', '--receive-pack', '--exec', '--output'].some(option => spells(a, option))) return exec(a)
    if (sub === 'grep' && (spells(a, '--open-files-in-pager') || clusterHas(a, 'O', 'efABCm'))) return exec(a)
  }
  return undefined
}

/** The file `sort` writes with `-o` / `--output`, or `true` when it runs a program (`--compress-program`). */
function sortOutputOf(args: string[]): string | true | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') break
    if (spells(a, '--compress-program')) return true
    if (spells(a, '--output')) return a.includes('=') ? a.slice(a.indexOf('=') + 1) : (args[i + 1] ?? '')
    if (clusterHas(a, 'o', 'ktST')) {
      const rest = a.slice(a.indexOf('o') + 1)
      return rest === '' ? (args[i + 1] ?? '') : rest
    }
  }
  return undefined
}

/** The file `uniq <input> <output>` writes: its second operand. */
function uniqOutputOf(args: string[]): string | undefined {
  const operands: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '-f' || a === '-s' || a === '-w') i++
    else if (!a.startsWith('-') || a === '-') operands.push(a)
  }
  return operands[1]
}

/** The scripts a `sed` command runs: each `-e` value, or its first operand; `undefined` for a script file (`-f`). */
function sedScriptsOf(args: string[]): string[] | undefined {
  const scripts: string[] = []
  const operands: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '-f' || spells(a, '--file') || /^-[^-]*f/.test(a)) return undefined
    if (a === '-e' || a === '--expression') scripts.push(args[++i] ?? '')
    else if (a.startsWith('--expression=')) scripts.push(a.slice('--expression='.length))
    else if (/^-[^-]*e./.test(a)) scripts.push(a.slice(a.indexOf('e') + 1))
    else if (a === '-i' && (args[i + 1] === '' || (args[i + 1] ?? '').startsWith('.'))) i++ // BSD `-i ''`, `-i .bak`
    else if (!a.startsWith('-')) operands.push(a)
  }
  return scripts.length > 0 ? scripts : operands.slice(0, 1)
}

/** Whether a sed script writes a file (`w`, `W`, `s///w`) or runs a command (`e`, `s///e`). */
const sedWrites = (script: string) => /(^|[\s;{}!,$\d/])[wWe](\s|$)/.test(script)

/** Whether `sed` edits in place (`-i`, `-ni`, `--in-place`). */
const sedInPlace = (args: string[]) => args.some(a => /^-[^-]*i/.test(a) || a.startsWith('--in-place'))

/** Whether `sed` prints only what it is told (`-n`, `-ni`, `--quiet`): the shape the allow rule reads as a read. */
const sedQuiet = (args: string[]) => args.some(a => /^-[^-]*n/.test(a) || a === '--quiet' || a === '--silent')

/** Why an allow-listed reader would run a program or write a file, or undefined. */
function readerExecVerdictOf(name: string, args: string[]): string | undefined {
  const refuse = (what: string) =>
    `\`${what}\`: the allow rules treat \`${name}\` as a read, and this ${name === 'sed' || name === 'gsed' ? 'script' : 'option'} runs a program or writes a file, so it would skip the prompt. Use the Read, Write or Edit tool, or ask the person.`
  if (name === 'rg') {
    const pre = args.find(a => a === '--pre' || a.startsWith('--pre=') || a === '--pre-glob' || a.startsWith('--pre-glob='))
    if (pre !== undefined) return refuse(pre)
  }
  if (name === 'sort') {
    const out = sortOutputOf(args)
    if (out !== undefined) return refuse(out === true ? 'sort --compress-program' : `sort -o ${out}`)
  }
  if (name === 'uniq') {
    const out = uniqOutputOf(args)
    if (out !== undefined) return refuse(`uniq … ${out}`)
  }
  if (name === 'sed' || name === 'gsed') {
    const scripts = sedScriptsOf(args)
    if (scripts === undefined) return refuse(`${name} -f`)
    const writing = scripts.find(sedWrites)
    if (writing !== undefined) return refuse(`${name} '${writing}'`)
    if (sedQuiet(args) && sedInPlace(args)) return refuse(`${name} -n -i`)
  }
  return undefined
}

/** The shape of a grep-family command: the files it reads, and whether it walks folders and which. */
type GrepShape = { operands: string[]; isRecursive: boolean; isUnrestricted: boolean; globs: string[] }

/** Short options that take a value, by command: the rest of a cluster after one is its value. */
const GREP_VALUED: Readonly<Record<string, string>> = { grep: 'efmABCdD', rg: 'efgtTABCmMjErd', ag: 'ABCGgm', git: 'efABCmO' }

/** Long options that take a separate value, by command. */
const GREP_LONG_VALUED = new Set([
  '--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context', '--include', '--exclude', '--exclude-dir',
  '--label', '--devices', '--directories', '--binary-files', '--glob', '--iglob', '--type', '--type-not', '--max-columns', '--threads',
  '--encoding', '--max-depth', '--replace', '--pre', '--pre-glob', '--sort', '--sortr', '--colors', '--context-separator',
  '--field-match-separator', '--path-separator', '--ignore-file', '--type-add', '--type-clear', '--max-filesize', '--engine',
])

/** Reads a grep-family command's arguments: `grep`, `rg`, `ag`, and `git grep` (`family` git). */
function grepShapeOf(family: string, args: string[]): GrepShape {
  const valued = GREP_VALUED[family] ?? GREP_VALUED.grep ?? ''
  const operands: string[] = []
  const globs: string[] = []
  let hasPattern = false
  let isRecursive = family !== 'grep'
  let unrestricted = 0
  let hidden = false
  let noIgnore = false
  let noIndex = false
  let excludesStandard = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const name = a.replace(/=.*$/s, '')
      const value = a.includes('=') ? a.slice(a.indexOf('=') + 1) : GREP_LONG_VALUED.has(name) ? (args[++i] ?? '') : ''
      if (name === '--regexp' || name === '--file') hasPattern = true
      if (name === '--recursive' || name === '--dereference-recursive' || (name === '--directories' && value === 'recurse')) isRecursive = true
      if (name === '--include' || name === '--glob' || name === '--iglob') globs.push(value)
      if (name === '--hidden') hidden = true
      if (name === '--unrestricted') unrestricted += 3
      if (name.startsWith('--no-ignore') || name === '--skip-vcs-ignores') noIgnore = true
      if (family === 'git' && name === '--no-index') noIndex = true
      if (family === 'git' && name === '--no-exclude-standard') noIgnore = true
      if (family === 'git' && name === '--untracked') hidden = true
      if (family === 'git' && name === '--exclude-standard') excludesStandard = true
      continue
    }
    if (/^-[^-]/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const c = a[j] ?? ''
        if (c === 'r' && family === 'grep') isRecursive = true
        if (c === 'R' && family === 'grep') isRecursive = true
        if (c === 'u') unrestricted++
        if (c === '.' && family === 'rg') hidden = true
        if (c === 'U' && family === 'ag') noIgnore = true
        if (valued.includes(c)) {
          const value = j + 1 < a.length ? a.slice(j + 1) : (args[++i] ?? '')
          if (c === 'e' || c === 'f') hasPattern = true
          if (c === 'd' && family === 'grep' && value === 'recurse') isRecursive = true
          if (c === 'g' && family === 'rg') globs.push(value)
          if (c === 'G' && family === 'ag') globs.push(value)
          break
        }
      }
      continue
    }
    if (!hasPattern) hasPattern = true
    else operands.push(a)
  }
  const positive = globs.filter(g => !g.startsWith('!'))
  // grep reads every file it walks; rg, ag and git grep skip hidden and ignored files unless told otherwise.
  const isUnrestricted =
    family === 'grep' ? true
    : family === 'git' ? (noIndex && !excludesStandard) || (hidden && noIgnore)
    : family === 'ag' ? unrestricted >= 1 || (hidden && noIgnore)
    : unrestricted >= 2 || (hidden && (noIgnore || unrestricted >= 1 || positive.length > 0))
  return { operands, isRecursive, isUnrestricted, globs: positive }
}

/** Why a recursive grep-family read reaches a secret file, or undefined. */
function recursiveSecretOf(name: string, args: string[], ctx: Ctx): string | undefined {
  const family = name === 'git' ? 'git' : name === 'rg' || name === 'ugrep' ? 'rg' : name === 'ag' || name === 'ack' ? 'ag' : 'grep'
  const shape = grepShapeOf(family, args)
  if (!shape.isRecursive || !shape.isUnrestricted) return undefined
  const isNamed = (file: string) => shape.globs.length === 0 || shape.globs.some(g => globRegexOf(g, true).test(file))
  const roots = shape.operands.length === 0 ? (ctx.cwd === undefined ? [] : [ctx.cwd]) : shape.operands.map(w => absoluteOf(w, ctx)).filter(p => p !== undefined)
  for (const folder of roots) {
    const file = exposedUnder(folder, ctx, isNamed)
    if (file !== undefined) {
      return `a recursive \`${name}\` under \`${folder}\` reads \`${file}\`, which holds secrets, into the conversation. Search a folder that holds none, narrow it (\`--include='*.php'\`, \`rg -g '*.php'\`), or use \`rg\` without \`-uu\`, which skips ignored files.`
    }
  }
  return undefined
}

/** The value of each `-f`/`-F`/`--raw-field`/`--field` of a `gh workflow run`, by key; `@` marks a value read from a file. */
function workflowFieldsOf(args: string[]): { fields: Record<string, string[]>; selector: string | undefined; ref: string | undefined; hasJson: boolean } {
  const fields: Record<string, string[]> = {}
  let selector: string | undefined
  let ref: string | undefined
  let hasJson = false
  const add = (pair: string) => {
    const at = pair.indexOf('=')
    const key = at === -1 ? pair : pair.slice(0, at)
    ;(fields[key] ??= []).push(at === -1 ? '' : pair.slice(at + 1))
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '-f' || a === '-F' || a === '--raw-field' || a === '--field') add(args[++i] ?? '')
    else if (/^-[fF]./.test(a)) add(a.slice(2).replace(/^=/, ''))
    else if (a.startsWith('--raw-field=') || a.startsWith('--field=')) add(a.slice(a.indexOf('=') + 1))
    else if (a === '-r' || a === '--ref') ref = args[++i] ?? ''
    else if (a.startsWith('--ref=')) ref = a.slice('--ref='.length)
    else if (/^-r./.test(a)) ref = a.slice(2)
    else if (a === '-R' || a === '--repo') i++
    else if (a === '--json') hasJson = true
    else if (!a.startsWith('-') && selector === undefined) selector = a
  }
  return { fields, selector, ref, hasJson }
}

/** Why a `gh workflow run` of the release wave is refused, or undefined. */
function workflowRunVerdictOf(args: string[], releaseTag: string): string | undefined {
  const { fields, selector, ref, hasJson } = workflowFieldsOf(args)
  if (selector === undefined) return undefined
  // A numeric id may be any workflow: read it as the release wave.
  if (!/^\d+$/.test(selector) && !/^release-wave(\.ya?ml)?$/i.test(basenameOf(selector))) return undefined
  const refuse = (why: string) =>
    `${why}: the release wave LIVE re-creates component tags, GitHub Releases and Packagist versions (AGENTS.md §6). Claude dispatches it with \`-f tag=<tag> -f dry_run=true\`, or LIVE only for the cockpit's \`releaseTag\`. ${tagHintOf(releaseTag)}`
  if (hasJson) return refuse('`--json` reads the inputs from stdin, which the guard cannot check')
  const tags = fields.tag ?? []
  const dryRuns = fields.dry_run ?? []
  if ([...tags, ...dryRuns].some(v => v.startsWith('@'))) return refuse('a field read from a file (`-F key=@file`)')
  if (ref !== undefined && ref !== 'main' && !(tags.length > 0 && tags.every(t => t === ref))) {
    return refuse(`\`--ref ${ref}\` runs that ref's copy of the workflow, with the release token`)
  }
  const isDryRun = dryRuns.length > 0 && dryRuns.every(v => v === 'true')
  if (isDryRun) return undefined
  const isReleaseTag = releaseTag !== '' && tags.length > 0 && tags.every(t => t === releaseTag)
  if (isReleaseTag) return undefined
  return refuse(dryRuns.length === 0 ? 'a dispatch with no explicit `dry_run=true`' : `\`dry_run=${dryRuns.find(v => v !== 'true') ?? ''}\` for \`${tags.join(' ') || 'no tag'}\``)
}

const SIGN_REFUSAL =
  "`wfl audit:sign` records the maintainer's decision on a release-audit finding, so Claude never runs it (the release-audit skill). Ask the person to decide in /audit, or to type it in their own terminal."

/** Interpreters whose `-c` / `-e` argument is code, and the flags that carry it. */
const INLINE_CODE = /^(python[\d.]*|node|deno|bun|perl|ruby|osascript)$/
const INLINE_FLAGS = new Set(['-c', '-e', '-E', '--eval', '-p', '--print'])

/** What inline code may not name: the sign-off, its script, a ledger, the pane's marker and token. */
const AUDIT_WORDS = /audit:sign|release-audit|ledger\.json|WFL_AUDIT_SIGN(ER|_TOKEN)|sign-tokens/i

/** A release audit's ledger, however it is spelled: only `wfl audit:*` and the checked Write/Edit tools change one. */
const LEDGER_FILE = /(^|[/=@])ledger\.json$/i

/** Commands that write, move or delete every file they name; and those that write only their last one. */
const LEDGER_CLOBBERS = new Set(['tee', 'mv', 'rm', 'truncate', 'touch', 'patch', 'shred', 'unlink'])
const LEDGER_TARGETS = new Set(['cp', 'ln', 'install', 'rsync', 'ditto', 'scp'])

/**
 * `wfl audit:sign`, or the script behind it (`release-audit.py … sign`), wherever its words sit: behind
 * `timeout`, `nice -n 5`, `xargs`, `env -u`, `find -exec`, an interpreter's options or `uv run`.
 */
function signsAudit(words: string[]): boolean {
  const wfl = words.findIndex(w => basenameOf(w) === 'wfl')
  if (wfl !== -1 && words.slice(wfl + 1).includes('audit:sign')) return true
  const script = words.findIndex(w => basenameOf(w) === 'release-audit.py')
  return script !== -1 && words.slice(script + 1).includes('sign')
}

/** The ledger a simple command writes, moves or deletes, as it read it, or undefined. */
function ledgerWriteOf(words: string[]): string | undefined {
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? ''
    if (!w.includes('>')) continue
    const target = w.slice(w.lastIndexOf('>') + 1) || (words[i + 1] ?? '')
    if (LEDGER_FILE.test(target)) return w.endsWith('>') ? `${w} ${target}` : w
  }
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  const named = args.find(w => LEDGER_FILE.test(w))
  if (named === undefined) return undefined
  if (LEDGER_CLOBBERS.has(name)) return `${name} ${named}`
  if (LEDGER_TARGETS.has(name) && LEDGER_FILE.test(args.filter(w => !w.startsWith('-')).pop() ?? '')) return `${name} … ${named}`
  if ((name === 'sed' || name === 'gsed' || name === 'perl') && args.some(w => /^-[A-Za-z]*i/.test(w) || w.startsWith('--in-place'))) return `${name} -i ${named}`
  if (name === 'dd' && args.some(w => w.startsWith('of=') && LEDGER_FILE.test(w))) return `dd ${named}`
  if (name === 'sort') {
    const out = sortOutputOf(args)
    if (typeof out === 'string' && LEDGER_FILE.test(out)) return `sort -o ${out}`
  }
  if (name === 'uniq' && LEDGER_FILE.test(uniqOutputOf(args) ?? '')) return `uniq … ${named}`
  if ((name === 'sed' || name === 'gsed') && (sedScriptsOf(args) ?? []).some(script => sedWrites(script) && /ledger\.json/i.test(script))) return `${name} w ${named}`
  return undefined
}

/** Why a command that would record, forge or bypass a release audit's sign-off is refused, or undefined. */
function auditVerdictOf(words: string[]): string | undefined {
  if (signsAudit(words)) return SIGN_REFUSAL
  if (words.some(w => /^WFL_AUDIT_SIGNER=/.test(w))) {
    return "`WFL_AUDIT_SIGNER` marks the cockpit's own /audit pane, the maintainer's way to record a decision: Claude never sets it."
  }
  if (words.some(w => /^WFL_AUDIT_SIGN_TOKEN=/.test(w) || w.includes('waffle-cockpit/sign-tokens'))) {
    return "the /audit pane's one-time sign token, and the folder that holds it, are the pane's alone: Claude never sets, reads or writes them."
  }
  for (let i = 0; i + 2 < words.length; i++) {
    if (INLINE_CODE.test(basenameOf(words[i] ?? '')) && INLINE_FLAGS.has(words[i + 1] ?? '') && AUDIT_WORDS.test(words[i + 2] ?? '')) {
      return "inline code that names the release audit's sign-off, its script or a ledger: read a ledger with the Read tool, `jq` or `wfl audit:status|check`. A decision is the maintainer's (/audit)."
    }
  }
  const write = ledgerWriteOf(words)
  if (write !== undefined) {
    return `\`${write}\`: a release audit's ledger changes only through \`wfl audit:*\` and the Write and Edit tools, which check its decisions; the shell would go around that check (the release-audit skill).`
  }
  return undefined
}

/** The secret file a redirection feeds a command from (`<.env`, `0< .env`), whatever the command. */
function redirectedSecretOf(words: string[], ctx: Ctx): string | undefined {
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? ''
    if (!/^\d*<(?!<)/.test(w)) continue
    const target = w.replace(/^\d*<>?/, '') || (words[i + 1] ?? '')
    if (target !== '' && (isSecretPath(target) || globSecretOf(target, ctx) !== undefined)) return target
  }
  return undefined
}

const secretRefusal = (word: string) =>
  `\`${word}\` holds secrets and is never read through the shell. Ask the person for the one value needed, or read the committed \`.env.example\`.`

/** Git subcommands that print a file named among their arguments. */
const GIT_READERS = new Set(['show', 'diff', 'cat-file', 'blame', 'grep', 'archive'])

/** Why `git <args>` reads a secret, or undefined. */
function gitSecretOf(args: string[], ctx: Ctx): string | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += GIT_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  const sub = args[i] ?? ''
  if (!GIT_READERS.has(sub)) return undefined
  const rest = args.slice(i + 1)
  const secret = rest.find(isSecretPath)
  if (secret !== undefined) return secretRefusal(secret)
  return sub === 'grep' ? recursiveSecretOf('git', rest, ctx) : undefined
}

/** Why one simple command is refused, or undefined. */
function verdictOfWords(words: string[], ctx: Ctx): string | undefined {
  const audit = auditVerdictOf(words)
  if (audit !== undefined) return audit

  const redirected = redirectedSecretOf(words, ctx)
  if (redirected !== undefined) return secretRefusal(redirected)

  const cmd = commandWordsOf(words)
  const head = cmd[0]
  if (head === undefined) return undefined

  const name = basenameOf(head)
  const args = cmd.slice(1)
  const deeper = { ...ctx, depth: ctx.depth + 1 }

  // `eval` runs its words as a command line of their own.
  if (name === 'eval' && ctx.depth < 3) return verdictOfLine(args.join(' '), deeper)

  if (!ctx.isInContainer && (HOST_PHP.has(name) || /(^|\/)vendor\/bin\//.test(head))) {
    return `\`${name}\` would run on the host, and PHP never runs on the host here: ${DOCKER_HINT}.`
  }

  if (ctx.isStrict && !ctx.isInContainer && (name === 'cd' || name === 'pushd' || name === 'popd')) {
    return `\`${name}\` moves the shell's working directory for every later command, the person's \`!\` commands included: use absolute paths (\`git -C /abs/repo …\`, \`docker exec -w /waffle-commons/<component> …\`, the tool's own directory flag).`
  }

  if (FILE_READERS.has(name)) {
    const shape = GREPS.has(name) ? grepShapeOf(name === 'rg' || name === 'ugrep' ? 'rg' : name === 'ag' || name === 'ack' ? 'ag' : 'grep', args) : undefined
    // A grep's pattern is no file: only its operands and option values are read as paths.
    const files = shape === undefined ? args : args.filter(a => a.startsWith('-') || shape.operands.includes(a))
    const secret = files.find(isSecretPath) ?? files.find(w => globSecretOf(w, ctx) !== undefined)
    if (secret !== undefined) return secretRefusal(secret)
    const recursive = shape === undefined ? undefined : recursiveSecretOf(name, args, ctx)
    if (recursive !== undefined) return recursive
    const exec = readerExecVerdictOf(name, args)
    if (exec !== undefined) return exec
  }

  // PHP belongs in the container; git and release rules apply there all the same.
  const exec = name === 'docker' ? dockerExecOf(args) : undefined
  if (exec !== undefined) {
    const refused = dockerVerdictOf(exec)
    if (refused !== undefined) return refused
    if (ctx.depth < 3) {
      const workdir = exec.workdir ?? '/waffle-commons'
      return verdictOfWords(exec.command, { ...deeper, isInContainer: true, cwd: ctx.guard.root === undefined ? undefined : absoluteOf(workdir, { ...ctx, isInContainer: true }) })
    }
  }

  if (name === 'git') return gitExecVerdictOf(words, args) ?? gitSecretOf(args, ctx) ?? gitVerdictOf(args, ctx.releaseTag)

  if (name === 'gh' && args[0] === 'release' && args[1] === 'create') {
    const versions = args.slice(2).filter(a => VERSION_TAG.test(a))
    if (versions.length !== 1 || versions[0] !== ctx.releaseTag) {
      return `creating a GitHub release creates its tag on the remote, which fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(ctx.releaseTag)}`
    }
  }

  if (name === 'gh' && args[0] === 'workflow' && args[1] === 'run') {
    const run = workflowRunVerdictOf(args.slice(2), ctx.releaseTag)
    if (run !== undefined) return run
  }

  if (name === 'gh' && args[0] === 'pr' && args[1] === 'merge') {
    const way = args.find(a => a === '--squash' || a === '-s' || a === '--rebase' || a === '-r')
    if (way !== undefined) {
      return `\`gh pr merge ${way}\`: merges are merge commits (\`--merge\`), never squash or rebase, which orphan the commit the umbrella gitlink pins; the release wave exits 3 (AGENTS.md §6).`
    }
  }

  // A `sh -c` script runs where its shell runs: inside the container when a `docker exec` started it.
  if (SHELLS.has(name) && ctx.depth < 3) {
    const script = shellScriptOf(args)
    if (script !== undefined) return verdictOfLine(script, deeper)
  }

  return undefined
}

/** Why the guard refuses a command line at a depth, or undefined. */
function verdictOfLine(line: string, ctx: Ctx): string | undefined {
  const heredoc = ctx.isStrict ? heredocVerdictOf(line) : undefined
  if (heredoc !== undefined) return heredoc

  for (const words of simpleCommandsOf(withoutHeredocBodies(line))) {
    const verdict = verdictOfWords(words, ctx)
    if (verdict !== undefined) return verdict
  }

  return undefined
}

/**
 * Why the guard refuses a Bash command line, or undefined to let it through.
 *
 * @param line the command as the Bash tool received it
 * @param depth how many `sh -c` levels deep this line sits
 * @param isInContainer whether a `docker exec` above this line runs it inside the container
 * @param isStrict the `strict` guard: also refuses `cd` on the host and a `\` after a heredoc start
 * @param releaseTag the one release tag Claude may push or release by name; empty refuses them all
 * @param guard what the guard knows of the machine: the umbrella, the home folder, the secret files
 */
export function verdictOf(line: string, depth = 0, isInContainer = false, isStrict = true, releaseTag = '', guard: GuardContext = {}): string | undefined {
  return verdictOfLine(line, { depth, isInContainer, isStrict, releaseTag, guard, cwd: guard.root })
}
