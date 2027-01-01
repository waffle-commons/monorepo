#!/usr/bin/env python3
"""Report CI, Dependabot and toolchain drift of every component against component-template.

component-template is the canonical copy. For every library component (a submodule
with composer.json and .github/workflows/main.yml, template itself excluded) this checks:

  workflow    .github/workflows/main.yml equals the template's, ignoring comment lines and
              the per-component `extensions:` / `ini-values:` lines of setup-php
  dependabot  .github/dependabot.yml is byte-identical to the template's
  toolchain   require-dev constraints of the shared toolchain equal the template's (a package
              the component ships code against, such as testing's PHPUnit, sits in require
              with the same constraint)
  description composer.json description is real prose, not a template placeholder
  php-version mago.toml php-version equals the template's

and, for the umbrella:

  igor pin    every IGOR_VERSION in a workflow equals .igor-version
  igor hash   every workflow that pins igor checks the downloaded archive against one committed
              IGOR_SHA256_LINUX_AMD64 (`sha256sum -c`), the same hash everywhere
  pin         every `uses:` in every workflow (template, libraries, umbrella) names a full commit
              SHA with its version as a comment; the template and library workflows declare a
              top-level read-only `permissions:` block (S-B1-02)
  trufflehog  TruffleHog's `version:` input is the version its pinned `uses:` names plus the image's
              digest, `X.Y.Z@sha256:<digest>`: the action runs `ghcr.io/trufflesecurity/trufflehog:<version>`,
              `latest` by default, and a tag alone is mutable
  images      every container image a workflow runs (`docker://` steps, `image:` of services and
              containers, a job-level `container:` string, `docker run` / `docker pull` in a script)
              is pinned by `@sha256:` digest
  igor hash   ... and that hash equals the linux_amd64 one of `.igor-sha256` at the umbrella root
  igor runner scripts/igor-pinned.sh pins the release of `.igor-version` with the sums of `.igor-sha256`
              (one per supported platform). Every library and component-template carry the same file,
              skeleton, workspace, academy/sandbox and the gateway (when its checkout is there) the same
              commands with French comments and messages, and `composer igor` runs that copy, never
              vendor/bin/igor-php, which downloads the auditor unchecked
  mago runner scripts/mago-pinned.sh pins one Mago release and its sum for each supported platform. The same
              repositories carry it, and academy/labs; no Composer script and no workflow runs
              vendor/bin/mago, which downloads its program unchecked, and each lock has that release
  composer    every setup-php `tools:` names Composer as `composer:X.Y.Z@sha256:<hash>`, one value
              in every workflow (setup-php checks the download only when the hash is given)
  codecov     codecov-action runs a fixed CLI release (`version: vX.Y.Z`), not `latest`

With `--online` (network), also: every pinned action SHA is the commit its version comment names
(git ls-remote, tags peeled); every line of `.igor-sha256` is in the igor release's checksums.txt; Mago's sums are
the digests GitHub gives for the release's archives; the Composer hash matches getcomposer.org's; the TruffleHog
image digest is what its tag resolves to on ghcr.io; the Codecov CLI release exists.
  checkout    every actions/checkout of the component workflows, umbrella-ci and fresh-install sets
              `persist-credentials: false`, so no later step finds the token in `.git/config`
              (release-wave keeps its own token handling)
  php floor   every composer.json of the ecosystem requires the PHP release of `.php-floor`, and the
              component CI (template, libraries, umbrella-ci) asserts its PHP_VERSION_ID before it
              installs anything (S-B1-07); `wfl php:floor <release>` moves them all
  security    component-template's SECURITY.md names both private channels, the response time
              and the supported versions; every library carries the same file, and skeleton the
              French policy (S-B1-08)
  filter      umbrella-ci's paths filter lists every library component
  actions     umbrella workflows use the same action versions as the template. The umbrella
              has no Dependabot config on purpose: its fork ruleset blocks branch creation
              and GitHub refuses the Dependabot bypass there (422), so Dependabot bumps the
              template and this check makes the umbrella follow.
  dry run     release-wave.yml keeps D15 (decided 2026-12-05): a tag push runs the DRY run, and
              the LIVE wave runs only from a workflow_dispatch with dry_run=false. DRY_RUN and
              run-name share that one condition, the dispatch input defaults to a dry run, the
              checkout names refs/tags/<tag>, and the fan-out script re-checks DRY_RUN against
              GITHUB_EVENT_NAME before its first network call, stopping on any other pair.
  gateway pin GW-09: every FrankenPHP, Composer, Redis and PostgreSQL image the EcoShield gateway
              names (contributions/ecoshield-gateway: docker/Dockerfile and its compose files) is
              the one the skeleton pins (docker/Dockerfile and its compose files), tag and digest.
              Without a gateway checkout the rule is skipped, and said so; a kind the gateway
              names nowhere is noted, not compared.

Exit 0 when nothing drifts, 1 otherwise. Read-only.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE = "component-template"
TOOLCHAIN = ("phpunit/phpunit", "carthage-software/mago", "vimeo/psalm",
             "php-mock/php-mock-phpunit", "cyclonedx/cyclonedx-php-composer", "igor-php/igor-php")
PLACEHOLDER_DESC = re.compile(r"\{|component for Waffle framework|^TODO", re.IGNORECASE)
TTY = sys.stdout.isatty()
RED, GRN, DIM, RST = ("\033[0;31m", "\033[0;32m", "\033[2m", "\033[0m") if TTY else ("", "", "", "")


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
        return fh.read()


def exists(path):
    return os.path.isfile(os.path.join(ROOT, path))


def normalize_workflow(text):
    kept = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("#") or stripped.startswith("extensions:") or stripped.startswith("ini-values:"):
            continue
        kept.append(line.rstrip())
    return "\n".join(kept)


def php_version(path):
    m = re.search(r'^php-version\s*=\s*"([^"]+)"', read(path), re.MULTILINE)
    return m.group(1) if m else None


def action_versions(text):
    return dict(re.findall(r"uses:\s*([\w.-]+/[\w.-]+)@(\S+)", text))


def squash(text):
    """Every run of whitespace as one space, so a YAML fold or an indent does not change a comparison."""
    return re.sub(r"\s+", " ", text).strip()


def step_lines(lines, n):
    """The lines of the step whose `uses:` sits on line n (1-based), up to the next step or job."""
    step = []
    for following in lines[n:]:
        if re.match(r"\s*- ", following) or not following.startswith(" " * 8):
            break
        step.append(following)
    return step


def yaml_block(lines, start):
    """The lines under lines[start] (0-based) indented deeper than it: its YAML block, blank lines kept."""
    indent = len(lines[start]) - len(lines[start].lstrip())
    block = []
    for line in lines[start + 1:]:
        if line.strip() and len(line) - len(line.lstrip()) <= indent:
            break
        block.append(line)
    return block


RELEASE_WAVE = ".github/workflows/release-wave.yml"
# D15 (decided 2026-12-05): the one condition for a LIVE wave. DRY_RUN and run-name both use it.
D15_LIVE = "(github.event_name == 'workflow_dispatch' && github.event.inputs.dry_run == 'false')"
D15_DRY_RUN = "${{ " + D15_LIVE + " && 'false' || 'true' }}"
D15_GUARD = 'case "${DRY_RUN}:${GITHUB_EVENT_NAME}" in true:*|false:workflow_dispatch) ;;'


def release_wave_problems(text):
    """D15: what would let a tag push, or anything but a dispatch with dry_run=false, run the LIVE wave."""
    problems = []
    lines = text.splitlines()
    dry_run = [squash(value) for value in re.findall(r"^\s+DRY_RUN:\s*(.+)$", text, re.MULTILINE)]
    if dry_run != [D15_DRY_RUN]:
        problems.append(f"DRY_RUN is {dry_run or 'missing'}, needs {D15_DRY_RUN}: a tag push runs the dry "
                        "run, the LIVE wave only a workflow_dispatch with dry_run=false")
    run_name = next((squash(" ".join([line] + yaml_block(lines, i)))
                     for i, line in enumerate(lines) if line.startswith("run-name:")), "")
    if f"{D15_LIVE} && '(LIVE)'" not in run_name:
        problems.append("run-name does not label a run (LIVE) on DRY_RUN's condition")
    dispatch_input = next((yaml_block(lines, i) for i, line in enumerate(lines)
                           if re.fullmatch(r"\s+dry_run:\s*", line)), [])
    if not any(re.fullmatch(r"\s+default:\s*true\s*", line) for line in dispatch_input):
        problems.append("the workflow_dispatch input dry_run does not default to true")
    checkouts = [n for n, line in enumerate(lines, 1) if re.search(r"uses:\s*actions/checkout@", line)]
    if not checkouts or not all(any(re.match(r"\s+ref:\s*refs/tags/", line) for line in step_lines(lines, n))
                                for n in checkouts):
        problems.append("the checkout does not name refs/tags/<tag>, so a branch named like the tag could stand in for it")
    # The guard's two lines, and the first line (not a comment) that calls GitHub through gh or git.
    guard = next((i for i in range(len(lines) - 1) if squash(lines[i] + " " + lines[i + 1]) == D15_GUARD), None)
    network = re.compile(r'\bgh\s+(api|release)\b|\bgit\s+"\$\{GIT_AUTH\[@\]\}"')
    first_call = next((i for i, line in enumerate(lines)
                       if not line.lstrip().startswith("#") and network.search(line)), None)
    if guard is None or (first_call is not None and first_call < guard):
        problems.append("the fan-out script does not re-check DRY_RUN against GITHUB_EVENT_NAME before its "
                        f"first network call ({D15_GUARD} …)")
    else:
        # Every other pair falls to `*)`, which must stop the run before the `esac`.
        rest = lines[guard + 2:]
        branch = rest[:next((k for k, line in enumerate(rest) if line.strip() == "esac"), 0)]
        default = next((k for k, line in enumerate(branch) if re.match(r"\s*\*\)", line)), None)
        if default is None or not any(re.search(r"\bexit\s+[1-9]", line) for line in branch[default:]):
            problems.append("the fan-out script's D15 check does not stop the run (`*) … exit 1`) on any other pair")
    return problems


IGOR_RUNNER = "scripts/igor-pinned.sh"
IGOR_SCRIPT = f"bash {IGOR_RUNNER} ."
IGOR_PLATFORMS = ["darwin_amd64", "darwin_arm64", "linux_amd64", "linux_arm64"]


def igor_sums(root):
    """(version, {platform: SHA-256}) from .igor-version and .igor-sha256, whose lines are the release's
    own checksums.txt lines; a line that names another version or no archive is left out."""
    with open(os.path.join(root, ".igor-version"), encoding="utf-8") as fh:
        version = fh.read().strip()
    path = os.path.join(root, ".igor-sha256")
    text = ""
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
    archive = re.compile(rf"^([0-9a-f]{{64}})  igor-php_{re.escape(version)}_(\w+)\.tar\.gz$", re.MULTILINE)
    return version, {platform: digest for digest, platform in archive.findall(text)}


def runner_commands(text):
    """The runner without comments, blank lines and the text of its messages, which a template app writes in French."""
    kept = [line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("#")]
    return [re.sub(r'\b(note|fail) "[^"]*"', r'\1 ""', line) for line in kept]


def runner_copy_problems(root, runner, rule, libraries, apps):
    """A pinned launcher needs a copy in each repository, tracked by git: the same text in a library, the same
    commands in a template app, whose comments and messages are French."""
    problems = []
    with open(os.path.join(root, runner), encoding="utf-8") as fh:
        reference = fh.read()
    for repository in libraries + apps:
        copy = os.path.join(root, repository, runner)
        if not os.path.isfile(copy):
            problems.append((f"{repository}/{runner}", rule, f"missing: copy {runner}"))
            continue
        if subprocess.run(["git", "-C", os.path.join(root, repository), "check-ignore", "-q", runner],
                          capture_output=True).returncode == 0:
            problems.append((f"{repository}/{runner}", rule, "ignored by git: only this checkout has it"))
        with open(copy, encoding="utf-8") as fh:
            text = fh.read()
        if repository in libraries and text != reference:
            problems.append((f"{repository}/{runner}", rule, f"differs from {runner}"))
        elif runner_commands(text) != runner_commands(reference):
            problems.append((f"{repository}/{runner}", rule, f"its commands differ from {runner}"))
    return problems


def igor_problems(root, libraries, apps):
    """What would let `composer igor` or `wfl igor` run another igor-php than the one release pinned."""
    problems = []
    version, sums = igor_sums(root)
    if sorted(sums) != IGOR_PLATFORMS:
        problems.append((".igor-sha256", "igor hash", f"needs one checksums.txt line of igor-php {version} per platform "
                                                      f"({', '.join(IGOR_PLATFORMS)}), has {', '.join(sorted(sums)) or 'none'}"))
    with open(os.path.join(root, IGOR_RUNNER), encoding="utf-8") as fh:
        runner = fh.read()
    pinned = re.findall(r"^VERSION='([^']+)'$", runner, re.MULTILINE)
    if pinned != [version]:
        problems.append((IGOR_RUNNER, "igor runner", f"pins {pinned or 'no version'}, .igor-version is {version}"))
    if dict(re.findall(r"platform='(\w+)'\s+sha256='([0-9a-f]{64})'", runner)) != sums:
        problems.append((IGOR_RUNNER, "igor runner", "its sums are not those of .igor-sha256"))
    problems += runner_copy_problems(root, IGOR_RUNNER, "igor runner", libraries, apps)
    for repository in libraries + apps:
        with open(os.path.join(root, repository, "composer.json"), encoding="utf-8") as fh:
            script = json.load(fh).get("scripts", {}).get("igor")
        if script != IGOR_SCRIPT:
            problems.append((f"{repository}/composer.json", "igor runner", f"scripts.igor is {script!r}, needs {IGOR_SCRIPT!r}"))
    return problems


GATEWAY = "contributions/ecoshield-gateway"
# The template applications, whose igor runner speaks French; the gateway is one when its checkout is there.
IGOR_APPS = ("skeleton", "workspace", "academy/sandbox", GATEWAY)
MAGO_RUNNER = "scripts/mago-pinned.sh"
MAGO_PLATFORMS = ["aarch64-apple-darwin", "aarch64-unknown-linux-gnu", "aarch64-unknown-linux-musl",
                  "x86_64-apple-darwin", "x86_64-unknown-linux-gnu", "x86_64-unknown-linux-musl"]
# The Academy's labs are checked by Mago, not by igor.
MAGO_APPS = IGOR_APPS + ("academy/labs",)


def mago_pins(root):
    """(version, {platform: SHA-256}) as scripts/mago-pinned.sh carries them; no version when it names several."""
    with open(os.path.join(root, MAGO_RUNNER), encoding="utf-8") as fh:
        text = fh.read()
    versions = re.findall(r"^VERSION='([^']+)'$", text, re.MULTILINE)
    return (versions[0] if len(versions) == 1 else ""), dict(re.findall(r"platform='([\w-]+)'\s+sha256='([0-9a-f]{64})'", text))


def mago_problems(root, libraries, apps, workflows):
    """What would let a gate run another Mago than the one release pinned."""
    version, sums = mago_pins(root)
    problems = []
    if not version or sorted(sums) != MAGO_PLATFORMS:
        problems.append((MAGO_RUNNER, "mago runner", f"pins {version or 'no single version'} for {', '.join(sorted(sums)) or 'no platform'}, "
                                                     f"needs one release and its sum for each of {', '.join(MAGO_PLATFORMS)}"))
    problems += runner_copy_problems(root, MAGO_RUNNER, "mago runner", libraries, apps)
    callers = [f"{repository}/composer.json" for repository in libraries + apps] + workflows
    for name in callers:
        with open(os.path.join(root, name), encoding="utf-8") as fh:
            lines = [n for n, line in enumerate(fh, 1) if "vendor/bin/mago" in line and not line.lstrip().startswith("#")]
        if lines:
            problems.append((name, "mago runner", f"line {', '.join(map(str, lines))}: vendor/bin/mago downloads its program "
                                                  f"unchecked, run {MAGO_RUNNER}"))
    for repository in libraries + apps:
        lock = os.path.join(root, repository, "composer.lock")
        if not os.path.isfile(lock):
            continue
        with open(lock, encoding="utf-8") as fh:
            packages = json.load(fh)
        for package in packages.get("packages", []) + packages.get("packages-dev", []):
            if package["name"] == "carthage-software/mago" and package["version"] != version:
                problems.append((f"{repository}/composer.lock", "mago runner", f"has Mago {package['version']}, {MAGO_RUNNER} runs {version}"))
    return problems


def php_floor_problems(root, repositories, workflows):
    """Every repository requires the PHP release of .php-floor, and the CI asserts it before it installs anything."""
    with open(os.path.join(root, ".php-floor"), encoding="utf-8") as fh:
        floor = fh.read().strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", floor):
        return [(".php-floor", "php floor", f"{floor!r} is not a PHP release")]
    major, minor, patch = (int(part) for part in floor.split("."))
    assertion = f"PHP_VERSION_ID >= {major * 10000 + minor * 100 + patch}"
    problems = []
    for repository in repositories:
        with open(os.path.join(root, repository, "composer.json"), encoding="utf-8") as fh:
            php = json.load(fh).get("require", {}).get("php", "")
        if php != f"^{floor}":
            problems.append((f"{repository}/composer.json", "php floor", f"require.php is {php!r}, .php-floor needs '^{floor}'"))
    for name in workflows:
        with open(os.path.join(root, name), encoding="utf-8") as fh:
            if assertion not in fh.read():
                problems.append((name, "php floor", f"CI does not assert {assertion}"))
    return problems


# GW-09: the gateway runs the framework's stack, so it pins these images as the skeleton does.
STACK_IMAGES = (("FrankenPHP", "dunglas/frankenphp"), ("Composer", "composer"),
                ("Redis", "redis"), ("PostgreSQL", "postgres"))
DOCKER_ARG = re.compile(r"^\s*ARG\s+(\w+)=(['\"]?)(.*?)\2\s*$", re.IGNORECASE)
DOCKER_IMAGE = re.compile(r"^\s*(?:FROM\s+(?:--platform=\S+\s+)?|COPY\s+(?:--\S+\s+)*?--from=)(\S+)", re.IGNORECASE)
COMPOSE_IMAGE = re.compile(r"^\s*image:\s*(['\"]?)([^'\"\s#]+)\1\s*(?:#.*)?$")
VARIABLE = re.compile(r"\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)")


def expand(text, values):
    """${NAME}, ${NAME:-default} and $NAME from values, else the default; a name with neither stays as written."""
    def one(found):
        name = found.group(1) or found.group(3)
        if name in values:
            return values[name]
        return found.group(2) if found.group(2) is not None else found.group(0)
    return VARIABLE.sub(one, text)


def split_image(ref):
    """(repository, tag, digest) of an image reference, Docker Hub's docker.io/ and library/ prefixes dropped."""
    name, _, digest = ref.partition("@")
    repository, tag = name, ""
    if ":" in name.rsplit("/", 1)[-1]:
        repository, tag = name.rsplit(":", 1)
    for prefix in ("docker.io/", "library/"):
        repository = repository[len(prefix):] if repository.startswith(prefix) else repository
    return repository, tag, digest


