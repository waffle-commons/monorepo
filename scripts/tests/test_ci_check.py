"""Tests for two rules of scripts/ci-check.py (`wfl ci:check`): D15 and GW-09.

  * dry run (D15, decided 2026-12-05): release-wave.yml as committed passes, and each way back to a LIVE tag
    push is reported: the old DRY_RUN expression, a run-name on another condition, a dispatch input that
    defaults to LIVE, a checkout that is not refs/tags/<tag>, and a fan-out script whose re-check is missing,
    comes after its first network call, or lets another pair through;
  * gateway pin (GW-09): the EcoShield gateway's FrankenPHP, Composer, Redis and PostgreSQL images are the
    skeleton's, tag and digest, in a temporary umbrella; no gateway checkout, or a kind it never names, is a
    note, never a finding.

stdlib unittest; no Docker, no network. Run: python3 -m unittest discover -s scripts/tests (wfl ai:check runs it too)
"""
from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / 'ci-check.py'
RELEASE_WAVE = SCRIPT.parent.parent / '.github' / 'workflows' / 'release-wave.yml'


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
