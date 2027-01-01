"""Tests for five rules of scripts/ci-check.py (`wfl ci:check`): D15, GW-09, the igor and Mago runners, the PHP floor.

  * dry run (D15, decided 2026-12-05): release-wave.yml as committed passes, and each way back to a LIVE tag
    push is reported: the old DRY_RUN expression, a run-name on another condition, a dispatch input that
    defaults to LIVE, a checkout that is not refs/tags/<tag>, and a fan-out script whose re-check is missing,
    comes after its first network call, or lets another pair through;
  * gateway pin (GW-09): the EcoShield gateway's FrankenPHP, Composer, Redis and PostgreSQL images are the
    skeleton's, tag and digest, in a temporary umbrella; no gateway checkout, or a kind it never names, is a
    note, never a finding;
  * igor runner: .igor-version, .igor-sha256, scripts/igor-pinned.sh and every repository's copy pin one release,
    and `composer igor` runs that copy, never the bootstrapper. The umbrella's own files are checked as committed;
  * mago runner: scripts/mago-pinned.sh and every repository's copy pin one release, no Composer script and no
    workflow runs vendor/bin/mago, and each lock has that release;
  * php floor: every composer.json requires the PHP release of .php-floor, and the CI asserts it.

stdlib unittest; no Docker, no network. Run: python3 -m unittest discover -s scripts/tests (wfl ai:check runs it too)
"""
from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / 'ci-check.py'
UMBRELLA = SCRIPT.parent.parent
RELEASE_WAVE = UMBRELLA / '.github' / 'workflows' / 'release-wave.yml'


