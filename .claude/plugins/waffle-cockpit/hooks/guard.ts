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
 * - A workflow run is never re-run (`gh run rerun`, the REST re-run endpoints): a LIVE wave would fire
 *   again. No release tag is created but the `releaseTag`, and no config makes a push send tags
 *   (`push.followTags`, `remote.*.push|mirror`).
 * - Secrets are never copied, moved or linked out (`cp`, `mv`, `ln`, `install`, `docker cp`), named in
 *   inline code, or printed (`docker compose config`, a container's environment, `gh auth token`,
 *   `git credential`, the keychain).
 * - The line is read as bash reads it: braces expanded, a `for` loop over literal words unrolled, an
 *   ANSI-C string cut at a NUL. An internal error refuses the command (fail closed).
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
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string', '-P']),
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
  unbuffer: new Set(['-p']),
  chronic: new Set(),
  busybox: new Set(),
  taskpolicy: new Set(['-c', '-d', '-g', '-t', '-l', '-p']),
  ionice: new Set(['-c', '--class', '-n', '--classdata', '-p', '--pid', '-P', '--pgid', '-u', '--uid']),
  chrt: new Set(['-T', '--sched-runtime', '-P', '--sched-period', '-D', '--sched-deadline']),
  // expect's `spawn` (read once `expect -c` hands its script to the line reader).
  spawn: new Set(),
}

/** Wrappers whose first plain word is their own argument, not the command: `timeout 60 git push`. */
const WRAPPER_TAKES_ONE = new Set(['timeout', 'gtimeout', 'chrt'])

/** Shells whose `-c` argument is itself a command line. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'yash', 'fish', 'csh', 'tcsh', 'expect'])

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
  'scp', 'rsync', 'base64', 'xxd', 'od', 'hexdump', 'strings', 'openssl', 'curl', 'wget', 'jq', 'yq', 'gojq', 'jaq', 'tar',
  'zip', 'gzip', 'source', '.', 'diff', 'nl', 'tac', 'pbcopy', 'python', 'python3', 'node', 'ruby', 'perl', 'lua', 'php',
])

/** The grep family: its first operand is a pattern, not a file, unless `-e` or `-f` gives one. */
const GREPS = new Set(['grep', 'egrep', 'fgrep', 'ggrep', 'zgrep', 'rg', 'ag', 'ack', 'ugrep'])

/**
 * A file that holds secrets: `.env` and its variants (but not the committed
 * `.example`, `.dist`, `.sample` or `.template`), private keys and key stores,
 * every file under `.ssh/` but the public ones (`*.pub`, `known_hosts`, `config`,
 * `authorized_keys`), and the credential stores tools keep in the home folder
 * (gh, Composer, npm, PyPI, AWS, Docker, git, kube, netrc, pgpass, Cargo, gem,
 * Vault, direnv, Claude, GitHub Copilot, Terraform, Maven, Gradle, Azure, OCI,
 * hub, glab). Letter case is ignored: the umbrella and the home folder sit on a
 * case-insensitive volume, where `WORKSPACE/.ENV` is `workspace/.env`. In the home
 * folder `credentialAreaOf` goes further, whatever the file's name.
 */
const SECRET_FILE = new RegExp(
  '(^|/)(' +
    [
      '\\.env(\\.(?!example$|dist$|sample$|template$)[\\w.-]+)?',
      '[^/]+\\.(pem|key|p12|pfx|jks|keystore)',
      'id_(rsa|dsa|ecdsa|ed25519)(?!\\.pub$)[^/]*',
      '\\.ssh/(?!known_hosts(\\.old)?$|config$|authorized_keys$|[^/]+\\.pub$)[^/]+',
      '\\.(netrc|npmrc|pypirc|pgpass|my\\.cnf|git-credentials|yarnrc\\.yml|envrc|vault-token)',
      '\\.config/git/credentials',
      '\\.cargo/credentials(\\.toml)?',
      '\\.gem/credentials',
      '\\.aws/(credentials|config)',
      '\\.docker/config\\.json',
      '\\.config/gh/hosts\\.ya?ml',
      '(\\.composer|\\.config/composer)/auth\\.json',
      '\\.kube/config',
      '\\.gnupg/[^/]+',
      '\\.claude/\\.credentials\\.json',
      '\\.config/gcloud/[^/]+\\.(json|db)',
      '\\.config/github-copilot/[^/]+',
      '\\.terraform\\.d/credentials\\.tfrc\\.json',
      '\\.m2/settings(-security)?\\.xml',
      '\\.gradle/gradle\\.properties',
      '\\.azure/[^/]+',
      '\\.oci/config',
      '\\.config/(hub|glab-cli/config\\.yml)',
    ].join('|') +
    ')$',
  'i',
)

/** The credential stores a home folder holds, for a glob or a recursive read rooted there. */
const HOME_SECRETS = [
  '.netrc', '.npmrc', '.pypirc', '.pgpass', '.git-credentials', '.aws/credentials', '.docker/config.json',
  '.config/gh/hosts.yml', '.composer/auth.json', '.config/composer/auth.json', '.kube/config', '.ssh/id_rsa', '.ssh/id_ed25519',
  '.claude/.credentials.json', '.config/git/credentials', '.cargo/credentials', '.cargo/credentials.toml', '.gem/credentials', '.vault-token',
  '.ssh/id_ecdsa', '.ssh/id_dsa', '.config/github-copilot/oauth.json', '.config/github-copilot/apps.json', '.config/github-copilot/hosts.json',
  '.terraform.d/credentials.tfrc.json', '.m2/settings.xml', '.gradle/gradle.properties', '.oci/config', '.config/hub', '.config/glab-cli/config.yml',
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
  // Spelled with letters the volume folds (`.ſſh/id_rsa`), it is the same file (`folded`).
  return path !== '' && (SECRET_FILE.test(path) || SECRET_FILE.test(folded(path)))
}

/** The `~/Library` folders where apps keep their data, tokens and cookies. */
const LIBRARY_AREAS: ReadonlySet<string> = new Set(['application support', 'containers', 'group containers', 'keychains', 'cookies'])

/** The folders under `~/.claude` a session reads: what it loads (skills, agents, commands, plugins) and its plans. */
const CLAUDE_FOLDERS: ReadonlySet<string> = new Set(['plans', 'skills', 'agents', 'commands', 'plugins'])

/** The folder under `~/.claude/projects/` where Claude Code keeps a project's memory, transcripts and saved tool output. */
const projectFolderOf = (root: string) => root.replace(/[^A-Za-z0-9]/g, '-')

/**
 * The credential area of the home folder a path lies in, or undefined (S-AG-05). Tools keep tokens
 * under names no list keeps up with, so the guard refuses a read there whatever the file's name (fail
 * closed): every entry at the top of the home folder whose name starts with a dot (`~/.config`,
 * `~/.aws`, `~/.netrc`, `~/.claude.json`), and the app-data folders of `~/Library`. Claude's own
 * folders stay readable: this project's folder under `~/.claude/projects/` (memory, transcripts, saved
 * tool output), its plans, and the skills, agents, commands and plugins it loads. Names compare as the
 * volume compares them (`folded`: letter case and the letters it folds), and a path under another
 * spelling the guard cannot follow (`aliasRootOf`: a firmlink, a mounted volume, the kernel's prefixes)
 * returns that spelling's root (fail closed).
 *
 * @param path an absolute path
 * @param home the person's home folder
 * @param root the umbrella checkout, which names this project's folder
 */
export function credentialAreaOf(path: string, home: string | undefined, root: string | undefined): string | undefined {
  if (!path.startsWith('/')) return undefined
  const plain = normalized(path)
  const alias = aliasRootOf(plain)
  if (alias !== undefined) return alias
  if (home === undefined || home === '' || home === '/') return undefined
  const homeParts = normalized(home).split('/').slice(1)
  const all = plain.split('/').slice(1)
  if (all.length <= homeParts.length || homeParts.some((part, i) => folded(part) !== folded(all[i] ?? ''))) return undefined
  const parts = all.slice(homeParts.length)
  const [top = '', second = '', third = ''] = parts.map(folded)
  if (top.startsWith('.')) {
    // The public files of `~/.ssh` stay readable, as `SECRET_FILE` keeps them: `known_hosts`, `config`, `authorized_keys`, `*.pub`.
    if (top === '.ssh' && parts.length === 2 && /^(known_hosts(\.old)?|config|authorized_keys|[^/]+\.pub)$/.test(folded(parts[1] ?? ''))) return undefined
    if (top !== '.claude' || parts.length === 1) return `${home}/${parts[0]}`
    if (CLAUDE_FOLDERS.has(second) || (second === 'projects' && root !== undefined && third !== '' && third === folded(projectFolderOf(root)))) return undefined
    return `${home}/${parts[0]}`
  }
  return top === 'library' && LIBRARY_AREAS.has(second) ? `${home}/${parts[0]}/${parts[1]}` : undefined
}

/**
 * Whether a word names a secret where the command runs: a secret file (`isSecretPath`), or a file a
 * credential area of the home folder holds, by name or by a wildcard (`reachesCredentialArea`). A word
 * that climbs out of a folder (`climbsOutOf`), or a tilde the guard cannot resolve (zsh's named
 * directories `~name`, which include `~HOME`; the directory stack `~-`, `~+1`), may name one (fail closed).
 */
function isSecretFor(word: string, ctx: Ctx): boolean {
  if (isSecretPath(word)) return true
  const plain = withoutRedirection(word).replace(/^[^=]*=/, '').replace(/^@/, '')
  if (plain === '') return false
  if (climbsOutOf(plain)) return true
  const path = absoluteOf(plain, ctx)
  if (path === undefined) return isNamedTilde(plain, ctx)
  return reachesCredentialArea(path, ctx.guard.home, ctx.guard.root)
}

/** Whether a word starts with a tilde the guard does not resolve, once it knows the home folder: `~name`, `~-`, `~+1` (see `absoluteOf`). */
const isNamedTilde = (word: string, ctx: Ctx) => ctx.guard.home !== undefined && /^~[^/]/.test(word)

/** zsh's extended glob operators (`^x`, `x~y`, `x#`): `setopt extendedglob` makes the shell expand them, and the guard does not read options. */
const EXTENDED_GLOB = /[\^~#]/

/** Whether a path segment holds a wildcard, zsh's extended operators included. */
const isWildSegment = (segment: string) => isGlob(segment) || EXTENDED_GLOB.test(segment)

/**
 * Whether a path segment may name an entry, as the volume compares names (`folded`): a glob by its
 * pattern with wildcards matching a leading dot (zsh's `GLOB_DOTS`, bash's `dotglob`), whatever the case,
 * and folded too, which only adds matches; an extended operator or a POSIX class, which the guard does
 * not read, anything (fail closed).
 */
function segmentMatches(segment: string, name: string): boolean {
  if (EXTENDED_GLOB.test(segment) || segment.includes('[:')) return true
  if (!isGlob(segment)) return folded(segment) === folded(name)
  return globRegexOf(segment, true, true).test(name) || globRegexOf(folded(segment), true, true).test(folded(name))
}

/** Whether a path segment may name an entry whose name starts with a dot: see `segmentMatches`. */
function mayMatchDotName(segment: string): boolean {
  if (EXTENDED_GLOB.test(segment)) return true
  const c = segment[0]
  if (c === '.' || c === '*' || c === '?') return true
  const klass = c === '[' ? bracketOf(segment, 0) : undefined
  return klass !== undefined && (segment.slice(0, klass.end + 1).includes('[:') || new RegExp(klass.source).test('.'))
}

/**
 * Where an absolute path reaches files under another spelling, which no link the hook could follow
 * resolves, or undefined (S-AG-05, S-AG-09): the kernel's own entries at the root (`/.vol/<device>/<inode>`
 * opens any file by its number; `/.nofollow/…`, `/.resolve/<flags>/…` and `/.file/…` any path), the
 * mounted volumes (`/Volumes/<boot volume>` links to `/`), the system's volumes (`/System/Volumes/Data/Users/x`
 * is `/Users/x`, a firmlink `realpath` keeps as written), and a container's `/proc` (`/proc/self/root/…`,
 * `/proc/<pid>/cwd/…`, the open files, the environment, the memory; `/proc/meminfo` and `/proc/1/status`
 * stay plain). Every dot-entry at the root counts (fail closed). A wildcard there is read by
 * `wildRootReaches`, where the rest of the path says whether it leads anywhere.
 *
 * @param path an absolute path, as written
 */
export function aliasRootOf(path: string): string | undefined {
  const [, first = '', second, third] = normalized(path).split('/')
  if (first === '' || isWildSegment(first)) return undefined
  const name = folded(first)
  if (name.startsWith('.') || name === 'volumes') return `/${first}`
  if (name === 'proc') {
    const isAlias = (entry: string) => ['root', 'cwd', 'fd', 'map_files', 'task', 'environ', 'mem'].some(e => segmentMatches(entry, e))
    return third !== undefined && (isWildSegment(third) || isAlias(third)) ? `/${first}` : undefined
  }
  if (name === 'system' && second !== undefined && (second.includes('**') || segmentMatches(second, 'Volumes'))) return `/${first}/${second}`
  return undefined
}

/** Whether a path's first segment is a wildcard that may match another spelling's root (`aliasRootOf`). */
const mayBeAliasRoot = (path: string) => {
  const first = normalized(path).split('/')[1] ?? ''
  return isWildSegment(first) && (first.includes('**') || mayMatchDotName(first) || ['Volumes', 'proc', 'System'].some(name => segmentMatches(first, name)))
}

/**
 * Whether a path whose first segment is a wildcard reaches, through another spelling's root the
 * wildcard may match (`aliasRootOf`), what `reaches` refuses: the rest after the one to three segments
 * those roots take (`/.nofollow`, `/Volumes/<volume>`, `/System/Volumes/Data`, `/proc/self/root`), or a file
 * by its numbers (`/.vol/<device>/<inode>`). A `**` may reach anything. A sed address (`/^a/,/^b/p`)
 * leads nowhere from there.
 */
function wildRootReaches(path: string, reaches: (rest: string) => boolean): boolean {
  if (!mayBeAliasRoot(path)) return false
  const segments = normalized(path).split('/').slice(1)
  const first = segments[0] ?? ''
  if (first.includes('**')) return true
  const isDotted = mayMatchDotName(first)
  const mayBeNumber = (segment: string | undefined) =>
    segment !== undefined && (isWildSegment(segment) ? ['1', '16777220'].some(n => segmentMatches(segment, n)) : /^\d+$/.test(segment))
  if (isDotted && mayBeNumber(segments[1]) && mayBeNumber(segments[2])) return true
  return [1, 2, 3].some(k => segments.length > k && reaches(`/${segments.slice(k).join('/')}`))
}

/**
 * Whether a word climbs out of a folder it names (`a/../b`), S-AG-05 and S-AG-09: the shell resolves `..`
 * from where the folder really is, through its links (`workspace/vendor/waffle-commons/*` link to the
 * components), while the guard reads `a/../b` as `b`, so the word may name a file anywhere. A leading
 * `../` climbs from the working folder, which is no link.
 */
export function climbsOutOf(word: string): boolean {
  let named = false
  for (const part of word.split('/')) {
    if (part === '..' && named) return true
    if (part !== '' && part !== '.' && part !== '..') named = true
  }
  return false
}

/**
 * Where a blind agent's read outside the umbrella may find copies of a release audit's run files, or
 * the umbrella under another spelling, or undefined (S-AG-09): every other spelling (`aliasRootOf`),
 * the home folder's other folders (the session transcripts and the memory under `~/.claude/projects/`,
 * the vault, other checkouts), the temporary folders (scratch pads, task output, `/var/folders`), and the
 * core dumps. The engine's own docs (`/tmp/claude-*\/bundled-skills/`) hold no session. Glob-aware.
 *
 * @param path an absolute path outside the umbrella, as written
 */
export function blindOutsideOf(path: string): string | undefined {
  const alias = aliasRootOf(path)
  if (alias !== undefined) return alias
  const plain = normalized(path)
  if (!isGlob(plain) && /^\/(private\/)?tmp\/claude-[^/]+\/bundled-skills(\/|$)/.test(folded(plain))) return undefined
  const [, first = '', second = ''] = plain.split('/')
  if (first === '') return undefined
  // A wildcard at the root that may match another spelling's root: a blind agent names its files outright.
  if (mayBeAliasRoot(plain)) return `/${first}`
  if (['Users', 'tmp', 'var', 'cores'].some(name => segmentMatches(first, name))) return `/${first}`
  if (segmentMatches(first, 'private') && (second === '' || segmentMatches(second, 'tmp') || segmentMatches(second, 'var'))) return `/${first}/${second}`
  return undefined
}

/**
 * Whether a path, made absolute, may name a file in a credential area (S-AG-05): through another
 * spelling (`aliasRootOf`), by name (`credentialAreaOf` on its fixed part), or by wildcards whose
 * segments can match the home folder's own, then a dot-name, or `Library` and an app-data folder. A `**`
 * there may match any depth (fail closed). A pattern that parts from that path, such as a sed address
 * `/[[:alpha:]]/p`, reaches none.
 */
function reachesCredentialArea(path: string, home: string | undefined, root: string | undefined, level = 0): boolean {
  if (aliasRootOf(path) !== undefined) return true
  if (level < 3 && wildRootReaches(path, rest => reachesCredentialArea(rest, home, root, level + 1))) return true
  if (home === undefined || home === '' || home === '/') return false
  const segments = path.split('/')
  const at = segments.findIndex(segment => isWildSegment(segment))
  const fixed = segments.slice(0, at === -1 ? segments.length : at).join('/') || '/'
  if (credentialAreaOf(fixed, home, root) !== undefined) return true
  const homeParts = normalized(home).split('/')
  const depth = homeParts.length
  // Past the entry under the home folder and its folder in `~/Library`, the fixed part decided.
  if (at === -1 || at > depth + 1) return false
  for (let i = 1; i < depth; i++) {
    const segment = segments[i]
    if (segment === undefined) return false
    if (segment.includes('**')) return true
    if (!segmentMatches(segment, homeParts[i] ?? '')) return false
  }
  const [top, second] = [segments[depth], segments[depth + 1]]
  if (top === undefined) return false
  if (top.includes('**') || mayMatchDotName(top)) return true
  if (!segmentMatches(top, 'Library') || second === undefined) return false
  return second.includes('**') || [...LIBRARY_AREAS].some(area => segmentMatches(second, area))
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
  /**
   * Where the agent running the line may write, for an agent the cockpit confines (its Write scope):
   * the refusal for a file it may not write, absolute, or undefined. Undefined: no confinement.
   */
  writeScope?: (path: string) => string | undefined
  /**
   * The scripts a folder's `composer.json` declares, by the folder on the host (absolute), each with
   * its body entries when the working body is the git-tracked one (null when it differs, or is not
   * tracked), or undefined when the file cannot be read: an undocumented script runs only when its
   * tracked body is itself allowed (`composerScriptTableOf`).
   */
  composerScripts?: (folder: string) => Readonly<Record<string, readonly string[] | null>> | undefined
  /** The umbrella's current branch (`.git/HEAD`), or undefined: `git merge --no-ff origin/<it>` is allowed there. */
  umbrellaBranch?: string
  /** Where a folder a command names (`git -C <path>`, as written, made absolute) really is, through symlinks and `..`; undefined when unknown. */
  realPathOf?: (path: string) => string | undefined
  /**
   * What an absolute path outside the umbrella is on the host, links followed (`outsidePathsOf` lists
   * the ones a command names): undefined when it does not exist or was not looked up. A recursive search
   * may take a file out there, never a folder.
   */
  pathKindOf?: (path: string) => 'file' | 'dir' | 'other' | undefined
  /**
   * The commands a read-only agent may run, for an agent the cockpit holds to an allow-list (the audit
   * agents, `agents.ts`): every simple command it runs must be one of them. Undefined: no allow-list.
   */
  allowList?: AgentAllowList
  /** Why an agent may not read a path, absolute (a blind verifier's run files), or undefined. Undefined: no read scope. */
  readScope?: (path: string) => string | undefined
  /** The one repository outside the umbrella the person lets Claude push (the `notesRepo` option); undefined: none, or an agent runs the line. */
  notesRepo?: NotesRepo
}

/** The notes repository: where it really is, and its settings as `git config --list -z` prints them (undefined when git could not read them). */
export type NotesRepo = {
  path: string
  config: string | undefined
}

/** The commands an agent held to an allow-list may run beyond the read-only ones every such agent has. */
export interface AgentAllowList {
  /** The agent type, for the refusal. */
  agent: string
  /** The `wfl` commands it may run (`audit:status`, …). */
  wfl: readonly string[]
  /** Whether it may run the gate checks in the dev container (`composer tests|linter|analyzer|guard|igor`, `vendor/bin/phpunit`). */
  container: boolean
  /** The analysers it may run with `python3` (the soak analyst's): none when absent. */
  analysers?: readonly AgentAnalyser[]
}

/**
 * A script an agent may run with `python3 <script> …`: its path in the umbrella, and for a harness with
 * subcommands the one it may run with the run folder it names (`--run-dir <folder>`), which must lie in
 * one of `runDirIn` (umbrella paths, or `~/…`). Without `command` the script takes one file or folder.
 */
export interface AgentAnalyser {
  script: string
  command?: string
  runDirIn?: readonly string[]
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
  /** What hands this line its words when it is not the Bash tool's own: `eval`, `sh -c`, `find -exec`, an alias. */
  via: string | undefined
}

/** The containers this repository's compose files define (workspace/, skeleton/, bench/): the only ones `docker exec` reaches. */
const DEV_CONTAINERS = new Set([
  'waffle-dev', 'waffle-downstream', 'legacy-backend', 'waffle-redis', 'waffle-postgres', 'waffle-mongo', 'waffle-mysql', 'waffle-mariadb',
  'waffle-app-dev', 'waffle-app-prod',
  'engine-a', 'engine-a-mem', 'engine-b', 'engine-b-dyn', 'engine-c', 'engine-c-mem', 'engine-d', 'engine-d-mem', 'bench-postgres', 'bench-k6',
  'rolling-app-1', 'rolling-app-2', 'rolling-lb',
  // contributions/ecoshield-gateway's compose files: the named containers, and the default project's.
  'ecoshield-gateway', 'ecoshield-legacy-nginx', 'ecoshield-legacy-fpm', 'ecoshield-redis', 'ecoshield-postgres', 'ecoshield-lab-postgres',
])

/** A container the gateway's compose files name by service, in its default project (`ecoshield-gateway-<service>-<n>`). */
const GATEWAY_CONTAINER = /^ecoshield-gateway[-_](gateway|legacy-nginx|legacy-fpm|redis|bench-postgres|lab-postgres)[-_]\d+$/

/** `docker` options before the subcommand that take a separate value. */
const DOCKER_OPTION_WITH_VALUE = new Set(['-c', '--context', '-H', '--host', '--config', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey'])

/** The folder the pane keeps its one-time sign tokens in, under the home folder; Claude never names it. */
export const SIGN_TOKEN_DIR = '.local/state/waffle-cockpit/sign-tokens'

/** A path with `.` and `..` resolved and no trailing slash. */
export function normalized(path: string): string {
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
  // `~name` stays unresolved: zsh reads it as a named directory, a user's home folder, a `hash -d` entry or any parameter holding a path (`~HOME`).
  if (home !== undefined) path = path.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, home)
  if (ctx.isInContainer && root !== undefined) path = path.replace(/^\/waffle-commons(?=\/|$)/, root)
  if (path.startsWith('/')) return normalized(path)
  return ctx.cwd === undefined || /^[~$]/.test(path) ? undefined : normalized(`${ctx.cwd}/${path}`)
}

const dirnameOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 1))

/** Whether a folder is, or holds, another: `/` holds everything. */
const holds = (folder: string, path: string) => folder === '/' || path === folder || path.startsWith(`${folder}/`)

/** The letters APFS folds onto plain ones beyond letter case (Unicode's full case folding): the long s, the sharp s, the Latin ligatures. */
const FOLDED_LETTERS: Readonly<Record<string, string>> = {
  'ſ': 's',
  'ß': 'ss',
  'ẞ': 'ss',
  'ﬀ': 'ff',
  'ﬁ': 'fi',
  'ﬂ': 'fl',
  'ﬃ': 'ffi',
  'ﬄ': 'ffl',
  'ﬅ': 'st',
  'ﬆ': 'st',
}

/**
 * A name as the umbrella's and the home folder's volume compares it (S-AG-05, S-AG-09). APFS ignores
 * normalization and folds letter case the full Unicode way: `Keychainſ`, `KEYCHAINS` and `Keychains` open
 * one folder, as do `waﬀle` and `waffle`, or `ß` and `ss` (measured 2026-12-09). The decomposition turns the
 * Kelvin sign into `K`; the dotless `ı` stays itself, as it does on the volume.
 */
export const folded = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[ſßẞﬀ-ﬆ]/gu, letter => FOLDED_LETTERS[letter] ?? letter)
    .toLowerCase()

/**
 * Whether a folder holds a path as the volume compares names (`folded`): `PROJECT_SYSTEM/Audits` and
 * `project_ſystem/Audits` are `project_system/Audits` there. Every check that refuses a path by where it
 * lies uses it (S-AG-09).
 */
const holdsFolded = (folder: string, path: string) => holds(folded(folder), folded(path))