def image_refs(name, text):
    """(line, reference) for every image a file names: a Dockerfile's FROM and COPY --from, with the
    defaults of the ARG lines above its first FROM; any other file's `image:` lines, ${NAME:-default}
    read as its default."""
    refs = []
    dockerfile = os.path.basename(name).startswith("Dockerfile")
    args = {}
    for n, line in enumerate(text.splitlines(), 1):
        if dockerfile:
            arg = DOCKER_ARG.match(line)
            if arg and not refs:
                args[arg.group(1)] = arg.group(3)
            image = DOCKER_IMAGE.match(line)
            if image:
                refs.append((n, expand(image.group(1), args)))
        else:
            image = COMPOSE_IMAGE.match(line)
            if image:
                refs.append((n, expand(image.group(2), {})))
    return refs


def stack_pins(root, files):
    """{kind: [(file, line, reference)]} of the STACK_IMAGES the files name; a file that is absent is skipped."""
    pins = {kind: [] for kind, _ in STACK_IMAGES}
    repositories = {repository: kind for kind, repository in STACK_IMAGES}
    for name in files:
        path = os.path.join(root, name)
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        for n, ref in image_refs(name, text):
            kind = repositories.get(split_image(ref)[0])
            if kind:
                pins[kind].append((name, n, ref))
    return pins