def load_module():
    spec = importlib.util.spec_from_file_location('ci_check', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ci_check = load_module()


class ReleaseWaveD15Test(unittest.TestCase):
    def setUp(self) -> None:
        self.text = RELEASE_WAVE.read_text(encoding='utf-8')

    def mutated(self, old: str, new: str) -> str:
        """The workflow with old (which must occur exactly once) replaced: a test whose anchor moved fails loudly."""
        self.assertEqual(self.text.count(old), 1, f'anchor not found exactly once: {old!r}')
        return self.text.replace(old, new)

    def problems(self, text: str) -> str:
        return '\n'.join(ci_check.release_wave_problems(text))

    def test_the_committed_workflow_keeps_d15(self) -> None:
        self.assertEqual(ci_check.release_wave_problems(self.text), [])

    def test_the_pre_d15_expression_that_ran_a_tag_push_live_is_reported(self) -> None:
        text = self.mutated(ci_check.D15_DRY_RUN,
                            "${{ (github.event_name == 'workflow_dispatch' && inputs.dry_run) && 'true' || 'false' }}")
        self.assertIn('DRY_RUN is', self.problems(text))

    def test_a_run_name_on_another_condition_is_reported(self) -> None:
        text = self.mutated("github.event.inputs.dry_run == 'false') && '(LIVE)'", "!inputs.dry_run) && '(LIVE)'")
        self.assertIn('run-name', self.problems(text))

    def test_a_dispatch_input_that_defaults_to_live_is_reported(self) -> None:
        text = self.mutated('        default: true', '        default: false')
        self.assertIn('does not default to true', self.problems(text))

    def test_a_checkout_by_bare_name_is_reported(self) -> None:
        text = self.mutated('ref: refs/tags/${{', 'ref: ${{')
        self.assertIn('refs/tags/<tag>', self.problems(text))

    def test_a_missing_recheck_is_reported(self) -> None:
        text = self.mutated('            true:*|false:workflow_dispatch) ;;\n', '')
        self.assertIn('does not re-check DRY_RUN', self.problems(text))

    def test_a_recheck_after_the_first_network_call_is_reported(self) -> None:
        text = self.mutated('          # ---- D15: LIVE only from a dispatch (fail closed)',
                            '          gh api user >/dev/null\n          # ---- D15: LIVE only from a dispatch (fail closed)')
        self.assertIn('before its first network call', self.problems(text))

    def test_a_recheck_that_lets_another_pair_through_is_reported(self) -> None:
        text = self.mutated('Refusing to fan out."\n              exit 1 ;;', 'Refusing to fan out."\n              ;;')
        self.assertIn('does not stop the run', self.problems(text))


SKELETON_DOCKERFILE = """\
ARG FRANKENPHP_IMAGE=dunglas/frankenphp:1.13.6-php8-trixie@sha256:aaaa
FROM ${FRANKENPHP_IMAGE} AS base
COPY --from=composer:2.11.2@sha256:bbbb /usr/bin/composer /usr/bin/composer
FROM base AS prod
"""
SKELETON_COMPOSE = """\
services:
  waffle-redis:
    image: redis:7-alpine@sha256:cccc
  waffle-db:
    image: "postgres:17-alpine@sha256:dddd"
"""
# The same images, spelled with Docker Hub's prefixes, a compose default and a trailing comment.
GATEWAY_DOCKERFILE = """\
FROM --platform=linux/amd64 docker.io/dunglas/frankenphp:1.13.6-php8-trixie@sha256:aaaa AS base
COPY --link --from=docker.io/library/composer:2.11.2@sha256:bbbb /usr/bin/composer /usr/bin/composer
ARG IGNORED=redis:6@sha256:ffff
"""
GATEWAY_COMPOSE = """\
services:
  redis:
    image: ${REDIS_IMAGE:-redis:7-alpine@sha256:cccc}
"""
GATEWAY_LAB = """\
services:
  db:
    image: postgres:17-alpine@sha256:dddd # the skeleton's pin
"""


class IgorRunnerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in ('.igor-version', '.igor-sha256', ci_check.IGOR_RUNNER):
            self.write(name, (UMBRELLA / name).read_text(encoding='utf-8'))
        self.runner = (UMBRELLA / ci_check.IGOR_RUNNER).read_text(encoding='utf-8')
        self.repository('cache', self.runner)
        self.repository('skeleton', self.french(self.runner))

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')

    def repository(self, name: str, runner: str, script: str = 'bash scripts/igor-pinned.sh .') -> None:
        self.write(f'{name}/composer.json', json.dumps({'scripts': {'igor': script}}))
        self.write(f'{name}/{ci_check.IGOR_RUNNER}', runner)

    @staticmethod
    def french(text: str) -> str:
        """The runner as a template app carries it: other comments, other messages, the same commands."""
        text = re.sub(r'^#(?!!).*$', '# En français.', text, flags=re.MULTILINE)
        return re.sub(r'\b(note|fail) "[^"]*"', r'\1 "Un message en français : $VERSION"', text)

    def problems(self) -> str:
        return '\n'.join(f'{where}: {detail}' for where, _, detail
                         in ci_check.igor_problems(str(self.root), ['cache'], ['skeleton']))

    def test_the_committed_runner_pins_the_umbrellas_release(self) -> None:
        self.assertEqual(ci_check.igor_problems(str(UMBRELLA), [], []), [])

    def test_equal_copies_pass_and_an_app_may_write_french(self) -> None:
        self.assertEqual(self.problems(), '')

    def test_a_library_copy_that_differs_by_a_comment_is_reported(self) -> None:
        self.repository('cache', self.runner + '# local note\n')
        self.assertIn('cache/scripts/igor-pinned.sh: differs', self.problems())

    def test_an_app_copy_whose_commands_differ_is_reported(self) -> None:
        self.repository('skeleton', self.french(self.runner).replace('[ "$got" = "$sha256" ] ||', 'true ||'))
        self.assertIn('skeleton/scripts/igor-pinned.sh: its commands differ', self.problems())

    def test_a_missing_copy_is_reported(self) -> None:
        (self.root / 'cache' / ci_check.IGOR_RUNNER).unlink()
        self.assertIn('cache/scripts/igor-pinned.sh: missing', self.problems())

    def test_a_copy_that_git_ignores_is_reported(self) -> None:
        subprocess.run(['git', 'init', '-q', str(self.root / 'cache')], check=True)
        self.write('cache/.gitignore', 'scripts/\n')
        self.assertIn('cache/scripts/igor-pinned.sh: ignored by git', self.problems())
        self.write('cache/.gitignore', 'scripts/*\n!scripts/igor-pinned.sh\n')
        self.assertEqual(self.problems(), '')

    def test_a_composer_script_that_runs_the_bootstrapper_is_reported(self) -> None:
        self.repository('cache', self.runner, 'vendor/bin/igor-php .')
        self.assertIn("cache/composer.json: scripts.igor is 'vendor/bin/igor-php .'", self.problems())

    def test_the_gateway_runs_the_pinned_auditor_like_the_other_applications(self) -> None:
        self.assertEqual(ci_check.IGOR_APPS, ('skeleton', 'workspace', 'academy/sandbox', ci_check.GATEWAY))

    def test_a_runner_with_another_sum_or_version_is_reported(self) -> None:
        pinned = re.search(r"sha256='([0-9a-f]{64})'", self.runner)
        assert pinned is not None
        self.write(ci_check.IGOR_RUNNER, self.runner.replace(pinned.group(1), 'f' * 64))
        self.assertIn('scripts/igor-pinned.sh: its sums are not those of .igor-sha256', self.problems())
        self.write('.igor-version', '9.9.9\n')
        self.assertIn('scripts/igor-pinned.sh: pins', self.problems())

    def test_a_sum_file_without_one_of_the_platforms_is_reported(self) -> None:
        lines = (UMBRELLA / '.igor-sha256').read_text(encoding='utf-8').splitlines()
        self.write('.igor-sha256', '\n'.join(lines[1:]) + '\n')
        self.assertIn('.igor-sha256: needs one checksums.txt line', self.problems())


class MagoRunnerTest(unittest.TestCase):
    WORKFLOW = 'ci.yml'

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.runner = (UMBRELLA / ci_check.MAGO_RUNNER).read_text(encoding='utf-8')
        self.version = ci_check.mago_pins(str(UMBRELLA))[0]
        self.write(ci_check.MAGO_RUNNER, self.runner)
        self.repository('cache', self.runner)
        self.repository('skeleton', IgorRunnerTest.french(self.runner))
        self.write(self.WORKFLOW, '# vendor/bin/mago downloads its program unchecked\nrun: bash scripts/mago-pinned.sh lint\n')

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')

    def repository(self, name: str, runner: str, linter: str = 'bash scripts/mago-pinned.sh lint', locked: str | None = None) -> None:
        self.write(f'{name}/composer.json', json.dumps({'scripts': {'linter': linter, 'mago': ['@linter']}}, indent=4))
        self.write(f'{name}/composer.lock', json.dumps({'packages': [], 'packages-dev': [
            {'name': 'carthage-software/mago', 'version': locked or self.version}]}))
        self.write(f'{name}/{ci_check.MAGO_RUNNER}', runner)

    def problems(self) -> str:
        return '\n'.join(f'{where}: {detail}' for where, _, detail
                         in ci_check.mago_problems(str(self.root), ['cache'], ['skeleton'], [self.WORKFLOW]))

    def test_the_committed_runner_pins_one_release_for_every_platform(self) -> None:
        version, sums = ci_check.mago_pins(str(UMBRELLA))
        self.assertRegex(version, r'^\d+\.\d+\.\d+$')
        self.assertEqual(sorted(sums), ci_check.MAGO_PLATFORMS)
        self.assertEqual(len(set(sums.values())), len(sums))

    def test_equal_copies_pass_and_an_app_may_write_french(self) -> None:
        self.assertEqual(self.problems(), '')

    def test_a_missing_or_altered_copy_is_reported(self) -> None:
        self.repository('skeleton', IgorRunnerTest.french(self.runner).replace('[ "$got" = "$sha256" ] ||', 'true ||'))
        (self.root / 'cache' / ci_check.MAGO_RUNNER).unlink()
        self.assertIn('cache/scripts/mago-pinned.sh: missing', self.problems())
        self.assertIn('skeleton/scripts/mago-pinned.sh: its commands differ', self.problems())

    def test_a_composer_script_or_a_workflow_that_runs_the_bootstrapper_is_reported(self) -> None:
        self.repository('cache', self.runner, linter='vendor/bin/mago lint')
        self.write(self.WORKFLOW, 'jobs:\n  run: vendor/bin/mago lint\n')
        self.assertIn('cache/composer.json: line 3: vendor/bin/mago', self.problems())
        self.assertIn('ci.yml: line 2: vendor/bin/mago', self.problems())

    def test_a_lock_with_another_release_is_reported_and_a_missing_lock_is_not(self) -> None:
        self.repository('cache', self.runner, locked='0.0.1')
        self.assertIn('cache/composer.lock: has Mago 0.0.1', self.problems())
        (self.root / 'cache/composer.lock').unlink()
        self.assertEqual(self.problems(), '')

    def test_a_runner_without_a_sum_or_with_two_versions_is_reported(self) -> None:
        for broken in (self.runner.replace("platform='x86_64-apple-darwin'", "platform='x86_64-apple-darwin' #"),
                       self.runner.replace(f"VERSION='{self.version}'", f"VERSION='{self.version}'\nVERSION='0.0.1'")):
            self.write(ci_check.MAGO_RUNNER, broken)
            self.assertIn('scripts/mago-pinned.sh: pins', self.problems())

    def test_the_labs_are_checked_too(self) -> None:
        self.assertEqual(ci_check.MAGO_APPS, (*ci_check.IGOR_APPS, 'academy/labs'))


class PhpFloorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / 'cache').mkdir()
        self.state('8.5.14', '^8.5.14', 'PHP_VERSION_ID >= 80514')

    def state(self, floor: str, php: str, assertion: str) -> None:
        (self.root / '.php-floor').write_text(floor + '\n', encoding='utf-8')
        (self.root / 'cache/composer.json').write_text(json.dumps({'require': {'php': php}}), encoding='utf-8')
        (self.root / 'ci.yml').write_text(f"php -r 'exit({assertion} ? 0 : 1);'\n", encoding='utf-8')

    def problems(self) -> list[str]:
        return [f'{where}: {detail}' for where, _, detail in ci_check.php_floor_problems(str(self.root), ['cache'], ['ci.yml'])]

    def test_the_floor_of_the_file_everywhere_passes(self) -> None:
        self.assertEqual(self.problems(), [])

    def test_a_repository_and_a_workflow_left_behind_are_reported(self) -> None:
        self.state('8.5.15', '^8.5.14', 'PHP_VERSION_ID >= 80514')
        self.assertEqual(self.problems(), ["cache/composer.json: require.php is '^8.5.14', .php-floor needs '^8.5.15'",
                                           'ci.yml: CI does not assert PHP_VERSION_ID >= 80515'])

    def test_a_file_that_names_no_release_is_reported(self) -> None:
        self.state('8.5', '^8.5', 'PHP_VERSION_ID >= 80500')
        self.assertEqual(self.problems(), [".php-floor: '8.5' is not a PHP release"])


class GatewayPinTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.write('skeleton/docker/Dockerfile', SKELETON_DOCKERFILE)
        self.write('skeleton/docker-compose.yml', SKELETON_COMPOSE)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')

    def gateway(self, lab: str | None = GATEWAY_LAB, compose: str = GATEWAY_COMPOSE) -> None:
        self.write(f'{ci_check.GATEWAY}/docker/Dockerfile', GATEWAY_DOCKERFILE)
        self.write(f'{ci_check.GATEWAY}/docker-compose.yml', compose)
        if lab is not None:
            self.write(f'{ci_check.GATEWAY}/docker-compose.lab.yml', lab)

    def test_no_gateway_checkout_is_a_note(self) -> None:
        problems, notes = ci_check.gateway_pin_problems(str(self.root))
        self.assertEqual(problems, [])
        self.assertEqual(len(notes), 1)
        self.assertIn('skipped', notes[0])

    def test_the_same_images_pass_however_they_are_spelled(self) -> None:
        self.gateway()
        self.assertEqual(ci_check.gateway_pin_problems(str(self.root)), ([], []))

    def test_a_drifted_digest_is_reported_at_its_line(self) -> None:
        self.gateway(lab=GATEWAY_LAB.replace('sha256:dddd', 'sha256:eeee'))
        problems, _ = ci_check.gateway_pin_problems(str(self.root))
        self.assertEqual(len(problems), 1)
        where, rule, detail = problems[0]
        self.assertEqual(where, f'{ci_check.GATEWAY}/docker-compose.lab.yml:3')
        self.assertEqual(rule, 'gateway pin')
        self.assertIn('PostgreSQL postgres:17-alpine@sha256:eeee', detail)
        self.assertIn('the skeleton pins postgres:17-alpine@sha256:dddd', detail)

    def test_a_tag_without_its_digest_is_drift(self) -> None:
        self.gateway(compose='services:\n  redis:\n    image: redis:7-alpine\n')
        problems, _ = ci_check.gateway_pin_problems(str(self.root))
        self.assertEqual([p[0] for p in problems], [f'{ci_check.GATEWAY}/docker-compose.yml:3'])

    def test_a_kind_the_gateway_never_names_is_a_note(self) -> None:
        self.gateway(lab=None)
        problems, notes = ci_check.gateway_pin_problems(str(self.root))
        self.assertEqual(problems, [])
        self.assertEqual(notes, ['gateway pins: the gateway names no PostgreSQL image, not compared (GW-09)'])

    def test_a_skeleton_with_two_pins_of_one_kind_is_a_finding(self) -> None:
        self.write('skeleton/docker-compose.test.yml', 'services:\n  r:\n    image: redis:7-alpine@sha256:9999\n')
        self.gateway()
        problems, _ = ci_check.gateway_pin_problems(str(self.root))
        self.assertEqual(len(problems), 1)
        self.assertEqual(problems[0][0], 'skeleton')
        self.assertIn('2 Redis images', problems[0][2])


class ImageReferenceTest(unittest.TestCase):
    def test_split_image_drops_docker_hub_prefixes_and_keeps_a_registry_port(self) -> None:
        self.assertEqual(ci_check.split_image('docker.io/library/redis:7-alpine@sha256:ab'),
                         ('redis', '7-alpine', 'sha256:ab'))
        self.assertEqual(ci_check.split_image('localhost:5000/team/app'), ('localhost:5000/team/app', '', ''))

    def test_expand_reads_values_then_defaults_and_leaves_unknown_names(self) -> None:
        self.assertEqual(ci_check.expand('${A:-x}/${B}/$C', {'B': 'y'}), 'x/y/$C')

    def test_args_below_the_first_image_are_not_expanded(self) -> None:
        refs = ci_check.image_refs('docker/Dockerfile', 'FROM a:1\nARG V=b:2\nFROM ${V}\n')
        self.assertEqual(refs, [(1, 'a:1'), (3, '${V}')])


if __name__ == '__main__':
    unittest.main()