/** Whether a word holds a glob the shell expands: `*`, `?`, `[…]`, `{a,b}`. */
const isGlob = (word: string) => /[*?[]|\{[^}]*,/.test(word)

/**
 * A shell glob as a regular expression. A segment that starts with a wildcard does not match a
 * leading dot, as the shell expands it; `isDotted` lets it (fnmatch, as `--include` reads it).
 * `ignoreCase` matches whatever the letter case, for a glob tried against secret files: the folders
 * it names resolve on a case-insensitive volume, and zsh's `NO_CASE_GLOB` matches names so too.
 */
function globRegexOf(glob: string, isDotted = false, ignoreCase = false): RegExp {
  const segments = glob.split('/').map(segment => {
    let out = !isDotted && /^[*?[]/.test(segment) ? '(?!\\.)' : ''
    for (let i = 0; i < segment.length; i++) {
      const c = segment[i] ?? ''
      const klass = c === '[' ? bracketOf(segment, i) : undefined
      if (c === '*') out += '[^/]*'
      else if (c === '?') out += '[^/]'
      else if (klass !== undefined) {
        out += klass.source
        i = klass.end
      } else if (c === '{' && segment.indexOf('}', i) !== -1) {
        const close = segment.indexOf('}', i)
        out += `(?:${segment.slice(i + 1, close).split(',').map(alt => [...alt].map(regexLiteral).join('')).join('|')})`
        i = close
      } else out += regexLiteral(c)
    }
    return out
  })
  const flags = ignoreCase ? 'i' : ''
  try {
    return new RegExp(`^${segments.join('/')}$`, flags)
  } catch {
    return new RegExp(`^${[...glob].map(regexLiteral).join('')}$`, flags)
  }
}

/** A character as a regular expression that matches it alone: every metacharacter escaped. */
const regexLiteral = (c: string) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/**
 * The bracket expression a `[` at `i` opens, as a regular-expression class, and the index of its `]`;
 * undefined when the shell reads the `[` as itself: no closing `]`, or a class no expression can
 * hold (a reversed range such as `[z-a]`, `[FRZ-01\]`).
 */
function bracketOf(segment: string, i: number): { source: string; end: number } | undefined {
  let j = i + 1
  const isNegated = segment[j] === '!' || segment[j] === '^'
  if (isNegated) j++
  const start = j
  if (segment[j] === ']') j++ // a `]` first in the class is itself
  while (j < segment.length && segment[j] !== ']') j++
  if (j >= segment.length || j === start) return undefined
  const body = [...segment.slice(start, j)].map(ch => (ch === '-' ? '-' : regexLiteral(ch))).join('')
  const source = `[${isNegated ? '^' : ''}${body}]`
  try {
    new RegExp(source)
  } catch {
    return undefined
  }
  return { source, end: j }
}

/** The secret file a glob word expands to, as far as the guard can tell, or undefined. */
function globSecretOf(word: string, ctx: Ctx): string | undefined {
  const glob = withoutRedirection(word).replace(/^[^=]*=/, '').replace(/^@/, '')
  if (!isGlob(glob)) return undefined
  const path = absoluteOf(glob, ctx)
  const { home, root, secretFiles } = ctx.guard
  if (path !== undefined && reachesCredentialArea(path, home, root)) return glob
  if (path === undefined || root === undefined || secretFiles === undefined) {
    const last = globRegexOf(glob.slice(glob.lastIndexOf('/') + 1), false, true)
    const sample = SECRET_SAMPLES.find(name => last.test(name) && isSecretPath(`${glob.slice(0, glob.lastIndexOf('/') + 1)}${name}`))
    return sample === undefined ? undefined : glob
  }
  const re = globRegexOf(path, false, true)
  const known = secretFiles.find(file => re.test(file))
  if (known !== undefined) return glob
  return home !== undefined && HOME_SECRETS.some(name => re.test(`${home}/${name}`)) ? glob : undefined
}

/** Every secret file a read rooted at a folder reaches, filtered by name; the folder itself before the first scan. */
function exposedAllUnder(folder: string, ctx: Ctx, isNamed: (name: string) => boolean): string[] {
  const { home, root, secretFiles } = ctx.guard
  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  if (secretFiles === undefined && root !== undefined && (holdsFolded(folder, root) || holdsFolded(root, folder))) return [folder]
  const stored = home === undefined ? [] : HOME_SECRETS.map(s => `${home}/${s}`)
  return [...(secretFiles ?? []), ...stored].filter(f => holdsFolded(folder, f) && isNamed(name(f)))
}

/** The secret files a read rooted at a folder reaches, filtered by name; the folder itself before the first scan. */
function exposedUnder(folder: string, ctx: Ctx, isNamed: (name: string) => boolean): string | undefined {
  const { home, root, secretFiles } = ctx.guard
  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const file = secretFiles?.find(f => holdsFolded(folder, f) && isNamed(name(f)))
  if (file !== undefined) return file
  // Before the first scan the guard knows no files: a read in or around the umbrella is refused.
  if (secretFiles === undefined && root !== undefined && (holdsFolded(folder, root) || holdsFolded(root, folder))) return folder
  if (home !== undefined) {
    const stored = HOME_SECRETS.map(s => `${home}/${s}`).find(f => holdsFolded(folder, f) && isNamed(name(f)))
    if (stored !== undefined) return stored
  }
  return undefined
}

/** A path's segments, `.` and `..` resolved: `[]` for `/`. */
const segmentsOf = (path: string) => normalized(path).split('/').filter(segment => segment !== '')

/**
 * The credential area a folder holds or lies in, or undefined (S-AG-05): a folder in one
 * (`credentialAreaOf`, another spelling included), the home folder and every folder above it (they hold
 * its dot-entries), and `~/Library` (it holds the app data). A copy, an archive or a link of it puts the
 * area where every path looks plain. Wildcards count by what they may match.
 */
function credentialAreaHeldBy(folder: string, ctx: Ctx): string | undefined {
  const { home, root } = ctx.guard
  const within = credentialAreaOf(folder, home, root)
  if (within !== undefined) return within
  if (mayBeAliasRoot(folder)) return `/${segmentsOf(folder)[0] ?? ''}`
  if (home === undefined || home === '' || home === '/') return undefined
  const named = segmentsOf(folder)
  const homeNamed = segmentsOf(home)
  const isAbove = named.length <= homeNamed.length && named.every((segment, i) => segmentMatches(segment, homeNamed[i] ?? ''))
  if (isAbove) return `${home}/.*`
  const isLibrary = named.length === homeNamed.length + 1 && named.every((segment, i) => segmentMatches(segment, homeNamed[i] ?? 'Library'))
  return isLibrary ? `${home}/Library` : undefined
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

/** Each heredoc of a command line: the row that starts it, and its body. */
function heredocsOf(line: string): { row: string; body: string }[] {
  const out: { row: string; body: string; tag: string; isIndented: boolean; lines: string[] }[] = []
  const pending: typeof out = []
  for (const row of line.split('\n')) {
    const open = pending[0]
    if (open !== undefined) {
      if ((open.isIndented ? row.replace(/^\t+/, '') : row) === open.tag) pending.shift()
      else open.lines.push(row)
      continue
    }
    for (const match of row.matchAll(/(?<!<)<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/g)) {
      const heredoc = { row, body: '', tag: match[3] ?? '', isIndented: match[1] === '-', lines: [] }
      out.push(heredoc)
      pending.push(heredoc)
    }
  }
  return out.map(h => ({ row: h.row, body: h.lines.join('\n') }))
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
 * Stands in a word where the shell expands something at run time that the guard cannot read: a
 * variable (`$a`, `${a}`, `$1`), a command substitution (`$(…)`, a backtick) or a process
 * substitution (`<(…)`). `$HOME` and `${HOME}` stay as they are: the guard resolves them.
 */
export const DYNAMIC = '\u{E000}'

/** Starts a word that is an unquoted redirection operator (`<`, `2>>`, `<<`, `&>`); its target is the next word. */
export const REDIRECT = '\u{E001}'

/**
 * Stands in a word for a command substitution that only reads and prints a literal: a commit id,
 * a date (`$(git rev-parse HEAD)`, `$(git log -1 --format=%h)`, `$(date +%s)`). Where a word names a
 * ref, a tag, a file to read or a command, it counts as `DYNAMIC`; elsewhere (a file a command
 * writes, a redirection's target, an ordinary command's argument) it is a literal.
 */
export const LITERAL_SUBSTITUTION = '\u{E002}'

/**
 * Stands in a word for an input process substitution (`<(…)`): the shell passes a `/dev/fd/N` path
 * to the command's output, which the guard reads on its own. A reader may take it; anywhere else it
 * counts as `DYNAMIC`.
 */
export const PROCESS_INPUT = '\u{E006}'

/**
 * Stands in a word for the variable of a `for` loop over words the guard cannot read (`for c in
 * $(scripts/list-components.sh)`): one word with no blank in it. It may name the folder a command
 * runs in after a literal path (`git -C /r/$c`, `docker exec -w /waffle-commons/$c`); anywhere else
 * it counts as `DYNAMIC`.
 */
export const LOOP_VALUE = '\u{E007}'

/**
 * Stands in a word for the variable of a `for` loop over `$(scripts/list-components.sh)`, the
 * umbrella's own list of its components (AGENTS.md §4): one component folder name. It names a folder
 * like `LOOP_VALUE`, and a reader may take a file under it whose name is spelled out
 * (`cat /r/$c/composer.json`); anywhere else it counts as `DYNAMIC`.
 */
export const COMPONENT_VALUE = '\u{E009}'

/** Whether a word holds an expansion the guard cannot read, a read-only substitution included. */
const isDynamic = (word: string) => /[\u{E000}\u{E002}\u{E006}\u{E007}\u{E009}]/u.test(word)

/** Whether a word holds an expansion the guard cannot read, not counting a read-only substitution. */
const isUnknown = (word: string) => /[\u{E000}\u{E006}\u{E007}\u{E009}]/u.test(word)

/** Whether a word is a folder a loop's variable completes after a literal path (`/r/$c`): it can be no option and no other word. */
const isLoopFolder = (word: string) => {
  const at = word.includes(LOOP_VALUE) ? word.indexOf(LOOP_VALUE) : word.indexOf(COMPONENT_VALUE)
  const slash = word.indexOf('/')
  return at !== -1 && slash !== -1 && slash < at && !word.startsWith('-') && !/[\u{E000}\u{E002}\u{E006}]/u.test(word)
}

/**
 * Whether a reader's word names a file under one component of a `list-components.sh` loop, as
 * `<literal folder>/$c/<literal path>`: the file's name is spelled out, and no secret file the scan
 * knows matches it, or sits under it, whatever folder the component is.
 */
function isComponentRead(word: string, ctx: Ctx): boolean {
  const at = word.indexOf(COMPONENT_VALUE)
  if (at === -1 || word.indexOf(COMPONENT_VALUE, at + 1) !== -1 || word.startsWith('-') || /[\u{E000}\u{E001}\u{E002}\u{E006}\u{E007}]/u.test(word)) return false
  const before = word.slice(0, at)
  const after = word.slice(at + 1)
  if (!before.endsWith('/') || !/^\/[^*?[\]{}]*[^/*?[\]{}.][^/*?[\]{}]*$/.test(after) || isGlob(before)) return false
  const folder = absoluteOf(before, ctx)
  const secrets = ctx.guard.secretFiles
  if (folder === undefined || secrets === undefined) return false
  const reach = new RegExp(`^${regexLiteral(folder === '/' ? '' : folder)}/.+${regexLiteral(after)}(/|$)`)
  return !secrets.some(file => reach.test(file))
}

/** A word as the person would read it in a refusal. */
const shown = (word: string) =>
  word.replaceAll(REDIRECT, '').replaceAll(DYNAMIC, '$…').replaceAll(LITERAL_SUBSTITUTION, '$(…)').replaceAll(PROCESS_INPUT, '<(…)').replaceAll(LOOP_VALUE, '$…').replaceAll(COMPONENT_VALUE, '$…')

/** The git subcommands whose output a substitution may take as a literal. */
const LITERAL_GIT = new Set(['rev-parse', 'log'])

/**
 * The commands a command substitution runs, added to `commands`, and what stands in its place:
 * `LITERAL_SUBSTITUTION` for one read-only command (`git … rev-parse|log …`, `date …`) whose words
 * are all literal, `DYNAMIC` for the rest.
 */
function substitutionOf(inner: string, commands: string[][]): string {
  const own: string[][] = []
  tokenize(inner, own)
  commands.push(...own)
  const words = own.length === 1 ? (own[0] ?? []) : []
  if (words.length === 0 || words.some(w => isDynamic(w) || w.startsWith(REDIRECT))) return DYNAMIC
  const name = basenameOf(words[0] ?? '')
  const args = words.slice(1)
  if (name === 'date') return args.some(a => a === '-s' || a.startsWith('--set') || /^-[^-]*s/.test(a)) ? DYNAMIC : LITERAL_SUBSTITUTION
  if (name !== 'git' || gitExecVerdictOf(words, args) !== undefined) return DYNAMIC
  if (args.some(a => a === '-c' || a.startsWith('--config-env') || a.startsWith('--exec-path'))) return DYNAMIC
  return LITERAL_GIT.has(gitSubOf(args) ?? '') ? LITERAL_SUBSTITUTION : DYNAMIC
}

/** The index of the `)` that closes a `(` opened just before `start`, past quotes and nesting; the line's length when none. */
function closingParenOf(line: string, start: number): number {
  let depth = 1
  for (let i = start; i < line.length; i++) {
    const c = line[i]
    if (c === '\\') i++
    else if (c === "'") {
      const close = line.indexOf("'", i + 1)
      i = close === -1 ? line.length : close
    } else if (c === '"') i = closingQuoteOf(line, i + 1)
    else if (c === '`') i = closingBacktickOf(line, i + 1)
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return line.length
}

/** The index of the `"` that closes a double quote opened just before `start`. */
function closingQuoteOf(line: string, start: number): number {
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '"') return i
    else if (line[i] === '$' && line[i + 1] === '(') i = closingParenOf(line, i + 2)
  }
  return line.length
}

/** The index of the backtick that closes one opened just before `start`. */
function closingBacktickOf(line: string, start: number): number {
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '`') return i
  }
  return line.length
}

const ANSI_C_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?',
}

/** An ANSI-C quoted string (`$'…'`) opened just before `start`, decoded as bash decodes it, and the index of its closing quote. */
function ansiCOf(line: string, start: number): { text: string; end: number } {
  let text = ''
  let i = start
  while (i < line.length && line[i] !== "'") {
    if (line[i] !== '\\' || i + 1 >= line.length) {
      text += line[i] ?? ''
      i++
      continue
    }
    const n = line[i + 1] ?? ''
    const digits = (re: RegExp, max: number, from: number) => {
      let j = from
      while (j < line.length && j - from < max && re.test(line[j] ?? '')) j++
      return line.slice(from, j)
    }
    if (ANSI_C_ESCAPES[n] !== undefined) {
      text += ANSI_C_ESCAPES[n]
      i += 2
    } else if (n === 'x' || n === 'u' || n === 'U') {
      const hex = digits(/[0-9A-Fa-f]/, n === 'x' ? 2 : n === 'u' ? 4 : 8, i + 2)
      text += hex === '' ? `\\${n}` : String.fromCodePoint(Number.parseInt(hex, 16))
      i += 2 + hex.length
    } else if (/[0-7]/.test(n)) {
      const octal = digits(/[0-7]/, 3, i + 1)
      text += String.fromCodePoint(Number.parseInt(octal, 8))
      i += 1 + octal.length
    } else if (n === 'c' && i + 2 < line.length) {
      text += String.fromCodePoint((line.codePointAt(i + 2) ?? 64) & 31)
      i += 3
    } else {
      text += `\\${n}`
      i += 2
    }
  }
  // Bash ends the string at a NUL (`$'0.1.0-beta7\0x'` is `0.1.0-beta7`).
  const nul = text.indexOf('\0')
  return { text: nul === -1 ? text : text.slice(0, nul), end: i }
}

/** The command substitutions inside a text the guard does not otherwise split (a `${…}` body), added to `commands`. */
function substitutionsIn(text: string, commands: string[][]): void {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && text[i + 1] === '(') {
      const close = closingParenOf(text, i + 2)
      tokenize(text.slice(i + 2, close), commands)
      i = close
    } else if (text[i] === '`') {
      const close = closingBacktickOf(text, i + 1)
      tokenize(text.slice(i + 1, close), commands)
      i = close
    }
  }
}

/**
 * Heads a command the tokenizer adds for an expansion of a variable whose name says it holds a
 * secret (`$GH_TOKEN`, `${#DB_PASSWORD}`): the guard refuses the line, whatever reads the value.
 */
export const SECRET_EXPANSION = '\u{E008}'

/**
 * Heads a command the tokenizer adds for an unquoted zsh `(…)` it cannot expand exactly (glob
 * qualifiers, a group with a quote or an expansion in it): the guard refuses the line.
 */
export const UNREAD_GROUP = '\u{E00A}'

/** Adds the `SECRET_EXPANSION` command for a variable whose name says it holds a secret. */
function secretExpansionOf(name: string, commands: string[][]): void {
  if (SECRET_VARIABLE.test(name)) commands.push([SECRET_EXPANSION, name])
}

/**
 * The expansion a `$` at `i` starts, as a word holds it, and the index of its last character. The
 * commands a substitution runs are added to `commands`. A `$` that starts nothing is itself.
 */
function expansionAt(line: string, i: number, commands: string[][]): { text: string; end: number } {
  const n = line[i + 1] ?? ''
  if (n === '(') {
    const close = closingParenOf(line, i + 2)
    return { text: substitutionOf(line.slice(i + 2, close), commands), end: close }
  }
  if (n === '{') {
    const found = line.indexOf('}', i + 2)
    const close = found === -1 ? line.length : found
    const body = line.slice(i + 2, close)
    substitutionsIn(body, commands)
    secretExpansionOf(/^[#!]?(\w*)/.exec(body)?.[1] ?? '', commands)
    return { text: body === 'HOME' ? '$HOME' : DYNAMIC, end: close }
  }
  if (/[A-Za-z_]/.test(n)) {
    let j = i + 1
    while (j < line.length && /\w/.test(line[j] ?? '')) j++
    secretExpansionOf(line.slice(i + 1, j), commands)
    return { text: line.slice(i + 1, j) === 'HOME' ? '$HOME' : DYNAMIC, end: j - 1 }
  }
  if (/[0-9@*#?$!-]/.test(n)) return { text: DYNAMIC, end: i + 1 }
  return { text: '$', end: i }
}

/** A double-quoted string opened just before `start`, as bash reads it, and the index of its closing quote. */
function doubleQuotedOf(line: string, start: number, commands: string[][]): { text: string; end: number } {
  let text = ''
  let i = start
  while (i < line.length && line[i] !== '"') {
    const c = line[i] ?? ''
    if (c === '\\' && i + 1 < line.length) {
      const n = line[i + 1] ?? ''
      if (n !== '\n') text += '$`"\\'.includes(n) ? n : `\\${n}`
      i += 2
    } else if (c === '$') {
      const expansion = expansionAt(line, i, commands)
      text += expansion.text
      i = expansion.end + 1
    } else if (c === '`') {
      const close = closingBacktickOf(line, i + 1)
      text += substitutionOf(line.slice(i + 1, close), commands)
      i = close + 1
    } else {
      text += c
      i++
    }
  }
  return { text, end: i }
}

/** The redirection operators, longest first. */
const REDIRECT_OPERATOR = /^(<<<|<<-|<<|<>|<&|<|>>|>\||>&|>|&>>|&>)/

/** Splits a command line the way bash does, adding each simple command to `commands`. */
function tokenize(line: string, commands: string[][]): void {
  let words: string[] = []
  let word = ''
  let hasWord = false

  const endWord = () => {
    if (hasWord) words.push(...bracesExpanded(word))
    word = ''
    hasWord = false
  }
  const endCommand = () => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }
  const add = (text: string) => {
    word += text
    hasWord = true
  }

  for (let i = 0; i < line.length; i++) {
    const c = line[i] ?? ''
    const n = line[i + 1] ?? ''

    if (c === "'") {
      const close = line.indexOf("'", i + 1)
      add(close === -1 ? line.slice(i + 1) : line.slice(i + 1, close))
      i = close === -1 ? line.length : close
    } else if (c === '$' && n === "'") {
      const quoted = ansiCOf(line, i + 2)
      add(quoted.text)
      i = quoted.end
    } else if (c === '"' || (c === '$' && n === '"')) {
      const quoted = doubleQuotedOf(line, c === '"' ? i + 1 : i + 2, commands)
      add(quoted.text)
      i = quoted.end
    } else if (c === '\\') {
      // A backslash-newline is a line continuation: bash deletes both, inside a word too.
      if (n !== '\n' && i + 1 < line.length) add(n)
      i++
    } else if (c === '$') {
      const expansion = expansionAt(line, i, commands)
      add(expansion.text)
      i = expansion.end
    } else if (c === '`') {
      const close = closingBacktickOf(line, i + 1)
      add(substitutionOf(line.slice(i + 1, close).replaceAll('\\`', '`'), commands))
      i = close
    } else if ((c === '<' || c === '>') && n === '(') {
      const close = closingParenOf(line, i + 2)
      tokenize(line.slice(i + 2, close), commands)
      add(c === '<' ? PROCESS_INPUT : DYNAMIC)
      i = close
    } else if (c === '<' || c === '>' || (c === '&' && n === '>')) {
      // A redirection splits the word before it (`cat<.env` is `cat <.env`), but for a file descriptor (`2>`).
      let fd = ''
      if (hasWord && /^\d+$/.test(word)) {
        fd = word
        word = ''
        hasWord = false
      } else endWord()
      const operator = REDIRECT_OPERATOR.exec(line.slice(i))?.[0] ?? c
      words.push(`${REDIRECT}${fd}${operator}`)
      i += operator.length - 1
    } else if (c === '#' && !hasWord) {
      const newline = line.indexOf('\n', i)
      i = newline === -1 ? line.length : newline - 1
    } else if (c === ' ' || c === '\t') {
      endWord()
    } else if (c === '(' && hasWord && word === '=') {
      // zsh's `=(…)` runs the command and passes the name of a file that holds its output, as `<(…)` does.
      const close = closingParenOf(line, i + 1)
      tokenize(line.slice(i + 1, close), commands)
      word = ''
      add(PROCESS_INPUT)
      i = close
    } else if (c === '(' && isGlobParenAt(line, i, word, hasWord, words)) {
      // zsh reads an unquoted `(…)` inside a word, or opening an argument, as a glob group (`(a|b)`: the
      // words it may stand for) or, at the word's end, as glob qualifiers (`(.)`, `(N)`, `(:s/…/…/)`,
      // `(e:…:)`), which keep the word only when a file of that name exists, rewrite it, or run code.
      // The guard expands a group it reads exactly; anything else refuses the line (fail closed).
      const close = closingParenOf(line, i + 1)
      const group = zshGroupAt(line, i)
      if (group === undefined) {
        commands.push([UNREAD_GROUP, line.slice(i, close + 1)])
        add(DYNAMIC)
      } else add(group)
      i = close
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')') {
      endCommand()
    } else {
      // An unquoted brace or comma may be a brace expansion: `bracesExpanded` reads it when the word ends.
      add(c === '{' ? BRACE_OPEN : c === ',' ? BRACE_COMMA : c === '}' ? BRACE_CLOSE : c)
    }
  }
  endCommand()
}

/** The words before which a `(` opens a subshell or a condition, never a glob group. */
const GROUP_KEYWORDS = /^(if|then|else|elif|while|until|do|!|time|\{|in|case|coproc|function|\[\[)$/

/**
 * Whether an unquoted `(` at `line[i]` is zsh glob syntax: inside a word or opening an argument. It is
 * not when it opens a subshell (a command's first word, or after a keyword), a function's `()`, or an
 * array (`name=(…)`, `name+=(…)`).
 */
function isGlobParenAt(line: string, i: number, word: string, hasWord: boolean, words: string[]): boolean {
  if (line[i + 1] === ')') return false
  if (hasWord) return !/^[A-Za-z_][A-Za-z0-9_]*\+?=$/.test(word)
  return words.length > 0 && !GROUP_KEYWORDS.test(words[words.length - 1] ?? '')
}

/**
 * The brace form (`{a,b}`, each alternative at least twice) of the zsh glob group `(a|b)` that opens at
 * `line[i]` inside a word or as an argument (zsh matches it as `a` or `b`), or undefined when the guard
 * does not read it exactly: unclosed, holding a space, a quote, an expansion, an operator or an extended
 * glob operator (`#`, `^`, `~`), or glob qualifiers, which a trailing `(…)` holding no `|` and no `(`
 * is (zsh's BARE_GLOB_QUAL).
 */
function zshGroupAt(line: string, i: number): string | undefined {
  const close = closingParenOf(line, i + 1)
  const content = line.slice(i + 1, close)
  if (close >= line.length || content === '' || !/^[^\s;&<>'"`$\\#^~]*$/.test(content)) return undefined
  if (/^($|[\s;&|<>)])/.test(line.slice(close + 1)) && !/[|(]/.test(content)) return undefined
  const groupOf = (text: string): string => {
    const alternatives: string[] = []
    let current = ''
    for (let k = 0; k < text.length; k++) {
      const ch = text[k] ?? ''
      if (ch === '(') {
        const end = closingParenOf(text, k + 1)
        current += groupOf(text.slice(k + 1, end))
        k = end
      } else if (ch === '|') {
        alternatives.push(current)
        current = ''
      } else current += ch === '{' ? BRACE_OPEN : ch === ',' ? BRACE_COMMA : ch === '}' ? BRACE_CLOSE : ch
    }
    alternatives.push(current)
    return `${BRACE_OPEN}${[...alternatives, ...(alternatives.length === 1 ? alternatives : [])].join(BRACE_COMMA)}${BRACE_CLOSE}`
  }
  return groupOf(content)
}

/** An unquoted `{`, `,` and `}` while a word is read: quoted ones are themselves. */
const BRACE_OPEN = '\u{E003}'
const BRACE_COMMA = '\u{E004}'
const BRACE_CLOSE = '\u{E005}'

/** How many words one brace expansion may yield before the guard reads the word as one it cannot (fail closed). */
const MAX_BRACE_WORDS = 1024

/** A word with its unquoted braces back as characters. */
const bracesAsText = (word: string) => word.replaceAll(BRACE_OPEN, '{').replaceAll(BRACE_COMMA, ',').replaceAll(BRACE_CLOSE, '}')

/** The words a sequence expression (`1..3`, `01..03`, `a..e..2`) yields, padded and not (bash 3 and 5, zsh), or undefined. */
function sequenceOf(inner: string): string[] | undefined {
  const numbers = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(inner)
  const letters = /^([A-Za-z])\.\.([A-Za-z])(?:\.\.(-?\d+))?$/.exec(inner)
  const match = numbers ?? letters
  if (match === null) return undefined
  const from = numbers === null ? (match[1] ?? 'a').charCodeAt(0) : Number(match[1])
  const to = numbers === null ? (match[2] ?? 'a').charCodeAt(0) : Number(match[2])
  const step = Math.abs(Number(match[3] ?? '1')) || 1
  if (Math.abs(to - from) / step > MAX_BRACE_WORDS) return [DYNAMIC]
  const width = numbers === null ? 0 : Math.max((match[1] ?? '').length, (match[2] ?? '').length)
  const out: string[] = []
  for (let n = from; from <= to ? n <= to : n >= to; n += from <= to ? step : -step) {
    if (numbers === null) out.push(String.fromCharCode(n))
    else {
      out.push(String(n))
      if (/^-?0\d/.test(match[1] ?? '') || /^-?0\d/.test(match[2] ?? '')) out.push(`${n < 0 ? '-' : ''}${String(Math.abs(n)).padStart(width - (n < 0 ? 1 : 0), '0')}`)
    }
  }
  return out
}

/**
 * The words a word yields once the shell expands its unquoted braces (`{a,b}`, `x{,y}`, `{1..3}`),
 * as bash does: each alternative in turn, nested ones too, an empty result dropped. A brace with
 * neither a comma nor a sequence is itself (`{}`, `{x}`, `HEAD@{1}`).
 */
function bracesExpanded(word: string, budget = { words: MAX_BRACE_WORDS }): string[] {
  if (!word.includes(BRACE_OPEN)) return [bracesAsText(word)]
  for (let i = 0; i < word.length; i++) {
    if (word[i] !== BRACE_OPEN) continue
    let depth = 0
    let close = -1
    const commas: number[] = []
    for (let j = i; j < word.length; j++) {
      const c = word[j]
      if (c === BRACE_OPEN) depth++
      else if (c === BRACE_CLOSE && --depth === 0) {
        close = j
        break
      } else if (c === BRACE_COMMA && depth === 1) commas.push(j)
    }
    if (close === -1) continue
    const inner = word.slice(i + 1, close)
    const alternatives =
      commas.length > 0 ? [i, ...commas].map((at, k) => word.slice(at + 1, [...commas, close][k])) : sequenceOf(bracesAsText(inner))
    if (alternatives === undefined) continue
    const out: string[] = []
    for (const alternative of alternatives) {
      for (const expanded of bracesExpanded(`${word.slice(0, i)}${alternative}${word.slice(close + 1)}`, budget)) {
        if (--budget.words < 0) return [DYNAMIC]
        if (expanded !== '') out.push(expanded)
      }
    }
    return out
  }
  return [bracesAsText(word)]
}

/**
 * Splits a command line into simple commands, each a list of words, as bash reads it: quotes
 * (`'…'`, `"…"`, `$'…'`) and escapes resolved, a backslash-newline deleted, comments dropped.
 * Operators (`;` `&&` `||` `|` `&`, newlines) and subshell parentheses end a simple command. A
 * command substitution's commands come as their own, and its place in the word holds `DYNAMIC`,
 * as does a variable; a redirection is a word of its own that starts with `REDIRECT`.
 */
export function simpleCommandsOf(line: string): string[][] {
  const commands: string[][] = []
  tokenize(line, commands)
  return commands
}

/** The index just past a quoted or substituted span that starts at `i` (`'…'`, `"…"`, a backtick, `$(…)`, `${…}`), or `i` when none does. */
function pastQuoted(line: string, i: number): number {
  const c = line[i]
  const n = line[i + 1]
  if (c === '\\') return i + 2
  if (c === "'") {
    const close = line.indexOf("'", i + 1)
    return close === -1 ? line.length : close + 1
  }
  if (c === '$' && n === "'") return ansiCOf(line, i + 2).end + 1
  if (c === '"') return closingQuoteOf(line, i + 1) + 1
  if (c === '$' && n === '"') return closingQuoteOf(line, i + 2) + 1
  if (c === '`') return closingBacktickOf(line, i + 1) + 1
  if (c === '$' && n === '(') return closingParenOf(line, i + 2) + 1
  if (c === '$' && n === '{') {
    const close = line.indexOf('}', i + 2)
    return close === -1 ? line.length : close + 1
  }
  return i
}

/** Whether a shell word may start at `i`: the line's start, or after a blank or an operator. */
const startsWord = (line: string, i: number) => i === 0 || /[\s;&|()]/.test(line[i - 1] ?? '')

/** Whether the keyword `word` sits at `i` as a word of its own. */
const keywordAt = (line: string, i: number, word: string) => startsWord(line, i) && line.startsWith(word, i) && /^([\s;&|()]|$)/.test(line.slice(i + word.length, i + word.length + 1))

/** A loop word the guard substitutes as it is: no quote, glob, blank, tilde or expansion to re-read. */
const LOOP_WORD = /^[A-Za-z0-9_./:@%+=,-]+$/

/** How many iterations, and how many characters, the unrolled line may reach before the guard reads the loop as it stands. */
const MAX_ITERATIONS = 256
const MAX_UNROLLED = 200_000

/** The body with each `$name` and `${name}` outside single quotes replaced by a literal word. */
function substituted(body: string, name: string, value: string): string {
  let out = ''
  let isInDouble = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i] ?? ''
    if (!isInDouble && (c === "'" || c === '\\' || (c === '$' && body[i + 1] === "'"))) {
      const end = pastQuoted(body, i)
      out += body.slice(i, end)
      i = end - 1
    } else if (c === '\\') {
      out += body.slice(i, i + 2)
      i++
    } else if (c === '"') {
      isInDouble = !isInDouble
      out += c
    } else if ((c === '$' && body[i + 1] === '(') || c === '`') {
      // A substitution is a command line of its own, where single quotes quote again.
      const start = c === '`' ? i + 1 : i + 2
      const end = c === '`' ? closingBacktickOf(body, start) : closingParenOf(body, start)
      out += `${body.slice(i, start)}${substituted(body.slice(start, end), name, value)}${body.slice(end, end + 1)}`
      i = end
    } else if (c === '$' && body.startsWith(`\${${name}}`, i)) {
      out += value
      i += name.length + 2
    } else if (c === '$' && body.startsWith(name, i + 1) && !/\w/.test(body[i + 1 + name.length] ?? '')) {
      out += value
      i += name.length
    } else out += c
  }
  return out
}

/**
 * The line with each `for NAME in WORDS; do BODY; done` whose words are literal unrolled: the body once
 * per word, `$NAME` replaced by it, as the shell runs it. A loop the guard cannot read as literal (an
 * expanded or globbed word, a body that sets NAME, too many iterations) stays as it is, and its
 * `$NAME` fails closed where a guarded command reads it.
 */
export function unrolledLoops(line: string, depth = 0, isLister: (word: string) => boolean = () => false): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    const past = pastQuoted(line, i)
    if (past > i) {
      out += line.slice(i, past)
      i = past
      continue
    }
    const head = keywordAt(line, i, 'for') ? /^for[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]+in[ \t]/.exec(line.slice(i)) : null
    const loop = head === null || depth >= 3 ? undefined : loopAt(line, i, head[0].length, head[1] ?? '', isLister)
    if (loop === undefined) {
      out += line[i] ?? ''
      i++
      continue
    }
    const bodies = loop.words.map(word => unrolledLoops(substituted(loop.body, loop.name, word), depth + 1, isLister))
    const unrolled = bodies.join('\n')
    if (unrolled.length > MAX_UNROLLED) {
      out += line[i] ?? ''
      i++
      continue
    }
    out += `${loop.prefix}${unrolled}\n`
    i = loop.end
  }
  return out
}

/** A literal assignment that is a command of its own (`C=http;`, `G=/abs &&`): its name and value. */
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=([A-Za-z0-9_./:@%+=,-]+)(?=[ \t]*(?:;(?!;)|&&|\n|$))/

/** The words that open a compound command, or run one conditionally: an assignment after one may not run. */
const COMPOUND = /^(if|then|else|elif|fi|while|until|do|done|case|esac|for|select|function|coproc|time|\{|\}|!|\[\[)(?=[\s;&|()]|$)/

/**
 * The line with each `$NAME` and `${NAME}` that a literal assignment earlier on the line sets
 * replaced by its value, as the shell runs it: `C=http; docker exec -w /waffle-commons/$C …`. Only an
 * assignment every later command sees is read: a command of its own, reached through `;`, a newline
 * or `&&` after it, with nothing before it that could skip it (`&&`, `||`, a pipe, a subshell, a
 * compound command), and nothing after it that could set NAME again (`read`, `export`, `eval`, …).
 */
export function resolvedAssignments(line: string): string {
  let i = 0
  let isAtStart = true
  while (i < line.length) {
    if (isAtStart) {
      while (/[ \t\n]/.test(line[i] ?? '')) i++
      const rest = line.slice(i)
      if (COMPOUND.test(rest)) return line
      const assignment = ASSIGNMENT.exec(rest)
      if (assignment !== null) {
        const [whole, name = '', value = ''] = assignment
        const end = i + whole.length
        const after = line.slice(end)
        const setsAgain = new RegExp(
          `(^|[\\s;&|({])${name}(\\[[^\\]]*\\])?\\+?=|\\b(read|getopts|mapfile|readarray|unset|eval|source|declare|typeset|export|local|readonly|let)\\b|\\b(for|select)\\s+${name}\\b|printf\\s+-v|(^|[\\s;&|(])\\.\\s`,
        )
        if (!setsAgain.test(after)) return `${line.slice(0, end)}${resolvedAssignments(substituted(after, name, value))}`
      }
      isAtStart = false
      continue
    }
    const past = pastQuoted(line, i)
    if (past > i) {
      i = past
      continue
    }
    const c = line[i] ?? ''
    if (c === '#' && startsWord(line, i)) {
      const newline = line.indexOf('\n', i)
      if (newline === -1) return line
      i = newline
    } else if ((c === ';' && line[i + 1] !== ';') || c === '\n') {
      isAtStart = true
      i++
    } else if (/[&|(){}]/.test(c)) {
      return line
    } else i++
  }
  return line
}

/** The loop a `for NAME in` at `i` opens, when its words are literal and its body leaves NAME alone; undefined otherwise. */
function loopAt(line: string, i: number, headLength: number, name: string, isLister: (word: string) => boolean): { name: string; words: string[]; body: string; end: number; prefix: string } | undefined {
  let j = i + headLength
  const listStart = j
  while (j < line.length && line[j] !== ';' && line[j] !== '\n') {
    const past = pastQuoted(line, j)
    j = past > j ? past : j + 1
  }
  const list = line.slice(listStart, j)
  const listed = simpleCommandsOf(list)
  // The list's own words come last: the commands its substitutions run come first.
  const own = listed.at(-1) ?? []
  const isLiteral = listed.length === 1 && own.every(w => LOOP_WORD.test(w))
  if (own.length === 0 || own.length > MAX_ITERATIONS || own.some(w => w.startsWith(REDIRECT))) return undefined
  // `$(scripts/list-components.sh)` alone lists the umbrella's components: each is one `COMPONENT_VALUE`.
  const lister = listed[0] ?? []
  const isComponents = listed.length === 2 && own.length === 1 && own[0] === DYNAMIC && lister.length === 1 && isLister(lister[0] ?? '')
  // A list the guard cannot read runs once more with `LOOP_VALUE`, its substitutions kept as `:`'s words.
  const words = isLiteral ? own : isComponents ? [COMPONENT_VALUE] : [...new Set([...own.filter(w => LOOP_WORD.test(w)), LOOP_VALUE])]
  const prefix = isLiteral ? '' : `: ${list}\n`
  j++
  while (/\s/.test(line[j] ?? '')) j++
  if (!keywordAt(line, j, 'do')) return undefined
  const bodyStart = j + 2
  let depth = 1
  for (let k = bodyStart; k < line.length; ) {
    const past = pastQuoted(line, k)
    if (past > k) {
      k = past
      continue
    }
    if (keywordAt(line, k, 'do')) depth++
    else if (keywordAt(line, k, 'done') && --depth === 0) {
      const body = line.slice(bodyStart, k)
      const sets = new RegExp(`(^|[\\s;&|({])${name}(\\[[^\\]]*\\])?\\+?=|\\b(read|getopts|mapfile|readarray|unset)\\b|-v\\s*${name}\\b`)
      // A value the guard cannot read stays one word only while the body leaves the field separators alone.
      const splits = !isLiteral && /\bIFS\b/.test(body)
      return sets.test(body) || splits ? undefined : { name, words, body, end: k + 4, prefix }
    }
    k++
  }
  return undefined
}

/** The words without their redirections (each operator and its target). */
function withoutRedirections(words: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    if ((words[i] ?? '').startsWith(REDIRECT)) i++
    else out.push(words[i] ?? '')
  }
  return out
}

/** Reserved words that only open or close a compound command: the command is the word after them. */
const RESERVED = new Set(['{', '}', '!', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', 'esac'])

/**
 * The words after redirections, reserved words, leading `VAR=value` assignments and wrapper commands,
 * with each wrapper's options and their values skipped; `env -S '<words>'` runs the words it splits.
 * `via` names the wrapper that hands the command words the guard cannot see (`xargs`, from its
 * standard input) or text it splits itself (`env -S`).
 */
function unwrap(all: string[]): { cmd: string[]; via: string | undefined } {
  const words = withoutRedirections(all)
  let via: string | undefined
  let i = 0
  while (i < words.length) {
    const w = words[i] ?? ''
    const name = w.slice(w.lastIndexOf('/') + 1)
    const valued = WRAPPERS[name]
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || RESERVED.has(w)) {
      i++
    } else if (w === 'function') {
      i += 2 // `function f { …; }`: the name, then the body
    } else if (w === 'coproc') {
      i += words[i + 2] === '{' ? 2 : 1 // `coproc NAME { …; }` or `coproc <command>`
    } else if (valued !== undefined) {
      if (name === 'xargs') via = 'xargs'
      i++
      while (i < words.length && (words[i] ?? '').startsWith('-') && words[i] !== '--') {
        const option = words[i] ?? ''
        if (name === 'env' && (option === '-S' || option === '--split-string' || option.startsWith('--split-string=') || /^-[^-]*S/.test(option))) {
          const at = option.indexOf('S')
          const text = option.startsWith('--split-string=') ? option.slice('--split-string='.length) : option.startsWith('--') || at === option.length - 1 ? (words[++i] ?? '') : option.slice(at + 1)
          const inner = unwrap([...(simpleCommandsOf(text)[0] ?? []), ...words.slice(i + 1)])
          return { cmd: inner.cmd, via: inner.via ?? 'env -S' }
        }
        i += valued.has(option) ? 2 : 1
      }
      if (words[i] === '--') i++
      if (WRAPPER_TAKES_ONE.has(name) && i < words.length) i++
    } else {
      break
    }
  }

  return { cmd: words.slice(i), via }
}

/** The command a simple command runs, with its arguments: see `unwrap`. */
const commandWordsOf = (words: string[]) => unwrap(words).cmd

const basenameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Whether a push refspec only ever names the authorised release tag: `T`, `refs/tags/T`, `tags/T`, `T:refs/tags/T`. */
function isReleaseTagSpec(spec: string, releaseTag: string): boolean {
  return releaseTag !== '' && spec.split(':').every(side => side.replace(/^(refs\/)?tags\//, '') === releaseTag)
}

/**
 * Whether a refspec may name a tag on either side, as git resolves it: `refs/tags/…`, `tags/…` (git
 * completes it to `refs/tags/…`), a bare version, any glob (`refs/*:refs/*`, `*:*`, and the `?` or
 * `[…]` the shell may expand into a tag ref: `ta[g]s/…`), a `+` prefix taken off first.
 */
const namesTagRef = (spec: string) => /[*?[]/.test(spec) || spec.split(':').some(side => /^(refs\/)?tags\//.test(side.replace(/^\+/, '')) || VERSION_TAG.test(side.replace(/^\+/, '')))

/** Whether a fetch refspec writes a tag ref, or a glob of refs, on this side: its destination is `refs/tags/…`, `tags/…`, a version or a glob. */
const fetchesIntoTag = (spec: string) => {
  const at = spec.indexOf(':')
  if (at === -1) return false
  const destination = spec.slice(at + 1)
  return /[*?[]/.test(destination) || /^(refs\/)?tags\//.test(destination) || VERSION_TAG.test(destination) || isDynamic(destination)
}

/** The `git push` options the push rules read, spelled in full. */
const PUSH_OPTIONS = ['--delete', '--prune', '--tags', '--follow-tags', '--mirror', '--all', '--force', '--force-with-lease']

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

/** `git tag` options that take a separate value. */
const GIT_TAG_VALUED = new Set(['-m', '--message', '-F', '--file', '-u', '--local-user', '--cleanup', '--sort', '--format', '--contains', '--no-contains', '--points-at', '--merged', '--no-merged', '--color', '--column', '--trailer'])

/** The `git tag` options that list or verify tags rather than create one. */
const GIT_TAG_LISTS = /^(-l|--list|-n\d*|-v|--verify|--contains|--no-contains|--points-at|--merged|--no-merged|--sort|--format|--column|-d|--delete)(=|$)/

/** The short `git tag` options that take a value: the rest of a cluster after one is its value (`-am x`, `-mx`). */
const GIT_TAG_SHORT_VALUED = 'mFu'

/** The short `git tag` options that list, verify or delete rather than create: `-ln`, `-n5`, `-v`, `-d`. */
const GIT_TAG_SHORT_LISTS = 'lnvd'

/**
 * The tag a `git tag` command creates: its first operand when it lists nothing; undefined otherwise.
 * A short cluster is read as git reads it: each letter in turn, up to one that takes a value (`-am x`
 * is `-a -m x`, `-sm x` is `-s -m x`).
 */
function tagCreatedOf(rest: string[]): string | undefined {
  const operands: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? ''
    if (GIT_TAG_LISTS.test(a)) return undefined
    if (a === '--') {
      operands.push(...rest.slice(i + 1))
      break
    }
    if (/^-[^-]/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const c = a[j] ?? ''
        if (GIT_TAG_SHORT_LISTS.includes(c)) return undefined
        if (GIT_TAG_SHORT_VALUED.includes(c)) {
          if (j === a.length - 1) i++
          break
        }
      }
    } else if (a.startsWith('-')) i += GIT_TAG_VALUED.has(a) ? 1 : 0
    else operands.push(a)
  }
  return operands[0]
}

const tagPushConfigRefusal = (what: string, releaseTag: string) =>
  `\`${what}\` makes a later push send tags (\`push.followTags\`, a push refspec or a mirror), so an ordinary branch push could fire the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`

/** The git config keys that make another command, or another file, stand behind an ordinary one: an alias, an include. */
const GIT_CONFIG_INDIRECT_KEY = /^(alias\..+|include\.path|includeif\..+)$/i

const gitConfigRefusal = (what: string, releaseTag: string) =>
  `\`${what}\` changes git's configuration behind the guard's back (an alias, an include, an edited or rewritten config file, a \`GIT_CONFIG_*\` variable), so an ordinary git command could push tags and fire the LIVE release wave (AGENTS.md §6). Ask the person to change git's configuration. ${tagHintOf(releaseTag)}`

/**
 * A git configuration file, however the path is spelled: a repository's `.git/config` (a submodule's
 * in-tree one too), a submodule's `.git/modules/…/config`, a worktree's, the global `~/.gitconfig`,
 * the XDG `git/config` and the system `gitconfig`. macOS folders ignore case, so the match does too.
 */
const GIT_CONFIG_FILE = /(^|\/)(\.?git\/config(\.worktree)?|[^/]+\.git\/config(\.worktree)?|[^/]*\.git\/(modules\/.+|worktrees\/[^/]+)\/config(\.worktree)?|\.?gitconfig[^/]*)$/i

/** A git hooks folder or a file in it (a repository's, a submodule's, a worktree's, a bare one's), and the umbrella's tracked hook scripts. */
const GIT_HOOK_FILE = /(^|\/)([^/]*\.git\/((modules\/.+|worktrees\/[^/]+)\/)?hooks|scripts\/hooks)(\/|$)/i

/** A git ref store: the `refs/` folder and the `packed-refs` file, a submodule's and a bare repository's too. */
const GIT_REF_FILE = /(^|\/)[^/]*\.git\/((modules\/.+|worktrees\/[^/]+)\/)?(refs(\/|$)|packed-refs$)/i

/** gh's own configuration: its aliases (`config.yml`) and its logins (`hosts.yml`). */
const GH_CONFIG_FILE = /(^|\/)gh\/(config|hosts)\.ya?ml$/i

/** The AI layer the guard belongs to: the permission settings (the team's, the local ones, the user's) and this plugin. */
const AI_LAYER_FILE = /(^|\/)\.claude\/(settings(\.local)?\.json$|plugins\/waffle-cockpit(\/|$))/i

/** A word as a path, its redirection and any `key=` taken off, `.`, `..` and repeated slashes resolved. */
function plainPathOf(word: string): string {
  const path = withoutRedirection(word).replace(/^[^=]*=/, '')
  if (path === '') return ''
  return path.includes('..') ? normalized(path) : path.replace(/\/+/g, '/').replace(/(^|\/)(\.\/)+/g, '$1')
}

/** Whether a word names a git configuration file: see `GIT_CONFIG_FILE`. */
export function isGitConfigPath(word: string): boolean {
  const plain = plainPathOf(word)
  return plain !== '' && GIT_CONFIG_FILE.test(plain)
}

/** Whether a word names a git hook (or a hooks folder), or one of the umbrella's tracked hook scripts. */
export function isGitHookPath(word: string): boolean {
  const plain = plainPathOf(word)
  return plain !== '' && GIT_HOOK_FILE.test(plain)
}

/** Whether a word names a git ref store: a tag written there is a tag created. */
export function isGitRefPath(word: string): boolean {
  const plain = plainPathOf(word)
  return plain !== '' && GIT_REF_FILE.test(plain)
}

/** Whether a word names gh's configuration (its aliases, its logins). */
export const isGhConfigPath = (word: string) => GH_CONFIG_FILE.test(plainPathOf(word))

/** Whether a word names the permission settings or this plugin's own files. */
export const isAiLayerPath = (word: string) => AI_LAYER_FILE.test(plainPathOf(word))

/** Whether a word names a file only the person changes: git's configuration, hooks and refs, gh's configuration, the AI layer. */
export const isProtectedGitPath = (word: string) => isGitConfigPath(word) || isGitHookPath(word) || isGitRefPath(word) || isGhConfigPath(word) || isAiLayerPath(word)

/** A sed script or inline code that names a git configuration file. */
const GIT_CONFIG_TEXT = /\.?git\/+config|gitconfig|\.git\/+modules\//i

/** A sed script or inline code that names one of the protected files: see `isProtectedGitPath`. */
const PROTECTED_TEXT = /\.?git\/+config|gitconfig|\.git\/+(modules|hooks|refs|worktrees)\b|packed-refs|scripts\/+hooks\/|gh\/+(config|hosts)\.ya?ml|\.claude\/+(settings|plugins\/+waffle-cockpit)/i

/** Why `git <args>` is refused, or undefined. */
function gitVerdictOf(args: string[], releaseTag: string): string | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) {
    i += GIT_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  }
  const sub = args[i]
  const rest = args.slice(i + 1)

  const pushConfig = args.slice(0, i).find((a, k) => args[k - 1] === '-c' && TAG_PUSH_KEY.test(a.replace(/=.*$/s, '')))
  if (pushConfig !== undefined) return tagPushConfigRefusal(`-c ${pushConfig}`, releaseTag)

  if (sub === 'config' && !rest.some(a => GIT_CONFIG_READS.has(a))) {
    const key = rest.find(a => TAG_PUSH_KEY.test(a.replace(/=.*$/s, '')))
    if (key !== undefined) return tagPushConfigRefusal(`git config ${key}`, releaseTag)
    const hook = rest.find(a => GIT_CONFIG_INDIRECT_KEY.test(a) || a === '-e' || a === '--edit' || a === 'edit')
    if (hook !== undefined) return gitConfigRefusal(`git config ${hook}`, releaseTag)
    // A key that names a program git runs (a hook folder, a pager, a helper, a filter), set in any scope.
    const sets = rest.includes('set') || rest.some(a => a === '--add' || a === '--replace-all')
    const program = rest.find((a, k) => GIT_EXEC_KEY.test(a) && (sets || (rest[k + 1] !== undefined && !(rest[k + 1] ?? '').startsWith('-'))))
    if (program !== undefined) return gitConfigRefusal(`git config ${program}`, releaseTag)
  }

  // An `ext::` transport runs a program as the remote.
  const external = rest.find(a => /(^|[=:])ext::/i.test(a))
  if (external !== undefined) return `\`${external}\`: an \`ext::\` URL makes git run a program as the remote, which the allow rules present as a fetch or a clone. Ask the person.`

  // A ref written by hand: a tag created without `git tag`, or a batch of ref updates the guard cannot read.
  if (sub === 'update-ref' || sub === 'symbolic-ref') {
    const tagRef = rest.find(a => !a.startsWith('-') && (namesTagRef(a) || isDynamic(a)))
    if (tagRef !== undefined || rest.includes('--stdin')) {
      return `\`git ${sub} ${tagRef ?? '--stdin'}\` writes a tag ref by hand: a release tag, once pushed, fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`
    }
  }
  if (sub === 'fast-import') return `\`git fast-import\` creates the refs (tags included) its standard input names, which the guard cannot read. ${tagHintOf(releaseTag)}`

  if (sub === 'fetch' || sub === 'pull') {
    // The first operand is the remote; `tag <name>` fetches `refs/tags/<name>:refs/tags/<name>`.
    const operands = rest.filter(a => !a.startsWith('-')).slice(1)
    const intoTag = operands.find(spec => spec === 'tag' || fetchesIntoTag(spec))
    if (intoTag !== undefined) {
      return `\`git ${sub} … ${shown(intoTag)}\` writes a local tag ref (or a glob of refs) that a later push would send: a release tag fires the LIVE release wave (AGENTS.md §6). Fetch into a branch or \`FETCH_HEAD\`. ${tagHintOf(releaseTag)}`
    }
  }

  if ((sub === 'remote' && rest[0] === 'add') || sub === 'clone') {
    // A mirror remote, or a clone made with `--mirror` or a tag-push key, sends every tag on its next plain push.
    const mirror = rest.find(a => a === '--mirror' || a.startsWith('--mirror='))
    if (mirror !== undefined) return tagPushConfigRefusal(`git ${sub} ${mirror}`, releaseTag)
    const config = rest.flatMap((a, k) => (a === '-c' || a === '--config' ? [rest[k + 1] ?? ''] : a.startsWith('--config=') ? [a.slice('--config='.length)] : /^-c./.test(a) ? [a.slice(2)] : []))
    const key = config.find(c => TAG_PUSH_KEY.test(c.replace(/=.*$/s, '')) || GIT_CONFIG_INDIRECT_KEY.test(c.replace(/=.*$/s, '')))
    if (key !== undefined) return gitConfigRefusal(`git ${sub} -c ${key}`, releaseTag)
  }

  if (sub !== undefined && sub.startsWith('credential')) {
    return `\`git ${sub}\` hands out (or stores) the stored credentials: Claude never reads them. Ask the person.`
  }

  if (sub === 'submodule' && rest[0] === 'update' && rest.includes('--remote')) {
    return 'never "sync" with `git submodule update --remote`: it detaches every submodule from its pre-release branch (AGENTS.md §6). Use `wfl sync:status` (read-only).'
  }

  if (sub === 'push' || sub === 'send-pack') {
    const specs = rest.filter(a => !a.startsWith('-')).slice(1) // the first non-option word is the remote
    const tagFlags = rest.filter(a => turnsOn(a, '--tags', '--follow-tags', '--mirror', '--all'))
    const isDelete = rest.some(a => turnsOn(a, '--delete'))
    const tagRefs = specs.filter(spec => namesTagRef(spec.replaceAll('*', '')))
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

    // A glob may match any tag (`refs/*:refs/*`, `*:*`): refused, after the delete spellings it may come with.
    const globs = specs.filter(spec => spec.includes('*'))
    if (globs.length > 0) {
      return `tags are live: pushing ${globs.join(' ')} may send release tags, which fire the LIVE release wave (AGENTS.md §6). Name each branch. ${tagHintOf(releaseTag)}`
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
    const created = tagCreatedOf(rest)
    if (created !== undefined && VERSION_TAG.test(created) && created !== releaseTag) {
      return `\`git tag ${created}\`: a release tag, once pushed (\`--follow-tags\`, a mirror, a later push), fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`
    }
  }

  if (sub === 'merge' && rest.includes('--squash')) {
    return 'merges are merge commits, never squash: a squash orphans the commit the umbrella gitlink pins, and the release wave exits 3 (AGENTS.md §6).'
  }

  return undefined
}

/** A shell's options: how many words they take, and the letters it sets (`-eo pipefail -c`: `eoc`). */
function shellOptionsOf(args: string[]): { count: number; letters: string } {
  let letters = ''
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
      if (a.startsWith('-')) letters += a.slice(1)
      i += /[oO]$/.test(a) ? 2 : 1 // `-eo pipefail`: the cluster's last option takes the next word
    } else if (a.startsWith('--')) {
      i++
    } else {
      break
    }
  }

  return { count: i, letters }
}

/**
 * The script a shell runs: the first word after its options when one of them
 * is `-c`, alone or in a cluster (`-lc`, `-ec`, `-eo pipefail -c`). Undefined
 * when the shell runs no `-c` script.
 */
function shellScriptOf(args: string[]): string | undefined {
  const { count, letters } = shellOptionsOf(args)

  return letters.includes('c') ? args[count] : undefined
}

/**
 * The tool a pinned launcher runs once it has checked it, as the path that ran it before:
 * `scripts/mago-pinned.sh` is `vendor/bin/mago`. Undefined for any other path.
 */
function launchedToolOf(path: string): string | undefined {
  const [, folder = '', tool] = /^(.*\/)?scripts\/(mago|igor)-pinned\.sh$/.exec(path) ?? []
  if (tool === undefined || isDynamic(path)) return undefined

  return `${folder}vendor/bin/${tool === 'igor' ? 'igor-php' : tool}`
}

/** Why the tool a command starts through its pinned launcher is refused, or undefined: the launcher changes none of its rules. */
function launchedVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const cmd = commandWordsOf(words)
  const shell = SHELLS.has(basenameOf(cmd[0] ?? '')) ? shellOptionsOf(cmd.slice(1)) : undefined
  // `-c` runs the text it is given, which is read on its own, and `-n` runs nothing.
  if (shell !== undefined && /[cn]/.test(shell.letters)) return undefined
  const at = shell === undefined ? 0 : shell.count + 1
  const tool = launchedToolOf(cmd[at] ?? '')

  return tool === undefined ? undefined : verdictOfWords([tool, ...cmd.slice(at + 1)], ctx)
}

/** What a `docker [options] [container] exec [options] <container> <command…>` runs, or undefined. */
function dockerExecOf(args: string[]): { container: string; command: string[]; workdir: string | undefined; isPrivileged: boolean; env: string[]; user: string | undefined } | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += DOCKER_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  if (args[i] === 'container') i++
  if (args[i] !== 'exec') return undefined
  i++
  let workdir: string | undefined
  let isPrivileged = false
  let user: string | undefined
  const env: string[] = []
  while (i < args.length && (args[i] ?? '').startsWith('-')) {
    const a = args[i] ?? ''
    if (a === '-e' || a === '--env') env.push(args[i + 1] ?? '')
    else if (a.startsWith('--env=')) env.push(a.slice('--env='.length))
    else if (a === '--env-file' || a.startsWith('--env-file=')) env.push(a)
    else if (/^-[A-Za-z]*e/.test(a) && !a.startsWith('--')) env.push(a)
    if (a === '--privileged' || (a.startsWith('--privileged=') && a !== '--privileged=false')) isPrivileged = true
    // A cluster that ends in an option with a value takes the next word as it does (`-itu root`, `-itw /x`).
    const isValued = DOCKER_EXEC_OPTION_WITH_VALUE.has(a) || (!a.startsWith('--') && /^-[A-Za-z]*[euw]$/.test(a))
    // `-u root`, `-uroot`, `--user root`, `--user=root`, or `u` in a cluster (`-itu root`).
    if (a === '--user' || (!a.startsWith('--') && /^-[A-Za-z]*u$/.test(a))) user = `${a} ${args[i + 1] ?? ''}`
    else if (a.startsWith('--user=') || (/^-[A-Za-z]*u/.test(a) && !a.startsWith('--'))) user = a
    if (a === '--workdir' || (!a.startsWith('--') && /^-[A-Za-z]*w$/.test(a))) workdir = args[i + 1]
    else if (a.startsWith('--workdir=')) workdir = a.slice('--workdir='.length)
    i += isValued ? 2 : 1
  }
  return { container: args[i] ?? '', command: args.slice(i + 1), workdir, isPrivileged, env, user }
}

/** A `docker` command's subcommand past its options (`container cp` is `cp`, `compose …` is `compose`), or undefined for `exec`. */
function dockerSubOf(args: string[]): { sub: string; rest: string[] } | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += DOCKER_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  if (args[i] === 'container') i++
  const sub = args[i]
  return sub === undefined || sub === 'exec' ? undefined : { sub, rest: args.slice(i + 1) }
}

/** `docker compose` options that take a separate value. */
const COMPOSE_OPTION_WITH_VALUE = new Set(['-f', '--file', '-p', '--project-name', '--env-file', '--profile', '--project-directory', '--ansi', '--progress', '--parallel'])

/** The `docker compose config` flags that print names only, never the environment. */
const COMPOSE_CONFIG_LISTS = new Set(['--services', '--volumes', '--images', '--profiles', '--networks', '--hash', '-q', '--quiet'])

/** Why a `docker cp` or `docker compose config` reads a secret into the conversation, or undefined. */
function dockerSecretOf(name: string, args: string[], ctx: Ctx): string | undefined {
  const docker = name === 'docker-compose' ? { sub: 'compose', rest: args } : dockerSubOf(args)
  if (docker === undefined) return undefined
  if (docker.sub === 'cp') {
    const secret = docker.rest.filter(a => !a.startsWith('-')).find(a => isSecretFor(a.replace(/^[^:/]+:/, ''), ctx) || globSecretOf(a, ctx) !== undefined)
    if (secret !== undefined) return secretRefusal(secret)
  }
  if (docker.sub === 'run' || docker.sub === 'create') {
    const mounted = mountedSecretOf(docker.rest, ctx)
    if (mounted !== undefined) return mounted
  }
  if (docker.sub === 'inspect' || ((docker.sub === 'image' || docker.sub === 'network' || docker.sub === 'volume') && docker.rest[0] === 'inspect')) {
    const formats = docker.rest.flatMap((a, i) => (a === '-f' || a === '--format' ? [docker.rest[i + 1] ?? ''] : a.startsWith('--format=') ? [a.slice('--format='.length)] : /^-f./.test(a) ? [a.slice(2)] : []))
    if (formats.length === 0 || formats.some(f => !INSPECT_FIELDS.test(f))) {
      return `\`docker ${docker.sub} …\` prints the container's configuration, its environment (and the secrets in it) included. Ask for one field: \`docker inspect -f '{{.State.Health.Status}}' <container>\`.`
    }
  }
  if (docker.sub === 'compose') {
    let i = 0
    while (i < docker.rest.length && (docker.rest[i] ?? '').startsWith('-')) i += COMPOSE_OPTION_WITH_VALUE.has(docker.rest[i] ?? '') ? 2 : 1
    const sub = docker.rest[i]
    if ((sub === 'config' || sub === 'convert') && !docker.rest.slice(i + 1).some(a => COMPOSE_CONFIG_LISTS.has(a))) {
      return `\`docker compose ${sub}\` prints the resolved compose files with every \`.env\` value in them, which holds secrets. Use \`docker compose ${sub} --services\` (or \`--volumes\`, \`--images\`), or read the compose file itself.`
    }
    if (sub === 'run') {
      const mounted = mountedSecretOf(docker.rest.slice(i + 1), ctx)
      if (mounted !== undefined) return mounted
    }
  }
  return undefined
}

/**
 * The `docker inspect` formats that print one plain field: `{{.State.Health.Status}}`, `{{.Name}}`,
 * `{{.NetworkSettings.IPAddress}}`. The environment, the whole configuration (`.Config`, `json .`),
 * a mount list and a template function are refused.
 */
const INSPECT_FIELDS = /^\s*(\{\{\s*(json\s+)?\.(State|Name|Id|Image|Created|RestartCount|NetworkSettings|HostConfig\.(RestartPolicy|NetworkMode)|Platform|Driver|Size|Architecture|Os)(\.[A-Za-z]+)*\s*\}\}[^{}]*)+$/

/** `docker compose exec|run` options that take a separate value. */
const COMPOSE_RUN_VALUED = new Set([
  '-u', '--user', '--index', '-e', '--env', '-w', '--workdir', '--entrypoint', '--env-from-file', '-l', '--label', '--name', '-p', '--publish',
  '--pull', '-v', '--volume', '--cap-add', '--cap-drop',
])

/**
 * What `docker compose exec|run [options] <service> <command…>` runs inside the service's container,
 * to be read there; with an option the guard does not know, the command read as if it took a value
 * too (fail closed).
 */
function composeCommandsOf(name: string, args: string[]): string[][] {
  const docker = name === 'docker-compose' ? { sub: 'compose', rest: args } : dockerSubOf(args)
  if (docker?.sub !== 'compose') return []
  let i = 0
  while (i < docker.rest.length && (docker.rest[i] ?? '').startsWith('-')) i += COMPOSE_OPTION_WITH_VALUE.has(docker.rest[i] ?? '') ? 2 : 1
  const sub = docker.rest[i]
  if (sub !== 'exec' && sub !== 'run') return []
  return commandsPastOptionsOf(docker.rest.slice(i + 1), COMPOSE_RUN_VALUED, KNOWN_COMPOSE_RUN_FLAGS, 1)
}

/** The `docker compose exec|run` options that take no value. */
const KNOWN_COMPOSE_RUN_FLAGS = new Set(['-d', '--detach', '--privileged', '-T', '--no-TTY', '--no-tty', '--dry-run', '--build', '-i', '--interactive', '--no-deps', '--quiet-pull', '--remove-orphans', '--rm', '-P', '--service-ports', '--use-aliases'])

/**
 * The command a wrapper runs after its options and `operands` plain words of its own (a lock file, a
 * service): the words after them. When an option the guard does not know comes first, the words one
 * further on are read too, as if that option took a value (fail closed).
 */
function commandsPastOptionsOf(args: string[], valued: ReadonlySet<string>, flags: ReadonlySet<string>, operands: number): string[][] {
  let i = 0
  let isUnsure = false
  while (i < args.length && (args[i] ?? '').startsWith('-') && args[i] !== '-') {
    const a = args[i] ?? ''
    if (a === '--') {
      i++
      break
    }
    if (!valued.has(a) && !flags.has(a) && !a.includes('=')) isUnsure = true
    i += valued.has(a) ? 2 : 1
  }
  const command = args.slice(i + operands)
  return isUnsure && command.length > 1 ? [command, command.slice(1)] : command.length > 0 ? [command] : []
}

/**
 * Why a command prints an environment, the host's or a container's (`env`, `printenv`, `export -p`,
 * `set`, a process's `environ` file, `php -i`, inline code that reads the environment), or undefined.
 */
function environmentDumpOf(words: string[], ctx: Ctx): string | undefined {
  const where = ctx.isInContainer ? "the container's environment" : 'the environment'
  const refuse = (what: string) => `\`${what}\` prints ${where}, which holds secrets (tokens, database passwords, app keys): Claude never reads it. Ask the person for the one value needed.`
  const environ = words.find(w => /\/proc\/[^/]+\/environ$/.test(w))
  if (environ !== undefined) return refuse(environ)
  const cmd = commandWordsOf(words)
  const plain = withoutRedirections(words).filter(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w))
  if (cmd.length === 0 && basenameOf(plain[0] ?? '') === 'env') return refuse('env')
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  if (name === 'printenv') return refuse('printenv')
  if ((name === 'export' || name === 'declare' || name === 'typeset') && args.every(a => /^-[a-z]*[px]/.test(a))) return refuse(cmd.join(' '))
  if (name === 'set' && cmd.length === 1) return refuse('set')
  if (name === 'ps' && args.some(a => a === '-E' || /^[^-]*e/.test(a))) return refuse(cmd.join(' '))
  if (/^php[\d.]*$/.test(name) && args.some(a => a === '-i' || a === '--info')) return refuse(`${name} -i`)
  // jq's `env` and `$ENV` (yq's `env()`, `strenv()`, `envsubst`) are the environment; `.env` and `"env"` are a key.
  if (JSON_QUERIES.has(name) && args.some(a => /(^|[\s|(;,[{:])(\$ENV|env|strenv|envsubst)\b/.test(a))) return refuse(`${name} env`)
  if (INLINE_CODE.test(name) && args.some(a => INLINE_FLAGS.has(a) || /^-[A-Za-z]*[ceEpr]$/.test(a)) && args.some(a => ENV_READS.test(a))) return refuse(`${name} …`)
  return undefined
}

/** The JSON query tools whose language reads the environment. */
const JSON_QUERIES = new Set(['jq', 'gojq', 'jaq', 'yq'])

/** What marks inline code as reading the environment: `getenv`, `$_ENV`, `$_SERVER`, `phpinfo`, `os.environ`, `process.env`, `ENV[…]`, `%ENV`. */
const ENV_READS = /\bgetenv\b|\$_ENV\b|\$_SERVER\b|\bphpinfo\b|\benviron\b|process\.env\b|\bENV\s*[[.]|%ENV\b|\$ENV\s*\{|System\.getenv/

/** A variable whose name says it holds a secret: `GH_TOKEN`, `APP_SECRET`, `DB_PASSWORD`, `API_KEY`, `*_AUTH`. */
const SECRET_VARIABLE = /TOKEN|SECRET|PASSW(OR)?D|PASSPHRASE|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|CREDENTIAL|(^|_)AUTH(_|$)/i

/**
 * The variables a `docker exec -e NAME=value` may set (the ones the docs and scripts name), each with
 * the values it takes: the rest (`PHPRC`, `PHP_INI_SCAN_DIR`, `LD_PRELOAD`, `COMPOSER*`, `GIT_*`, `HOME`,
 * `XDG_*`, …) change what the command in the container loads or reads.
 */
const DOCKER_EXEC_ENV: Readonly<Record<string, RegExp>> = {
  XDEBUG_MODE: /^(off|coverage|debug|develop|profile|trace|gcstats)(,(off|coverage|debug|develop|profile|trace|gcstats))*$/,
  IGOR_VERSION: /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/,
  WFL_CHECK_JOBS: /^\d{1,3}$/,
  REDIS_DSN: /^rediss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?(\/\d{1,2})?$/,
  DB_NAME: /^[A-Za-z_][A-Za-z0-9_]{0,62}$/,
}

/** Why a `docker exec` sets a variable it may not (any but `DOCKER_EXEC_ENV`, an `--env-file`, a name with no value), or undefined. */
function dockerEnvVerdictOf(env: string[]): string | undefined {
  const bad = env.find(e => {
    const eq = e.indexOf('=')
    if (eq <= 0 || e.startsWith('-')) return true
    const shape = DOCKER_EXEC_ENV[e.slice(0, eq)]
    return shape === undefined || isDynamic(e) || !shape.test(e.slice(eq + 1))
  })
  if (bad === undefined) return undefined
  return `\`docker exec -e ${shown(bad)}\` sets a variable that changes what the command in the container loads or reads (php.ini, a library, Composer's or git's configuration, the home folder): Claude sets only ${Object.keys(DOCKER_EXEC_ENV).join(', ')}, each with a literal value (\`-e XDEBUG_MODE=off\`). Ask the person for anything else.`
}

/** Why a `docker exec` is refused for its container or its privileges, or undefined. */
function dockerVerdictOf(exec: { container: string; isPrivileged: boolean; env: string[]; user: string | undefined }): string | undefined {
  const env = dockerEnvVerdictOf(exec.env)
  if (env !== undefined) return env
  if (!DEV_CONTAINERS.has(exec.container) && !GATEWAY_CONTAINER.test(exec.container)) {
    return `\`docker exec ${exec.container}\`: Claude runs commands only in the containers this repository's compose files define (waffle-dev, waffle-redis, waffle-postgres, … in workspace/, skeleton/, bench/ and contributions/ecoshield-gateway/): the allow rules cannot pin the container name. Ask the person.`
  }
  if (exec.isPrivileged) return '`docker exec --privileged` lifts the container\'s confinement: Claude never runs one. Ask the person.'
  if (exec.user !== undefined) return `\`docker exec ${shown(exec.user)}\` runs the command as another user (root can write what the dev user cannot): Claude runs it as the container's own user. Ask the person.`
  return undefined
}

/** The `php` options that take a value, attached (`-dx=1`, `--define=x=1`) or as the next word: every one the CLI knows. */
const PHP_CLI_VALUED = new Set([
  '-c', '-d', '-f', '-r', '-B', '-R', '-F', '-E', '-S', '-t', '-z', '--php-ini', '--define', '--file', '--run', '--process-begin',
  '--process-code', '--process-file', '--process-end', '--server', '--docroot', '--zend-extension', '--rf', '--rc', '--re', '--rz', '--ri',
])

/** The `php` options after which it prints and runs no code (version, modules, lint, reflection info). */
const PHP_PRINTS = new Set(['-v', '--version', '-m', '--modules', '-h', '--help', '--ini', '-l', '--syntax-check', '--rf', '--rc', '--re', '--rz', '--ri'])

/** The `php` options that change nothing the guard reads. */
const PHP_NEUTRAL = new Set(['-n', '--no-php-ini', '-e', '--profile-info', '-H', '--hide-args', '-q', '--no-header'])

/** The `php` options that run code: a script is the operand or `-f`. */
const PHP_CODE = new Set(['-r', '--run', '-B', '--process-begin', '-R', '--process-code', '-E', '--process-end'])

/** The ini settings a `php -d` (or `phpunit -d`) may set in the dev container: none loads code or a library. */
const PHP_INI_SAFE = /^(memory_limit|display_errors|display_startup_errors|error_reporting|max_execution_time|zend\.assertions|xdebug\.mode|pcov\.enabled|pcov\.directory|opcache\.(enable|enable_cli|jit|jit_buffer_size)|html_errors|log_errors)(=[^\u{E000}-\u{E00F}]*)?$/u

/** What a `php` command line runs: its inline code, its script and the script's arguments, its ini settings; `bad` names an option the guard refuses. */
function phpRunOf(args: string[]): { code: string[]; script: string | undefined; scriptArgs: string[]; ini: string[]; prints: boolean; bad: string | undefined } {
  const out = { code: [] as string[], script: undefined as string | undefined, scriptArgs: [] as string[], ini: [] as string[], prints: false, bad: undefined as string | undefined }
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') {
      // After inline code, `--` passes arguments to it; alone, the code comes from standard input.
      if (out.code.length === 0 && !out.prints) out.bad = '--'
      return out
    }
    if (!a.startsWith('-') || a === '-') {
      if (a === '-') out.bad = '-'
      else {
        out.script = a
        out.scriptArgs = args.slice(i + 1)
      }
      return out
    }
    const isLong = a.startsWith('--')
    const name = isLong ? a.replace(/=.*$/s, '') : a.slice(0, 2)
    const attached = isLong ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : undefined) : a.length > 2 ? a.slice(2) : undefined
    if (!PHP_CLI_VALUED.has(name) && attached !== undefined) {
      out.bad = a
      return out
    }
    const value = PHP_CLI_VALUED.has(name) ? (attached ?? args[++i] ?? '') : ''
    if (PHP_CODE.has(name)) out.code.push(value)
    else if (name === '-d' || name === '--define') out.ini.push(value)
    else if (name === '-f' || name === '--file') {
      out.script = value
      out.scriptArgs = args.slice(i + 1)
      return out
    } else if (PHP_PRINTS.has(name)) out.prints = true
    else if (!PHP_NEUTRAL.has(name)) {
      // -a (interactive), -c (an ini file), -S/-t (a web server), -z (an extension), -F (a file per line),
      // -i (phpinfo: the environment), -s/-w (a file's source), and any option the guard does not know.
      out.bad = a
      return out
    }
  }
  return out
}

/** The functions inline PHP may call in the dev container: each reads or prints, and none takes a callable, runs a program or reads a file. */
const PHP_READ_CALLS = new Set([
  'var_dump', 'print_r', 'var_export', 'json_encode', 'json_decode', 'serialize', 'extension_loaded', 'function_exists', 'class_exists', 'interface_exists',
  'enum_exists', 'trait_exists', 'method_exists', 'property_exists', 'defined', 'constant', 'phpversion', 'php_ini_loaded_file', 'php_ini_scanned_files',
  'ini_get', 'ini_get_all', 'get_cfg_var', 'get_loaded_extensions', 'get_extension_funcs', 'version_compare', 'zend_version', 'php_sapi_name', 'php_uname',
  'count', 'array_keys', 'array_values', 'array_key_exists', 'in_array', 'implode', 'explode', 'sort', 'ksort', 'array_sum', 'max', 'min', 'round', 'intdiv',
  'strlen', 'str_repeat', 'str_pad', 'strtolower', 'strtoupper', 'str_contains', 'str_starts_with', 'str_ends_with', 'trim', 'sprintf', 'printf', 'number_format',
  'date', 'time', 'microtime', 'hrtime', 'memory_get_usage', 'memory_get_peak_usage', 'gc_status', 'opcache_get_status', 'opcache_get_configuration',
  'getmypid', 'sys_get_temp_dir', 'is_callable', 'class_implements', 'get_class_methods', 'iterator_to_array', 'mb_strlen', 'random_int', 'bin2hex',
  'random_bytes', 'hash', 'md5', 'sha1', 'crc32', 'password_hash', 'password_verify', 'array_flip', 'array_unique', 'array_slice', 'range', 'is_array',
  'is_string', 'is_int', 'gettype', 'get_debug_type', 'floor', 'ceil', 'abs', 'pi', 'pow', 'sqrt',
  // Language constructs and control words written with parentheses.
  'echo', 'print', 'isset', 'empty', 'array', 'list', 'exit', 'die', 'if', 'elseif', 'while', 'for', 'foreach', 'switch', 'match', 'return', 'and', 'or', 'not',
])

/**
 * Why inline PHP is refused in the dev container, or undefined: it may call only functions that read or
 * print (`PHP_READ_CALLS`), with no variable (a variable function, `$$`), no backtick, no method or static
 * call, no `new`, no call through a string or an expression (`'system'(…)`, `(…)(…)`), and no `include`,
 * `require` or `eval`. Anything else may run, decode or write what the guard cannot read (fail closed).
 */
function phpCodeVerdictOf(code: string): string | undefined {
  if (/\$|`|->|::|\bnew\b|\b(include|include_once|require|require_once|eval|goto|declare|__halt_compiler|function|fn)\b/i.test(code)) {
    return 'runs inline code with a variable, a backtick, a method call, `new`, a closure, `include`/`require` or `eval`'
  }
  if (/[)'"\]]\s*\(/.test(code)) return 'runs inline code that calls through a string or an expression'
  for (const m of code.matchAll(/([A-Za-z_\\][A-Za-z0-9_\\]*)\s*\(/g)) {
    const name = (m[1] ?? '').replace(/^\\/, '').toLowerCase()
    if (!PHP_READ_CALLS.has(name)) return `runs inline code that calls \`${name}()\`, which the guard does not read as only reading or printing`
  }
  return undefined
}

/**
 * Why a `php` or `phpunit` command in the dev container is refused, or undefined. The container mounts
 * the umbrella read-write (all of it but `.git` and `.claude`), and the host runs some of those files
 * (`scripts/hooks/`, `bin/wfl`): PHP there runs the components' own tools and scripts, inline code that
 * only reads, and PHPUnit with its reports under the component's `var/`.
 */
function containerPhpVerdictOf(words: string[], ctx: Ctx): string | undefined {
  if (!ctx.isInContainer) return undefined
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  if (name === 'phpunit') return phpunitVerdictOf(cmd.slice(1), ctx)
  if (!/^php(\d[\d.]*)?$/.test(name) && name !== 'phpdbg') return undefined
  const run = phpRunOf(cmd.slice(1))
  const refuse = (why: string) => `\`${shown(cmd.slice(0, 3).join(' '))}\` ${why}: in the dev container PHP runs the components' own tools and scripts, never code the guard cannot read (fail closed). Run a composer script (\`composer tests\`), or the tool under \`vendor/bin/\`.`
  if (run.bad !== undefined) return refuse(`passes \`${shown(run.bad)}\`, which loads code or settings, serves files, dumps the environment, or reads code from standard input`)
  const ini = run.ini.find(v => !PHP_INI_SAFE.test(v))
  if (ini !== undefined) return refuse(`sets \`-d ${shown(ini)}\`, an ini setting that can load or run code`)
  for (const code of run.code) {
    const why = phpCodeVerdictOf(code)
    if (why !== undefined) return refuse(why)
  }
  if (run.script === undefined) return run.code.length > 0 || run.prints ? undefined : refuse('reads its code from standard input')
  if (run.prints) return undefined
  const path = isDynamic(run.script) ? undefined : absoluteOf(run.script, ctx)
  // The image's own composer (`php /usr/bin/composer tests`) is composer, which its rules read; a composer.phar in the mount is a file like any other.
  if (path === '/usr/bin/composer' || path === '/usr/local/bin/composer') return undefined
  const root = ctx.guard.root
  if (path === undefined || root === undefined || !holds(root, path) || !/\/(vendor\/bin|vendor\/[^/]+\/[^/]+\/bin|bin)\/[^/]+$/.test(path)) {
    return refuse(`runs \`${shown(run.script)}\`, a file that is no component's tool (\`vendor/bin/…\`, \`bin/…\`)`)
  }
  return basenameOf(path) === 'phpunit' ? phpunitVerdictOf(run.scriptArgs, ctx) : undefined
}

/** The PHPUnit 12.5 options that write a report, a cache or a list to the file or folder they name: allowed under the component's `var/` only. */
const PHPUNIT_WRITES = new Set([
  '--log-junit', '--log-teamcity', '--log-events-text', '--log-events-verbose-text', '--log-otr', '--testdox-html', '--testdox-text', '--coverage-clover',
  '--coverage-cobertura', '--coverage-crap4j', '--coverage-html', '--coverage-php', '--coverage-xml', '--coverage-openclover', '--coverage-text',
  '--generate-baseline', '--cache-directory', '--list-tests-xml',
])

/** The PHPUnit 12.5 options that read the file or folder they name (a baseline, the sources a coverage report shows): allowed in the component only. */
const PHPUNIT_READS = new Set(['--use-baseline', '--coverage-filter'])

/** The PHPUnit 12.5 options that take a value the guard only skips: a name, a filter, a number, an autoloaded extension class. */
const PHPUNIT_VALUED = new Set([
  '--filter', '--exclude-filter', '--group', '--exclude-group', '--covers', '--uses', '--requires-php-extension', '--testsuite', '--exclude-testsuite',
  '--test-suffix', '--extension', '--order-by', '--random-order-seed', '--columns', '--default-time-limit', '--atleast-version',
])

/** The PHPUnit 12.5 options whose value, when they take one, is attached (`--colors=always`, `--coverage-text=var/x.txt`): never the next word. */
const PHPUNIT_INLINE = new Set(['--colors', '--coverage-text', '--stop-on-deprecation'])

/** The PHPUnit 12.5 options that take no value (`phpunit --help`, 12.5.45). */
const PHPUNIT_FLAGS = new Set([
  '--no-configuration', '--no-extensions', '--ignore-baseline', '--all', '--list-suites', '--list-groups', '--list-test-files', '--list-tests',
  '--process-isolation', '--globals-backup', '--static-backup', '--strict-coverage', '--strict-global-state', '--disallow-test-output',
  '--enforce-time-limit', '--do-not-report-useless-tests', '--stop-on-defect', '--stop-on-error', '--stop-on-failure', '--stop-on-warning',
  '--stop-on-risky', '--stop-on-notice', '--stop-on-skipped', '--stop-on-incomplete', '--fail-on-empty-test-suite', '--fail-on-warning',
  '--fail-on-risky', '--fail-on-deprecation', '--fail-on-phpunit-deprecation', '--fail-on-phpunit-notice', '--fail-on-phpunit-warning', '--fail-on-notice',
  '--fail-on-skipped', '--fail-on-incomplete', '--fail-on-all-issues', '--do-not-fail-on-empty-test-suite', '--do-not-fail-on-warning',
  '--do-not-fail-on-risky', '--do-not-fail-on-deprecation', '--do-not-fail-on-phpunit-deprecation', '--do-not-fail-on-phpunit-notice',
  '--do-not-fail-on-phpunit-warning', '--do-not-fail-on-notice', '--do-not-fail-on-skipped', '--do-not-fail-on-incomplete', '--cache-result',
  '--do-not-cache-result', '--resolve-dependencies', '--ignore-dependencies', '--random-order', '--reverse-order', '--stderr', '--no-progress',
  '--no-results', '--no-output', '--display-incomplete', '--display-skipped', '--display-deprecations', '--display-phpunit-deprecations',
  '--display-phpunit-notices', '--display-errors', '--display-notices', '--display-warnings', '--display-all-issues', '--reverse-list', '--teamcity',
  '--testdox', '--testdox-summary', '--debug', '--with-telemetry', '--include-git-information', '--no-logging', '--only-summary-for-coverage-text',
  '--show-uncovered-for-coverage-text', '--exclude-source-from-xml-coverage', '--warm-coverage-cache', '--path-coverage', '--disable-coverage-ignore',
  '--no-coverage', '--help', '--version', '--check-version', '--check-php-configuration',
])

/**
 * Why a PHPUnit run in the dev container is refused, or undefined: its reports and caches land under
 * the component's `var/`, its configuration and bootstrap are the component's own, and the tests it runs
 * are in the component (`ctx.cwd`, the `docker exec -w` folder). `--migrate-configuration`,
 * `--generate-configuration` and `--include-path` are refused, and so is every option PHPUnit 12.5 does
 * not name in full: its parser takes a unique prefix (`--log-j=/tmp/x` is `--log-junit`), which the
 * guard would not read as the option. An option's value is read as PHPUnit reads it, up to the next `=`.
 */
function phpunitVerdictOf(args: string[], ctx: Ctx): string | undefined {
  const base = ctx.cwd
  const refuse = (why: string) => `\`phpunit\` ${why}: PHPUnit in the dev container writes its reports under the component's \`var/\` and runs the component's own configuration and tests (fail closed). Run \`composer tests\`.`
  const inComponent = (word: string) => {
    const path = isDynamic(word) || base === undefined ? undefined : absoluteOf(word, ctx)
    return path !== undefined && holds(base ?? '/', path) && !holds(`${base}/var`, path) ? path : undefined
  }
  const configuration = (option: string, value: string) => {
    const path = inComponent(value)
    const isOwn = option === '--bootstrap' ? /\/(tests\/bootstrap\.php|vendor\/autoload\.php)$/.test(path ?? '') : /\/phpunit(\.dist)?\.xml(\.dist)?$/.test(path ?? '')
    return isOwn ? undefined : refuse(`\`${option} ${shown(value)}\` loads a file that is not the component's own \`phpunit.xml\` or bootstrap`)
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a.startsWith('--')) {
      const name = a.split('=')[0] ?? ''
      const inline = a.includes('=') ? (a.split('=')[1] ?? '') : undefined
      if (name === '--migrate-configuration' || name === '--generate-configuration' || name === '--include-path') return refuse(`\`${name}\` writes a configuration or changes where PHP finds the files it includes`)
      if (PHPUNIT_FLAGS.has(name) || (PHPUNIT_INLINE.has(name) && (inline === undefined || name !== '--coverage-text'))) continue
      const value = inline ?? args[++i] ?? ''
      if (PHPUNIT_WRITES.has(name)) {
        const path = isDynamic(value) || base === undefined ? undefined : absoluteOf(value, ctx)
        if (path === undefined || !holds(`${base}/var`, path) || path === `${base}/var`) return refuse(`\`${name}\` writes \`${shown(value)}\`, which is not under the component's \`var/\``)
      } else if (PHPUNIT_READS.has(name)) {
        if (inComponent(value) === undefined) return refuse(`\`${name} ${shown(value)}\` reads a file outside the component`)
      } else if (name === '--configuration' || name === '--bootstrap') {
        const refused = configuration(name, value)
        if (refused !== undefined) return refused
      } else if (!PHPUNIT_VALUED.has(name)) {
        return refuse(`takes \`${shown(name)}\`, which is no PHPUnit 12.5 option spelled in full`)
      }
    } else if (a.startsWith('-') && a !== '-') {
      // PHPUnit's short options: `-c <file>`, `-d <key=value>` (the value attached or the next word), `-h`.
      const letter = a[1] ?? ''
      if (a === '-h') continue
      if (letter !== 'c' && letter !== 'd') return refuse(`takes \`${shown(a)}\`, which is no PHPUnit 12.5 option`)
      const value = a.length > 2 ? a.slice(2) : (args[++i] ?? '')
      if (letter === 'd' && !PHP_INI_SAFE.test(value)) return refuse(`\`-d ${shown(value)}\` sets an ini setting that can load or run code`)
      if (letter === 'c') {
        const refused = configuration('-c', value)
        if (refused !== undefined) return refused
      }
    } else if (inComponent(a) === undefined) {
      return refuse(`runs \`${shown(a)}\`, which is not a test in the component`)
    }
  }
  return undefined
}

/** Whether a long option word is the option or a prefix git and GNU tools expand to it (`--upl`, `--o`), at least `--` and one letter: GNU and BSD `sort` take `--o=x` as `--output=x` (S-AG-03). */
function spells(word: string, option: string): boolean {
  const name = word.replace(/=.*$/s, '')
  return name.length >= 3 && option.startsWith(name)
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
const GIT_EXEC_KEY = /^(core\.(pager|sshcommand|fsmonitor|editor|hookspath|askpass|gitproxy|alternaterefscommand)|diff\.external|sequence\.editor|ssh\.variant|(alias|pager|filter|credential|include|includeif|uploadpack|receive|url|protocol|difftool|mergetool|man|browser|instaweb|sendemail|gpg)\..*|.*\.(textconv|command|cmd|program|helper|driver|clean|smudge|process|uploadpack|receivepack|proxy|vcs))$/i

/** The pagers `GIT_PAGER` / `PAGER` may name: the rest would run a program. */
const SAFE_PAGERS = new Set(['', 'cat', 'less', 'more'])

/** Git environment variables that name a program git runs, or config it reads. */
const GIT_EXEC_ENV = /^(GIT_(SSH|SSH_COMMAND|EXTERNAL_DIFF|ASKPASS|EDITOR|SEQUENCE_EDITOR|EXEC_PATH|PROXY_COMMAND|TEMPLATE_DIR|ALLOW_PROTOCOL|PROTOCOL_FROM_USER|CONFIG|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_PARAMETERS)|SSH_ASKPASS)=/

/**
 * Variables that make a later command run a program, read another repository or configuration, or
 * reach another Docker daemon: git's program and transport variables, `GIT_DIR`, `GH_CONFIG_DIR`,
 * `DOCKER_HOST`, `DOCKER_CONTEXT`. A pager variable may name a plain pager.
 */
const PROGRAM_VARIABLE = /^(GIT_(SSH|SSH_COMMAND|EXTERNAL_DIFF|ASKPASS|EDITOR|SEQUENCE_EDITOR|EXEC_PATH|PROXY_COMMAND|TEMPLATE_DIR|ALLOW_PROTOCOL|PROTOCOL_FROM_USER|DIR|COMMON_DIR|PAGER)|PAGER|SSH_ASKPASS|GH_CONFIG_DIR|DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG)$/

/** The word that sets or exports a `PROGRAM_VARIABLE`, in any form, or undefined; a searched pattern is no setting. */
function programVariableOf(words: string[]): string | undefined {
  const patterns = new Set(searchPatternsOf(words))
  const isSafePager = (name: string, value: string) => /PAGER$/.test(name) && SAFE_PAGERS.has(value)
  const assigned = words.find(w => {
    const at = w.indexOf('=')
    if (at === -1 || patterns.has(w)) return false
    const name = w.slice(0, at)
    return PROGRAM_VARIABLE.test(name) && !isSafePager(name, w.slice(at + 1))
  })
  if (assigned !== undefined) return assigned
  const cmd = commandWordsOf(words)
  return SETTERS.has(basenameOf(cmd[0] ?? '')) ? cmd.slice(1).find(a => PROGRAM_VARIABLE.test(a) && !/PAGER$/.test(a)) : undefined
}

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
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      // GNU sed takes any unique prefix of a long option: `--e=…` is `--expression`, `--fi` is `--file` (`--f` is ambiguous).
      const name = a.replace(/=.*$/s, '')
      const is = (option: string, shortest: number) => name.length >= shortest && option.startsWith(name)
      if (is('--file', 4)) return undefined
      if (is('--expression', 3)) scripts.push(a.includes('=') ? a.slice(a.indexOf('=') + 1) : (args[++i] ?? ''))
      else if (is('--line-length', 3) && !a.includes('=')) i++
      continue
    }
    if (/^-[^-]/.test(a)) {
      // A cluster: `e` and `l` take the rest of the word or the next one, `f` a script file, `i` (GNU, BSD) and `I` (BSD) an in-place suffix.
      for (let j = 1; j < a.length; j++) {
        const c = a[j] ?? ''
        if (c === 'f') return undefined
        if (c === 'e' || c === 'l') {
          const value = j + 1 < a.length ? a.slice(j + 1) : (args[++i] ?? '')
          if (c === 'e') scripts.push(value)
          break
        }
        if (c === 'i' || c === 'I') {
          if (j + 1 === a.length && (args[i + 1] === '' || (args[i + 1] ?? '').startsWith('.'))) i++ // BSD `-i ''`, `-nI .bak`
          break
        }
      }
      continue
    }
    operands.push(a)
  }
  return scripts.length > 0 ? scripts : operands.slice(0, 1)
}

/**
 * The index just past a delimited part (`/re/`, `s/a/b/`'s parts) that starts at `i`, the delimiter `d`;
 * -1 when sed implementations disagree where it ends. GNU sed ends a part at the first unescaped
 * delimiter; BSD sed (macOS) reads a bracket expression in a regex whole, so in `s/[/]/x/w f` it reads
 * past the `/` inside `[/]`, and `w f` writes a file there. The caller counts such a script as one that
 * writes (fail closed).
 *
 * @param isRegex whether the part is one BSD sed reads as a regex: an address, `s`'s first part, either part of `y`
 */
function pastDelimited(script: string, i: number, d: string, isRegex = true): number {
  let gnu = i
  while (gnu < script.length && script[gnu] !== d) gnu += script[gnu] === '\\' ? 2 : 1
  if (!isRegex || d === '[') return gnu + 1
  let bsd = i
  while (bsd < script.length && script[bsd] !== d) {
    if (script[bsd] !== '[') {
      bsd += script[bsd] === '\\' ? 2 : 1
      continue
    }
    const end = bracketEndOf(script, bsd)
    if (end === -1) return gnu + 1 // BSD sed stops on an unbalanced bracket and runs nothing
    bsd = end
  }
  return bsd === gnu ? gnu + 1 : -1
}

/** The index just past the `]` closing the bracket expression a `[` at `j` opens, as BSD sed reads it (`[]a]`, `[^]a]`, `[[:alpha:]/]`), or -1 when none does. */
function bracketEndOf(script: string, j: number): number {
  let k = j + 1
  if (script[k] === '^') k++
  if (script[k] === ']') k++
  while (k < script.length && script[k] !== ']') {
    const c = script[k + 1] ?? ''
    if (script[k] !== '[' || (c !== '.' && c !== ':' && c !== '=')) {
      k++
      continue
    }
    const close = script.indexOf(`${c}]`, k + 2)
    if (close === -1) return -1
    k = close + 2
  }
  return k < script.length ? k + 1 : -1
}

/** The sed commands that take no argument. */
const SED_PLAIN = new Set(['=', 'd', 'D', 'g', 'G', 'h', 'H', 'n', 'N', 'p', 'P', 'x', 'z', 'F', 'l', 'L', 'q', 'Q', '{', '}'])

/**
 * What a sed script does beyond reading: whether it writes a file or runs a command (`w`, `W`,
 * `s///w`, `e`, `s///e`, with the file name attached or not, as BSD and GNU sed read it), and the
 * files it reads in (`r`, `R`). A command the parser does not know counts as a write: fail closed.
 */
function sedEffectsOf(script: string): { writes: boolean; reads: string[] } {
  const reads: string[] = []
  const restOfLine = (from: number) => {
    const end = script.indexOf('\n', from)
    return { text: script.slice(from, end === -1 ? script.length : end).trim(), end: end === -1 ? script.length : end }
  }
  let i = 0
  while (i < script.length) {
    const c = script[i] ?? ''
    if (/[\s;]/.test(c)) {
      i++
      continue
    }
    // Addresses: a line number, `$`, `/re/` or `\cREc`, with a range, step and `I`/`M` flags; then any `!`.
    for (let k = 0; k < 2; k++) {
      if (/[\d~+]/.test(script[i] ?? '')) while (/[\d~+]/.test(script[i] ?? '')) i++
      else if (script[i] === '$') i++
      else if (script[i] === '/') i = pastDelimited(script, i + 1, '/')
      else if (script[i] === '\\' && i + 1 < script.length) i = pastDelimited(script, i + 2, script[i + 1] ?? '')
      if (i === -1) return { writes: true, reads }
      while (/[IM]/.test(script[i] ?? '') && k === 0 && /[/\\]/.test(script[i - 1] ?? '')) i++
      if (script[i] === ',' && k === 0) i++
      else break
    }
    while (/[\s!]/.test(script[i] ?? '')) i++
    const command = script[i] ?? ''
    if (command === '') break
    if (SED_PLAIN.has(command)) {
      i++
      while (/\d/.test(script[i] ?? '')) i++ // `q5`, `l 70`
    } else if (command === '#' || command === ':' || command === 'b' || command === 't' || command === 'T' || command === 'v') {
      const label = command === '#' ? restOfLine(i) : { end: i + 1 + (/^[^;\n]*/.exec(script.slice(i + 1))?.[0].length ?? 0) }
      i = label.end
    } else if (command === 'a' || command === 'i' || command === 'c') {
      let end = i
      do end = restOfLine(end + 1).end
      while (script[end - 1] === '\\' && end < script.length)
      i = end
    } else if (command === 'r' || command === 'R') {
      const file = restOfLine(i + 1)
      reads.push(file.text)
      i = file.end
    } else if (command === 'w' || command === 'W' || command === 'e') {
      return { writes: true, reads }
    } else if (command === 's' || command === 'y') {
      const d = script[i + 1] ?? ''
      if (d === '' || d === '\\' || d === '\n') return { writes: true, reads }
      const first = pastDelimited(script, i + 2, d)
      const second = first === -1 ? -1 : pastDelimited(script, first, d, command === 'y')
      if (second === -1) return { writes: true, reads }
      i = second
      if (command === 's') {
        while (/[gpiImM\d]/.test(script[i] ?? '')) i++
        if (script[i] === 'w' || script[i] === 'e') return { writes: true, reads }
      }
    } else {
      return { writes: true, reads }
    }
  }
  return { writes: false, reads }
}

/** Whether a sed script writes a file or runs a command: see `sedEffectsOf`. */
const sedWrites = (script: string) => sedEffectsOf(script).writes

/** Whether `sed` edits in place: `-i`, `-ni`, BSD's `-I`, or GNU's `--in-place` spelled by any prefix (`--i`, the only long option on `i`). */
const sedInPlace = (args: string[]) => args.some(a => /^-[^-]*[iI]/.test(a) || a.startsWith('--i'))

/** Whether `sed` prints only what it is told (`-n`, `-ni`, `--quiet`): the shape the allow rule reads as a read. */
const sedQuiet = (args: string[]) => args.some(a => /^-[^-]*n/.test(a) || a === '--quiet' || a === '--silent')

/**
 * The word by which a JSON query reads a module or a program from a file, or undefined (S-AG-05): a
 * search path (`-L`, `-Ldir`, `-nL dir`, `--library-path`), a program file (`-f`, `--from-file`), a
 * program that starts with a directive (jq allows `import`, `include` and `module` only at the top, after
 * comments), or yq's `load`, `load_str`, `load_xml`… An `import "x" as $d {search: "~/.docker"}` reads
 * `x.json` there, and `-L` moves every search.
 */
function jsonModuleOf(args: string[]): string | undefined {
  for (const a of args) {
    if (/^-[A-Za-z]*[Lf]/.test(a) || spells(a, '--library-path') || spells(a, '--from-file')) return a
    if (a.startsWith('-')) continue
    const head = a.replace(/^(\s|#[^\n]*(\n|$))+/, '')
    if (/^(import|include|module)\b/.test(head) || /\bload(_\w+)?\s*\(/.test(a)) return a
  }
  return undefined
}

/** Why an allow-listed reader would run a program or write a file, or undefined. */
function readerExecVerdictOf(name: string, args: string[]): string | undefined {
  const refuse = (what: string) =>
    `\`${what}\`: the allow rules treat \`${name}\` as a read, and this ${name === 'sed' || name === 'gsed' ? 'script' : 'option'} runs a program or writes a file, so it would skip the prompt. Use the Read, Write or Edit tool, or ask the person.`
  if (name === 'rg') {
    // `--hostname-bin` runs its program for the hostname of `--hyperlink-format`'s `{host}` (ripgrep 14+); rg takes no abbreviation.
    const pre = args.find(a => /^--(pre|pre-glob|hostname-bin)(=|$)/.test(a))
    if (pre !== undefined) return refuse(pre)
  }
  if (JSON_QUERIES.has(name)) {
    const module = jsonModuleOf(args)
    if (module !== undefined) {
      return `\`${name} … ${shown(module)}\` loads a ${name} module or program from a file it names (\`import\`, \`include\`, a \`search\` path, \`-L\`, \`-f\`, yq's \`load\`), which the guard does not read: it may load any file, a credential included. Pass the files to read as arguments, and the program inline.`
    }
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
type GrepShape = {
  operands: string[]
  isRecursive: boolean
  /** Whether it reads files it finds by walking folders, not only the files git tracks: `git grep` only with `--no-index` or `--untracked`. */
  walksFiles: boolean
  /** The indexes in its arguments of the patterns it searches for: text, never a path. */
  patternAt: number[]
  /** Whether it reads hidden files (a dot in the path), and files the ignore rules skip; grep reads both. */
  readsHidden: boolean
  readsIgnored: boolean
  globs: string[]
  patternFiles: string[]
  /** The patterns it searches for, as given (the first operand, each `-e` / `--regexp`). */
  patterns: string[]
  /** The file names it skips (`--exclude`, `rg -g '!…'`), and the folder names (`--exclude-dir`). */
  excludes: string[]
  excludeDirs: string[]
}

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
  const patternFiles: string[] = []
  const patterns: string[] = []
  const patternAt: number[] = []
  const excludes: string[] = []
  const excludeDirs: string[] = []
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
      if (name === '--regexp') {
        patterns.push(value)
        patternAt.push(i)
      }
      if (name === '--file') patternFiles.push(value)
      if (name === '--exclude' && family === 'grep') excludes.push(value)
      if (name === '--exclude-dir' && family === 'grep') excludeDirs.push(value)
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
          if (c === 'e') {
            patterns.push(value)
            patternAt.push(i)
          }
          if (c === 'f') patternFiles.push(value)
          if (c === 'd' && family === 'grep' && value === 'recurse') isRecursive = true
          if (c === 'g' && family === 'rg') globs.push(value)
          if (c === 'G' && family === 'ag') globs.push(value)
          break
        }
      }
      continue
    }
    if (!hasPattern) {
      hasPattern = true
      patterns.push(a)
      patternAt.push(i)
    } else operands.push(a)
  }
  const positive = globs.filter(g => !g.startsWith('!'))
  if (family === 'rg' || family === 'ag') excludes.push(...globs.filter(g => g.startsWith('!')).map(g => g.slice(1)))
  // grep reads every file it walks; rg, ag and git grep skip hidden and ignored files unless told
  // otherwise. A secret is taken to be git-ignored: a hidden one is reached by reading hidden files,
  // another by reading ignored ones (an rg glob overrides the ignore rules).
  const gitAll = (noIndex && !excludesStandard) || (hidden && noIgnore)
  const readsHidden = family === 'grep' || (family === 'git' ? gitAll : family === 'ag' ? unrestricted >= 1 || hidden : unrestricted >= 2 || hidden)
  const readsIgnored =
    family === 'grep' || (family === 'git' ? gitAll : family === 'ag' ? unrestricted >= 1 || noIgnore : unrestricted >= 1 || noIgnore || positive.length > 0)
  const walksFiles = family === 'git' ? noIndex || hidden : isRecursive
  return { operands, isRecursive, walksFiles, patternAt, readsHidden, readsIgnored, globs: positive, patternFiles, patterns, excludes, excludeDirs }
}

/**
 * The first folder a file-walking search starts from (its operands, else the folder it runs in) that
 * lies outside the umbrella, as written, or undefined. Out there it may take a file (`pathKindOf`),
 * never a folder: a folder, a path that does not exist, a glob, a symlink that leaves the umbrella
 * (`realPathOf`) or a word the guard cannot resolve is refused (fail closed).
 */
function outsideFolderOf(operands: string[], ctx: Ctx): string | undefined {
  const root = ctx.guard.root
  if (root === undefined) return undefined
  const roots = operands.length === 0 ? [ctx.cwd ?? DYNAMIC] : operands
  for (const word of roots) {
    if (word === '-' || word === PROCESS_INPUT) continue
    if (/[\u{E000}\u{E002}\u{E007}]/u.test(word)) return word
    // A component name from the umbrella's own list is one folder name.
    const plain = word.replaceAll(COMPONENT_VALUE, 'component')
    const cut = plain.search(/[*?[]/)
    if (cut !== -1 && /(^|\/)\.\.(\/|$)/.test(plain.slice(cut))) return word
    const path = absoluteOf(cut === -1 ? plain : plain.slice(0, cut) || '.', ctx)
    if (path === undefined) return word
    const real = ctx.guard.realPathOf?.(path) ?? path
    if (holds(root, path) && holds(root, real)) continue
    if (cut === -1 && holds(root, path) === false && ctx.guard.pathKindOf?.(path) === 'file') continue
    return word
  }
  return undefined
}

/**
 * Why a file-walking search by a blind agent (one with a `readScope`) reaches a release audit's run
 * files, or undefined: a search inside `project_system/Audits/` or `.scratch/`, or one that reads
 * git-ignored files (those folders are) from a folder that holds them.
 */
function blindFolderOf(shape: GrepShape, ctx: Ctx): string | undefined {
  const scope = ctx.guard.readScope
  const root = ctx.guard.root
  if (scope === undefined || root === undefined) return undefined
  const roots = shape.operands.length === 0 ? [ctx.cwd ?? root] : shape.operands.map(w => absoluteOf(w, ctx) ?? root)
  for (const folder of roots) {
    const own = scope(folder)
    if (own !== undefined) return own
    const area = BLIND_AREAS.map(a => `${root}/${a}`).find(a => holdsFolded(a, folder) || (shape.readsIgnored && holdsFolded(folder, a)))
    if (area !== undefined) {
      return `a search over \`${folder}\` reaches \`${area}\`, which holds release-audit run files (candidates, verdicts, ledgers, issues) this blind agent never reads: search the code itself (its \`src/\` and \`tests/\`), without reading git-ignored files.`
    }
  }
  return undefined
}

/** The umbrella folders that hold a release audit's run files, or notes that quote them (S-AG-09), all git-ignored. */
const BLIND_AREAS = ['project_system/Audits', '.scratch', 'project_system/Notes', 'project_system/TODOs']

/** Why a recursive grep-family read reaches a secret file, or undefined; the refusal names the safe spelling. */
function recursiveSecretOf(name: string, args: string[], ctx: Ctx): string | undefined {
  const family = grepFamilyOf(name)
  const shape = grepShapeOf(family, args)
  const outside = shape.walksFiles ? outsideFolderOf(shape.operands, ctx) : undefined
  if (outside !== undefined) {
    return `a recursive \`${name}\` over \`${outside}\`, outside the umbrella (or a folder the guard cannot resolve), reads every file it walks, secrets included: credential stores there (\`~/.config/gh/hosts.yml\`, \`~/.aws/credentials\`) are neither hidden nor git-ignored, so the guard cannot vet the read (fail closed). Search one file by name, or search inside the umbrella.`
  }
  const blind = shape.walksFiles ? blindFolderOf(shape, ctx) : undefined
  if (blind !== undefined) return blind
  if (!shape.isRecursive || (!shape.readsHidden && !shape.readsIgnored)) return undefined
  const matches = (glob: string, text: string) => globRegexOf(glob, true).test(text)
  const isNamed = (file: string) => (shape.globs.length === 0 || shape.globs.some(g => matches(g, file))) && !shape.excludes.some(g => matches(g, file))
  const roots = shape.operands.length === 0 ? (ctx.cwd === undefined ? [] : [ctx.cwd]) : shape.operands.map(w => absoluteOf(w, ctx)).filter(p => p !== undefined)
  for (const folder of roots) {
    const isKept = (path: string) => {
      const parts = path.slice(folder.length).split('/').filter(part => part !== '')
      if (parts.slice(0, -1).some(dir => shape.excludeDirs.some(g => matches(g, dir)))) return false
      return parts.some(part => part.startsWith('.')) ? shape.readsHidden : shape.readsIgnored
    }
    const files = exposedAllUnder(folder, ctx, isNamed).filter(isKept)
    const file = files[0]
    if (file === undefined) continue
    const pattern = shape.patterns[0] ?? '<pattern>'
    const where = shape.operands.length === 0 ? '' : ` ${shape.operands.map(quoted).join(' ')}`
    const excludes = [...new Set(files.filter(f => f !== folder).map(excludeGlobOf))].map(g => `--exclude=${quoted(g)}`).join(' ')
    const safe = family === 'grep' && excludes !== '' ? ` or keep \`grep\` and add ${excludes}` : ''
    return `a recursive \`${name}\` under \`${folder}\` reads \`${file}\`, which holds secrets, into the conversation. Run \`rg -n ${quoted(pattern)}${where}\` instead (rg skips hidden and git-ignored files)${safe}, or narrow it (\`--include='*.php'\`, \`rg -g '*.php'\`).`
  }
  return undefined
}

/** A word quoted for the shell when it needs it. */
const quoted = (word: string) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)

/** The `--exclude` glob that skips a secret file: `.env*` for the `.env` family, `*.<ext>` for a key, its name otherwise. */
function excludeGlobOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/^\.env/.test(name)) return '.env*'
  const ext = /\.[A-Za-z0-9]+$/.exec(name)?.[0]
  return ext === undefined || name.startsWith('.') ? name : `*${ext}`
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
  if (hasJson) return dispatchRefusal('`--json` reads the inputs from stdin, which the guard cannot check', releaseTag)
  return dispatchVerdictOf(fields.tag ?? [], fields.dry_run ?? [], ref, releaseTag)
}