def compose_files(root, directory):
    """The compose files at the top of directory (relative to root), sorted."""
    folder = os.path.join(root, directory)
    found = os.listdir(folder) if os.path.isdir(folder) else []
    return sorted(f"{directory}/{f}" for f in found if re.fullmatch(r"(docker-)?compose(\.[\w-]+)*\.ya?ml", f))


def gateway_pin_problems(root):
    """GW-09: every FrankenPHP, Composer, Redis and PostgreSQL image the gateway names (Dockerfile, compose
    files) is the one the skeleton pins, tag and digest. Returns (problems, notes): no gateway checkout,
    or no image of a kind in it, is a note, never a finding."""
    if not os.path.isdir(os.path.join(root, GATEWAY)):
        return [], [f"gateway pins: skipped, no checkout at {GATEWAY} (GW-09)"]
    skeleton_files = ["skeleton/docker/Dockerfile"] + compose_files(root, "skeleton")
    skeleton = stack_pins(root, skeleton_files)
    gateway = stack_pins(root, [f"{GATEWAY}/docker/Dockerfile"] + compose_files(root, GATEWAY))
    problems, notes = [], []
    for kind, _ in STACK_IMAGES:
        # Compared as (repository, tag, digest): docker.io/library/redis and redis name the same image.
        wanted = {split_image(ref): ref for _, _, ref in skeleton[kind]}
        if len(wanted) != 1:
            problems.append(("skeleton", "gateway pin", f"the skeleton pins {len(wanted)} {kind} images "
                                                         f"({', '.join(sorted(wanted.values())) or 'none'}), not one"))
            continue
        [(image, spelled)] = wanted.items()
        if not gateway[kind]:
            notes.append(f"gateway pins: the gateway names no {kind} image, not compared (GW-09)")
        for name, n, ref in gateway[kind]:
            if split_image(ref) != image:
                problems.append((f"{name}:{n}", "gateway pin", f"{kind} {ref}, the skeleton pins {spelled}"))
    return problems, notes


