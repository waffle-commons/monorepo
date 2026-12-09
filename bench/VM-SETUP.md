# Measurement VMs — one per run (beta8 D4)

Every published soak or benchmark figure comes from a rented VM that exists for one run and is deleted after it,
never from the laptop (AGENTS.md §7, `Roadmap_Beta8.md` D4: "no dedicated machines; hourly VMs, for the runs
only"). The maintainer creates and pays for each VM; this page is what to create and what to run on it.

> **Status (2026-12-09):** the steps below prepare a machine. The workspace production image
> (`workspace/docker/prod/`) and the 72 h harness (`bench/soak/`) exist, tried end to end on the laptop (a function
> check, never a figure). For the gateway, the build path from the local beta8 tree (D1) is still to come. The first
> VM to create is the STAB-01 one, for the shakedown.

## 1. The runs and their machines

| Run | Machines | Duration of the rental | Notes |
|---|---|---|---|
| `[STAB-01]` the 72 h soak | Host 1 | about 4 days: build, a shakedown of several hours, 72 h, collection | Workspace and gateway stacks on disjoint CPU sets, each with its own k6. |
| `[GATE-03]` the FinOps benchmark | Host 2 + generator G | about 1 day | G drives host 2 over the private network: a throughput figure never comes from a generator on the measured host. |
| `[RC-04]` the RC1 soak | Host 1 | 4 weeks or more, never shortened | An RC2 restarts the clock. Always on at the RC1 tag, with someone able to respond over the holidays. |
| `[RC-05]` | Host 2 | per its gate | Never on the soak's machine. |

Specs (`Roadmap_Beta8.md`, `[X-PREREQ-INFRA]`):

- **Host 1:** 16 dedicated vCPU, 32 GB RAM, 250 GB SSD.
- **Host 2:** 12 dedicated vCPU, 32 GB RAM, 100 GB SSD.
- **Generator G:** 4 dedicated vCPU, 8 GB RAM, in the same region and private network as host 2.
- **All:** Linux x86_64 (Ubuntu 24.04 LTS below), Docker Engine with compose v2, cgroup v2, synchronised clocks,
  k6 at the version the bench pins (`grafana/k6:2.3.0`, by digest, in `docker-compose.bench.yml`).

## 2. Before creating anything

- **Dedicated vCPUs only.** A shared or burstable instance lends its cores to neighbours; its steal time shows up as
  latency and drift that belong to someone else. Pick the provider's dedicated-CPU line.
- **Quotas.** A new account often cannot start 16 dedicated vCPUs at once. Ask for the quota raise early: it can take
  days, and the soak gates the tag date.
- **Billing.** Set a spending alert. For RC-04, compare the hourly rate × hours with the provider's monthly price, and
  check whether it caps hourly billing at that price.
- **Cost of a run** = the hourly rate of each machine × the rental above (about 96 h for STAB-01; about 24 h for host 2
  plus G for GATE-03; 672 h or more for RC-04).

## 3. Create the machine

1. Ubuntu 24.04 LTS, x86_64, the spec above. Name it after the run, e.g. `stab01-<yyyymmdd>`.
2. SSH key authentication only (no password). Firewall: the provider's, not `ufw` (ports Docker publishes bypass
   `ufw`), with SSH from your own address only. No application port is
   published: the soak's k6 runs on the host itself, GATE-03's G reaches host 2 over the private network, and
   monitoring goes through an SSH tunnel (§6).
3. For GATE-03, create G in host 2's private network and note host 2's private address.

## 4. Prepare the host (on the VM)

```bash
# Docker Engine and compose v2, from Docker's own repository.
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get -y install ca-certificates curl git chrony tmux rsync
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"   # then log out and back in

# Checks: each must hold before a run starts.
stat -fc %T /sys/fs/cgroup/      # cgroup2fs
chronyc tracking                 # "Leap status : Normal", a small system time offset
docker compose version           # v2
lscpu -e=CPU,CORE,SOCKET,ONLINE  # the vCPUs and which share a core (keep SMT siblings in the same set)
vmstat 5 12                      # the "st" column (steal) stays at 0 on dedicated vCPUs
```

No other tuning: a kernel or limit change the run's method does not record would bias the figures.

## 5. Get the code onto the machine

The framework branches are on GitHub, so the VM clones them over HTTPS. `.gitmodules` names SSH URLs, which a VM
without a GitHub key cannot use; academy is private and is not needed.

```bash
git config --global url."https://github.com/".insteadOf "git@github.com:"
git clone https://github.com/waffle-commons/monorepo.git waffle-commons
git -C waffle-commons checkout <umbrella commit of the run>
git -C waffle-commons submodule update --init <the components the run builds>   # never --remote
```

The gateway's beta8 branch is local only (D3), so it travels as a bundle over SSH, on the maintainer's request:

```bash
# On the laptop:
git -C contributions/ecoshield-gateway bundle create /tmp/gateway-beta8.bundle pre-release/0.1.0-beta8
scp /tmp/gateway-beta8.bundle <vm>:
# On the VM:
git clone -b pre-release/0.1.0-beta8 gateway-beta8.bundle ecoshield-gateway
```

Images are built on the VM (x86_64) from those commits. The run records each image ID,
the umbrella commit and the gateway commit.

## 6. Run

- Start every long run inside `tmux` (or a `systemd-run` unit), so it survives a dropped SSH session.
- Record the environment with the run (`bench/README.md`, *Where results land*): CPU model and topology, RAM, kernel,
  Docker version, the CPU sets, image IDs, commits, `MAX_REQUESTS` (above the run's total), the limiter thresholds
  (above the offered rate) and the offered rate (300 rps per stack for STAB-01, D5).
- Monitoring stays on the VM's loopback; reach it with a tunnel: `ssh -L <port>:127.0.0.1:<port> <vm>`.
- GATE-03, on host 2: set `LEGACY_BIND=<host 2's private address>` in the gateway's `.env`, so that G reaches the
  legacy reference path over the private network and nothing else does. Never `0.0.0.0`: the bench monolith is a
  frozen legacy with known advisories (the gateway's `bench/legacy-symfony/README.md`).
- `run-bench.sh` refuses to start over an existing series, and so does the soak harness: each run has its own
  directory, and `soak.py prepare` refuses an existing one.
- STAB-01, the workspace stack: `bench/soak/README.md` (prepare, up, alert-test, run in `tmux`, the four faults,
  analyze, down). Its alert file lives in `~/.config/waffle-soak/alert.env` on host 1, never in the checkout.

## 7. Collect, then delete

```bash
# On the laptop: copy the whole run, never over an earlier one.
rsync -a <vm>:<the run's results folder>/ project_system/Audits/Beta8/<run id>/
```

- Keep every series, including an invalidated one, with the reason it was invalidated.
- Check the copy is complete (file count and sizes) **before** deleting anything.
- Delete the VM, its disks or volumes, snapshots and any reserved address, then check the billing page shows nothing
  still running.