const dispatchRefusal = (why: string, releaseTag: string) =>
  `${why}: the release wave LIVE re-creates component tags, GitHub Releases and Packagist versions (AGENTS.md §6). Claude dispatches it with \`-f tag=<tag> -f dry_run=true\`, or LIVE only for the cockpit's \`releaseTag\`. ${tagHintOf(releaseTag)}`

/** Why a release-wave dispatch with these inputs is refused, or undefined: a dry run, or LIVE for the `releaseTag`. */
function dispatchVerdictOf(tags: string[], dryRuns: string[], ref: string | undefined, releaseTag: string): string | undefined {
  const refuse = (why: string) => dispatchRefusal(why, releaseTag)
  if ([...tags, ...dryRuns, ref ?? ''].some(v => v.startsWith('@'))) return refuse('a field read from a file (`-F key=@file`)')
  if (ref !== undefined && ref !== 'main' && !(tags.length > 0 && tags.every(t => t === ref))) {
    return refuse(`\`--ref ${ref}\` runs that ref's copy of the workflow, with the release token`)
  }
  const isDryRun = dryRuns.length > 0 && dryRuns.every(v => v === 'true')
  if (isDryRun) return undefined
  const isReleaseTag = releaseTag !== '' && tags.length > 0 && tags.every(t => t === releaseTag)
  if (isReleaseTag) return undefined
  return refuse(dryRuns.length === 0 ? 'a dispatch with no explicit `dry_run=true`' : `\`dry_run=${dryRuns.find(v => v !== 'true') ?? ''}\` for \`${tags.join(' ') || 'no tag'}\``)
}