def main(argv):
    components = subprocess.run([os.path.join(ROOT, "scripts", "list-components.sh")],
                                capture_output=True, text=True, check=True).stdout.split()
    libraries = [c for c in components if c != TEMPLATE
                 and exists(f"{c}/composer.json") and exists(f"{c}/.github/workflows/main.yml")]

    tpl_workflow = read(f"{TEMPLATE}/.github/workflows/main.yml")
    tpl_norm = normalize_workflow(tpl_workflow)
    tpl_dependabot = read(f"{TEMPLATE}/.github/dependabot.yml")
    tpl_dev = json.loads(read(f"{TEMPLATE}/composer.json"))["require-dev"]
    tpl_php = php_version(f"{TEMPLATE}/mago.toml")
    igor_pin, igor_archives = igor_sums(ROOT)

    problems = []

    for c in libraries:
        if normalize_workflow(read(f"{c}/.github/workflows/main.yml")) != tpl_norm:
            problems.append((c, "workflow", "main.yml differs from the template (beyond comments/extensions)"))
        if not exists(f"{c}/.github/dependabot.yml"):
            problems.append((c, "dependabot", "missing .github/dependabot.yml"))
        elif read(f"{c}/.github/dependabot.yml") != tpl_dependabot:
            problems.append((c, "dependabot", "differs from the template"))
        composer = json.loads(read(f"{c}/composer.json"))
        dev = composer.get("require-dev", {})
        runtime = composer.get("require", {})
        for pkg in TOOLCHAIN:
            declared = dev.get(pkg, runtime.get(pkg))
            if declared != tpl_dev.get(pkg):
                problems.append((c, "toolchain", f"{pkg} is {declared!r}, template has {tpl_dev.get(pkg)!r}"))
        desc = composer.get("description", "")
        if not desc or PLACEHOLDER_DESC.search(desc):
            problems.append((c, "description", f"placeholder description: {desc!r}"))
        if exists(f"{c}/mago.toml") and php_version(f"{c}/mago.toml") != tpl_php:
            problems.append((c, "php-version", f"mago.toml php-version {php_version(f'{c}/mago.toml')!r} != {tpl_php!r}"))

    # Every workflow that pins igor must pin .igor-version.
    workflow_files = [f"{TEMPLATE}/.github/workflows/main.yml", ".github/workflows/umbrella-ci.yml"]
    workflow_files += [f"{c}/.github/workflows/main.yml" for c in libraries]
    for wf in workflow_files:
        for found in re.findall(r"IGOR_VERSION:\s*'([^']+)'", read(wf)):
            if found != igor_pin:
                problems.append((wf, "igor pin", f"IGOR_VERSION {found} != .igor-version {igor_pin}"))

    # Third-party code runs only at a fixed commit, and the igor archive is verified (S-B1-02).
    UMBRELLA_WORKFLOWS = [".github/workflows/umbrella-ci.yml", ".github/workflows/release-wave.yml",
                          ".github/workflows/fresh-install.yml"]
    COMPONENT_WORKFLOWS = [f"{TEMPLATE}/.github/workflows/main.yml"] + [f"{c}/.github/workflows/main.yml" for c in libraries]
    PINNED = re.compile(r"uses:\s*[\w.-]+/[\w./-]+@[0-9a-f]{40}\s+#\s*v?\d+\.\d+\.\d+\s*$")
    TRUFFLEHOG = re.compile(r"uses:\s*trufflesecurity/trufflehog@[0-9a-f]{40}\s+#\s*v?(\d+\.\d+\.\d+)\s*$")
    DIGEST = re.compile(r"@sha256:[0-9a-f]{64}$")
    CHECKOUT_WORKFLOWS = COMPONENT_WORKFLOWS + [".github/workflows/umbrella-ci.yml", ".github/workflows/fresh-install.yml"]

    igor_hashes = set()
    for wf in COMPONENT_WORKFLOWS + UMBRELLA_WORKFLOWS:
        lines = read(wf).splitlines()
        for n, line in enumerate(lines, 1):
            ref = re.search(r"uses:\s*(\S+)", line)
            if ref and ref.group(1).startswith("docker://") and not DIGEST.search(ref.group(1)):
                problems.append((wf, "images", f"line {n}: {ref.group(1)} is not pinned by digest"))
            elif ref and not ref.group(1).startswith(("./", "docker://")) and not PINNED.search(line):
                problems.append((wf, "pin", f"line {n}: {ref.group(1)} is not a commit SHA with a # version comment"))
            image = re.match(r"\s+image:\s*(\S+)\s*$", line)
            if image and not DIGEST.search(image.group(1).strip("'\"")):
                problems.append((wf, "images", f"line {n}: image {image.group(1)} is not pinned by digest"))
            if ref and ref.group(1).startswith("actions/checkout@") and wf in CHECKOUT_WORKFLOWS:
                if not any(re.match(r"\s+persist-credentials:\s*false\s*$", s) for s in step_lines(lines, n)):
                    problems.append((wf, "checkout", f"line {n}: actions/checkout without persist-credentials: false"))
            pinned_trufflehog = TRUFFLEHOG.search(line)
            if pinned_trufflehog:
                given = [v.strip("'\"") for v in re.findall(r"^\s+version:\s*(\S+)\s*$", "\n".join(step_lines(lines, n)), re.MULTILINE)]
                want = re.compile(re.escape(pinned_trufflehog.group(1)) + r"@sha256:[0-9a-f]{64}")
                if len(given) != 1 or not want.fullmatch(given[0]):
                    problems.append((wf, "trufflehog", f"line {n}: version input {given or 'missing'}, needs "
                                                       f"{pinned_trufflehog.group(1)}@sha256:<the image's digest>"))
        text = "\n".join(lines)
        if "IGOR_VERSION:" in text:
            found = re.findall(r"IGOR_SHA256_LINUX_AMD64:\s*'([0-9a-f]{64})'", text)
            if len(found) != 1 or "sha256sum -c" not in text:
                problems.append((wf, "igor hash", "the igor archive is not checked against one committed SHA-256"))
            igor_hashes.update(found)
    if len(igor_hashes) > 1:
        problems.append(("workflows", "igor hash", f"{len(igor_hashes)} different igor archive hashes"))
    if igor_hashes and igor_hashes != {igor_archives.get("linux_amd64")}:
        problems.append(("workflows", "igor hash", "IGOR_SHA256_LINUX_AMD64 differs from .igor-sha256's linux_amd64 line"))
    problems += igor_problems(ROOT, [TEMPLATE] + libraries,
                              [r for r in IGOR_APPS if exists(f"{r}/composer.json")])
    problems += mago_problems(ROOT, [TEMPLATE] + libraries, [r for r in MAGO_APPS if exists(f"{r}/composer.json")],
                              COMPONENT_WORKFLOWS + UMBRELLA_WORKFLOWS)

    # Composer and the Codecov CLI are fixed releases; images run by digest wherever they appear.
    COMPOSER = re.compile(r"composer:(\d+\.\d+\.\d+)@sha256:([0-9a-f]{64})")
    composer_specs = set()
    codecov_versions = set()
    for wf in COMPONENT_WORKFLOWS + UMBRELLA_WORKFLOWS:
        lines = read(wf).splitlines()
        for n, line in enumerate(lines, 1):
            tools = re.match(r"\s+tools:\s*(.+?)\s*$", line)
            if tools and "composer" in tools.group(1):
                spec = next((t.strip() for t in tools.group(1).split(",") if t.strip().startswith("composer")), "")
                if not COMPOSER.fullmatch(spec):
                    problems.append((wf, "composer", f"line {n}: {spec!r} is not composer:X.Y.Z@sha256:<hash>"))
                else:
                    composer_specs.add(spec)
            if re.search(r"uses:\s*codecov/codecov-action@", line):
                given = re.findall(r"^\s+version:\s*['\"]?(\S+?)['\"]?\s*$", "\n".join(step_lines(lines, n)), re.MULTILINE)
                if len(given) != 1 or not re.fullmatch(r"v\d+\.\d+\.\d+", given[0]):
                    problems.append((wf, "codecov", f"line {n}: the CLI version is {given or 'unset (latest)'}, needs vX.Y.Z"))
                else:
                    codecov_versions.add(given[0])
            job_container = re.match(r" {4}container:\s*(\S+)\s*$", line)
            if job_container and not DIGEST.search(job_container.group(1).strip("'\"")):
                problems.append((wf, "images", f"line {n}: container {job_container.group(1)} is not pinned by digest"))
            docker_cli = re.search(r"\bdocker\s+(?:run|pull)\b", line)
            if docker_cli and "@sha256:" not in line:
                problems.append((wf, "images", f"line {n}: docker {line.strip()[:60]!r} names no digest"))
    if len(composer_specs) > 1:
        problems.append(("workflows", "composer", f"{len(composer_specs)} different Composer pins"))

    if "--online" in argv:
        def fetch(url, headers=(), head=False):
            """curl, not urllib: it uses the system's trust store (python.org's macOS build ships none)."""
            args = ["curl", "-fsSL", "--max-time", "30"] + (["-I"] if head else [])
            for header in headers:
                args += ["-H", header]
            done = subprocess.run(args + [url], capture_output=True, text=True, timeout=60)
            return done.returncode, done.stdout

        pins = set()
        for wf in COMPONENT_WORKFLOWS + UMBRELLA_WORKFLOWS:
            pins.update(re.findall(r"uses:\s*([\w.-]+/[\w.-]+)[\w./-]*@([0-9a-f]{40})\s+#\s*(v?\d+\.\d+\.\d+)", read(wf)))
        for repo, sha, version in sorted(pins):
            out = subprocess.run(["git", "ls-remote", f"https://github.com/{repo}.git", f"refs/tags/{version}",
                                  f"refs/tags/{version}^{{}}"], capture_output=True, text=True, timeout=60).stdout.split("\n")
            refs = dict(reversed(l.split("\t")) for l in out if "\t" in l)
            commit = refs.get(f"refs/tags/{version}^{{}}", refs.get(f"refs/tags/{version}"))
            if commit != sha:
                problems.append((repo, "online pin", f"{version} is {commit or 'missing'}, the workflows pin {sha[:12]}"))
        _, body = fetch(f"https://github.com/igor-php/igor-php/releases/download/v{igor_pin}/checksums.txt")
        published = {line.strip() for line in body.splitlines()}
        for platform, digest in igor_archives.items():
            if f"{digest}  igor-php_{igor_pin}_{platform}.tar.gz" not in published:
                problems.append((".igor-sha256", "online igor", f"checksums.txt does not list {digest[:12]}… for {platform}"))
        mago_version, mago_sums = mago_pins(ROOT)
        _, body = fetch(f"https://api.github.com/repos/carthage-software/mago/releases/tags/{mago_version}")
        digests = {asset["name"]: asset.get("digest") for asset in json.loads(body or "{}").get("assets", [])}
        for platform, digest in mago_sums.items():
            served = digests.get(f"mago-{mago_version}-{platform}.tar.gz")
            if served != f"sha256:{digest}":
                problems.append((MAGO_RUNNER, "online mago", f"GitHub gives {served or 'no digest'} for {platform}, the runner pins {digest[:12]}…"))
        for spec in composer_specs:
            version, digest = COMPOSER.fullmatch(spec).groups()
            _, body = fetch(f"https://getcomposer.org/download/{version}/composer.phar.sha256sum")
            if (body.split() or [""])[0] != digest:
                problems.append(("workflows", "online composer", f"getcomposer.org lists another hash for {version}"))
        for wf in COMPONENT_WORKFLOWS:
            image = re.search(r"version:\s*(\d+\.\d+\.\d+)@(sha256:[0-9a-f]{64})", read(wf))
            if image:
                tag, digest = image.groups()
                _, body = fetch("https://ghcr.io/token?scope=repository:trufflesecurity/trufflehog:pull")
                token = json.loads(body or "{}").get("token", "")
                accept = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"
                _, headers = fetch(f"https://ghcr.io/v2/trufflesecurity/trufflehog/manifests/{tag}",
                                   [f"Authorization: Bearer {token}", f"Accept: {accept}"], head=True)
                served = (re.findall(r"(?im)^docker-content-digest:\s*(\S+)", headers) or [None])[-1]
                if served != digest:
                    problems.append((wf, "online image", f"trufflehog:{tag} resolves to {served}, the workflow pins {digest[:19]}…"))
                break
        for version in codecov_versions:
            code, _ = fetch(f"https://cli.codecov.io/{version}/linux/codecov", head=True)
            if code != 0:
                problems.append(("workflows", "online codecov", f"cli.codecov.io has no {version} (curl exit {code})"))
        print(f"online: {len(pins)} action pins, igor {igor_pin}, {len(composer_specs)} Composer pin(s), "
              f"{len(codecov_versions)} Codecov CLI version(s) checked")
    for wf in COMPONENT_WORKFLOWS:
        if not re.search(r"^permissions:\n  contents: read\n", read(wf), re.MULTILINE):
            problems.append((wf, "permissions", "no top-level read-only permissions block"))

    # The PHP floor: no release before the one of .php-floor installs or runs (S-B1-07, S-A03-04).
    problems += php_floor_problems(ROOT, [TEMPLATE] + libraries + [r for r in MAGO_APPS if exists(f"{r}/composer.json")],
                                   COMPONENT_WORKFLOWS + [".github/workflows/umbrella-ci.yml"])

    # One security policy with a private channel, the same file in every library (S-B1-08).
    tpl_security = read(f"{TEMPLATE}/SECURITY.md") if exists(f"{TEMPLATE}/SECURITY.md") else ""
    for needed in ("security@eightyfour.ovh", "Report a vulnerability", "within 48 hours", "## Supported versions"):
        if needed not in tpl_security:
            problems.append((f"{TEMPLATE}/SECURITY.md", "security", f"the policy does not state {needed!r}"))
    for c in libraries:
        if not exists(f"{c}/SECURITY.md") or read(f"{c}/SECURITY.md") != tpl_security:
            problems.append((f"{c}/SECURITY.md", "security", "differs from component-template's policy"))
    skeleton_security = read("skeleton/SECURITY.md") if exists("skeleton/SECURITY.md") else ""
    for needed in ("security@eightyfour.ovh", "Report a vulnerability", "sous 48 heures"):
        if needed not in skeleton_security:
            problems.append(("skeleton/SECURITY.md", "security", f"the French policy does not state {needed!r}"))

    # umbrella-ci must gate every library component.
    umbrella_ci = read(".github/workflows/umbrella-ci.yml")
    filter_block = re.search(r"filters: \|\n(.*?)\n\n", umbrella_ci, re.DOTALL)
    filtered = set(re.findall(r"^\s+([\w-]+):\s+'", filter_block.group(1), re.MULTILINE)) if filter_block else set()
    for c in libraries:
        if c not in filtered:
            problems.append(("umbrella-ci", "filter", f"'{c}' is not in the dorny/paths-filter list"))

    # D15: a tag push runs the release wave's DRY run; LIVE only from a dispatch with dry_run=false.
    problems += [(RELEASE_WAVE, "dry run", detail) for detail in release_wave_problems(read(RELEASE_WAVE))]

    # GW-09: the gateway's FrankenPHP, Composer, Redis and PostgreSQL images are the skeleton's.
    gateway_problems, notes = gateway_pin_problems(ROOT)
    problems += gateway_problems

    # umbrella workflows use the same action versions as the component template.
    tpl_actions = action_versions(tpl_workflow)
    for wf in (".github/workflows/umbrella-ci.yml", ".github/workflows/release-wave.yml"):
        for action, version in action_versions(read(wf)).items():
            if action in tpl_actions and version != tpl_actions[action]:
                problems.append((wf, "actions", f"{action}@{version}, template uses @{tpl_actions[action]}"))

    print(f"ci:check — {len(libraries)} library components against {TEMPLATE} (igor pin {igor_pin})")
    for note in notes:
        print(f"  {DIM}· {note}{RST}")
    if not problems:
        print(f"{GRN}✓ no drift{RST}")
        return 0
    for where, kind, detail in problems:
        print(f"  {RED}✗{RST} {where:<22} {kind:<12} {detail}")
    print(f"{RED}✗ {len(problems)} drift finding(s){RST}")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
