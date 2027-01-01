"""Tests for scripts/claude/settings-apply.py (`wfl ai:settings`): the hardened Claude Code settings.

Two parts:
  * the merge: existing rules stay, the hardened ones are added, the retired allow rules go, a second run changes
    nothing, and a dry run writes nothing (the script runs in a temporary umbrella);
  * what the merged rules decide for a command, through a port of the Bash rule grammar for one simple command:
    only `*` is a wildcard and it matches spaces; a trailing ` *` also matches the bare command when it is the
    rule's only `*`; deny wins over ask, and ask over allow. Claude Code also splits compound commands and strips
    some wrappers; these cases are single commands, so the port is enough to pin what each rule is for.

stdlib unittest; no Docker, no network. Run: python3 -m unittest discover -s scripts/tests (wfl ai:check runs it too)
"""
from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / 'claude' / 'settings-apply.py'
REAL_TEAM = SCRIPT.parent.parent.parent / '.claude' / 'settings.json'


def load_module():
    spec = importlib.util.spec_from_file_location('settings_apply', SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


apply = load_module()

FLOATING = [
    'Bash(docker exec -w /waffle-commons/* waffle-dev composer *)',
    'Bash(docker exec -it -w /waffle-commons/* waffle-dev composer *)',
    'Bash(docker exec -w /waffle-commons/* waffle-dev vendor/bin/*)',
    'Bash(docker exec -w /waffle-commons waffle-dev php scripts/*)',
]
FIXTURE = {
    'permissions': {
        'allow': FLOATING + [
            'Bash(rg *)',
            'Bash(cat *)',
            'Bash(sort *)',
            'Bash(uniq *)',
            'Bash(git diff *)',
            'Bash(git grep *)',
            'Bash(git fetch *)',
            'Bash(git config --get *)',
            'Bash(gh api *)',
            'Bash(gh workflow run)',
            'Bash(gh workflow run *)',
            'Bash(docker inspect *)',
            'Bash(my-own-tool *)',
        ],
        'ask': ['Bash(git update-ref *)'],
        'deny': ['Bash(sudo *)'],
    },
    'enabledPlugins': {'waffle-cockpit@waffle-commons': True},
}


def matches(body: str, command: str) -> bool:
    pattern = '.*'.join(re.escape(part) for part in body.split('*'))
    if re.fullmatch(pattern, command, re.DOTALL):
        return True
    return body.endswith(' *') and body.count('*') == 1 and command == body[:-2]


def decide(perms: dict, command: str) -> str | None:
    for key in ('deny', 'ask', 'allow'):
        for rule in perms.get(key, []):
            if rule.startswith('Bash(') and rule.endswith(')') and matches(rule[5:-1], command):
                return key
    return None


class MergeTest(unittest.TestCase):
    def test_existing_rules_stay_and_the_hardened_ones_are_added(self) -> None:
        after = apply.harden_team(FIXTURE)
        perms = after['permissions']
        self.assertIn('Bash(my-own-tool *)', perms['allow'])
        self.assertIn('Bash(sudo *)', perms['deny'])
        self.assertEqual(after['enabledPlugins'], FIXTURE['enabledPlugins'])
        for rule in apply.CONTROL_PLANE_ASK + apply.COMMAND_ASK:
            self.assertIn(rule, perms['ask'])
        for rule in apply.GIT_EDIT_DENY + apply.CREDENTIAL_DENY + apply.COMMAND_DENY + apply.SECRET_DENY:
            self.assertIn(rule, perms['deny'])
        self.assertEqual(perms['ask'].count('Bash(git update-ref *)'), 1, 'A rule already there is not repeated.')
        self.assertEqual(FIXTURE['permissions']['ask'], ['Bash(git update-ref *)'], 'The input is never modified.')

    def test_the_retired_allow_rules_go(self) -> None:
        allow = apply.harden_team(FIXTURE)['permissions']['allow']
        for rule in apply.RETIRED_ALLOW:
            self.assertNotIn(rule, allow)
        for rule in apply.CONTAINER_ALLOW:
            self.assertIn(rule, allow)

    def test_a_second_run_changes_nothing(self) -> None:
        once = apply.harden_team(FIXTURE)
        self.assertEqual(apply.harden_team(once), once)

    def test_every_rule_is_well_formed(self) -> None:
        perms = apply.harden_team({})['permissions']
        for key in ('allow', 'ask', 'deny'):
            for rule in perms[key]:
                self.assertRegex(rule, r'^[A-Za-z_][A-Za-z0-9_-]*(\(.+\))?$', rule)
                self.assertNotIn(':*', rule, f'{rule}: a `:*` makes the stars before it literal.')
        self.assertFalse(set(perms['allow']) & set(apply.RETIRED_ALLOW))

    def test_the_summary_counts_what_changes(self) -> None:
        after = apply.harden_team(FIXTURE)
        text = apply.summary(FIXTURE, after)
        self.assertIn(f"allow: +{len(apply.CONTAINER_ALLOW) + len(apply.COCKPIT_ALLOW) + len(apply.AUDIT_ALLOW)} "
                      f"-{len([r for r in FIXTURE['permissions']['allow'] if r in apply.RETIRED_ALLOW])}", text)


class ScriptTest(unittest.TestCase):
    """The script itself, in a temporary umbrella: it only ever touches the copy's settings."""

    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        (self.root / 'scripts' / 'claude').mkdir(parents=True)
        shutil.copy(SCRIPT, self.root / 'scripts' / 'claude' / 'settings-apply.py')
        (self.root / '.claude').mkdir()
        self.team = self.root / '.claude' / 'settings.json'
        self.team.write_text(json.dumps(FIXTURE, indent=2) + '\n')

    def run_script(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run([sys.executable, '-I', str(self.root / 'scripts' / 'claude' / 'settings-apply.py'), *args],
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def test_a_dry_run_shows_the_change_and_writes_nothing(self) -> None:
        before = self.team.read_text()
        done = self.run_script()
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('dry run: nothing written', done.stdout)
        self.assertRegex(done.stdout, r'(?m)^-\s+"Bash\(docker exec -w /waffle-commons/\* waffle-dev vendor/bin/\*\)"')
        self.assertEqual(self.team.read_text(), before)
        self.assertFalse((self.root / '.claude' / 'settings.local.json').exists())

    def test_write_applies_once(self) -> None:
        done = self.run_script('--write')
        self.assertEqual(done.returncode, 0, done.stdout)
        written = json.loads(self.team.read_text())
        self.assertEqual(written, apply.harden_team(FIXTURE))
        again = self.run_script('--write')
        self.assertIn('already up to date', again.stdout)
        self.assertEqual(json.loads(self.team.read_text()), written)


class DecisionTest(unittest.TestCase):
    """What the merged rules decide: 'deny', 'ask', 'allow', or None (Claude Code's default: a prompt)."""

    CASES = [
        # S-AG-04: the dev container's commands, pinned.
        ('docker exec -w /waffle-commons/auth waffle-dev composer tests', 'allow'),
        ('docker exec -w /waffle-commons/auth waffle-dev composer tests -- --filter=HostAllowList', 'allow'),
        ('docker exec -w /waffle-commons/academy/labs waffle-dev composer mago', 'allow'),
        ('docker exec -w /waffle-commons/pipeline waffle-dev composer update waffle-commons/utils', 'allow'),
        ('docker exec -w /waffle-commons/auth waffle-dev vendor/bin/phpunit --filter Foo', 'allow'),
        ('docker exec -w /waffle-commons waffle-dev php scripts/coverage-gaps.php auth', 'allow'),
        ('docker exec -w /waffle-commons/auth waffle-postgres psql -c x waffle-dev composer tests', 'deny'),
        ('docker exec -w /waffle-commons/auth -u root waffle-dev composer tests', 'deny'),
        ('docker exec -w /waffle-commons/auth waffle-dev composer run-script anything', None),
        ('docker exec -w /waffle-commons/auth waffle-dev vendor/bin/anything', None),
        # Mago and igor-php through the launchers that check the program first, never as they come.
        ('docker exec -w /waffle-commons/auth waffle-dev bash scripts/mago-pinned.sh lint src/A.php', 'allow'),
        ('docker exec -w /waffle-commons/auth waffle-dev bash scripts/igor-pinned.sh .', 'allow'),
        ('docker exec -w /waffle-commons/auth waffle-dev bash scripts/anything.sh', None),
        ('docker exec -w /waffle-commons/auth waffle-dev vendor/bin/mago lint', None),
        ('docker exec -w /waffle-commons/auth waffle-dev vendor/bin/igor-php .', None),
        ('docker exec -w /waffle-commons waffle-dev php scripts/../tmp/x.php', None),
        ('docker exec -it -w /waffle-commons/auth waffle-dev composer tests', None),
        ('docker context use remote', 'deny'),
        # S-AG-06 and the gh plumbing.
        ('gh workflow run release-wave.yml -f tag=0.1.0-beta8 -f dry_run=false', 'ask'),
        ('gh workflow run', 'ask'),
        ('gh -R waffle-commons/monorepo workflow run release-wave.yml', 'ask'),
        ('gh alias set x "!rm -rf ."', 'ask'),
        ('gh api repos/waffle-commons/monorepo/releases --method POST', 'ask'),
        ('gh api repos/waffle-commons/monorepo/pulls', 'allow'),
        # docker inspect prints the environment.
        ('docker inspect waffle-postgres', 'ask'),
        ('docker compose -f workspace/docker-compose.yml exec waffle sh', 'ask'),
        # git configuration and plumbing.
        ('git config core.hooksPath /tmp/hooks', 'ask'),
        ('git -C /repo config core.fsmonitor "sh evil"', 'ask'),
        ('git config --unset-all core.hooksPath', 'ask'),
        ('git config --get core.hooksPath', 'allow'),
        ('git update-ref refs/tags/0.1.0-beta8 HEAD', 'ask'),
        ('git -C /repo send-pack origin main', 'ask'),
        ('git fetch origin +refs/tags/*:refs/tags/*', 'ask'),
        ('git fetch origin', 'allow'),
        ('git fetch --upload-pack="sh evil" origin', 'ask'),
        ('git diff --output=/tmp/x', 'ask'),
        ('git diff --stat', 'allow'),
        ('git grep -O vim needle', 'ask'),
        ('git grep -n needle', 'allow'),
        # S-AG-03: options that run a program or write a file.
        ('rg --pre ./decode needle', 'ask'),
        ('rg -n needle src', 'allow'),
        ('sort -o out.txt in.txt', 'ask'),
        ('sort -rn', 'allow'),
        ('uniq in.txt out.txt', 'ask'),
        ('uniq -c', 'allow'),
        ('watch -n1 date', 'ask'),
        ('flock /tmp/lock sh', 'ask'),
        # S-AG-05: the credential stores.
        ('cat ~/.config/gh/hosts.yml', 'deny'),
        ('cat ~/.npmrc', 'deny'),
        ('git credential fill', 'deny'),
        ('gh auth status -t', 'deny'),
        ('gh auth status --show-token', 'deny'),
        ('cat README.md', 'allow'),
        # S-AG-05 (2026-12-05): AWS, Composer and Docker keep a credential in the home folder too.
        ('cat ~/.aws/credentials', 'deny'),
        ('head -n 3 ~/.aws/config', 'deny'),
        ('rg -l . ~/.aws', 'deny'),
        ('rg -n key_id ~/.aws --hidden', 'deny'),
        ('cat ~/.composer/auth.json', 'deny'),
        ('cat ~/.config/composer/auth.json', 'deny'),
        ('jq .auths ~/.docker/config.json', 'deny'),
        ('cat composer.json', 'allow'),
        ('rg -n aws src', 'allow'),
        ('cat docker-compose.yml', 'allow'),
    ]

    def test_the_code_owners_are_asked_where_github_reads_them(self) -> None:
        ask = apply.harden_team(FIXTURE)['permissions']['ask']
        for rule in ('Edit(/CODEOWNERS)', 'Edit(/.github/CODEOWNERS)', 'Edit(/docs/CODEOWNERS)'):
            self.assertIn(rule, ask)
        self.assertNotIn('Edit(**/.github/CODEOWNERS)', apply.CONTROL_PLANE_ASK)

    def test_each_command_gets_its_decision(self) -> None:
        perms = apply.harden_team(FIXTURE)['permissions']
        for command, expected in self.CASES:
            with self.subTest(command=command):
                self.assertEqual(decide(perms, command), expected)

    @unittest.skipUnless(REAL_TEAM.exists(), 'no team settings in this checkout')
    def test_the_team_settings_agree_once_hardened(self) -> None:
        perms = apply.harden_team(json.loads(REAL_TEAM.read_text()))['permissions']
        for command, expected in [
            ('docker exec -w /waffle-commons/auth waffle-dev composer tests', 'allow'),
            ('docker exec -w /waffle-commons/auth waffle-postgres psql -c x waffle-dev composer tests', 'deny'),
            ('gh workflow run release-wave.yml -f tag=0.1.0-beta8 -f dry_run=false', 'ask'),
            ('docker inspect waffle-postgres', 'ask'),
            ('git config core.hooksPath /tmp/hooks', 'ask'),
            ('cat ~/.config/gh/hosts.yml', 'deny'),
        ]:
            with self.subTest(command=command):
                self.assertEqual(decide(perms, command), expected)


if __name__ == '__main__':
    unittest.main()