/** `gh api` short options that take a value: the rest of a cluster after one is its value. */
const GH_API_VALUED = 'XfFHqtp'

/** `gh api` long options that take a separate value. */
const GH_API_LONG_VALUED = new Set(['--method', '--raw-field', '--field', '--header', '--input', '--jq', '--template', '--hostname', '--cache', '--preview'])

/** What a `gh api` call sends: its endpoint, method, fields by key, and whether a body comes from a file (`--input`). */
function ghApiOf(args: string[]): { endpoint: string; method: string | undefined; fields: Record<string, string[]>; hasInput: boolean } {
  const fields: Record<string, string[]> = {}
  let endpoint = ''
  let method: string | undefined
  let hasInput = false
  const add = (pair: string) => {
    const at = pair.indexOf('=')
    ;(fields[at === -1 ? pair : pair.slice(0, at)] ??= []).push(at === -1 ? '' : pair.slice(at + 1))
  }
  const apply = (option: string, value: string) => {
    if (option === 'X' || option === '--method') method = value
    else if (option === 'f' || option === 'F' || option === '--raw-field' || option === '--field') add(value)
    else if (option === '--input') hasInput = true
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a.startsWith('--')) {
      const name = a.replace(/=.*$/s, '')
      if (a.includes('=')) apply(name, a.slice(a.indexOf('=') + 1))
      else if (GH_API_LONG_VALUED.has(name)) apply(name, args[++i] ?? '')
    } else if (/^-[^-]/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const c = a[j] ?? ''
        if (GH_API_VALUED.includes(c)) {
          apply(c, j + 1 < a.length ? a.slice(j + 1).replace(/^=/, '') : (args[++i] ?? ''))
          break
        }
      }
    } else if (endpoint === '') endpoint = a
  }
  return { endpoint, method, fields, hasInput }
}

/** A URL path with each `%XX` escape decoded, as the server reads it. */
const percentDecoded = (path: string) => path.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))

/**
 * Why a `gh api` call is refused, or undefined: a release-wave dispatch through the REST endpoint
 * (`…/actions/workflows/<release-wave|id>/dispatches`) under the same rule as `gh workflow run`, and a
 * write that creates or moves a tag or a release (`git/refs`, `git/tags`, `releases`, a GraphQL
 * mutation of a ref, tag or release), which fires the LIVE wave.
 */
