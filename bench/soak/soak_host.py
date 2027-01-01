"""bench/soak/soak_host.py — where a soak's stack runs: this machine, or a client VM the generator drives over SSH.

On the measurement VMs (bench/VM-SETUP.md) soak.py runs on the generator, beside k6, and the stack on the client VM,
whose vCPUs belong to the subject alone. Every command for the stack then goes through SSH as one quoted string.
The commands share one connection, opened once and checked before each pass: a login per command would cost the
client a session, a dozen times a minute. When the network drops, the shared connection ends by itself within 45 s,
the pass fails (the harness reports it) and the next pass opens a new one.

Without a client, every command runs here, unchanged: a trial on one machine takes the same path.
"""
from __future__ import annotations

import shlex
import subprocess
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Callable

Runner = Callable[[list[str], float], tuple[int, str, str]]

CONTROL_PATH = '~/.ssh/waffle-soak-%C'
SSH_OPTIONS = (
    '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
    '-o', f'ControlPath={CONTROL_PATH}',
)


def quietly(command: list[str]) -> int:
    """Runs a command whose output nobody reads: a background SSH connection would keep a captured pipe open."""
    return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          timeout=60).returncode


@dataclass(frozen=True)
class Host:
    """The machine that runs the stack, and the run's directory on it."""

    directory: str
    ssh: str = ''

    @classmethod
    def of(cls, run_dir: Path, cfg: dict) -> 'Host':
        client = cfg.get('client') or {}
        return cls(client.get('dir') or str(run_dir), client.get('ssh', ''))

    @property
    def remote(self) -> bool:
        return self.ssh != ''

    def path(self, *parts: str) -> str:
        return str(PurePosixPath(self.directory, *parts))

    def command(self, command: list[str]) -> list[str]:
        """The command as this machine runs it: itself, or one SSH command that carries it quoted."""
        return ['ssh', *SSH_OPTIONS, self.ssh, shlex.join(command)] if self.remote else command

    def connect(self) -> None:
        """Opens the shared connection when none answers. A failure is not raised: the next command reports it."""
        if self.remote and quietly(['ssh', *SSH_OPTIONS, '-O', 'check', self.ssh]) != 0:
            quietly(['ssh', *SSH_OPTIONS, '-o', 'ControlMaster=yes', '-f', '-N', self.ssh])

    def disconnect(self) -> None:
        if self.remote:
            quietly(['ssh', *SSH_OPTIONS, '-O', 'exit', self.ssh])

    def send(self, run_dir: Path, names: tuple[str, ...], runner: Runner) -> None:
        """Copies folders of the run to its new directory on the client; an existing directory is refused."""
        if not self.remote:
            return
        parent, target = shlex.quote(str(PurePosixPath(self.directory).parent)), shlex.quote(self.directory)
        code, _, err = runner(self.command(['sh', '-c', f'mkdir -p -- {parent} && mkdir -m 700 -- {target}']), 60)
        if code != 0:
            raise OSError(f'{self.ssh}:{self.directory} cannot be created (a run is never overwritten): {err.strip()}')
        code, _, err = runner(['rsync', '-a', '--rsh', shlex.join(['ssh', *SSH_OPTIONS]),
                               *(str(run_dir / name) for name in names), f'{self.ssh}:{self.directory}/'], 600)
        if code != 0:
            raise OSError(f'the stack could not be copied to {self.ssh}: {err.strip()[-300:]}')

    def forget(self, names: tuple[str, ...], runner: Runner) -> int:
        """Removes from the client what send() put there, once the stack is gone: env/ holds the run's secrets."""
        if not self.remote:
            return 0
        folders = ' '.join(shlex.quote(self.path(name)) for name in names)
        return runner(self.command(['sh', '-c', f'rm -rf -- {folders} && rmdir -- {shlex.quote(self.directory)}']),
                      120)[0]
