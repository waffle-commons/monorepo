"""Tests for bench/scripts/engine-images.sh: run b's images come from the recorded commits, and from nothing else.

  * Engine A's build context holds the skeleton and the packages its committed composer.json requires, never a
    working-tree change nor another submodule: without the packages, its image would measure a released framework;
  * a Symfony engine takes the app bootstrap-symfony.sh generated, without its var/, and is refused when it is missing;
  * each image carries the umbrella's commit, is checked and is recorded; only the Symfony app's own .env files pass.

stdlib unittest, throwaway git repositories, a stub docker on PATH (test_workspace_image.py); no Docker, no network.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_workspace_image import DOCKER_STUB, GIT_ENV, SCRIPTS, commit, git  # noqa: E402

# Each engine's context, kept apart: the stub of the workspace's test keeps one.
STUB = DOCKER_STUB.replace("(state / 'context.json')", "(state / f\"context-{argv[argv.index('-t') + 1]}.json\")") \
    .replace("""    (state / 'app.txt').write_text((context / 'workspace' / 'app.txt').read_text())\n""", '')


class EngineImagesTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name).resolve()
        self.umbrella = self.tmp / 'umbrella'
        composer = {'require': {'php': '^8.5', 'waffle-commons/contracts': 'self.version',
                                'waffle-commons/utils': 'self.version'},
                    'require-dev': {'waffle-commons/openapi': 'self.version'}}
        self.shas = {}
        for name in ('skeleton', 'contracts', 'utils', 'openapi', 'workspace'):
            (self.umbrella / name).mkdir(parents=True)
            git(self.umbrella / name, 'init', '-q', '-b', 'main')
            self.shas[name] = commit(self.umbrella / name, {
                'composer.json': json.dumps(composer), 'src/App.php': 'v1\n',
            } if name == 'skeleton' else {f'src/{name}.php': 'v1\n'})
        git(self.umbrella, 'init', '-q', '-b', 'main')
        for name, sha in self.shas.items():
            git(self.umbrella, 'update-index', '--add', '--cacheinfo', f'160000,{sha},{name}')
        self.sha = commit(self.umbrella, {
            '.gitignore': 'symfony-app*\n', 'bench/docker-compose.bench.yml': 'services: {}\n',
            'bench/engines/waffle/Dockerfile': 'FROM scratch\n',
            'bench/engines/symfony-worker/Dockerfile': 'FROM scratch\n'})
        (self.umbrella / 'bench' / 'scripts').mkdir(parents=True)
        shutil.copy(SCRIPTS / 'clean-export.py', self.umbrella / 'bench' / 'scripts')
        self.app = self.umbrella / 'bench' / 'engines' / 'symfony-app-secured'
        for name in ('composer.lock', '.env', 'vendor/autoload.php', 'var/cache/prod/App.php'):
            (self.app / name).parent.mkdir(parents=True, exist_ok=True)
            (self.app / name).write_text('')
        (self.tmp / 'bin').mkdir()
        (self.tmp / 'bin' / 'docker').write_text(STUB)
        (self.tmp / 'bin' / 'docker').chmod(0o755)
        self.out = self.tmp / 'export'

    def build(self, *arguments: str, **extra: str) -> subprocess.CompletedProcess:
        env = {**os.environ, **GIT_ENV, 'WAFFLE_UMBRELLA': str(self.umbrella), 'STUB_STATE': str(self.tmp),
               'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', **extra}
        return subprocess.run(['bash', str(SCRIPTS / 'engine-images.sh'), *arguments], capture_output=True, text=True,
                              env=env, timeout=60)

    def context(self, engine: str) -> list[str]:
        return json.loads((self.tmp / f'context-waffle-bench-{engine}.json').read_text())

    def calls(self) -> list[list[str]]:
        log = self.tmp / 'calls.jsonl'
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []

    def test_engine_a_is_built_from_the_recorded_skeleton_and_its_packages(self) -> None:
        (self.umbrella / 'utils' / 'src' / 'utils.php').write_text('v2, not committed\n')
        done = self.build(str(self.out), 'engine-a')
        self.assertEqual(0, done.returncode, done.stderr)
        context = self.context('engine-a')
        for present in ('skeleton/composer.json', 'contracts/src/contracts.php', 'utils/src/utils.php'):
            self.assertIn(present, context)
        self.assertEqual([], [path for path in context if path.startswith(('workspace/', 'openapi/'))])
        self.assertEqual('v1\n', (self.out / 'umbrella' / 'utils' / 'src' / 'utils.php').read_text())

        build = next(call for call in self.calls() if call[0] == 'build')
        self.assertIn(f'io.waffle-commons.umbrella={self.sha}', build)
        self.assertIn(f'org.opencontainers.image.revision={self.shas["skeleton"]}', build)
        self.assertEqual('clean', json.loads((self.out / 'engine-a-image.json').read_text())['result'])

    def test_run_b_s_pair_is_the_default_and_the_symfony_app_leaves_its_var_behind(self) -> None:
        done = self.build(str(self.out), STUB_IMAGE_FILE='app/public/index.php')
        self.assertEqual(0, done.returncode, done.stderr)
        built = [call[call.index('-t') + 1] for call in self.calls() if call[0] == 'build']
        self.assertEqual(['waffle-bench-engine-a', 'waffle-bench-engine-d'], built)
        app = [path for path in self.context('engine-d') if path.startswith('engines/symfony-app-secured/')]
        self.assertIn('engines/symfony-app-secured/vendor/autoload.php', app)
        self.assertEqual([], [path for path in app if '/var/' in path])

    def test_only_the_symfony_app_s_own_env_files_are_accepted(self) -> None:
        self.assertEqual(0, self.build(str(self.out), 'engine-d', STUB_IMAGE_FILE='app/.env').returncode)
        refused = self.build(str(self.tmp / 'second'), 'engine-d', STUB_IMAGE_FILE='app/.env.local')
        self.assertNotEqual(0, refused.returncode)
        self.assertIn('/app/.env.local', refused.stdout)
        self.assertNotEqual(0, self.build(str(self.tmp / 'third'), 'engine-a', STUB_IMAGE_FILE='app/.env').returncode)

    def test_a_missing_app_an_unknown_engine_or_an_existing_folder_builds_nothing(self) -> None:
        missing = self.build(str(self.out), 'engine-a', 'engine-c')
        self.assertNotEqual(0, missing.returncode)
        self.assertIn('bootstrap-symfony.sh', missing.stderr)
        self.assertFalse(self.out.exists())
        self.assertEqual(2, self.build(str(self.out), 'engine-e').returncode)
        self.out.mkdir()
        self.assertNotEqual(0, self.build(str(self.out)).returncode)
        self.assertEqual([], [call for call in self.calls() if call[0] == 'build'])


if __name__ == '__main__':
    unittest.main()