function ghApiVerdictOf(args: string[], releaseTag: string): string | undefined {
  const { endpoint, method, fields, hasInput } = ghApiOf(args)
  const decoded = percentDecoded(endpoint)
  if (/(?:^|\/)actions\/(runs\/[^/]+\/(rerun|rerun-failed-jobs)|jobs\/[^/]+\/rerun)\/?(?:[?#]|$)/i.test(decoded)) return RERUN_REFUSAL
  const path = decoded.replace(/^https?:\/\/[^/]+\//i, '').replace(/^\/+/, '').replace(/[?#].*$/s, '')
  // A GraphQL query read from a file (`-F query=@file`) may be any mutation: the guard cannot read it.
  if (/^graphql$/i.test(path) && (hasInput || Object.values(fields).flat().some(v => v.startsWith('@')))) {
    return `\`gh api graphql\` with a field or a body read from a file sends a query the guard cannot read, which may be a tag, release or merge mutation (AGENTS.md §6). Pass the query inline with \`-f query='…'\`. ${tagHintOf(releaseTag)}`
  }
  const isWrite = method === undefined ? Object.keys(fields).length > 0 || hasInput : method.toUpperCase() !== 'GET'
  if (!isWrite) return undefined
  const dispatch = /(?:^|\/)actions\/workflows\/([^/]+)\/dispatches\/?$/i.exec(path)
  if (dispatch !== null) {
    const workflow = dispatch[1] ?? ''
    if (!/^\d+$/.test(workflow) && !/^release-wave(\.ya?ml)?$/i.test(workflow)) return undefined
    if (hasInput) return dispatchRefusal('`--input` sends a body the guard cannot read', releaseTag)
    const ref = fields.ref?.at(-1)
    return dispatchVerdictOf(fields['inputs[tag]'] ?? [], fields['inputs[dry_run]'] ?? [], ref ?? 'main', releaseTag)
  }
  const values = Object.values(fields).flat()
  const isMerge = /(?:^|\/)pulls\/[^/]+\/merge\/?$/i.test(path) || (/^graphql$/i.test(path) && (hasInput || values.some(v => /mergePullRequest|enablePullRequestAutoMerge/i.test(v))))
  if (isMerge) {
    return `\`gh api ${endpoint}\` merges a pull request through the API, around the \`gh pr merge\` rules (merge commits only, asked of the person): merge with \`gh pr merge <n> --merge\` (AGENTS.md §6).`
  }
  const isTagWrite =
    /(?:^|\/)(git\/(refs|tags)|releases)(\/|$)/i.test(path) ||
    (/^graphql$/i.test(path) && (hasInput || values.some(v => /mutation/i.test(v) && /(create|update|delete)(Ref|Release|Tag)|updateRefs/i.test(v))))
  if (isTagWrite) {
    return `\`gh api ${endpoint}\` writes a tag, a ref or a release through the REST or GraphQL API: a release tag fires the LIVE release wave (AGENTS.md §6). Ask the person. ${tagHintOf(releaseTag)}`
  }
  return undefined
}

const SIGN_REFUSAL =
  "`wfl audit:sign` records the maintainer's decision on a release-audit finding, so Claude never runs it (the release-audit skill). Ask the person to decide in /audit, or to type it in their own terminal."

/** Interpreters whose `-c` / `-e` / `-r` argument is code, and the flags that carry it. */
const INLINE_CODE = /^(python[\d.]*|node|deno|bun|perl|ruby|osascript|php[\d.]*)$/
const INLINE_FLAGS = new Set(['-c', '-e', '-E', '-r', '--eval', '-p', '--print', '--run'])

/**
 * The /audit pane's token folder, however a word spells it: `sign-tokens`, `sign-token{s,}`, the
 * `.local/state/waffle-cockpit` above it. Matched on a word with its quotes resolved, so a quote or a
 * backslash-newline in the middle does not hide it.
 */
const TOKEN_SPELLING = /(^|[^a-z])sign-?tok|cockpit\/+sign|\.local\/+sta|state\/+waffle/i

/** Whether a path names the /audit pane's token folder or a file in it, however it is spelled. */
export const isSignTokenPath = (path: string) => TOKEN_SPELLING.test(normalized(path.replace(/\/+/g, '/')))

/** What inline code may never name: the sign-off, its script, the pane's marker, token and folder. */
const SIGN_WORDS = new RegExp(`audit:sign|release-audit\\.py|WFL_AUDIT_SIGN|${TOKEN_SPELLING.source}`, 'i')

/** What inline code may name only to read it: a ledger, a release audit's run folder. */
const LEDGER_WORDS = /ledger\.json|release-audit/i

/**
 * What marks inline code as more than a read: a file opened for writing (`open(p, 'w')`, any mode but
 * a literal read one), a write or dump call, a rename, move or delete, and anything that runs a
 * program or more code (`subprocess`, `os.system`, `exec`, `eval`, `runpy`, `child_process`).
 */
const CODE_WRITES = new RegExp(
  [
    String.raw`\bopen\s*\((?:[^()]|\([^()]*\))*?,(?!\s*(?:['"]r[bt]?['"]\s*[,)]|mode\s*=\s*['"]r[bt]?['"]|(?:encoding|errors|newline|buffering)\s*=))`,
    String.raw`\bopenSync\b|\bfs\.open\b|\bfopen\b|\bfwrite\b|\bfputs\b`,
    String.raw`(?<!std(?:out|err))\.write(?:lines)?\s*\(|write_(?:text|bytes)|\bdump\s*\(`,
    String.raw`\b(?:write|append)File(?:Sync)?\b|createWriteStream|file_put_contents|\bFile\.(?:write|open|delete|rename)|\bIO\.(?:write|popen)|FileUtils`,
    String.raw`\bos\.(?:rename|replace|remove|unlink|rmdir|truncate|system|popen|exec\w*|spawn\w*|link|symlink|chmod)|\bshutil\b|\bsubprocess\b|\bpty\b`,
    String.raw`\.(?:unlink|rename|replace|touch|symlink_to|hardlink_to|chmod|rm|rmSync|unlinkSync|renameSync)\s*\(`,
    String.raw`\b(?:exec|eval|compile|system|passthru|shell_exec|proc_open|popen|spawn|spawnSync|execSync|execFile|execFileSync)\s*\(|__import__|\bimportlib\b|\brunpy\b|child_process|\bqx\b|%x`,
    String.raw`\bunlink\s*\(|\brename\s*\(|\btruncate\b|\bcopy(?:file)?\s*\(|\bmove\s*\(`,
  ].join('|'),
)

/** Inline code with each run of string literals joined (`'.cla' . 'ude'`, `"a" + "b"`, `'a' 'b'`): the path a write builds from pieces. */
const literalsJoined = (code: string) => code.replace(/['"`]\s*[.+]?\s*['"`]/g, '')

/** Whether inline code (in a language `interpreter` runs) does more than read: see `CODE_WRITES`; a backtick runs a command in Perl, Ruby and PHP. */
const codeWrites = (code: string, interpreter: string) => CODE_WRITES.test(code) || (/^(perl|ruby|php)/.test(interpreter) && code.includes('`'))

/** Whether inline code names the release audit as it may not: the sign-off always, a ledger or a run folder when it writes. */
function namesAuditInCode(code: string, interpreter: string): boolean {
  return SIGN_WORDS.test(code) || (LEDGER_WORDS.test(code) && codeWrites(code, interpreter))
}

/** A release audit's ledger, however it is spelled: only `wfl audit:*` and the checked Write/Edit tools change one. */
const LEDGER_FILE = /(^|[/=@])ledger\.json$/i

/** Commands that write, move or delete every file they name; and those that write only their last one. */
const LEDGER_CLOBBERS = new Set(['tee', 'mv', 'rm', 'truncate', 'touch', 'patch', 'shred', 'unlink', 'chmod', 'chown', 'chflags', 'xattr'])
const LEDGER_TARGETS = new Set(['cp', 'ln', 'install', 'rsync', 'ditto', 'scp'])

/** The readers that run what they read as code (`awk -f <(…)`, `vim -S`), or hand it to the shell: a process substitution there is no pipe of text. */
const RUNS_ITS_INPUT = new Set(['awk', 'gawk', 'mawk', 'nawk', 'lua', 'source', '.', 'view', 'vi', 'vim', 'nvim', 'ed', 'ex', 'emacs', 'code', 'open', 'sed', 'gsed'])

/** Commands that create, change or delete the files they name. */
const FILE_WRITERS = new Set([
  'mkdir', 'chmod', 'chown', 'chgrp', 'chflags', 'xattr', 'cp', 'mv', 'ln', 'install', 'rsync', 'ditto', 'tee', 'touch', 'truncate', 'rm',
  'rmdir', 'unlink', 'shred', 'dd', 'patch', 'mktemp', 'mkfifo', 'tar', 'unzip', 'cpio',
])

/**
 * `wfl audit:sign`, or the script behind it (`release-audit.py … sign`), wherever its words sit: behind
 * `timeout`, `nice -n 5`, `xargs`, `env -u`, `find -exec`, an interpreter's options or `uv run`.
 */
function signsAudit(words: string[]): boolean {
  const name = basenameOf(commandWordsOf(words)[0] ?? '')
  // A reader that names the sign-off (`rg -n audit:sign bin/wfl`) runs nothing.
  if (FILE_READERS.has(name) && !INLINE_CODE.test(name) && name !== 'source' && name !== '.') return false
  const wfl = words.findIndex(w => basenameOf(w) === 'wfl')
  if (wfl !== -1 && words.slice(wfl + 1).includes('audit:sign')) return true
  const script = words.findIndex(w => basenameOf(w) === 'release-audit.py')
  return script !== -1 && words.slice(script + 1).includes('sign')
}

/**
 * Whether a command reaches the sign-off script by another path: a copy, link or redirected copy of it,
 * a name the shell expands to it, any python script's `sign` subcommand (a copy under any name), or
 * python reading its script from standard input with `sign`.
 */
function reachesSignScript(words: string[]): boolean {
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  // The script copied, linked or written out under another name runs the sign-off by that name.
  if (COPY_INTO.has(name) && copyOperandsOf(args).sources.some(namesAuditScript)) return true
  if (args.some(namesAuditScript) && redirectionsOf(words).some(writesTarget)) return true
  // The script run by a name the shell expands (`scripts/release-a*.py sign`).
  if (namesAuditScript(cmd[0] ?? '') && basenameOf(cmd[0] ?? '') !== 'release-audit.py' && args.includes('sign')) return true
  // Any python script's `sign` subcommand (a copy of the script under any name), or one read from standard input.
  const python = pythonScriptOf(cmd)
  if (python !== undefined) {
    const fedScript = redirectionsOf(words).some(r => readsTarget(r) && namesAuditScript(r.target)) || words.some((w, i) => w === `${REDIRECT}<<<` && SIGN_WORDS.test(words[i + 1] ?? ''))
    if (fedScript) return true
    if (python.script === undefined || python.script === '-') return python.rest.includes('sign')
    return python.rest[0] === 'sign' || (namesAuditScript(python.script) && python.rest.includes('sign'))
  }
  return false
}

/** Whether a word names the release-audit script, by its name or by a glob that matches it (`release-audit.p*`). */
function namesAuditScript(word: string): boolean {
  const name = basenameOf(withoutRedirection(word))
  return name === 'release-audit.py' || (isGlob(name) && globRegexOf(name, true).test('release-audit.py'))
}

/** The python options that take a separate value; `-c` carries code and `-m` a module. */
const PYTHON_VALUED = new Set(['-W', '-X', '-Q', '--check-hash-based-pycs'])

/**
 * The script a python command runs (`-` or undefined: standard input) and the words after it, past
 * `uv run`'s options; undefined for no python, inline code (`-c`) or a module (`-m`).
 */
function pythonScriptOf(cmd: string[]): { script: string | undefined; rest: string[] } | undefined {
  let i = 0
  if (basenameOf(cmd[0] ?? '') === 'uv' && cmd[1] === 'run') {
    i = 2
    while (i < cmd.length && (cmd[i] ?? '').startsWith('-')) i += /^--(with|python|project|directory|package|env-file|group|extra|index)$/.test(cmd[i] ?? '') || cmd[i] === '-p' ? 2 : 1
    const next = cmd[i] ?? ''
    if (!/^(python[\d.]*|pypy[\d.]*)$/.test(basenameOf(next))) return next === '' ? undefined : { script: next, rest: cmd.slice(i + 1) }
  } else if (!/^(python[\d.]*|pypy[\d.]*)$/.test(basenameOf(cmd[0] ?? ''))) return undefined
  for (i++; i < cmd.length; i++) {
    const a = cmd[i] ?? ''
    if (a === '-' || !a.startsWith('-')) return { script: a, rest: cmd.slice(i + 1) }
    if (a === '--') return { script: cmd[i + 1], rest: cmd.slice(i + 2) }
    if (/^-[A-Za-z]*[cm]/.test(a)) return undefined
    if (PYTHON_VALUED.has(a)) i++
  }
  return { script: undefined, rest: [] }
}

/** Each redirection of a simple command: its operator (with any file descriptor) and its target word. */
function redirectionsOf(words: string[]): { operator: string; target: string }[] {
  const out: { operator: string; target: string }[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? ''
    if (w.startsWith(REDIRECT)) out.push({ operator: w.slice(REDIRECT.length), target: words[i + 1] ?? '' })
  }
  return out
}

/**
 * Whether a redirection writes its target: `>`, `>>`, `>|`, `&>`, `<>`, and `>&` to a file rather than
 * a descriptor. A device (`2>/dev/null`, `>/dev/stderr`) is no file: a redirection there writes none.
 */
const writesTarget = (r: { operator: string; target: string }) =>
  /[>]|<>/.test(r.operator) && !(/>&$/.test(r.operator) && /^(\d+|-)$/.test(r.target)) && !DEVICE.test(r.target)

/** Whether a redirection reads its target as a file: `<`, `<>`, never a heredoc, a here-string or `<&`. */
const readsTarget = (r: { operator: string; target: string }) => /^\d*(<|<>)$/.test(r.operator)

/** The ledger a simple command writes, moves or deletes, as it read it, or undefined. */
const ledgerWriteOf = (words: string[]) => protectedWriteOf(words, w => LEDGER_FILE.test(w), /ledger\.json/i)

/** The editors that write a file non-interactively (`vim -c … -c wq`, `ex`, `ed`): a protected file they name is written. */
const EDITORS = new Set(['vi', 'vim', 'nvim', 'ex', 'ed', 'nano', 'emacs'])

/**
 * The protected file (`isProtected`) a simple command writes, moves or deletes, as it read it, or
 * undefined: a redirection, a command that writes every file it names, a copy's target, an in-place
 * edit (`sed -i`, `perl -i`, `awk -i inplace`), `dd of=`, `sort -o`, `uniq`'s output, a sed `w`.
 */
function protectedWriteOf(words: string[], isProtected: (word: string) => boolean, text: RegExp): string | undefined {
  // A glob the shell expands (`> .git/conf?g`) is protected when it may match a protected file.
  const hits = (word: string) => isProtected(word) || globMayName(word, isProtected)
  const redirected = redirectionsOf(words).find(r => writesTarget(r) && hits(r.target))
  if (redirected !== undefined) return `${redirected.operator} ${redirected.target}`
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  // A copy into a folder writes `<folder>/<source name>`: `cp /tmp/config .git`.
  if (COPY_INTO.has(name)) {
    const landed = copyDestinationsOf(args).find(hits)
    if (landed !== undefined) return `${name} … ${landed}`
  }
  const named = args.find(hits)
  if (named === undefined) return undefined
  if (LEDGER_CLOBBERS.has(name) || EDITORS.has(name)) return `${name} ${named}`
  if (LEDGER_TARGETS.has(name) && hits(args.filter(w => !w.startsWith('-')).pop() ?? '')) return `${name} … ${named}`
  if ((name === 'sed' || name === 'gsed' || name === 'perl') && args.some(w => /^-[A-Za-z]*i/.test(w) || w.startsWith('--in-place'))) return `${name} -i ${named}`
  if (/^g?awk$/.test(name) && args.includes('inplace')) return `${name} -i inplace ${named}`
  if (name === 'dd' && args.some(w => w.startsWith('of=') && hits(w))) return `dd ${named}`
  if (name === 'sort') {
    const out = sortOutputOf(args)
    if (typeof out === 'string' && hits(out)) return `sort -o ${out}`
  }
  if (name === 'uniq' && hits(uniqOutputOf(args) ?? '')) return `uniq … ${named}`
  if ((name === 'sed' || name === 'gsed') && (sedScriptsOf(args) ?? []).some(script => sedWrites(script) && text.test(script))) return `${name} w ${named}`
  return undefined
}

/** The commands that copy, move or link their sources into a destination that may be a folder. */
const COPY_INTO = new Set(['cp', 'gcp', 'mv', 'gmv', 'ln', 'gln', 'install', 'ginstall', 'rsync', 'ditto', 'scp'])

/** The sources and the destination of a copy, a move or a link: every operand but the last, or all of them with `-t`. */
function copyOperandsOf(args: string[]): { sources: string[]; destination: string | undefined } {
  const operands: string[] = []
  let target: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a === '-t' || a === '--target-directory') target = args[++i] ?? ''
    else if (a.startsWith('--target-directory=')) target = a.slice('--target-directory='.length)
    else if (/^-[^-]*t$/.test(a)) target = args[++i] ?? ''
    else if (/^-[^-]*t./.test(a)) target = a.slice(a.indexOf('t') + 1)
    else if (a.startsWith('-')) i += COPIER_VALUED.has(a) ? 1 : 0
    else operands.push(a)
  }
  if (target !== undefined) return { sources: operands, destination: target }
  return { sources: operands.slice(0, -1), destination: operands.at(-1) }
}

/** Where a copy may land: the destination itself, and `<destination>/<source name>` when it is a folder. */
function copyDestinationsOf(args: string[]): string[] {
  const { sources, destination } = copyOperandsOf(args)
  if (destination === undefined) return []
  const folder = destination.replace(/\/+$/, '')
  // A destination named like a file (`backup.json`, but not `.git` or `x.git`) is taken as one.
  const name = basenameOf(folder)
  const isFile = !destination.endsWith('/') && !args.some(a => a === '-t' || a.startsWith('--target-directory')) && /.\.[A-Za-z][A-Za-z0-9]{0,4}$/.test(name) && !/\.git$/i.test(name)
  return isFile ? [destination] : [destination, ...sources.map(source => `${folder}/${basenameOf(source.replace(/\/+$/, ''))}`)]
}

/** The protected files a glob is tried against, by their tails: `.git/config`, a hook, a tag ref, a ledger, gh's and the AI layer's files. */
const PROTECTED_PROBES = [
  '.git/config', '.git/config.worktree', '.git/packed-refs', '.git/hooks/pre-push', '.git/refs/tags/0.0.0', '.git/modules/x/config',
  '.gitconfig', 'git/config', 'ledger.json', '.config/gh/config.yml', '.config/gh/hosts.yml', '.claude/settings.json',
  '.claude/settings.local.json', '.claude/plugins/waffle-cockpit/hooks/guard.ts', 'scripts/hooks/pre-push-sanity.sh',
]

/** Whether a glob word may expand to a protected file: its literal folder joined to each probe's tail, tried against the glob. */
function globMayName(word: string, isProtected: (word: string) => boolean): boolean {
  const glob = withoutRedirection(word)
  if (!isGlob(glob)) return false
  const segments = glob.split('/')
  const first = segments.findIndex(isGlob)
  const literal = segments.slice(0, first).join('/')
  const re = globRegexOf(glob, true)
  return PROTECTED_PROBES.some(probe => {
    const parts = probe.split('/')
    return parts.some((_, k) => {
      const tail = parts.slice(k).join('/')
      const candidate = first === 0 ? tail : `${literal}/${tail}`
      return re.test(candidate) && isProtected(candidate)
    })
  })
}

/** The git configuration file a simple command writes, as it read it, or undefined. */
const gitConfigWriteOf = (words: string[]) => protectedWriteOf(words, isGitConfigPath, GIT_CONFIG_TEXT)

/** Whether a glob word can expand to the pane's token folder, or a file or folder on its way, in the home folder. */
function globReachesToken(word: string, ctx: Ctx): boolean {
  const home = ctx.guard.home
  if (home === undefined || !isGlob(word)) return false
  const path = absoluteOf(word, ctx)
  if (path === undefined) return false
  const re = globRegexOf(path.toLowerCase())
  const folder = `${home}/${SIGN_TOKEN_DIR}`.toLowerCase()
  return [dirnameOf(folder), folder, `${folder}/0000`].some(p => re.test(p))
}

const TOKEN_REFUSAL =
  "the /audit pane's one-time sign token, and the folder that holds it, are the pane's alone: Claude never sets, reads or writes them, however the path is spelled."

/** The patterns a grep-family command searches for: words it reads as text, never as a path. */
function searchPatternsOf(words: string[]): string[] {
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  if (name === 'git' && gitSubOf(cmd.slice(1)) === 'grep') {
    const args = cmd.slice(1)
    return grepShapeOf('git', args.slice(args.indexOf('grep') + 1)).patterns
  }
  return GREPS.has(name) ? grepShapeOf(grepFamilyOf(name), cmd.slice(1)).patterns : []
}

/** The options whose value filters file names, by command: text, never a path to read. */
const FILTER_OPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  find: new Set(['-name', '-iname', '-path', '-ipath', '-wholename', '-iwholename', '-regex', '-iregex', '-lname', '-ilname']),
  grep: new Set(['--include', '--exclude', '--exclude-dir']),
  rg: new Set(['-g', '--glob', '--iglob']),
  ag: new Set(['-G', '--file-search-regex', '--ignore', '--ignore-dir']),
  git: new Set(['-S', '-G', '--grep', '--author', '--committer']),
}

/** The `git` subcommands that search history (`-S`, `-G`, `--grep`): their filters are text. */
const GIT_HISTORY = new Set(['log', 'show', 'whatchanged', 'shortlog', 'rev-list'])

/**
 * The words that filter file names (`find -name`, `rg -g`, `grep --exclude-dir`) or search history
 * (`git log -S|-G|--grep`): text, never a path to read. A file-name filter counts only where the command
 * starts away from the pane's token folder: under the home folder a filter that names it would list the
 * token, whose file name is the token.
 */
function filterPatternsOf(words: string[], ctx: Ctx): string[] {
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  const family = name === 'find' ? 'find' : name === 'git' ? (GIT_HISTORY.has(gitSubOf(args) ?? '') ? 'git' : undefined) : GREPS.has(name) ? grepFamilyOf(name) : undefined
  const options = family === undefined ? undefined : FILTER_OPTIONS[family]
  if (family === undefined || options === undefined) return []
  if (family !== 'git' && !startsAwayFromToken(family, args, ctx)) return []
  const out: string[] = []
  for (let k = 0; k < args.length; k++) {
    const a = args[k] ?? ''
    if (options.has(a)) out.push(args[++k] ?? '')
    else if ([...options].some(o => o.startsWith('--') && a.startsWith(`${o}=`)) || (family === 'git' && /^-[SG]./.test(a))) out.push(a)
  }
  return out
}

/** Whether every folder a `find` or a file-walking search starts from lies away from the pane's token folder (neither it nor a folder above it). */
function startsAwayFromToken(family: string, args: string[], ctx: Ctx): boolean {
  const home = ctx.guard.home
  if (home === undefined) return false
  const token = `${home}/${SIGN_TOKEN_DIR}`
  let starts: string[]
  if (family === 'find') {
    const first = args.findIndex(a => /^[-(!]/.test(a) && !['-H', '-L', '-P'].includes(a))
    starts = args.slice(0, first === -1 ? args.length : first).filter(a => !['-H', '-L', '-P'].includes(a))
  } else starts = grepShapeOf(family, args).operands
  if (starts.length === 0) starts = ['.']
  return starts.every(w => {
    const path = isDynamic(w) || isGlob(w) ? undefined : absoluteOf(w, ctx)
    const real = path === undefined ? undefined : (ctx.guard.realPathOf?.(path) ?? path)
    return real !== undefined && !holds(real, token) && !holds(token, real)
  })
}

/** The grep family a command's options follow. */
const grepFamilyOf = (name: string) => (name === 'git' ? 'git' : name === 'rg' || name === 'ugrep' ? 'rg' : name === 'ag' || name === 'ack' ? 'ag' : 'grep')

/** Why a command that would record, forge or bypass a release audit's sign-off is refused, or undefined. */
function auditVerdictOf(words: string[], ctx: Ctx): string | undefined {
  if (signsAudit(words)) return SIGN_REFUSAL
  if (words.some(w => /^WFL_AUDIT_SIGNER=/.test(w))) {
    return "`WFL_AUDIT_SIGNER` marks the cockpit's own /audit pane, the maintainer's way to record a decision: Claude never sets it."
  }
  if (reachesSignScript(words)) return SIGN_REFUSAL
  // Setting the pane's variables, or naming its folder, is refused; a search for their names is not,
  // nor a file-name filter (`find -name`, `rg -g`, `--exclude-dir`) where the search cannot reach the folder.
  const patterns = new Set([...searchPatternsOf(words), ...filterPatternsOf(words, ctx)])
  if (words.some(w => /^WFL_AUDIT_SIGN\w*=/.test(w) || (!patterns.has(w) && (TOKEN_SPELLING.test(w) || globReachesToken(w, ctx))))) return TOKEN_REFUSAL
  const code = words.findIndex(w => INLINE_CODE.test(basenameOf(w)))
  if (code !== -1) {
    const rest = words.slice(code + 1)
    if (rest.some(w => INLINE_FLAGS.has(w) || /^-[A-Za-z]*[ce]$/.test(w)) && namesAuditInCode(rest.join('\n'), basenameOf(words[code] ?? ''))) {
      return "inline code that names the release audit's sign-off, its script, a ledger or the pane's token folder: read a ledger with the Read tool, `jq` or `wfl audit:status|check`. A decision is the maintainer's (/audit)."
    }
  }
  const write = ledgerWriteOf(words)
  if (write !== undefined) {
    return `\`${shown(write)}\`: a release audit's ledger changes only through \`wfl audit:*\` and the Write and Edit tools, which check its decisions; the shell would go around that check (the release-audit skill).`
  }
  return undefined
}

/** The secret file a redirection feeds a command from (`<.env`, `0< .env`, `cat<.env`), whatever the command. */
function redirectedSecretOf(words: string[], ctx: Ctx): string | undefined {
  return redirectionsOf(words).find(r => readsTarget(r) && r.target !== '' && (isSecretFor(r.target, ctx) || globSecretOf(r.target, ctx) !== undefined))?.target
}

/** Why a word that names, or may name, a secret is refused: a climb, another spelling, a named directory, or the secret outright (`isSecretFor`). */
const secretRefusal = (word: string) => {
  const plain = withoutRedirection(word).replace(/^[^=]*=/, '').replace(/^@/, '')
  if (climbsOutOf(plain)) {
    return `\`${shown(word)}\` climbs out of a folder: the shell resolves \`..\` from where that folder really is, through its links (\`workspace/vendor/waffle-commons/*\` link to the components), so the guard cannot tell what it names, a secret or a credential area included (fail closed). Name the file by its own path, without \`..\`.`
  }
  const root = plain.startsWith('/') ? aliasRootOf(plain) : undefined
  if (root !== undefined) {
    return `\`${shown(word)}\` names a file through another spelling (\`${root}\`: a firmlink, a mounted volume, the kernel's own prefixes), where the guard cannot tell a secret or a credential area from the rest (fail closed). Name the file by its usual path.`
  }
  if (/^~[^/]/.test(plain)) {
    return `\`${shown(word)}\` starts with a named directory: zsh reads \`~name\` as a user's home folder, a \`hash -d\` entry or any parameter that holds a path (\`~HOME\`), which the guard cannot resolve, so it may name a secret (fail closed). Name the file by its absolute path, or \`~/…\`.`
  }
  return `\`${shown(word)}\` holds secrets, or lies where tools keep credentials (a dot-entry of the home folder, \`~/Library\`'s app data): it is never read through the shell. Ask the person for the one value needed, or read the committed \`.env.example\`.`
}

/** Git subcommands that print a file named among their arguments. */
const GIT_READERS = new Set(['show', 'diff', 'cat-file', 'blame', 'grep', 'archive'])

/** Git subcommands whose words the release rules read: a word the guard cannot read there fails closed. */
const GIT_RELEASE = new Set(['push', 'tag', 'merge', 'rebase', 'reset', 'send-pack', 'update-ref', 'symbolic-ref', 'fast-import'])

/** `gh` commands whose words the release rules read (with `gh api`). */
const GH_RELEASE = new Set(['workflow run', 'workflow enable', 'release create', 'release new', 'release upload', 'release edit', 'pr merge', 'extension install', 'extension exec', 'extension upgrade', 'extensions install', 'extensions exec', 'ext install', 'ext exec'])

/** Options whose value is prose (a message, notes, a title): a value the shell expands there runs nothing. */
const TEXT_OPTIONS = new Set(['-m', '--message', '--notes', '--body', '--title', '--subject'])

/** Whether a word is the value of a prose option (`--notes "$(cat …)"`, `--body=…`). */
const isTextValue = (args: string[], i: number) => TEXT_OPTIONS.has(args[i - 1] ?? '') || /^--(message|notes|body|title|subject)=/.test(args[i] ?? '')

/** A git command's subcommand, past its global options; undefined when it has none. */
function gitSubOf(args: string[]): string | undefined {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += GIT_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1
  return args[i]
}

/** Why `git <args>` reads a secret, or undefined. */
function gitSecretOf(args: string[], ctx: Ctx): string | undefined {
  const sub = gitSubOf(args) ?? ''
  if (sub === 'add' || sub === 'stage') {
    // A staged secret lands in a commit, then on the remote: never one by name, and never under `--force`.
    const rest = args.slice(args.indexOf(sub) + 1)
    const isForced = rest.some(a => a === '--force' || /^-[A-Za-z]*f[A-Za-z]*$/.test(a))
    const isAll = rest.some(a => a === '--all' || a === '-A' || /^-[A-Za-z]*A[A-Za-z]*$/.test(a))
    const dash = rest.indexOf('--')
    const operands = rest.filter((a, k) => (dash !== -1 && k > dash) || (k !== dash && !a.startsWith('-')))
    const named = operands.find(a => isSecretFor(a, ctx) || globSecretOf(a, ctx) !== undefined)
    if (named !== undefined) return secretRefusal(named)
    if (isForced) {
      const folders = operands.length === 0 || isAll ? [ctx.cwd ?? ctx.guard.root ?? '/'] : operands.map(a => absoluteOf(a, ctx)).filter(p => p !== undefined)
      const reached = folders.map(f => exposedUnder(f, ctx, () => true)).find(f => f !== undefined)
      if (reached !== undefined || operands.some(a => absoluteOf(a, ctx) === undefined)) {
        return `\`git ${sub} --force\` stages the git-ignored files it reaches, and \`${reached ?? 'a folder'}\` holds secrets: a staged secret lands in a commit and on the remote. Stage the files by name, without \`-f\`.`
      }
    }
  }
  if (!GIT_READERS.has(sub)) return undefined
  const at = args.indexOf(sub)
  const rest = args.slice(at + 1)
  // A `git grep` pattern is text, never a path: `git grep -n .env -- '*.md'` searches for the word.
  const patternAt = new Set(sub === 'grep' ? grepShapeOf('git', rest).patternAt : [])
  const secret = rest.find((a, k) => !patternAt.has(k) && isSecretFor(a, ctx))
  if (secret !== undefined) return secretRefusal(secret)
  return sub === 'grep' ? recursiveSecretOf('git', rest, { ...ctx, cwd: gitFolderOf(args.slice(0, at), ctx) }) : undefined
}

/** The commands `find -exec`, `-execdir`, `-ok` and `-okdir` run, with `{}` as a word the guard cannot read. */
function findExecsOf(args: string[]): string[][] {
  const out: string[][] = []
  for (let i = 0; i < args.length; i++) {
    if (!['-exec', '-execdir', '-ok', '-okdir'].includes(args[i] ?? '')) continue
    const end = args.findIndex((a, j) => j > i && (a === ';' || a === '+'))
    const stop = end === -1 ? args.length : end
    out.push(args.slice(i + 1, stop).map(a => a.replaceAll('{}', DYNAMIC)))
    i = stop
  }
  return out
}

/** Whether a shell runs no script of its own (no `-c`, no file operand): it reads its commands from standard input. */
function shellReadsStdin(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') return i + 1 >= args.length
    if (SHELL_OPTION_WITH_VALUE.has(a)) i++
    else if (/^[-+][A-Za-z]+$/.test(a)) {
      if (a.startsWith('-') && a.includes('s')) return true
      if (/[oO]$/.test(a)) i++
    } else if (a === '--version' || a === '--help') return false
    else if (!a.startsWith('--')) return false
  }
  return true
}

const TOO_DEEP = 'commands nested this deep (a shell in a shell in a shell) are more than the guard reads: run the inner command directly.'

/** `gh release create` options that take a separate value; the prose ones may name any version. */
const GH_RELEASE_VALUED = new Set(['-t', '--title', '-n', '--notes', '-F', '--notes-file', '--target', '--discussion-category', '--notes-start-tag', '-R', '--repo', '--fail-on-no-commits'])
const GH_RELEASE_PROSE = new Set(['-t', '--title', '-n', '--notes', '-F', '--notes-file', '--discussion-category'])

/** Why `gh release create <args>` is refused: its tag (the first operand) is not the `releaseTag`, or another option names a version. */
function releaseCreateVerdictOf(args: string[], releaseTag: string): string | undefined {
  const operands: string[] = []
  const versions: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    const name = a.replace(/=.*$/s, '')
    if (a.startsWith('-')) {
      const value = a.includes('=') && a.startsWith('--') ? a.slice(a.indexOf('=') + 1) : GH_RELEASE_VALUED.has(a) ? (args[++i] ?? '') : ''
      if (!GH_RELEASE_PROSE.has(name) && VERSION_TAG.test(value)) versions.push(value)
    } else operands.push(a)
  }
  const tag = operands[0]
  if (tag === undefined || tag !== releaseTag || versions.some(v => v !== releaseTag)) {
    return `creating a GitHub release creates its tag on the remote, which fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`
  }
  return undefined
}

/** Why a `gh` command (past its global options) is refused, or undefined. */
function ghVerdictOf(gh: string[], releaseTag: string): string | undefined {
  const [group, sub] = gh
  if (group === 'release' && (sub === 'create' || sub === 'new')) return releaseCreateVerdictOf(gh.slice(2), releaseTag)
  if (group === 'workflow' && sub === 'run') return workflowRunVerdictOf(gh.slice(2), releaseTag)
  if (group === 'api') return ghApiVerdictOf(gh.slice(1), releaseTag)
  if (group === 'release' && sub === 'edit') return releaseEditVerdictOf(gh.slice(2), releaseTag)
  if (group === 'run' && sub === 'rerun') return RERUN_REFUSAL
  const showsToken = (a: string) => a === '--show-token' || (a.startsWith('--show-token=') && a !== '--show-token=false') || /^-[A-Za-z]*t[A-Za-z]*$/.test(a)
  if (group === 'auth' && (sub === 'token' || sub === 'git-credential' || (sub === 'status' && gh.slice(2).some(showsToken)))) {
    return `\`gh auth ${gh.slice(1).join(' ')}\` prints the GitHub token: Claude never reads it. \`gh auth status\` (without \`-t\`) tells whether the login works.`
  }
  if (group === 'config' && sub === 'get' && gh.slice(2).some(a => /token|oauth/i.test(a))) {
    return `\`gh config get ${gh.slice(2).join(' ')}\` prints the GitHub token: Claude never reads it. \`gh auth status\` tells whether the login works.`
  }
  if (group === 'alias' && sub !== 'list' && sub !== 'ls' && sub !== undefined) {
    return `\`gh alias ${sub}\` makes a new \`gh\` command stand for another one (a release, a merge, a shell command), which the guard and the permission rules would read under the alias's name. Run the command itself.`
  }
  if ((group === 'extension' || group === 'extensions' || group === 'ext') && sub !== undefined && !['list', 'ls', 'search', 'browse'].includes(sub)) {
    return `\`gh ${group} ${sub}\` installs or runs a \`gh\` extension, a program of its own that the guard and the permission rules would read under a \`gh\` command's name. Ask the person.`
  }
  if (group === 'workflow' && sub === 'enable') {
    return `\`gh workflow enable\` turns a workflow back on, the release wave's included, which the person disabled on purpose (AGENTS.md §6). Ask the person.`
  }
  return undefined
}

/** Why `gh release edit <tag> <args>` is refused: publishing a draft (\`--draft=false\`) creates its tag, and \`--tag\` renames it; only the \`releaseTag\` may. */
function releaseEditVerdictOf(args: string[], releaseTag: string): string | undefined {
  const tag = args.find((a, i) => !a.startsWith('-') && !GH_RELEASE_VALUED.has(args[i - 1] ?? '') && args[i - 1] !== '--tag')
  const renamed = args.flatMap((a, i) => (a === '--tag' ? [args[i + 1] ?? ''] : a.startsWith('--tag=') ? [a.slice('--tag='.length)] : []))
  const publishes = args.some((a, i) => a === '--draft=false' || (a === '--draft' && args[i + 1] === 'false'))
  if (!publishes && renamed.length === 0) return undefined
  if (releaseTag !== '' && tag === releaseTag && renamed.every(t => t === releaseTag)) return undefined
  return `\`gh release edit ${args.join(' ')}\` publishes a release or renames its tag, which creates the tag on the remote and fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(releaseTag)}`
}

const RERUN_REFUSAL =
  'a re-run repeats a past workflow run with its original inputs: a re-run of a LIVE release-wave run fires the wave again (AGENTS.md §6). Ask the person, or dispatch a dry run (`gh workflow run release-wave.yml -f tag=<tag> -f dry_run=true`).'

/** Commands that copy, move or link the files they name: a secret source would land where any reader reaches it. */
const COPIERS = new Set(['cp', 'gcp', 'mv', 'gmv', 'ln', 'gln', 'install', 'ginstall', 'ditto'])

/** The options of the copiers that take a separate value. */
const COPIER_VALUED = new Set(['-t', '--target-directory', '-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group'])

/** The secret a copier copies, moves or links, or undefined: its sources, every operand but the last (all of them with `-t`). */
function copiedSecretOf(args: string[], ctx: Ctx): string | undefined {
  const operands: string[] = []
  let hasTarget = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a === '-t' || a === '--target-directory' || a.startsWith('--target-directory=') || /^-[^-]*t/.test(a)) hasTarget = true
    if (a.startsWith('-')) i += COPIER_VALUED.has(a) ? 1 : 0
    else operands.push(a)
  }
  const sources = hasTarget ? operands : operands.slice(0, -1)
  return sources.find(w => isSecretFor(w, ctx) || globSecretOf(w, ctx) !== undefined)
}

/**
 * Why a link would give a credential area a second spelling, or undefined (S-AG-05): a link to a folder
 * that holds one (`credentialAreaHeldBy`: `/`, `/Users`, the home folder, `~/Library`), or to a target
 * the guard cannot place: an expansion, or a `..`, which the system resolves from the link's own folder
 * through links the guard does not see. Every path read through the link would look plain. A relative
 * target is read from the link's folder, the destination or the folder that holds it.
 */
function linkVerdictOf(name: string, args: string[], ctx: Ctx): string | undefined {
  if (name !== 'ln' && name !== 'gln') return undefined
  const { sources, destination } = copyOperandsOf(args)
  const targets = sources.length > 0 ? sources : destination === undefined ? [] : [destination]
  const at = sources.length === 0 || destination === undefined ? undefined : absoluteOf(destination, ctx)
  const folders = sources.length === 0 || destination === undefined ? [ctx.cwd] : at === undefined ? [undefined] : [at, dirnameOf(at)]
  for (const target of targets) {
    if (isUnknown(target) || target.split('/').includes('..')) {
      return `\`${name} … ${shown(target)}\` links to a target the system resolves from the link's own folder, through links the guard does not see (fail closed): it may give a credential area a second spelling. Link to an absolute path.`
    }
    const isRelative = !/^(\/|~|\$HOME(\/|$)|\$\{HOME\})/.test(target)
    const paths = isRelative ? folders.map(cwd => (cwd === undefined ? undefined : absoluteOf(target, { ...ctx, cwd }))) : [absoluteOf(target, ctx)]
    for (const path of paths) {
      const area = path === undefined ? target : credentialAreaHeldBy(path, ctx)
      if (area !== undefined) {
        return `\`${name} … ${shown(target)}\` gives \`${area}\`, where tools keep credentials, a second spelling: every path read through the link would look plain to the guard. Link the files you need by name.`
      }
    }
  }
  return undefined
}

/** Why a command writes a file only the person changes: a git ref store, a hook, gh's configuration, the AI layer; or undefined. */
function protectedFileWriteOf(words: string[], ctx: Ctx): string | undefined {
  const ref = protectedWriteOf(words, isGitRefPath, /refs\/|packed-refs/i)
  if (ref !== undefined) {
    return `\`${shown(ref)}\` writes git's ref store by hand: a tag written there is a tag created, and once pushed it fires the LIVE release wave (AGENTS.md §6). ${tagHintOf(ctx.releaseTag)}`
  }
  const hook = protectedWriteOf(words, isGitHookPath, /hooks\//i)
  if (hook !== undefined) {
    return `\`${shown(hook)}\` writes a git hook (or the tracked hook scripts the person installs), a program git runs behind a commit, a checkout or a push: Claude never writes one. Ask the person.`
  }
  const gh = protectedWriteOf(words, isGhConfigPath, /gh\/+(config|hosts)/i)
  if (gh !== undefined) {
    return `\`${shown(gh)}\` writes gh's configuration: an alias there makes an ordinary \`gh\` command stand for a release, a merge or a shell command. Ask the person.`
  }
  const ai = protectedWriteOf(words, isAiLayerPath, /\.claude\//i)
  return ai === undefined ? undefined : protectedRefusal(shown(ai))
}

const protectedRefusal = (what: string) =>
  `\`${what}\` writes a file only the person changes through the shell (git's configuration, hooks or refs, gh's configuration, the permission settings or the cockpit's own files). The cockpit changes through the Edit and Write tools; ask the person for the rest.`

/** The device files a command may always write: a redirection to them writes no file. */
const DEVICE = /^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/

/**
 * Why a confined agent's command writes outside its scope (`GuardContext.writeScope`), or undefined:
 * a redirection, a writer's files, a copy's destination, an in-place edit, inline code that writes.
 * A path the guard cannot resolve is refused (fail closed).
 */
function scopeVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const scope = ctx.guard.writeScope
  if (scope === undefined) return undefined
  const check = (word: string): string | undefined => {
    const plain = withoutRedirection(word)
    if (DEVICE.test(plain)) return undefined
    const path = isUnknown(plain) || isGlob(plain) ? undefined : absoluteOf(plain, ctx)
    return path === undefined ? `this agent writes only where its Write may, and \`${shown(word)}\` is a path the guard cannot resolve (fail closed).` : scope(path)
  }
  // Each group passes when one of its paths is in scope: a copy lands on its destination or in it.
  const groups: string[][] = redirectionsOf(words).filter(writesTarget).map(r => [r.target])
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  const operands = args.filter(a => !a.startsWith('-'))
  if (COPY_INTO.has(name)) {
    const { sources, destination } = copyOperandsOf(args)
    if (destination !== undefined) groups.push(copyDestinationsOf(args))
    if (name === 'mv' || name === 'gmv') groups.push(...sources.map(s => [s]))
  } else if (FILE_WRITERS.has(name) || EDITORS.has(name) || (/^(g?sed|perl)$/.test(name) && sedInPlace(args)) || (/^g?awk$/.test(name) && args.includes('inplace'))) {
    groups.push(...operands.map(a => [a]))
  } else if (name === 'sort' || name === 'uniq') {
    const out = name === 'sort' ? sortOutputOf(args) : uniqOutputOf(args)
    if (out !== undefined) groups.push([out === true ? DYNAMIC : out])
  }
  if (name === 'dd') groups.push(...args.filter(a => a.startsWith('of=')).map(a => [a.slice(3)]))
  for (const group of groups) {
    const refusals = group.map(check)
    if (refusals.every(r => r !== undefined)) return refusals[0]
  }
  if (INLINE_CODE.test(name) && codeWrites(args.join('\n'), name)) return `this agent writes only where its Write may, and \`${name}\` code that writes names files the guard cannot check (fail closed).`
  return undefined
}

/** What marks inline code as running a program: a shell-out call in any of the interpreters the guard knows. */
const CODE_RUNS =
  /\bos\.(system|popen|exec\w*|spawn\w*|posix_spawn\w*)|\bsubprocess\b|\bpty\.spawn|\bcommands\.getoutput|child_process|\b(execSync|execFileSync|spawnSync)\b|\b(system|exec|popen|passthru|shell_exec|proc_open|pcntl_exec|spawn)\s*\(|\bqx\s*[({[/|]|%x|do shell script|\bDeno\.(run|Command)|\bBun\.(spawn|\$)|\bIO\.popen|\bOpen3\b|\bKernel\.(system|exec|spawn)/

/** The commands the guard reads closely, named in inline code. */
const CODE_NAMES_GUARDED = /\b(git|gh|wfl|docker|sh|bash|zsh|ksh|dash|fish|eval|security|launchctl|composer)\b|release-audit/

/** What marks inline code as building a string at run time: an f-string, an interpolation, a concatenation, a format. */
const CODE_BUILDS = /\bf['"]|\$\{|#\{|\.format\s*\(|['"`]\s*(\+|\.(?![\w(])|%)|(\+|\.)\s*['"`]|\.join\s*\(|%\s*\(|\bsprintf\b/

/**
 * Why inline code that runs a program is refused, or undefined: each string literal it passes (and
 * each run of literals a list joins, `['git', 'push']`) is read as a command line; code that builds
 * its command at run time and names a guarded command fails closed.
 */
function codeRunVerdictOf(code: string, interpreter: string, ctx: Ctx): string | undefined {
  const isBacktick = /^(perl|ruby|php)/.test(interpreter) && code.includes('`')
  if (!CODE_RUNS.test(code) && !isBacktick) return undefined
  if (ctx.depth > 3) return TOO_DEEP
  const matches = [...code.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
  const lists: string[] = []
  let run: string[] = []
  matches.forEach((m, k) => {
    const previous = matches[k - 1]
    const gap = previous === undefined ? undefined : code.slice((previous.index ?? 0) + previous[0].length, m.index ?? 0)
    if (gap !== undefined && /^\s*,\s*$/.test(gap)) run.push(m[2] ?? '')
    else {
      if (run.length > 1) lists.push(run.join(' '))
      run = [m[2] ?? '']
    }
  })
  if (run.length > 1) lists.push(run.join(' '))
  const quoted = [...code.matchAll(/\bqx\s*([({[/|])(.*?)[)}\]/|]/g)].map(m => m[2] ?? '')
  for (const text of [...matches.map(m => m[2] ?? ''), ...lists, ...quoted]) {
    const verdict = verdictOfLine(text, { ...ctx, via: `${interpreter} code` })
    if (verdict !== undefined) return verdict
  }
  if (CODE_NAMES_GUARDED.test(code) && CODE_BUILDS.test(code)) {
    return `\`${interpreter}\` code runs a program whose command line it builds at run time, which the guard cannot read: it refuses (fail closed). Run the command directly.`
  }
  return undefined
}

/** The `awk` options that take a separate value. */
const AWK_VALUED = new Set(['-F', '-v', '-f', '-e', '-i', '-l', '--field-separator', '--assign', '--file', '--source', '--include', '--load'])

/** The program an `awk` command runs: its `-e` / `--source` texts, or its first operand; undefined when it reads one from a file. */
function awkProgramOf(args: string[]): string | undefined {
  const sources: string[] = []
  let hasFile = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (a === '--') return sources.length > 0 || hasFile ? sources.join('\n') || undefined : args[i + 1]
    if (a === '-e' || a === '--source') sources.push(args[++i] ?? '')
    else if (a.startsWith('--source=')) sources.push(a.slice('--source='.length))
    else if (a === '-f' || a === '--file') {
      hasFile = true
      i++
    } else if (a.startsWith('--file=') || /^-f./.test(a)) hasFile = true
    else if (AWK_VALUED.has(a)) i++
    else if (!a.startsWith('-')) return sources.length > 0 || hasFile ? sources.join('\n') || undefined : a
  }
  return sources.length > 0 ? sources.join('\n') : undefined
}

/**
 * Why an `awk` program is refused, or undefined: the commands it runs (`system("…")`, `"…" | getline`,
 * `print | "…"`) read as command lines, a command it builds at run time or a `|&` (fail closed), and a
 * print into a protected file or a file it names at run time.
 */
function awkVerdictOf(args: string[], ctx: Ctx): string | undefined {
  const program = awkProgramOf(args)
  if (program === undefined) return undefined
  const literals: string[] = []
  const masked = program.replace(/"((?:[^"\\]|\\.)*)"/g, (_, body: string) => {
    literals.push(body)
    return ` S${literals.length - 1} `
  })
  const literalOf = (token: string) => /^S(\d+)$/.exec(token)?.[1]
  const unread = 'an `awk` program that runs a command, or prints to a file, it builds at run time: the guard cannot read it, so it refuses (fail closed). Run the command directly.'
  const count = (re: RegExp) => [...masked.matchAll(re)].length
  if (masked.includes('|&')) return unread
  if (count(/\bsystem\s*\(/g) !== count(/\bsystem\s*\(\s*S\d+\s*\)/g) || count(/\|\s*getline/g) !== count(/S\d+\s*\|\s*getline/g)) return unread
  const pipes = [...masked.matchAll(/\b(?:print|printf)\b[^;}|]*\|(?!\|)\s*(\S+)/g)].map(m => m[1] ?? '')
  if (pipes.some(p => literalOf(p) === undefined)) return unread
  const commands = [
    ...[...masked.matchAll(/\bsystem\s*\(\s*S(\d+)\s*\)/g), ...masked.matchAll(/S(\d+)\s*\|\s*getline/g)].map(m => m[1] ?? ''),
    ...pipes.map(p => literalOf(p) ?? ''),
  ]
  for (const n of commands) {
    const verdict = ctx.depth > 3 ? TOO_DEEP : verdictOfLine(literals[Number(n)] ?? '', { ...ctx, via: 'awk' })
    if (verdict !== undefined) return verdict
  }
  for (const target of [...masked.matchAll(/\b(?:print|printf)\b[^;}|]*?>>?\s*(\S+)/g)].map(m => m[1] ?? '')) {
    const n = literalOf(target)
    if (n === undefined || ctx.guard.writeScope !== undefined) return unread
    const file = literals[Number(n)] ?? ''
    if (isProtectedGitPath(file) || LEDGER_FILE.test(file)) return protectedRefusal(`awk … > "${file}"`)
  }
  return undefined
}

/** The Composer configuration keys that hold a registry credential. */
const COMPOSER_AUTH = /^(github-oauth|gitlab-oauth|gitlab-token|http-basic|bearer|bitbucket-oauth|forgejo-token|custom-headers)(\.|$)/

/** The `composer` options that take a separate value. */
const COMPOSER_VALUED = new Set(['-d', '--working-dir'])

/** Composer's own commands and their aliases, apart from those that run code (`exec`, `run-script`, `global`). */
const COMPOSER_COMMANDS = new Set([
  'about', 'archive', 'audit', 'browse', 'home', 'bump', 'check-platform-reqs', 'clear-cache', 'clearcache', 'cc', 'config', 'create-project',
  'depends', 'why', 'diagnose', 'dump-autoload', 'dumpautoload', 'fund', 'help', 'init', 'install', 'i', 'licenses', 'list', 'outdated',
  'prohibits', 'why-not', 'reinstall', 'remove', 'rm', 'uninstall', 'require', 'r', 'search', 'self-update', 'selfupdate', 'show', 'info',
  'status', 'suggests', 'update', 'u', 'upgrade', 'validate',
])

/** The component scripts the docs name (CLAUDE.md): always run. */
const DOCUMENTED_SCRIPTS = new Set(['formatter', 'linter', 'analyzer', 'guard', 'mago', 'tests', 'igor'])

/** The component scripts that rewrite source files (`mago fmt`, directly or through `@formatter`). */
const FORMATTING_SCRIPTS = new Set(['formatter', 'mago', 'scan', 'ci'])

/** The variables that hand composer another `composer.json`, another vendor or bin folder, or another home (its global plugins). */
const COMPOSER_VARIABLE = /^COMPOSER(_HOME|_BIN_DIR|_VENDOR_DIR)?=/

/**
 * Why a `composer` command in the container is refused, or undefined. `composer exec <command>`
 * runs the command: it is read as one, behind `composer exec`. A script (`composer <name>`,
 * `composer run-script <name>`) runs only when the docs name it or the target folder's
 * `composer.json` declares it; an unknown word, an abbreviation included, fails closed. `global`
 * reads the rest as a command of its own. A confined agent runs no formatter.
 */
function composerVerdictOf(words: string[], args: string[], ctx: Ctx): string | undefined {
  if (ctx.depth > 3) return TOO_DEEP
  const variable = words.find(w => COMPOSER_VARIABLE.test(w))
  if (variable !== undefined) return `\`${shown(variable)}\` makes composer read another \`composer.json\` or home, whose scripts and plugins the guard has not read. Run the component's own scripts.`
  const end = args.includes('--') ? args.indexOf('--') : args.length
  let folder = ctx.cwd
  const folderOf = (value: string) => (isDynamic(value) ? undefined : absoluteOf(value, ctx))
  for (let k = 0; k < end; k++) {
    const a = args[k] ?? ''
    if (COMPOSER_VALUED.has(a)) folder = folderOf(args[k + 1] ?? '')
    else if (a.startsWith('--working-dir=')) folder = folderOf(a.slice('--working-dir='.length))
    else if (/^-d./.test(a)) folder = folderOf(a.slice(2))
  }
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-') && args[i] !== '--') i += COMPOSER_VALUED.has(args[i] ?? '') ? 2 : 1
  const sub = args[i]
  const rest = args.slice(i + 1)
  if (sub === undefined || sub === '--') return undefined
  const unknown = (what: string) =>
    `\`composer ${shown(what)}\` runs a script that neither the docs name (${[...DOCUMENTED_SCRIPTS].join(', ')}) nor the target folder's \`composer.json\` declares, or a word composer may read as an abbreviation of \`exec\`: the guard cannot read what it runs (fail closed). Spell out the script's name.`
  if (isDynamic(sub)) return unknown(sub)
  const deeper = { ...ctx, depth: ctx.depth + 1 }
  if (sub === 'global') return composerVerdictOf([], rest, { ...deeper, cwd: undefined })
  if (sub === 'exec') {
    let k = 0
    while (k < rest.length && (rest[k] ?? '').startsWith('-') && rest[k] !== '--') k++
    const inner = rest.slice(k).filter((a, n) => !(n === 0 && a === '--'))
    if (inner.length === 0) return undefined
    return verdictOfWords(inner, { ...deeper, via: 'composer exec' })
  }
  if (sub === 'config') return composerConfigVerdictOf(rest)
  if (ctx.guard.writeScope !== undefined && COMPOSER_WRITES.has(sub)) {
    return `this agent writes only where its Write may, and \`composer ${sub}\` rewrites \`composer.json\`, the lock file or \`vendor/\`: it runs the checks that only read.`
  }
  const script = sub === 'run-script' || sub === 'run' ? rest.find(a => !a.startsWith('-')) : COMPOSER_COMMANDS.has(sub) ? undefined : sub
  if (script === undefined) return undefined
  if (isDynamic(script)) return unknown(script)
  if (ctx.guard.writeScope !== undefined && FORMATTING_SCRIPTS.has(script)) return CONFINED_FORMAT
  // Composer appends the words after `--` to each command the script runs (`composer tests -- --filter X`).
  const extra = end > i && end < args.length ? args.slice(end + 1) : []
  const table = folder === undefined ? undefined : ctx.guard.composerScripts?.(folder)
  if (table === undefined || !Object.hasOwn(table, script)) {
    if (!DOCUMENTED_SCRIPTS.has(script)) return unknown(script)
    return extra.length === 0 ? undefined : `\`composer ${shown(script)} -- ${shown(extra.join(' '))}\` hands arguments to a script whose commands the guard cannot read here (no readable \`composer.json\`): run it without them (fail closed).`
  }
  return composerScriptVerdictOf(script, table, { ...ctx, cwd: folder }, new Set(), extra)
}

/** The `composer` commands that rewrite `composer.json`, the lock file or `vendor/`: a confined agent runs none. */
const COMPOSER_WRITES = new Set(['require', 'r', 'update', 'u', 'upgrade', 'remove', 'rm', 'uninstall', 'bump', 'init', 'create-project', 'reinstall'])

/** The `composer config` options that only shape a read. */
const COMPOSER_CONFIG_READ_OPTIONS = new Set(['--absolute', '--source', '-q', '--quiet', '-n', '--no-interaction', '--ansi', '--no-ansi', '-v', '-vv', '-vvv', '--verbose', '--no-plugins', '--no-scripts', '--no-cache'])

/**
 * Why a `composer config` is refused, or undefined: it only reads (`--list`, or one key with no
 * value). Any write (a value, `--unset`, `--global`, `--file`, `--editor`, `--json`, `--merge`,
 * `--append`, `--auth`) is refused: a script written there runs on the next `composer <name>`.
 */
function composerConfigVerdictOf(rest: string[]): string | undefined {
  const options = rest.filter(a => a.startsWith('-'))
  const operands = rest.filter(a => !a.startsWith('-'))
  const lists = options.some(o => o === '-l' || o === '--list')
  const readOnly = options.every(o => o === '-l' || o === '--list' || COMPOSER_CONFIG_READ_OPTIONS.has(o))
  if (readOnly && ((lists && operands.length === 0) || (!lists && operands.length === 1 && !isDynamic(operands[0] ?? '')))) return undefined
  return `\`composer config ${shown(rest.join(' '))}\` writes Composer's configuration (a script, a repository, a plugin, a folder): a script written there runs behind the next \`composer <name>\`. It reads only (\`composer config --list\`, \`composer config <key>\`); change \`composer.json\` with the Edit tool, or ask the person.`
}

/** The commands every agent held to an allow-list may run: each reads or prints, and writes only through a redirection its write scope checks. */
const READ_ONLY_COMMANDS = new Set([
  'rg', 'grep', 'egrep', 'fgrep', 'cat', 'head', 'tail', 'wc', 'ls', 'nl', 'cut', 'tr', 'sort', 'uniq', 'diff', 'cmp', 'comm', 'jq', 'sed', 'find',
  'stat', 'basename', 'dirname', 'realpath', 'readlink', 'pwd', 'echo', 'printf', 'true', 'false', 'test', '[', '[[', ']]', 'date', 'column', 'tree', 'file', 'du', 'for',
])

/**
 * The words, by command, that make a reading command run a program or write a file, or read files no
 * word names (a folder walked by `diff -r`, names piped to `--files0-from`, a jq module): the read scope
 * of a blind agent checks only the files its words name.
 */
const READ_ONLY_REFUSED: Readonly<Record<string, RegExp>> = {
  sed: /^(-[^-]*[iI]|--i)/,
  find: /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/,
  sort: /^(-[^-]*o|--output|--compress-program|--files0-from)/,
  wc: /^--files0-from/,
  du: /^--files0-from/,
  diff: /^(-[^-]*r|--recursive)/,
  jq: /^(-L|--library-path)|(^|[^\w.])(import|include)\b/,
  tree: /^-o$/,
  file: /^(-[^-]*C|--compile)/,
  rg: /^--pre/,
}

/** The git subcommands an agent held to an allow-list may run: each reads. */
const READ_ONLY_GIT = new Set(['log', 'show', 'diff', 'status', 'grep', 'blame', 'ls-files', 'ls-tree', 'rev-parse', 'cat-file', 'describe', 'merge-base', 'shortlog', 'name-rev', 'rev-list', 'for-each-ref', 'show-ref', 'whatchanged'])

/** The git words that run a program, write a file, change git's configuration for one command, or read the working tree's folders outside git (`--no-index`). */
const READ_ONLY_GIT_REFUSED = /^(-c|--config-env|--exec-path|--git-dir|--work-tree|--output|--ext-diff|-O|--open-files-in-pager|--upload-pack|--no-index)(=|$)|^-O./

/** The composer scripts an agent with the container entry may run there: the gate checks that only read (and PHPUnit, whose reports land in `var/`). */
const READ_ONLY_SCRIPTS = new Set(['tests', 'phpunit', 'linter', 'analyzer', 'guard', 'igor'])

/**
 * Why a command is refused for an agent held to an allow-list (`GuardContext.allowList`), or undefined:
 * every simple command it runs must be a reading one (`READ_ONLY_COMMANDS` without the words that make one
 * write or run a program, `git log|show|diff|…`, its own `wfl` commands), or, for an agent with the
 * container entry, `docker exec -w /waffle-commons/<component> waffle-dev` running a gate check. Wrappers,
 * shells, interpreters and variables set for a command are refused (fail closed), but for a plain
 * `bash scripts/mago-pinned.sh …`: a pinned launcher is the tool it runs.
 */
function allowListVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const allow = ctx.guard.allowList
  if (allow === undefined) return undefined
  const plain = withoutRedirections(words)
  let i = 0
  while (i < plain.length && RESERVED.has(plain[i] ?? '')) i++
  if (i >= plain.length) return undefined
  const own = [...allow.wfl.map(w => `wfl ${w}`), ...(allow.analysers ?? []).map(a => `python3 ${a.script}${a.command === undefined ? '' : ` ${a.command}`}`)]
  const refuse = (what: string) =>
    `${allow.agent} runs only commands that read (rg, grep, cat, head, tail, sed -n, jq, ls, find, wc, git log|show|diff|…${own.length === 0 ? '' : `, ${own.join(', ')}`}${allow.container ? ', and the gate checks in the dev container' : ''}): \`${shown(what)}\` is none of them (its agent file; fail closed).`
  while (i < plain.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(plain[i] ?? '')) {
    if (!(ctx.isInContainer && /^XDEBUG_MODE=/.test(plain[i] ?? ''))) return refuse(plain[i] ?? '')
    i++
  }
  // No option of the shell: `--rcfile` would run a file of its own first.
  const launched = plain[i] === 'bash' ? launchedToolOf(plain[i + 1] ?? '') : undefined
  const cmd = launched === undefined ? plain.slice(i) : [launched, ...plain.slice(i + 2)]
  const head = cmd[0] ?? ''
  const args = cmd.slice(1)
  const name = basenameOf(head)
  if (isDynamic(head)) return refuse(head)
  const readVerdict = () => {
    const refused = READ_ONLY_REFUSED[name]
    const bad = refused === undefined ? undefined : args.find(a => refused.test(a))
    return bad === undefined ? undefined : refuse(`${name} ${bad}`)
  }
  if (ctx.isInContainer) {
    // In the container every such agent reads (`docker exec waffle-dev cat …`); only the container entry runs the gate checks.
    if (!head.includes('/') && READ_ONLY_COMMANDS.has(name)) return readVerdict()
    if (!allow.container) return refuse(cmd.join(' '))
    const isTool = (tool: string) => head === tool || head === `vendor/bin/${tool}` || (ctx.cwd !== undefined && absoluteOf(head, ctx) === `${ctx.cwd}/vendor/bin/${tool}`)
    if (name === 'composer' && head === 'composer') {
      const sub = args.find(a => !a.startsWith('-'))
      const script = sub === 'run-script' || sub === 'run' ? args.slice(args.indexOf(sub) + 1).find(a => !a.startsWith('-')) : sub
      return script !== undefined && READ_ONLY_SCRIPTS.has(script) && args.every(a => !/^(-d|--working-dir)/.test(a)) ? undefined : refuse(cmd.join(' '))
    }
    if (isTool('phpunit') || (head === 'php' && /(^|\/)vendor\/bin\/phpunit$/.test(args.find(a => !a.startsWith('-')) ?? ''))) return undefined
    if (isTool('mago')) return ['lint', 'analyze', 'guard'].includes(args.find(a => !a.startsWith('-')) ?? '') && !args.includes('--fix') ? undefined : refuse(cmd.join(' '))
    if (isTool('igor-php')) return args.every(a => a === '.' || /^--(format|no-ansi|ansi)(=|$)/.test(a)) ? undefined : refuse(cmd.join(' '))
    return refuse(cmd.join(' '))
  }
  if (name === 'wfl' && (head === 'wfl' || (ctx.guard.root !== undefined && absoluteOf(head, ctx) === `${ctx.guard.root}/bin/wfl`))) {
    return allow.wfl.includes(args[0] ?? '') ? undefined : refuse(`wfl ${args[0] ?? ''}`)
  }
  if (name === 'git' && head === 'git') {
    if (args.some(a => READ_ONLY_GIT_REFUSED.test(a))) return refuse(cmd.join(' '))
    return READ_ONLY_GIT.has(gitSubOf(args) ?? '') ? undefined : refuse(`git ${gitSubOf(args) ?? ''}`)
  }
  if (name === 'docker' && head === 'docker') {
    // Only `docker exec [-i] [-t] [-w /waffle-commons[/<component>]] waffle-dev …`: the command it runs there is read on its own.
    let k = 1
    let workdir = '/waffle-commons'
    while (args[0] === 'exec' && k < args.length && (args[k] ?? '').startsWith('-')) {
      const option = args[k] ?? ''
      if (option === '-w' || option === '--workdir') {
        workdir = args[k + 1] ?? ''
        k += 2
      } else if (option.startsWith('--workdir=')) {
        workdir = option.slice('--workdir='.length)
        k++
      } else if (/^(-(i|t|it|ti)|--interactive|--tty)$/.test(option)) k++
      else return refuse(cmd.slice(0, k + 2).join(' '))
    }
    const isDev = args[0] === 'exec' && args[k] === 'waffle-dev' && /^\/waffle-commons(\/[a-z][a-z0-9-]*)?$/.test(workdir)
    return isDev ? undefined : refuse(cmd.slice(0, k + 2).join(' '))
  }
  if ((name === 'python3' || name === 'python') && head === name && allow.analysers !== undefined) {
    return runsAnalyser(args, allow.analysers, ctx) ? undefined : refuse(cmd.join(' '))
  }
  if (head.includes('/') || !READ_ONLY_COMMANDS.has(name)) return refuse(head)
  return readVerdict()
}

/**
 * Whether `python3 <args…>` runs one of an agent's analysers as its allow-list names it: the script by
 * its path in the umbrella (no interpreter option before it), then one file or folder for a plain
 * analyser, or exactly `<command> --run-dir <folder>` with the folder inside one of the entry's.
 */
function runsAnalyser(args: string[], analysers: readonly AgentAnalyser[], ctx: Ctx): boolean {
  const root = ctx.guard.root
  const script = args[0] ?? ''
  if (root === undefined || script.startsWith('-') || isDynamic(script)) return false
  const path = absoluteOf(script, ctx)
  const entry = analysers.find(a => path === `${root}/${a.script}`)
  if (entry === undefined) return false
  const rest = args.slice(1)
  if (entry.command === undefined) return rest.length <= 1 && rest.every(w => !w.startsWith('-'))
  if (rest[0] !== entry.command) return false
  const option = rest[1] ?? ''
  const dir = rest.length === 3 && option === '--run-dir' ? rest[2] : rest.length === 2 && option.startsWith('--run-dir=') ? option.slice('--run-dir='.length) : undefined
  const at = dir === undefined || dir === '' || isDynamic(dir) ? undefined : absoluteOf(dir, ctx)
  if (at === undefined) return false
  return (entry.runDirIn ?? []).some(folder => {
    const within = folder.startsWith('~/') ? absoluteOf(folder, ctx) : `${root}/${folder}`
    return within !== undefined && at !== within && holds(within, at)
  })
}

/**
 * Why a Grep tool search is refused, or undefined. The Grep tool walks folders as `rg` does (git-ignored
 * files skipped), so it gets the shell search's rules on the path it walks: never a secret file or a
 * credential area, never a folder outside the umbrella (a file there is fine), and for a blind agent
 * nothing inside the release audits' run folders.
 *
 * @param path the folder or file searched, absolute
 * @param kind what the path is on the host, links followed; undefined when unknown
 * @param guard what the guard knows, with the agent's read scope when it verifies blind
 * @param secrets whether the secret rules apply (the cockpit's `secretScan` option)
 */
export function grepToolVerdictOf(path: string, kind: 'file' | 'dir' | 'other' | undefined, guard: GuardContext, secrets: boolean): string | undefined {
  const { root, home } = guard
  const plain = normalized(path)
  const real = guard.realPathOf?.(plain) ?? plain
  if (secrets && [plain, real].some(p => isSecretPath(p) || credentialAreaOf(p, home, root) !== undefined)) {
    return `a Grep over \`${path}\` reads a secret file, or a home folder's credential area, into the conversation. Ask the person for the one value needed.`
  }
  if (root === undefined) return undefined
  if (!(holds(root, plain) && holds(root, real)) && kind !== 'file') {
    return `a Grep over \`${path}\`, outside the umbrella (or a folder the cockpit cannot resolve), reads every file it walks, secrets included: credential stores there are neither hidden nor git-ignored, so the guard cannot vet the read (fail closed). Search one file by name, or search inside the umbrella.`
  }
  if (guard.readScope === undefined) return undefined
  const own = guard.readScope(plain) ?? (real === plain ? undefined : guard.readScope(real))
  if (own !== undefined) return own
  const area = BLIND_AREAS.map(a => `${root}/${a}`).find(a => holdsFolded(a, plain) || holdsFolded(a, real))
  return area === undefined ? undefined : `a search over \`${path}\` reaches \`${area}\`, which holds release-audit run files (candidates, verdicts, ledgers, issues) or notes that quote them, which this blind agent never reads: search the code itself (its \`src/\` and \`tests/\`).`
}

/**
 * The places of a grep-family command's patterns among its words, redirections aside
 * (`withoutRedirections`): text, never a path (`rg '/tmp/' src`). When the command's words are not the
 * tail of the line's (`env -S` splits a word), no word counts as a pattern (fail closed).
 */
function patternIndexesOf(words: string[]): Set<number> {
  const plain = withoutRedirections(words)
  const cmd = commandWordsOf(words)
  const start = plain.length - cmd.length
  if (start < 0 || cmd.some((word, i) => plain[start + i] !== word)) return new Set()
  const name = basenameOf(cmd[0] ?? '')
  const args = cmd.slice(1)
  const at = name === 'git' && gitSubOf(args) === 'grep' ? args.indexOf('grep') + 1 : GREPS.has(name) ? 0 : -1
  if (at === -1) return new Set()
  return new Set(grepShapeOf(grepFamilyOf(name), args.slice(at)).patternAt.map(i => start + 1 + at + i))
}

/**
 * Why a command reads a file a blind agent may not (`GuardContext.readScope`), or undefined: a word that
 * names one, or a glob or an expansion that may reach one (fail closed); a word the guard cannot place
 * (a climb, a named directory); outside the umbrella, what `blindOutsideOf` refuses. A search's patterns
 * are text. A file-walking search is read by `blindFolderOf`.
 */
function readScopeVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const scope = ctx.guard.readScope
  const root = ctx.guard.root
  if (scope === undefined || root === undefined) return undefined
  const areas = BLIND_AREAS.map(a => `${root}/${a}`)
  const unplaced = (word: string, why: string) =>
    `\`${shown(word)}\` ${why}, so it may name a release audit's run file, or a copy of one, that this blind agent never reads (fail closed). Name the file by its own path, inside the umbrella.`
  /** Why a word read as a path is refused, or undefined. */
  const check = (raw: string): string | undefined => {
    const word = raw.replace(/^--?[A-Za-z][\w-]*=/, '')
    if (word === '' || word.startsWith('-')) return undefined
    if (climbsOutOf(word)) return unplaced(raw, 'climbs out of a folder through links the guard does not see (`a/../b`)')
    if (/^~[^/]/.test(word)) return unplaced(raw, 'starts with a named directory (`~name`), which the guard cannot resolve')
    const cut = word.search(/[\u{E000}-\u{E00F}*?[]/u)
    const path = absoluteOf(cut === -1 ? word : word.slice(0, cut) || '.', ctx)
    if (path === undefined) return undefined
    if (cut === -1) return scope(path)
    // A glob or an expansion reaches the run files from inside an area, or from above one when it descends.
    const rest = word.slice(cut)
    const reaches = areas.some(area => holdsFolded(area, path) || (holdsFolded(path, area) && (rest.includes('/') || isUnknown(rest))))
    if (reaches) return `\`${shown(raw)}\` may name a release audit's run file this blind agent never reads (candidates, verdicts, ledgers, issues, the notes that quote them): name the file, outside those folders.`
    // Outside the umbrella the word is a pattern, its expansions wildcards: `blindOutsideOf` reads it so.
    const pattern = holdsFolded(root, path) ? undefined : absoluteOf(word.replace(/[\u{E000}-\u{E00F}]+/gu, '*'), ctx)
    return pattern === undefined ? undefined : scope(pattern)
  }
  // A sed script's `r`/`R` reads a file its words do not name as one.
  const cmd = commandWordsOf(words)
  const name = basenameOf(cmd[0] ?? '')
  const sedReads = name === 'sed' || name === 'gsed' ? (sedScriptsOf(cmd.slice(1)) ?? []).flatMap(script => sedEffectsOf(script).reads) : []
  for (const read of sedReads) {
    const refusal = absoluteOf(read, ctx) === undefined && !climbsOutOf(read) ? `\`${shown(read)}\`: a sed script reads a file the guard cannot resolve (fail closed).` : check(read)
    if (refusal !== undefined) return refusal
  }
  const patterns = patternIndexesOf(words)
  let at = -1
  for (let k = 0; k < words.length; k++) {
    const raw = words[k] ?? ''
    if (raw.startsWith(REDIRECT)) {
      // A redirection's target is written (`> verdicts/x.md`, which the write scope checks) or read (`< x`).
      const redirection = { operator: raw.slice(REDIRECT.length), target: words[++k] ?? '' }
      const refusal = readsTarget(redirection) ? check(redirection.target) : undefined
      if (refusal !== undefined) return refusal
      continue
    }
    at++
    if (patterns.has(at)) continue
    const refusal = check(raw)
    if (refusal !== undefined) return refusal
  }
  return undefined
}

/** The PHP callables a composer script may name: Composer's own, which run no command. */
const COMPOSER_CALLABLES = new Set(['Composer\\Config::disableProcessTimeout'])

/**
 * Why a declared composer script is refused, or undefined: its working body must be the git-tracked
 * one (a null entry fails closed), and each entry is read as what it runs — `@<script>` the script
 * (a cycle fails closed), `@php …` and `@composer …` the command, a line a command in the container;
 * `@putenv` and a PHP callable other than Composer's own fail closed.
 */
function composerScriptVerdictOf(script: string, table: Readonly<Record<string, readonly string[] | null>>, ctx: Ctx, seen: Set<string>, extra: string[] = []): string | undefined {
  const refuse = (why: string) => `\`composer ${shown(script)}\` ${why}: the guard runs a script only when it reads what it runs (fail closed). Run the commands directly.`
  if (seen.has(script)) return refuse('names itself through another script')
  if (seen.size > 32) return TOO_DEEP
  if (extra.some(isDynamic)) return refuse('hands it arguments the guard cannot read')
  const body = Object.hasOwn(table, script) ? table[script] : undefined
  if (body === undefined) return refuse('names a script `composer.json` does not declare')
  if (body === null) return refuse("has a body that is not the git-tracked one (changed, untracked, or not a list of command lines)")
  const next = new Set([...seen, script])
  const tail = extra.length === 0 ? '' : ` ${extra.map(quoted).join(' ')}`
  for (const entry of body) {
    const line = entry.trim()
    let verdict: string | undefined
    if (/^@php(\s|$)/.test(line)) verdict = verdictOfLine(`php${line.slice(4)}${tail}`, { ...ctx, depth: ctx.depth + 1, isInContainer: true })
    else if (/^@composer(\s|$)/.test(line)) verdict = verdictOfLine(`composer${line.slice(9)}${tail}`, { ...ctx, depth: ctx.depth + 1, isInContainer: true })
    else if (/^@putenv(\s|$)/.test(line)) verdict = refuse(`sets a variable (\`${shown(line)}\`) for the commands after it`)
    else if (line.startsWith('@')) verdict = composerScriptVerdictOf(line.slice(1).split(/\s/)[0] ?? '', table, ctx, next, extra)
    else if (/^\\?[A-Za-z_][\w\\]*::\w+$/.test(line)) verdict = COMPOSER_CALLABLES.has(line.replace(/^\\/, '')) ? undefined : refuse(`calls PHP code (\`${shown(line)}\`)`)
    else verdict = ctx.depth > 3 ? TOO_DEEP : verdictOfLine(`${line}${tail}`, { ...ctx, depth: ctx.depth + 1, isInContainer: true })
    if (verdict !== undefined) return verdict
  }
  return undefined
}

/**
 * The scripts a working `composer.json` declares, each with its body entries when it is the one the
 * `tracked` text (the file at `HEAD`) declares, else null; undefined when the working text is no JSON
 * object. A body that is neither a string nor a list of strings is null (fail closed). Without a
 * tracked text the documented scripts are left out (they run as the docs say).
 */
export function composerScriptTableOf(working: string, tracked: string | undefined): Record<string, readonly string[] | null> | undefined {
  const scriptsOf = (text: string): Record<string, unknown> | undefined => {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return undefined
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const scripts = 'scripts' in parsed ? parsed.scripts : {}
    return typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts) ? (scripts as Record<string, unknown>) : {}
  }
  const entriesOf = (body: unknown): string[] | undefined =>
    typeof body === 'string' ? [body] : Array.isArray(body) && body.every(e => typeof e === 'string') ? (body as string[]) : undefined
  const mine = scriptsOf(working)
  if (mine === undefined) return undefined
  const theirs = tracked === undefined ? undefined : scriptsOf(tracked)
  const table: Record<string, readonly string[] | null> = {}
  for (const [name, body] of Object.entries(mine)) {
    // Without the tracked file, the documented scripts run as the docs say; every other one fails closed.
    if (theirs === undefined && DOCUMENTED_SCRIPTS.has(name)) continue
    const entries = entriesOf(body)
    const committed = theirs === undefined || !Object.hasOwn(theirs, name) ? undefined : entriesOf(theirs[name])
    table[name] = entries !== undefined && committed !== undefined && JSON.stringify(entries) === JSON.stringify(committed) ? entries : null
  }
  return table
}

/** The `php` options that take a separate value. */
const PHP_VALUED = new Set(['-d', '-c', '-z'])

/** The words a `php [options] <…/composer|composer.phar> <words…>` hands composer, or undefined when php runs something else. */
function phpComposerArgsOf(args: string[]): string[] | undefined {
  let k = 0
  while (k < args.length && (args[k] ?? '').startsWith('-') && args[k] !== '--') k += PHP_VALUED.has(args[k] ?? '') ? 2 : 1
  if (args[k] === '--') k++
  const target = args[k]
  return target !== undefined && /^composer(\.phar)?$/.test(basenameOf(target)) ? args.slice(k + 1) : undefined
}

/** The script names a `composer.json` text declares, or undefined when it is no JSON object. */
export function composerScriptsOf(text: string): string[] | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || !('scripts' in parsed)) return typeof parsed === 'object' && parsed !== null ? [] : undefined
  const scripts = parsed.scripts
  return typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts) ? Object.keys(scripts) : []
}

/** The folders on the host whose `composer.json` a command may reach: the umbrella, and each `/waffle-commons/…` path it names. */
export function composerFoldersOf(command: string, root: string): string[] {
  if (!/\bcomposer\b/.test(command)) return []
  const folders = new Set([root])
  for (const m of command.matchAll(/\/waffle-commons((?:\/[A-Za-z0-9._-]+)*)/g)) folders.add(`${root}${m[1] ?? ''}`.replace(/\/+$/, ''))
  return [...folders].filter(f => !f.split('/').includes('..'))
}

/** The folders a command's `git -C <path>` words name, absolute (against the umbrella) but not normalized: the hook resolves each through symlinks. */
export function gitFoldersOf(command: string, root: string): string[] {
  if (!/\bgit\b/.test(command)) return []
  const folders = new Set<string>()
  for (const m of command.matchAll(/(?:^|\s)-C\s+(?:"([^"$`]*)"|'([^']*)'|([^\s;&|()<>"'$`]+))/g)) {
    const word = m[1] ?? m[2] ?? m[3] ?? ''
    if (word !== '' && !word.startsWith('~')) folders.add(word.startsWith('/') ? word : `${root}/${word}`)
  }
  return [...folders]
}

/**
 * The folders and files the file-walking searches of a command line start from (`rg x a b`, `grep -r x`,
 * `git grep --no-index x`), absolute and normalized: the hook looks each up on the host (`pathKindOf`, and
 * where it really is, `realPathOf`) before the verdict. At most 32.
 */
export function searchRootsOf(command: string, root: string, home: string | undefined): string[] {
  if (!/\b(rg|grep|egrep|fgrep|ggrep|zgrep|ag|ack|ugrep)\b/.test(command)) return []
  const ctx: Ctx = { depth: 0, isInContainer: false, isStrict: true, releaseTag: '', guard: { root, home }, cwd: root, via: undefined }
  const out = new Set<string>()
  // Read as the verdict reads it: a variable set earlier on the line (`G=/abs; rg x $G/a.md`) resolved.
  for (const words of simpleCommandsOf(resolvedAssignments(withoutHeredocBodies(command)))) {
    const cmd = commandWordsOf(words)
    const name = basenameOf(cmd[0] ?? '')
    const args = cmd.slice(1)
    const sub = name === 'git' ? gitSubOf(args) : undefined
    const shape = GREPS.has(name) ? grepShapeOf(grepFamilyOf(name), args) : sub === 'grep' ? grepShapeOf('git', args.slice(args.indexOf('grep') + 1)) : undefined
    if (shape === undefined || !shape.walksFiles) continue
    for (const word of shape.operands) {
      const path = isDynamic(word) || isGlob(word) ? undefined : absoluteOf(word, ctx)
      if (path !== undefined) out.add(path)
    }
  }
  return [...out].slice(0, 32)
}

/** Why a confined agent's formatter is refused. */
const CONFINED_FORMAT =
  "this agent writes only where its Write may, and a formatter (`mago fmt`, `composer formatter`, `composer mago`) rewrites the component's source files: run the checks that only read (`composer linter`, `composer analyzer`, `mago fmt --check`)."

/** The credential a `composer config` reads or writes (`github-oauth.…`, `--auth`, the global list), or undefined. */
function composerAuthOf(args: string[]): string | undefined {
  if (!args.includes('config')) return undefined
  const key = args.find(a => COMPOSER_AUTH.test(a))
  if (key !== undefined) return key
  if (args.includes('--auth')) return '--auth'
  const lists = args.some(a => a === '-l' || a === '--list')
  return lists && args.some(a => a === '-g' || a === '--global') ? '--list --global' : undefined
}

/** The files a `tar` command archives, each with the folder `-C` set before it, and whether it creates an archive. */
function tarSourcesOf(args: string[]): { creates: boolean; sources: { word: string; base: string | undefined }[] } {
  let creates = false
  let base: string | undefined
  const sources: { word: string; base: string | undefined }[] = []
  const cluster = (letters: string, i: number): number => {
    let at = i
    if (/[cru]/.test(letters)) creates = true
    for (const letter of letters) {
      if (letter === 'C') base = args[++at] ?? ''
      else if ('fbTX'.includes(letter)) at++
    }
    return at
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (i === 0 && /^[A-Za-z]+$/.test(a)) i = cluster(a, i)
    else if (a === '--create' || a === '--append' || a === '--update') creates = true
    else if (a === '--directory') base = args[++i] ?? ''
    else if (a.startsWith('--directory=')) base = a.slice('--directory='.length)
    else if (a === '--file' || a === '--exclude' || a === '--files-from') i++
    else if (/^-[A-Za-z]+$/.test(a)) i = cluster(a.slice(1), i)
    else if (!a.startsWith('-')) sources.push({ word: a, base })
  }
  return { creates, sources }
}

/**
 * Why a copy, a move or an archive takes a folder that holds a secret or a credential area
 * (`credentialAreaHeldBy`: `~/Library`, the home folder, another spelling), or undefined: `cp -r`, `mv`,
 * `rsync`, `ditto`, `scp -r`, `tar c`, `zip -r` and `docker cp`. Before the first scan, a recursive
 * copy in or around the umbrella is refused (fail closed).
 */
function copiedTreeOf(name: string, args: string[], ctx: Ctx): string | undefined {
  let sources: { word: string; base: string | undefined }[] = []
  let isRecursive = true
  if (COPY_INTO.has(name)) {
    if (name === 'ln' || name === 'gln' || name === 'install' || name === 'ginstall') return undefined
    sources = copyOperandsOf(args).sources.map(word => ({ word, base: undefined }))
    if (/^g?cp$|^scp$/.test(name)) isRecursive = args.some(a => /^-[A-Za-z]*[rRa]/.test(a) || a === '--recursive' || a === '--archive')
  } else if (name === 'tar' || name === 'gtar' || name === 'bsdtar') {
    const tar = tarSourcesOf(args)
    if (!tar.creates) return undefined
    sources = tar.sources
  } else if (name === 'zip') {
    sources = args.filter(a => !a.startsWith('-')).slice(1).map(word => ({ word, base: undefined }))
  } else if (name === 'docker') {
    const docker = dockerSubOf(args)
    if (docker?.sub !== 'cp') return undefined
    sources = docker.rest.filter(a => !a.startsWith('-')).slice(0, -1).filter(a => !/^[^/:]+:/.test(a)).map(word => ({ word, base: undefined }))
  } else return undefined
  for (const { word, base } of sources) {
    if (isDynamic(word)) continue
    const at = base === undefined ? ctx : { ...ctx, cwd: absoluteOf(base, ctx) }
    const path = absoluteOf(word, at)
    if (path === undefined) continue
    const held = exposedUnder(path, ctx, () => true)
    if (held !== undefined && !(held === path && (!isRecursive || ctx.guard.secretFiles !== undefined))) {
      return `\`${name} … ${shown(word)}\` takes a folder that holds \`${held}\`, which holds secrets, where any reader reaches it. Copy the files you need by name, or exclude the secrets.`
    }
    const area = isRecursive ? credentialAreaHeldBy(path, ctx) : undefined
    if (area !== undefined) {
      return `\`${name} … ${shown(word)}\` takes a folder that holds \`${area}\`, where tools keep credentials, and puts it where any reader reaches it. Copy the files you need by name.`
    }
  }
  return undefined
}

/** Why `make` is refused for a makefile it reads from standard input (`-f -`), whose recipes the guard cannot read; or undefined. */
function stdinMakeOf(name: string, args: string[]): string | undefined {
  if (!/^[gb]?make$/.test(name)) return undefined
  const fromStdin = args.some((a, i) => a === '-f-' || a === '--file=-' || a === '--makefile=-' || ((a === '-f' || a === '--file' || a === '--makefile') && args[i + 1] === '-'))
  return fromStdin ? '`make -f -` runs the recipes of a makefile it reads from standard input, which the guard cannot read: write the makefile and run it by name, or run the commands directly.' : undefined
}

/** The `git push` options that change neither what a push sends nor where it goes. */
const PLAIN_PUSH_OPTIONS = new Set(['-q', '--quiet', '-v', '--verbose', '-n', '--dry-run', '--porcelain', '--progress', '--no-progress'])

/** The git settings that say where a push goes: a remote's URLs, the remote a branch pushes to, a rewritten URL. */
const PUSH_DESTINATION_KEY = /^(remote\.(.+\.(url|pushurl)|pushdefault)|branch\..+\.(remote|pushremote)|url\..+\.(insteadof|pushinsteadof))$/i

/**
 * The first setting that makes a plain push send more than the current branch (a push refspec, a
 * mirror, tags, every matching branch, the submodules), or send it to a waffle-commons repository or
 * through a program (`ext::`), or undefined. `config` is what `git config --list -z` prints.
 */
function pushSettingOf(config: string): string | undefined {
  for (const entry of config.split('\0')) {
    const at = entry.indexOf('\n')
    const key = at === -1 ? entry : entry.slice(0, at)
    const value = at === -1 ? 'true' : entry.slice(at + 1)
    const isOn = !/^(false|no|off|0|)$/i.test(value)
    if (TAG_PUSH_KEY.test(key) && isOn) return key
    if (/^push\.default$/i.test(key) && !/^(simple|current|upstream|tracking|nothing)$/.test(value)) return key
    if (/^push\.recursesubmodules$/i.test(key) && isOn && value !== 'check') return key
    if (PUSH_DESTINATION_KEY.test(key) && /waffle-commons|(^|\n|\.)ext::/i.test(`${key}\n${value}`)) return key
  }
  return undefined
}

/**
 * Why a push of the notes repository (the `notesRepo` option) is refused, or undefined: only a plain
 * push goes (`git -C <path> push`: no remote, no ref, no option that changes what is sent or where),
 * and only when the repository's own configuration adds nothing to it.
 */
function notesPushVerdictOf(sub: string, globals: string[], rest: string[], notes: NotesRepo): string | undefined {
  const isPlain = sub === 'push' && globals.every((a, k) => a === '-C' || globals[k - 1] === '-C') && rest.every(a => PLAIN_PUSH_OPTIONS.has(a))
  if (!isPlain) {
    return `the notes repository (the cockpit's \`notesRepo\`) takes a plain push only, \`git -C ${shown(notes.path)} push\`: no remote, no ref, no tag, nothing forced or deleted (AGENTS.md §6). Ask the person for anything else.`
  }
  if (notes.config === undefined) return `the guard could not read the git configuration of \`${shown(notes.path)}\`, so it cannot tell what a plain push sends. Ask the person.`
  const setting = pushSettingOf(notes.config)
  if (setting === undefined) return undefined
  return `\`${shown(setting)}\` in the git configuration of \`${shown(notes.path)}\` makes a plain push send more than the current branch, or send it to a waffle-commons repository (AGENTS.md §6). Ask the person.`
}

/**
 * Why a push is refused for the repository it runs in, or undefined: another git folder (`--git-dir`),
 * or a repository outside the umbrella, whose configuration (a push refspec, a mirror) the guard has
 * not read. The person may name one, the `notesRepo` option: the guard reads its configuration, and
 * lets a plain push through (`notesPushVerdictOf`).
 */
function gitRepoVerdictOf(args: string[], ctx: Ctx): string | undefined {
  const sub = gitSubOf(args)
  if (sub !== 'push' && sub !== 'send-pack') return undefined
  const globals = args.slice(0, args.indexOf(sub))
  const gitDir = globals.find(a => a === '--git-dir' || a.startsWith('--git-dir='))
  const refuse = (what: string) =>
    `\`${what}\` pushes from a repository outside the umbrella, whose configuration (a push refspec, a mirror, an alias) the guard has not read: a tag it sends fires the LIVE release wave (AGENTS.md §6). Push from the umbrella or one of its submodules; the person may name one notes repository in the cockpit's \`notesRepo\` option. ${tagHintOf(ctx.releaseTag)}`
  if (gitDir !== undefined) return refuse(`git ${gitDir} ${sub}`)
  const root = ctx.guard.root
  if (root === undefined) return undefined
  const dir = gitFolderOf(globals, ctx)
  if (dir === undefined || holds(root, dir)) return undefined
  const notes = ctx.guard.notesRepo
  if (notes !== undefined && !ctx.isInContainer && dir === notes.path) return notesPushVerdictOf(sub, globals, args.slice(args.indexOf(sub) + 1), notes)
  return refuse(`git -C ${shown(dir)} ${sub}`)
}

/** The folder a git command runs in, past its `-C` options; undefined when it cannot be resolved. */
function gitFolderOf(globals: string[], ctx: Ctx): string | undefined {
  let dir = ctx.cwd
  for (let k = 0; k < globals.length; k++) {
    if (globals[k] !== '-C') continue
    const value = globals[k + 1] ?? ''
    const raw = value.startsWith('/') ? value : dir === undefined ? undefined : `${dir}/${value}`
    const real = raw === undefined || ctx.isInContainer || isDynamic(raw) ? undefined : ctx.guard.realPathOf?.(raw)
    dir = real !== undefined ? normalized(real) : dir === undefined && !value.startsWith('/') ? undefined : absoluteOf(value, { ...ctx, cwd: dir })
    k++
  }
  return dir
}

/** The umbrella's own folders: a git command run in one works on the umbrella's tree, never a component's. */
const UMBRELLA_FOLDERS = ['.claude', '.git', '.github', '.scratch', 'bin', 'docs', 'project_system', 'scripts']

/** The files a git command never writes from another revision: the permission settings, the cockpit, the hooks (relative to the umbrella). */
const ROLLBACK_PROTECTED = ['.claude/settings.json', '.claude/settings.local.json', '.claude/plugins/waffle-cockpit', '.git/hooks', 'scripts/hooks']

/** The git commands that write the working tree from a revision, the index, a stash or a patch. */
const TREE_WRITERS = new Set(['checkout', 'switch', 'restore', 'reset', 'stash', 'apply', 'am', 'checkout-index', 'read-tree'])

/** The git commands a confined agent never runs: each writes the working tree, the index or the history. */
const CONFINED_GIT = new Set([
  ...TREE_WRITERS, 'add', 'stage', 'commit', 'rm', 'mv', 'clean', 'merge', 'rebase', 'cherry-pick', 'revert', 'pull', 'worktree', 'update-index', 'notes',
])

/** Why a confined agent's `gh pr merge` is refused. */
const CONFINED_MERGE = 'this agent writes only where its Write may, and `gh pr merge` writes a repository: it reads (`gh pr view`, `gh pr diff`), never merges.'

/** The `git branch` and `git tag` options that make, move or delete a ref. */
const BRANCH_WRITES = /^(-[dDmMcCfu]|--(delete|move|copy|force|set-upstream-to|unset-upstream|edit-description|track|no-track|create-reflog))(=|$)/
const TAG_WRITES = /^(-[dfasmFu]|--(delete|force|annotate|sign|local-user|message|file|edit|trailer))(=|$)/

/** The `git branch` options that list, with the ones that take a pattern or a commit. */
const BRANCH_LISTS = /^(-l|--list|-a|--all|-r|--remotes|-v+|--verbose|--show-current|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format|--color|--no-color|--column|--no-column|-q|--quiet|-i|--ignore-case)(=|$)/

/** Whether a git command writes a ref or a remote, for a confined agent: a push, a tag made or moved, a branch made, moved or deleted. */
function confinedRefWriteOf(sub: string, rest: string[]): boolean {
  if (sub === 'push' || sub === 'send-pack' || sub === 'update-ref' || sub === 'symbolic-ref') return true
  const options = rest.filter(a => a.startsWith('-'))
  const operands = rest.filter(a => !a.startsWith('-'))
  if (sub === 'tag') {
    const lists = options.some(o => GIT_TAG_LISTS.test(o) && !/^(-d|--delete)$/.test(o))
    return options.some(o => TAG_WRITES.test(o)) || (operands.length > 0 && !lists)
  }
  if (sub === 'branch') {
    const lists = options.some(o => /^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)(=|$)/.test(o))
    return options.some(o => BRANCH_WRITES.test(o) || !BRANCH_LISTS.test(o)) || (operands.length > 0 && !lists)
  }
  return false
}

/** The `git checkout|switch|restore|reset` options that take a separate value. */
const TREE_VALUED = new Set(['-b', '-B', '-c', '-C', '--orphan', '--create', '--force-create', '-s', '--source', '--conflict', '--pathspec-from-file'])

/** Whether a git command run in `dir` works on the umbrella's own tree: the root, one of its own folders, or a folder the guard cannot resolve (fail closed). */
function isUmbrellaFolder(dir: string | undefined, root: string | undefined): boolean {
  return root !== undefined && (dir === undefined || /[\u{E000}\u{E002}\u{E006}\u{E007}]/u.test(dir) || dir === root || UMBRELLA_FOLDERS.some(f => holds(`${root}/${f}`, dir)))
}

/** The `git merge|pull` options that take a separate value. */
const HISTORY_VALUED = new Set(['-m', '--message', '-F', '--file', '--into-name', '--cleanup', '-s', '--strategy', '-X', '--strategy-option', '--depth', '--upload-pack', '-j', '--jobs'])

/** The words that steer an operation already under way, and name no revision. */
const HISTORY_STEERS = new Set(['--abort', '--continue', '--quit', '--skip'])

/**
 * Why a merge, a pull, a cherry-pick, a revert or a rebase is refused in the umbrella, or undefined:
 * each may bring back an older guard or older settings. A pull runs with no ref (`git pull`,
 * `git pull --rebase`, `git pull origin`), a merge names `main`, a `pre-release/*` branch, the current
 * branch, or their `origin/` copies, with no strategy; a cherry-pick, a revert and a rebase only steer
 * one under way (`--continue`, `--abort`). A component's history work is unchanged.
 */
function gitHistoryVerdictOf(args: string[], ctx: Ctx): string | undefined {
  const sub = gitSubOf(args)
  if (sub !== 'merge' && sub !== 'pull' && sub !== 'cherry-pick' && sub !== 'revert' && sub !== 'rebase') return undefined
  const at = args.indexOf(sub)
  if (!isUmbrellaFolder(gitFolderOf(args.slice(0, at), ctx), ctx.guard.root)) return undefined
  const rest = args.slice(at + 1)
  const refuse = (what: string) =>
    `\`git ${shown(what)}\` in the umbrella may bring back an older guard, older settings or older hooks: an older guard would let through what this one refuses. The umbrella pulls with no ref (\`git pull --rebase\`) and merges only \`main\`, a \`pre-release/*\` branch or the current branch (\`git merge --no-ff <branch>\`); ask the person for anything else.`
  if (rest.length > 0 && rest.every(a => HISTORY_STEERS.has(a))) return undefined
  if (sub !== 'merge' && sub !== 'pull') return refuse(`${sub} ${rest.join(' ')}`.trim())
  const options: string[] = []
  const operands: string[] = []
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k] ?? ''
    if (a.startsWith('-') && a !== '-') {
      options.push(a)
      if (HISTORY_VALUED.has(a)) k++
    } else operands.push(a)
  }
  const strategy = options.find(o => /^(-[sX]|--strategy(-option)?)(=|$)/.test(o) || /^-[sX]./.test(o))
  if (strategy !== undefined) return refuse(`${sub} ${strategy}`)
  const branch = ctx.guard.umbrellaBranch
  const isNamed = (ref: string) =>
    !isDynamic(ref) &&
    /^(origin\/)?(main|pre-release\/[A-Za-z0-9._-]+)$/.test(ref) ||
    (branch !== undefined && !isDynamic(ref) && (ref === branch || ref === `origin/${branch}`))
  if (sub === 'pull') {
    const [remote, ...refs] = operands
    if (refs.length > 0 || (remote !== undefined && remote !== 'origin')) return refuse(`pull ${operands.join(' ')}`)
    return undefined
  }
  const unnamed = operands.find(ref => !isNamed(ref))
  if (unnamed !== undefined || operands.length === 0) return refuse(`merge ${unnamed ?? ''}`.trim())
  return undefined
}

/**
 * Why a `git submodule foreach <command>` is refused, or undefined: the command is read as a command
 * line run in each submodule (a component, never the umbrella; `$toplevel` and the other variables git
 * sets are words the shell expands, so they fail closed where it matters).
 */
function gitSubmoduleVerdictOf(args: string[], ctx: Ctx): string | undefined {
  if (gitSubOf(args) !== 'submodule') return undefined
  const at = args.indexOf('submodule')
  const rest = args.slice(at + 1)
  let k = 0
  while (k < rest.length && (rest[k] ?? '').startsWith('-')) k++
  if (rest[k] !== 'foreach') return undefined
  let i = k + 1
  while (i < rest.length && (rest[i] ?? '').startsWith('-')) i++
  const command = rest.slice(i)
  if (command.length === 0) return undefined
  if (ctx.depth >= 3) return TOO_DEEP
  const root = ctx.guard.root
  const cwd = root === undefined ? undefined : `${root}/${COMPONENT_VALUE}`
  return verdictOfLine(command.join(' '), { ...ctx, depth: ctx.depth + 1, cwd, via: 'git submodule foreach' })
}

/**
 * Why a git command that writes the working tree is refused, or undefined: a confined agent runs
 * none; elsewhere none writes the permission settings, the cockpit or the hooks from another
 * revision (a path that is, holds or may name one), and in the umbrella none switches the tree to
 * another revision or applies a stash or a patch, which may hold an older cockpit. A component's
 * branch work (`git -C <component> checkout pre-release/…`) stays allowed, as do new branches.
 */
function gitTreeVerdictOf(args: string[], ctx: Ctx): string | undefined {
  const sub = gitSubOf(args)
  if (sub === undefined) return undefined
  if (ctx.guard.writeScope !== undefined && (CONFINED_GIT.has(sub) || confinedRefWriteOf(sub, args.slice(args.indexOf(sub) + 1)))) {
    return `this agent writes only where its Write may, and \`git ${sub}\` writes the working tree, the index or the history: it reads the repository (\`git log\`, \`git diff\`, \`git show\`, \`git status\`), never changes it.`
  }
  if (!TREE_WRITERS.has(sub)) return undefined
  const at = args.indexOf(sub)
  const globals = args.slice(0, at)
  const rest = args.slice(at + 1)
  const refuse = (what: string) =>
    `\`git ${what}\` writes the permission settings, the cockpit or the git hooks from another revision (or may): an older guard would let through what this one refuses. Change those files with the Edit tool, or ask the person.`
  if (globals.some(a => /^--(work-tree|git-dir)(=|$)/.test(a))) return refuse(`${globals.join(' ')} ${sub}`)
  const root = ctx.guard.root
  const dir = gitFolderOf(globals, ctx)
  const isUmbrella = isUmbrellaFolder(dir, root)
  const protectedPaths = root === undefined ? [] : ROLLBACK_PROTECTED.map(p => `${root}/${p}`)
  const reaches = (word: string): boolean => {
    if (word.startsWith(':')) return isUmbrella // pathspec magic (`:/`, `:(top)`) names paths from the repository's top
    if (isUnknown(word)) return isUmbrella
    const literal = isGlob(word) ? word.slice(0, Math.max(word.search(/[*?[{]/), 0)).replace(/[^/]*$/, '') : word
    if (isAiLayerPath(literal) || isGitHookPath(literal)) return true
    const path = dir === undefined || /[\u{E000}\u{E002}\u{E006}\u{E007}\u{E009}]/u.test(dir) ? undefined : absoluteOf(literal === '' ? '.' : literal, { ...ctx, cwd: dir })
    if (path === undefined) return isUmbrella
    return protectedPaths.some(p => holds(path, p) || holds(p, path))
  }
  const dash = rest.indexOf('--')
  const operands: string[] = []
  const options: string[] = []
  for (let k = 0; k < (dash === -1 ? rest.length : dash); k++) {
    const a = rest[k] ?? ''
    if (a.startsWith('-') && a !== '-') {
      options.push(a)
      if (TREE_VALUED.has(a)) options.push(rest[++k] ?? '')
    } else operands.push(a)
  }
  const paths = dash === -1 ? [] : rest.slice(dash + 1)
  const has = (...names: string[]) => options.some(o => names.includes(o) || names.some(n => n.startsWith('--') && o.startsWith(`${n}=`)))
  const creates = has('-b', '-B', '--orphan', '-c', '-C', '--create', '--force-create')

  if (sub === 'checkout' || sub === 'switch') {
    // Without `--` every operand may be a path; a new branch's name is an option value, never one.
    const touched = [...paths, ...(sub === 'checkout' ? operands : [])].find(reaches)
    if (touched !== undefined) return refuse(`${sub} … ${shown(touched)}`)
    if (isUmbrella && dash === -1 && (operands.length > 0 || has('--detach', '-d')) && !(creates && operands.length === 0)) return refuse(`${sub} ${shown(operands[0] ?? '--detach')}`)
    if (isUmbrella && creates && operands.length > 0) return refuse(`${sub} … ${shown(operands[0] ?? '')}`)
    if (isUmbrella && dash !== -1 && operands.length > 0 && paths.length === 0) return refuse(`${sub} ${shown(operands[0] ?? '')}`)
    return undefined
  }
  if (sub === 'restore') {
    if (has('--staged', '-S') && !has('--worktree', '-W')) return undefined
    const touched = [...operands, ...paths].find(reaches)
    return touched === undefined && !has('--pathspec-from-file') ? undefined : refuse(`restore … ${shown(touched ?? '--pathspec-from-file')}`)
  }
  if (sub === 'reset') {
    if (isUmbrella && has('--hard', '--merge', '--keep')) return refuse(`reset ${options.join(' ')}`)
    const touched = [...operands, ...paths].find(reaches)
    return touched === undefined ? undefined : refuse(`reset … ${shown(touched)}`)
  }
  if (!isUmbrella) return undefined
  if (sub === 'stash') {
    const action = rest.find(a => !a.startsWith('-')) ?? 'push'
    if (['list', 'show', 'drop', 'clear', 'create'].includes(action)) return undefined
    if ((action === 'push' || action === 'save') && paths.length > 0 && !paths.some(reaches)) return undefined
    return refuse(`stash ${action}`)
  }
  if (sub === 'apply') return has('--check', '--stat', '--numstat', '--summary') && !has('--apply') ? undefined : refuse('apply')
  return refuse(sub)
}

/** The `docker` words that point it at another daemon (`--context`, `-c`, `-H`, `--host`), or a context it switches to; undefined for the local one. */
function dockerDaemonOf(args: string[]): string | undefined {
  for (let i = 0; i < args.length && (args[i] ?? '').startsWith('-'); i += DOCKER_OPTION_WITH_VALUE.has(args[i] ?? '') ? 2 : 1) {
    const a = args[i] ?? ''
    if (['-c', '--context', '-H', '--host'].includes(a) || /^(--context|--host)=/.test(a) || /^-[cH]./.test(a)) return a
  }
  const docker = dockerSubOf(args)
  if (docker?.sub === 'context' && ['use', 'create', 'update', 'import'].includes(docker.rest[0] ?? '')) return `context ${docker.rest[0] ?? ''}`
  return undefined
}

/** The `docker run|create` mount sources (`-v src:dst`, `--volume`, `--mount source=…`) and env files, as given. */
function dockerMountsOf(rest: string[]): { mounts: string[]; envFiles: string[] } {
  const mounts: string[] = []
  const envFiles: string[] = []
  const volume = (value: string) => {
    const source = value.split(':')[0] ?? ''
    if (/^[/.~$]/.test(source)) mounts.push(source)
  }
  const mount = (value: string) => {
    const source = /(?:^|,)(?:source|src)=([^,]*)/.exec(value)?.[1]
    if (source !== undefined) mounts.push(source)
  }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? ''
    if (a === '-v' || a === '--volume') volume(rest[++i] ?? '')
    else if (a.startsWith('--volume=')) volume(a.slice('--volume='.length))
    else if (/^-v./.test(a)) volume(a.slice(2))
    else if (a === '--mount') mount(rest[++i] ?? '')
    else if (a.startsWith('--mount=')) mount(a.slice('--mount='.length))
    else if (a === '--env-file') envFiles.push(rest[++i] ?? '')
    else if (a.startsWith('--env-file=')) envFiles.push(a.slice('--env-file='.length))
  }
  return { mounts, envFiles }
}

/** Why a `docker run|create` mounts a secret, or a folder that holds one, or loads one as its environment; or undefined. */
function mountedSecretOf(rest: string[], ctx: Ctx): string | undefined {
  const { mounts, envFiles } = dockerMountsOf(rest)
  const envFile = envFiles.find(f => isSecretFor(f, ctx) || globSecretOf(f, ctx) !== undefined)
  if (envFile !== undefined) return secretRefusal(envFile)
  for (const source of mounts) {
    if (isSecretFor(source, ctx)) return secretRefusal(source)
    const path = isDynamic(source) ? undefined : absoluteOf(source, ctx)
    const held = path === undefined ? source : exposedUnder(path, ctx, () => true)
    if (held !== undefined) {
      return `\`docker … -v ${shown(source)}\` mounts \`${shown(held)}\`, which holds secrets (or a folder the guard cannot read), into a container any command there reads. Mount the folder you need, without its secrets.`
    }
  }
  return undefined
}

/** The secret files inline code names in its string literals or its paths (`open('.env')`, `~/.aws/credentials`), or undefined. */
function codeSecretOf(code: string): string | undefined {
  const matches = [...code.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
  const literals = matches.map(m => m[2] ?? '')
  // Literals the code joins (`'.e' + 'nv'`, `'.e' . 'nv'`, `'.e' 'nv'`, `'.e' .. 'nv'`) are read as the one string they make.
  const joined: string[] = []
  let run = ''
  matches.forEach((m, k) => {
    const previous = matches[k - 1]
    const gap = previous === undefined ? undefined : code.slice((previous.index ?? 0) + previous[0].length, m.index ?? 0)
    run = gap !== undefined && /^\s*(\+|\.\.?)?\s*$/.test(gap) ? `${run}${m[2] ?? ''}` : (m[2] ?? '')
    joined.push(run)
  })
  const paths = code.split(/[\s'"`(),;+[\]{}<>|&!*=]+/).filter(t => t.includes('/'))
  return [...literals, ...joined, ...paths].find(t => isSecretPath(t))
}

/** Why `git config` (or `git -c`) sets a key that makes a push send tags: `push.followTags`, `remote.<name>.push|mirror`. */
const TAG_PUSH_KEY = /^(push\.followtags|remote\..+\.(push|mirror))$/i

/** The `git config` words that only read: such a command sets nothing. */
const GIT_CONFIG_READS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '-l', '--list', 'get', 'list', '--unset', '--unset-all', 'unset', '--show-origin', '--show-scope'])

/** The variables that hand git its configuration from the environment: `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_GLOBAL`, … */
const GIT_CONFIG_VARIABLE = /^GIT_CONFIG(_\w*)?$/

/** An assignment of a variable that moves where git and gh read their global configuration from. */
const HOME_VARIABLE = /^(HOME|XDG_CONFIG_HOME)=/

/** The word that sets or exports a `GIT_CONFIG*` variable, in any form (`X=…`, `export X=…`, `env X=…`, `export X`), or undefined; a searched pattern is no setting. */
function gitConfigVariableOf(words: string[]): string | undefined {
  const patterns = new Set(searchPatternsOf(words))
  const assigned = words.find(w => w.includes('=') && !patterns.has(w) && GIT_CONFIG_VARIABLE.test(w.slice(0, w.indexOf('='))))
  if (assigned !== undefined) return assigned
  const cmd = commandWordsOf(words)
  const head = basenameOf(cmd[0] ?? '')
  // `HOME` and `XDG_CONFIG_HOME` move git's (and gh's) global configuration: set for git or gh, or exported for every later command.
  const home = head === 'git' || head === 'gh' || SETTERS.has(head) ? words.find(w => HOME_VARIABLE.test(w) && !patterns.has(w)) : undefined
  if (home !== undefined) return home
  return SETTERS.has(head) ? cmd.slice(1).find(a => GIT_CONFIG_VARIABLE.test(a)) : undefined
}

/** The `watch` options that take a separate value. */
const WATCH_VALUED = new Set(['-n', '--interval', '-q', '--equexit'])

/** The `script` options that take a separate value (`-t` takes one on macOS); `-c` / `--command` carries a command line. */
const SCRIPT_VALUED = new Set(['-t', '-T', '--log-timing', '-E', '--echo', '-I', '--log-in', '-O', '--log-out', '-B', '--log-io', '-m', '--logging-format'])
const SCRIPT_FLAGS = new Set(['-a', '--append', '-d', '-e', '--return', '-f', '--flush', '-F', '-k', '-p', '-q', '--quiet', '-r'])

/** The `flock` options that take a separate value; `-c` / `--command` carries a command line. */
const FLOCK_VALUED = new Set(['-w', '--wait', '--timeout', '-E', '--conflict-exit-code'])
const FLOCK_FLAGS = new Set(['-s', '--shared', '-x', '-e', '--exclusive', '-u', '--unlock', '-n', '--nb', '--nonblock', '-o', '--close', '-F', '--no-fork', '--verbose'])

/** The GNU `parallel` options that take a separate value; `-a` / `--arg-file` reads the inputs from a file. */
const PARALLEL_VALUED = new Set([
  '-j', '--jobs', '-P', '--max-procs', '-N', '--max-args', '-n', '-S', '--sshlogin', '-d', '--delimiter', '-I', '-E', '-C', '--colsep',
  '--timeout', '--joblog', '--results', '--tmpdir', '--wd', '--workdir', '--env', '--retries', '--delay', '--halt', '--load', '--memfree',
  '--nice', '--tagstring', '-a', '--arg-file', '--sshloginfile', '--slf', '--basefile', '--bf', '--return', '--termseq', '--shebang-wrap',
])

/** The value of a `-c` / `--command` option among a wrapper's words: a command line it hands a shell. */
function commandOptionOf(args: string[]): string | undefined {
  const at = args.findIndex(a => a === '-c' || a === '--command')
  if (at !== -1) return args[at + 1] ?? ''
  return args.find(a => a.startsWith('--command='))?.slice('--command='.length)
}

/**
 * Why a wrapper that hands its words to a shell or runs them itself is refused, or undefined: `watch`
 * (its words joined as a command line), `parallel` (its command once per `:::` input, or each input as
 * a command line), `script` (the command after its log file, or `-c`) and `flock` (the command after
 * its lock, or `-c`). The inner command is read with `ctx.via` set, so a release command behind one
 * fails closed; a wrapper whose command the guard cannot read (`script` with none, `parallel` reading
 * its inputs from standard input or a file) refuses the guarded commands it may run.
 */
function wrapperVerdictOf(name: string, args: string[], ctx: Ctx): string | undefined {
  if (!['watch', 'parallel', 'script', 'flock'].includes(name)) return undefined
  if (ctx.depth > 3) return TOO_DEEP
  const line = (text: string) => verdictOfLine(text, ctx)
  const words = (inner: string[]) => verdictOfWords(inner, ctx)
  if (name === 'watch') {
    for (const command of commandsPastOptionsOf(args, WATCH_VALUED, new Set(), 0)) {
      const verdict = line(command.join(' '))
      if (verdict !== undefined) return verdict
    }
    return undefined
  }
  if (name === 'script' || name === 'flock') {
    const option = commandOptionOf(args)
    if (option !== undefined) return line(option)
    const commands = name === 'script' ? commandsPastOptionsOf(args, SCRIPT_VALUED, SCRIPT_FLAGS, 1) : commandsPastOptionsOf(args, FLOCK_VALUED, FLOCK_FLAGS, 1)
    if (name === 'script' && commands.length === 0) {
      return '`script` with no command runs a shell that reads its commands from standard input, which the guard cannot read: run the command directly.'
    }
    for (const inner of commands) {
      const verdict = words(inner)
      if (verdict !== undefined) return verdict
    }
    return undefined
  }
  // parallel: the command template up to the first `:::`-family separator, then its inputs.
  const separator = args.findIndex(a => /^::::?\+?$/.test(a))
  const head = separator === -1 ? args : args.slice(0, separator)
  const inputs = separator === -1 ? [] : args.slice(separator + 1).filter(a => !/^::::?\+?$/.test(a))
  const fromFile = separator === -1 || (args[separator] ?? '').startsWith('::::') || head.some(a => a === '-a' || a === '--arg-file' || a.startsWith('--arg-file='))
  const templates = commandsPastOptionsOf(head, PARALLEL_VALUED, new Set(), 0)
  const values = fromFile ? [DYNAMIC] : inputs.length > MAX_ITERATIONS ? [DYNAMIC] : inputs
  for (const value of values) {
    const word = value === DYNAMIC ? '"$1"' : quoted(value)
    for (const template of templates.length === 0 ? [[]] : templates) {
      const text = template.length === 0 ? (value === DYNAMIC ? '"$1"' : value) : template.some(t => /\{[^}]*\}/.test(t)) ? template.join(' ').replace(/\{[^}]*\}/g, word) : `${template.join(' ')} ${word}`
      const verdict = line(text)
      if (verdict !== undefined) return verdict
    }
  }
  return undefined
}

/** Why one simple command is refused by the rules that read its words, or undefined. */
function wordVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const audit = auditVerdictOf(words, ctx)
  if (audit !== undefined) return audit

  const redirected = redirectedSecretOf(words, ctx)
  if (redirected !== undefined) return secretRefusal(redirected)

  const environment = environmentDumpOf(words, ctx)
  if (environment !== undefined) return environment

  if (words[0] === SECRET_EXPANSION) {
    return `\`$${words[1] ?? ''}\` expands a variable whose name says it holds a secret: Claude never reads one, whatever the command does with it. Ask the person for the one value needed.`
  }

  if (words[0] === UNREAD_GROUP) {
    return `\`${words[1] ?? '('}\`: zsh reads an unquoted \`(\` inside a word or opening an argument as a glob group or as glob qualifiers, which keep the word only when a file of that name exists (\`(.)\`, \`(N)\`), rewrite it (\`(:s/a/b/)\`) or run code (\`(e:…:)\`). The guard cannot read this one exactly, so it refuses the line (fail closed). Quote the parentheses, or spell the word plainly.`
  }

  const allowed = allowListVerdictOf(words, ctx) ?? readScopeVerdictOf(words, ctx)
  if (allowed !== undefined) return allowed

  const php = containerPhpVerdictOf(words, ctx)
  if (php !== undefined) return php

  const configVariable = gitConfigVariableOf(words)
  if (configVariable !== undefined) return gitConfigRefusal(shown(configVariable), ctx.releaseTag)

  const configWrite = gitConfigWriteOf(words)
  if (configWrite !== undefined) return gitConfigRefusal(shown(configWrite), ctx.releaseTag)

  const programVariable = programVariableOf(words)
  if (programVariable !== undefined) {
    return `\`${shown(programVariable)}\` makes a later command run a program, read another repository's or gh's configuration, or reach another Docker daemon, behind the guard's back: Claude never sets it. Ask the person.`
  }

  const protectedWrite = protectedFileWriteOf(words, ctx)
  if (protectedWrite !== undefined) return protectedWrite

  const scoped = scopeVerdictOf(words, ctx)
  if (scoped !== undefined) return scoped

  const rgConfig = words.find(w => /^RIPGREP_CONFIG_PATH=/.test(w))
  if (rgConfig !== undefined) {
    return `\`${shown(rgConfig)}\` makes every \`rg\` read options from a file, \`--pre\` (which runs a program) included, which the allow rules present as a read. Pass the options on the command line.`
  }

  const cmd = commandWordsOf(words)
  const head = cmd[0]
  if (head === undefined) return undefined

  const name = basenameOf(head)
  const args = cmd.slice(1)
  const deeper = { ...ctx, depth: ctx.depth + 1 }


  // `trap` runs its first word as a command line when the signal comes.
  if (name === 'trap') {
    const action = args.find(a => a !== '--' && !/^-[lp]$/.test(a))
    if (action !== undefined) return ctx.depth < 3 ? verdictOfLine(action, { ...deeper, via: 'trap' }) : TOO_DEEP
  }

  // `wfl run [component] <command…>` runs the command in the dev container: read it there, both ways.
  if (name === 'wfl' && args[0] === 'run') {
    if (ctx.depth >= 3) return TOO_DEEP
    for (const inner of [args.slice(1), args.slice(2)]) {
      const verdict = inner.length === 0 ? undefined : verdictOfWords(inner, { ...deeper, isInContainer: true, cwd: ctx.guard.root })
      if (verdict !== undefined) return verdict
    }
  }

  if (COPIERS.has(name)) {
    const copied = copiedSecretOf(args, ctx)
    if (copied !== undefined) return secretRefusal(copied)
    const link = linkVerdictOf(name, args, ctx)
    if (link !== undefined) return link
  }

  if (INLINE_CODE.test(name) && args.some(a => INLINE_FLAGS.has(a) || /^-[A-Za-z]*[ceEpr]$/.test(a))) {
    const named = args.map(codeSecretOf).find(w => w !== undefined)
    if (named !== undefined) return secretRefusal(named)
    const code = args.join('\n')
    const joined = literalsJoined(code)
    if ((GIT_CONFIG_TEXT.test(code) || GIT_CONFIG_TEXT.test(joined)) && codeWrites(code, name)) return gitConfigRefusal(`${name} …`, ctx.releaseTag)
    if ((PROTECTED_TEXT.test(code) || PROTECTED_TEXT.test(joined)) && codeWrites(code, name)) return protectedRefusal(`${name} …`)
    const runs = codeRunVerdictOf(code, name, deeper)
    if (runs !== undefined) return runs
  }

  if (/^[gmn]?awk$/.test(name)) {
    const awk = awkVerdictOf(args, deeper)
    if (awk !== undefined) return awk
  }

  if (name === 'launchctl' && (args[0] === 'getenv' || args[0] === 'export')) {
    return `\`launchctl ${args[0]}\` prints the login session's environment, which holds secrets: Claude never reads it. Ask the person for the one value needed.`
  }

  // `php /usr/bin/composer …`, `php composer.phar …`: composer all the same.
  const phpComposer = /^php[\d.]*$/.test(name) ? phpComposerArgsOf(args) : undefined
  if (name === 'composer' || phpComposer !== undefined) {
    const auth = composerAuthOf(phpComposer ?? args)
    if (auth !== undefined) return `\`composer config … ${auth}\` reads or writes a registry credential (a GitHub or GitLab token, a password): Claude never handles one. Ask the person.`
    const composer = ctx.isInContainer ? composerVerdictOf(words, phpComposer ?? args, ctx) : undefined
    if (composer !== undefined) return composer
  }

  // A confined agent runs no formatter: `mago fmt` rewrites source files (`--check` and `--dry-run` only read).
  if (ctx.guard.writeScope !== undefined) {
    if (name === 'wfl' && ['mago', 'dod', 'fmt', 'pre-release'].includes(args[0] ?? '')) return CONFINED_FORMAT
    if (name === 'mago' && args.some(a => a === '--fix' || a.startsWith('--fix=') || a === '--format-after-fix' || a === '--unsafe' || a === '--potentially-unsafe')) return CONFINED_FORMAT
    const ghWords = name === 'gh' ? ghArgsOf(args) : []
    if (ghWords[0] === 'pr' && ghWords[1] === 'merge') return CONFINED_MERGE
  }
  if (ctx.guard.writeScope !== undefined && name === 'mago' && (args[0] === 'fmt' || args[0] === 'format') && !args.some(a => a === '--check' || a === '--dry-run')) {
    return CONFINED_FORMAT
  }

  const tree = copiedTreeOf(name, args, ctx)
  if (tree !== undefined) return tree

  const stdinScript = stdinMakeOf(name, args)
  if (stdinScript !== undefined) return stdinScript

  const wrapped = wrapperVerdictOf(name, args, { ...deeper, via: name })
  if (wrapped !== undefined) return wrapped

  if (name === 'security') {
    const [sub, ...rest] = args
    const reveals = rest.some(a => /^-[A-Za-z]*[wg][A-Za-z]*$/.test(a))
    if ((sub === 'find-generic-password' || sub === 'find-internet-password') && reveals) {
      return `\`security ${sub} … -w|-g\` prints a password from the keychain: Claude never reads one. Ask the person.`
    }
    if (sub === 'dump-keychain' || sub === 'export') return `\`security ${sub}\` prints keychain secrets: Claude never reads them. Ask the person.`
  }

  if (name === 'docker' || name === 'docker-compose') {
    const daemon = name === 'docker' ? dockerDaemonOf(args) : undefined
    if (daemon !== undefined) {
      return `\`docker ${shown(daemon)}\` points docker at another daemon or context, where the container names the guard checks are not this repository's. Use the local daemon's default context.`
    }
    const docker = dockerSecretOf(name, args, ctx)
    if (docker !== undefined) return docker
    for (const inner of composeCommandsOf(name, args)) {
      const verdict = ctx.depth < 3 ? verdictOfWords(inner, { ...deeper, isInContainer: true, cwd: undefined }) : TOO_DEEP
      if (verdict !== undefined) return verdict
    }
  }

  // `eval` runs its words as a command line of their own.
  if (name === 'eval') return ctx.depth < 3 ? verdictOfLine(args.join(' '), { ...deeper, via: 'eval' }) : TOO_DEEP

  if (name === 'source' || name === '.') {
    return `\`${name}\` runs the commands of a file the guard cannot read: run the commands themselves, or the script as its own command.`
  }

  if (name === 'alias') {
    for (const a of args) {
      const verdict = a.includes('=') && ctx.depth < 3 ? verdictOfLine(a.slice(a.indexOf('=') + 1), { ...deeper, via: 'alias' }) : undefined
      if (verdict !== undefined) return verdict
    }
  }

  if (name === 'find') {
    for (const inner of findExecsOf(args)) {
      const verdict = ctx.depth < 3 ? verdictOfWords(inner, { ...deeper, via: 'find -exec' }) : TOO_DEEP
      if (verdict !== undefined) return verdict
    }
  }

  if (!ctx.isInContainer && (HOST_PHP.has(name) || /(^|\/)vendor\/bin\//.test(head))) {
    return `\`${name}\` would run on the host, and PHP never runs on the host here: ${DOCKER_HINT}.`
  }

  if (ctx.isStrict && !ctx.isInContainer && (name === 'cd' || name === 'pushd' || name === 'popd')) {
    return `\`${name}\` moves the shell's working directory for every later command, the person's \`!\` commands included: use absolute paths (\`git -C /abs/repo …\`, \`docker exec -w /waffle-commons/<component> …\`, the tool's own directory flag).`
  }

  if (FILE_READERS.has(name)) {
    const shape = GREPS.has(name) ? grepShapeOf(name === 'rg' || name === 'ugrep' ? 'rg' : name === 'ag' || name === 'ack' ? 'ag' : 'grep', args) : undefined
    // A grep's pattern is no file: only its operands, option values and pattern files are read as paths.
    // A file-name filter (`--exclude='*.pem'`, `-g '!.env*'`) names files to skip or keep, never one to read.
    const isFilter = (a: string) => /^--(exclude|exclude-dir|include|glob|iglob)=/.test(a)
    const files = shape === undefined ? args : [...args.filter(a => (a.startsWith('-') && !isFilter(a)) || shape.operands.includes(a)), ...shape.patternFiles]
    const sedReads = name === 'sed' || name === 'gsed' ? (sedScriptsOf(args) ?? []).flatMap(script => sedEffectsOf(script).reads) : []
    const secret = [...files, ...sedReads].find(w => isSecretFor(w, ctx)) ?? files.find(w => globSecretOf(w, ctx) !== undefined)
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
    if (ctx.depth >= 3) return TOO_DEEP
    const workdir = exec.workdir ?? '/waffle-commons'
    const cwd = ctx.guard.root === undefined || isDynamic(workdir) ? undefined : absoluteOf(workdir, { ...ctx, isInContainer: true })
    return verdictOfWords(exec.command, { ...deeper, isInContainer: true, cwd })
  }

  if (name === 'git') return gitExecVerdictOf(words, args) ?? gitSecretOf(args, ctx) ?? gitRepoVerdictOf(args, ctx) ?? gitTreeVerdictOf(args, ctx) ?? gitHistoryVerdictOf(args, ctx) ?? gitSubmoduleVerdictOf(args, ctx) ?? gitVerdictOf(args, ctx.releaseTag)

  const gh = name === 'gh' ? ghArgsOf(args) : []
  if (name === 'gh') {
    const verdict = ghVerdictOf(gh, ctx.releaseTag)
    if (verdict !== undefined) return verdict
  }

  if (name === 'gh' && gh[0] === 'pr' && gh[1] === 'merge') {
    const way = gh.find(a => a === '--squash' || a === '-s' || a === '--rebase' || a === '-r')
    if (way !== undefined) {
      return `\`gh pr merge ${way}\`: merges are merge commits (\`--merge\`), never squash or rebase, which orphan the commit the umbrella gitlink pins; the release wave exits 3 (AGENTS.md §6).`
    }
  }

  // A `sh -c` script runs where its shell runs: inside the container when a `docker exec` started it.
  if (SHELLS.has(name)) {
    // expect's script is Tcl: a `[…]` or `{…}` holds a command of its own.
    const script = name === 'expect' ? shellScriptOf(args)?.replace(/[[\]{}]/g, '\n') : shellScriptOf(args)
    if (script !== undefined) return ctx.depth < 3 ? verdictOfLine(script, { ...deeper, via: `${name} -c` }) : TOO_DEEP
    if (shellReadsStdin(args)) {
      return `\`${name}\` with no script reads its commands from standard input (a here-doc, a pipe, a redirection), which the guard cannot read: pass them with \`${name} -c '…'\`, or run them directly.`
    }
    const file = args.find(a => !a.startsWith('-') && !a.startsWith('+'))
    if (file !== undefined && isDynamic(file)) {
      return `\`${name} ${shown(file)}\` runs a script the shell names, or writes, at run time (\`<(…)\`, \`$var\`), which the guard cannot read: pass the commands with \`${name} -c '…'\`, or run them directly.`
    }
  }

  return undefined
}

/** The guarded family a command belongs to: the release rules, the secret readers, or `docker exec`; undefined for the rest. */
function familyOf(name: string, args: string[]): 'release' | 'reader' | 'docker' | undefined {
  const sub = name === 'git' ? gitSubOf(args) : undefined
  if (sub !== undefined && (isDynamic(sub) || GIT_RELEASE.has(sub))) return 'release'
  if (sub !== undefined && (sub === 'config' || sub.startsWith('credential'))) return 'reader'
  const gh = name === 'gh' ? ghArgsOf(args) : []
  if (name === 'gh' && (gh[0] === undefined ? args.some(isDynamic) : isDynamic(gh[0]) || isDynamic(gh[1] ?? '') || GH_RELEASE.has(`${gh[0]} ${gh[1] ?? ''}`) || gh[0] === 'api')) return 'release'
  if (name === 'gh' && gh[0] === 'auth') return 'reader'
  if (auditRunOf([name, ...args]) === 'guarded') return 'release'
  if (FILE_READERS.has(name) || COPIERS.has(name) || name === 'security') return 'reader'
  if (name === 'docker' && dockerExecOf(args) !== undefined) return 'docker'
  if ((name === 'docker' && dockerSubOf(args) !== undefined) || name === 'docker-compose') return 'reader'
  return undefined
}

/** The `wfl` subcommands the guard reads closely: the maintainer's sign-off, the repository settings, and the commands `wfl run` hands the container. */
const WFL_GUARDED = new Set(['audit:sign', 'rulesets:sync', 'run'])

/**
 * Whether a command runs `wfl` or the release-audit script with a subcommand the guard reads
 * closely (`guarded`: the sign-off, an expanded subcommand, …), runs them otherwise (`ordinary`:
 * `wfl dod`, `wfl audit:fixed`, …), or runs neither (undefined). A reader that names them (`rg`,
 * `cat`) runs neither.
 */
function auditRunOf(words: string[]): 'guarded' | 'ordinary' | undefined {
  const head = basenameOf(words[0] ?? '')
  const runs = head === 'wfl' || head === 'release-audit.py' || SHELLS.has(head) || INLINE_CODE.test(head) || head === 'uv'
  if (!runs) return undefined
  const at = words.findIndex(w => basenameOf(w) === 'wfl' || basenameOf(w) === 'release-audit.py')
  if (at === -1) return undefined
  const sub = words[at + 1]
  if (sub === undefined) return 'ordinary'
  if (basenameOf(words[at] ?? '') === 'release-audit.py') return isDynamic(sub) || sub === 'sign' || sub.startsWith('-') ? 'guarded' : 'ordinary'
  return isDynamic(sub) || WFL_GUARDED.has(sub) ? 'guarded' : 'ordinary'
}

/** `gh` options before the command that take a separate value. */
const GH_GLOBAL_VALUED = new Set(['-R', '--repo', '--hostname'])

/** A `gh` command's words past the options before its command (`gh -R o/r workflow run …` is `workflow run …`). */
function ghArgsOf(args: string[]): string[] {
  let i = 0
  while (i < args.length && (args[i] ?? '').startsWith('-')) i += GH_GLOBAL_VALUED.has(args[i] ?? '') ? 2 : 1
  return args.slice(i)
}

/** The shell builtins that set the variables their words name. */
const SETTERS = new Set(['export', 'declare', 'typeset', 'local', 'readonly', 'read', 'printf', 'getopts', 'mapfile', 'readarray'])

/**
 * Why a command fails closed where the guard cannot read it, or undefined: a command name the shell
 * expands, a guarded command with a word it expands at run time or reached through `xargs`, a
 * release command reached through `eval`, `sh -c`, `env -S`, `find -exec` or an alias, a variable
 * whose name is expanded (`export $V=x`), and a write whose target is expanded.
 */
function failClosedVerdictOf(words: string[], ctx: Ctx): string | undefined {
  const { cmd, via: wrapper } = unwrap(words)
  const head = cmd[0]
  const unread = (what: string) =>
    `${what}: the guard cannot read what it would run, so it refuses (fail closed). Spell the words out, without \`$var\`, \`$(…)\`, backticks or \`<(…)\`, and run the command directly.`
  if (head === undefined) return undefined
  if (isDynamic(head)) return unread(`\`${shown(head)}\` is a command name the shell expands at run time`)
  if (isGlob(head) && head !== '[' && head !== '[[') return unread(`\`${shown(head)}\` is a command name the shell expands from a glob`)
  const name = basenameOf(head)
  const args = cmd.slice(1)

  if (SETTERS.has(name)) {
    const at = args.findIndex(a => a.startsWith('-v'))
    const names = name === 'printf' ? (at === -1 ? [] : [args[at] === '-v' ? (args[at + 1] ?? '') : (args[at] ?? '').slice(2)]) : args.filter(a => !a.startsWith('-'))
    const named = names.find(a => isDynamic(a.split('=')[0] ?? '') || /^WFL_AUDIT_SIGN/.test(a))
    if (named !== undefined) return unread(`\`${name} ${shown(named)}\` sets a variable whose name the guard cannot read, or the /audit pane's own`)
  }

  // An option whose name is a glob (`--pr?`, `--pr[e]`) is whatever file name the shell finds: fail closed.
  const dash = args.indexOf('--')
  const globbed = GLOB_OPTION_FREE.has(name) ? undefined : args.slice(0, dash === -1 ? args.length : dash).find((a, k) => /^-[^=]*[*?[]/.test(a) && !PATTERN_OPTIONS.has(args[k - 1] ?? ''))
  if (globbed !== undefined) return `\`${name} ${shown(globbed)}\`: an option whose name is a glob is whatever file name the shell finds there (\`--pre\`, which runs a program, included): the guard cannot read it (fail closed). Spell the option out.`

  const family = familyOf(name, args)
  // A loop's folder after a literal path (`git -C /r/$c`) names where git runs, never what it pushes.
  const isFolder = (i: number) => name === 'git' && args[i - 1] === '-C' && isLoopFolder(args[i] ?? '')
  const releaseWord = args.find((a, i) => isDynamic(a) && !isTextValue(args, i) && !isFolder(i))
  if (family === 'release' && releaseWord !== undefined) return unread(`\`${name}\` with a word the shell expands (\`${shown(releaseWord)}\`)`)
  if (family === 'reader') {
    // Any word but a pattern given with `-e`: an expanded word may be a file, or an option (`--pre`).
    // A process substitution (`diff <(git show …) <(…)`) is a pipe the guard reads on its own, but to a program that runs it as code.
    const isPipe = (a: string) => a === PROCESS_INPUT && !RUNS_ITS_INPUT.has(name) && !INLINE_CODE.test(name)
    const dynamic = args.find((a, i) => isDynamic(a) && !isPipe(a) && !isComponentRead(a, ctx) && !['-e', '--regexp'].includes(args[i - 1] ?? ''))
    if (dynamic !== undefined) return unread(`\`${name} ${shown(dynamic)}\` reads a file, or takes an option, the shell names at run time`)
  }
  if (family === 'docker') {
    const exec = dockerExecOf(args)
    const outer = args.slice(0, args.length - (exec?.command.length ?? 0))
    const isFolder = (a: string, i: number) => (['-w', '--workdir'].includes(outer[i - 1] ?? '') && isLoopFolder(a)) || (a.startsWith('--workdir=') && isLoopFolder(a.slice('--workdir='.length)))
    const dynamic = [...outer.filter((a, i) => !isFolder(a, i)), exec?.command[0] ?? ''].find(isDynamic)
    if (dynamic !== undefined) return unread(`\`docker exec\` with a word the shell expands (\`${shown(dynamic)}\`)`)
  }
  if (family !== undefined && wrapper === 'xargs') return unread(`\`${name}\` behind \`xargs\` takes words from standard input`)
  const via = wrapper ?? ctx.via
  if (family === 'release' && via !== undefined) return unread(`\`${name}\` through \`${via}\``)

  const redirect = redirectionsOf(words).find(r => (writesTarget(r) ? isUnknown(r.target) : readsTarget(r) && isDynamic(r.target) && r.target !== PROCESS_INPUT))
  if (redirect !== undefined) return unread(`\`${redirect.operator} ${shown(redirect.target)}\` redirects to a file the shell names at run time`)
  if (!ctx.isInContainer && FILE_WRITERS.has(name)) {
    const dynamic = args.find(isUnknown)
    if (dynamic !== undefined) return unread(`\`${name} ${shown(dynamic)}\` writes where the shell decides at run time`)
  }
  return undefined
}

/** The commands whose arguments are text, never options a glob may spell. */
const GLOB_OPTION_FREE = new Set(['echo', 'printf', 'test', '[', '[[', 'expr'])

/** The options whose value is a pattern, which may start with a dash. */
const PATTERN_OPTIONS = new Set(['-e', '--regexp', '-g', '--glob', '--iglob', '--include', '--exclude', '-name', '-iname', '-path', '--grep', '-m', '--message'])

/**
 * Why one simple command is refused, or undefined: the rules that read its words, the fail-closed rules, then the
 * rules of the tool it starts through a pinned launcher.
 */
function verdictOfWords(words: string[], ctx: Ctx): string | undefined {
  return wordVerdictOf(words, ctx) ?? failClosedVerdictOf(words, ctx) ?? launchedVerdictOf(words, ctx)
}

/** The interpreters and shells whose here-doc body is code. */
const CODE_HEADS = new RegExp(`^(${INLINE_CODE.source.slice(2, -2)}|sh|bash|zsh|dash|ksh|fish|osascript)$`)

/** Why a here-doc body is refused: it names the pane's token folder, or it is code that names the sign-off or a ledger. */
function heredocBodyVerdictOf(line: string, ctx: Ctx): string | undefined {
  for (const { row, body } of heredocsOf(line)) {
    const text = body.replaceAll('\\\n', '')
    if (TOKEN_SPELLING.test(text)) return TOKEN_REFUSAL
    const head = simpleCommandsOf(row)
      .map(words => basenameOf(commandWordsOf(words)[0] ?? ''))
      .find(name => CODE_HEADS.test(name))
    const isCode = head !== undefined
    const secret = isCode ? codeSecretOf(text) : undefined
    if (secret !== undefined) return secretRefusal(secret)
    if (isCode && namesAuditInCode(text, head)) {
      return "a here-doc of code that names the release audit's sign-off, its script or a ledger: read a ledger with the Read tool, `jq` or `wfl audit:status|check`. A decision is the maintainer's (/audit)."
    }
    if (isCode && !SHELLS.has(head) && (PROTECTED_TEXT.test(text) || PROTECTED_TEXT.test(literalsJoined(text))) && codeWrites(text, head)) return protectedRefusal(`${head} <<…`)
    const runs = isCode && !SHELLS.has(head) ? codeRunVerdictOf(text, head, { ...ctx, depth: ctx.depth + 1 }) : undefined
    if (runs !== undefined) return runs
  }
  return undefined
}

/** Why the guard refuses a command line at a depth, or undefined. */
function verdictOfLine(line: string, ctx: Ctx): string | undefined {
  const heredoc = (ctx.isStrict ? heredocVerdictOf(line) : undefined) ?? heredocBodyVerdictOf(line, ctx)
  if (heredoc !== undefined) return heredoc

  const root = ctx.guard.root
  const isLister = (word: string) => root !== undefined && !isDynamic(word) && absoluteOf(word, ctx) === `${root}/scripts/list-components.sh`
  for (const words of simpleCommandsOf(unrolledLoops(resolvedAssignments(withoutHeredocBodies(line)), 0, isLister))) {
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
  return failSafeVerdictOf(() => verdictOfLine(line, { depth, isInContainer, isStrict, releaseTag, guard, cwd: guard.root, via: undefined }))
}

/**
 * The verdict `judge` gives a line, or a refusal when it throws: an internal error never crashes
 * the hook, and never lets a command through unread (fail closed).
 */
export function failSafeVerdictOf(judge: () => string | undefined): string | undefined {
  try {
    return judge()
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    return `guard error: the guard failed while reading this command (${why}), so it refuses it (fail closed). Spell the command more simply, or ask the person to run it.`
  }
}
