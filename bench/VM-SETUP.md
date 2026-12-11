# Measurement VMs — one per run (beta8 D4)

Every published soak or benchmark figure comes from a rented VM that exists for one run and is deleted after it,
never from the laptop (AGENTS.md §7, `Roadmap_Beta8.md` D4: "no dedicated machines; hourly VMs, for the runs
only"). The maintainer creates and pays for each VM; this page is what to create and what to run on it.

> **Status (2026-12-09):** §2 to §5 prepare a machine; §6 gives each run its steps. The workspace production image
> (`workspace/docker/prod/`), the 72 h harness (`bench/soak/`) and the SPK-01 harness (`bench/spk01/`) exist, each
> tried end to end on the laptop (a function check, never a figure). For the gateway, the build path from the local
> beta8 tree (D1) and a generator on G are still to come. The first VMs to create are host 2 and G for SPK-01
> (run a), before runtime-final; then host 1 for the STAB-01 shakedown.

## 1. The runs and their machines

| Run | Machines | Duration of the rental | Notes |
|---|---|---|---|
| a. `[SPK-01]` the deferral runner's cost | Host 2 + generator G | about half a day | Before runtime-final (Tuesday 22 December 2026). |
| b. D14, Engine A against Engine D (`[X-DB-PATH-GAP]`) | Host 2 + G | 3–4 hours more | After run a, before runtime-final, only if host 2 has a free slot. |
| c. `[GATE-03]` the FinOps benchmark | Host 2 + generator G | about 1 day | G drives host 2 over the private network: a throughput figure never comes from a generator on the measured host. |
| d. `[STAB-01]` the 72 h soak | Host 1 | about 4 days: build, a shakedown of several hours, 72 h, collection | Workspace and gateway stacks on disjoint CPU sets, each with its own k6. |
| e. `[RC-04]` the RC1 soak | Host 1 | 4 weeks or more, never shortened | An RC2 restarts the clock. Always on at the RC1 tag, with someone able to respond over the holidays. |
| `[RC-05]` | Host 2 | per its gate | Never on the soak's machine. |

Runs a, b and c can share one rental of host 2 and G when their dates allow.

Specs (`Roadmap_Beta8.md`, `[X-PREREQ-INFRA]`):

- **Host 1:** 16 dedicated vCPU, 32 GB RAM, 250 GB SSD.
- **Host 2:** 12 dedicated vCPU, 32 GB RAM, 100 GB SSD.
- **Generator G:** 4 dedicated vCPU, 8 GB RAM, in the same region and private network as host 2.
- **All:** Linux x86_64 (Ubuntu 24.04 LTS below), Docker Engine with compose v2, cgroup v2, synchronised clocks,
  k6 at the version the bench pins (2.3.0): natively where a harness runs it (host 1 and G, §4), and in its image,
  pinned by digest in `docker-compose.bench.yml`, for `run-remote.sh` (run b).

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
   `ufw`), with SSH from your own address only. No application port is open to the internet: the soaks' k6 runs on
   host 1 itself, G reaches host 2 over the private network, and monitoring goes through an SSH tunnel (§6).
3. For runs a to c, create G in host 2's private network and note host 2's private address. On that network, host 2
   admits G alone: SSH, and the ports of the run in progress (§6). The gateway's lab, bench and measurement overlays
   publish its port on loopback only (`GATEWAY_BIND`, default `127.0.0.1`; GW-03, decided 2026-12-05), as the
   monolith's are (`LEGACY_BIND`). On host 2, set `GATEWAY_BIND=<host 2's private address>` so that G reaches it over
   the private network; the provider's firewall still keeps every port off the public address.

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

k6, natively, on host 1 (the soak) and on G (runs a and c), at the bench's version:

```bash
K6=v2.3.0
curl -fsSLO https://github.com/grafana/k6/releases/download/$K6/k6-$K6-linux-amd64.tar.gz
# The sha256 GitHub records for this release asset (read 2026-12-09):
echo "39c3117b6af817592dcd0ce4242105c0a7af10948c2a425306f0be8f7a8a8ab1  k6-$K6-linux-amd64.tar.gz" | sha256sum -c
tar -xzf k6-$K6-linux-amd64.tar.gz
sudo install -m 0755 k6-$K6-linux-amd64/k6 /usr/local/bin/k6
k6 version                       # k6 v2.3.0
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

### The workspace image (host 2 for run a, host 1 for run d)

The image takes the workspace and the framework packages its `composer.json` names as `path` repositories (25 on
2026-12-09). Those are the submodules to check out, and the export is limited to them: academy, which is private, is
never checked out on a VM, and an export without `--only` stops there.

```bash
U=~/waffle-commons
git -C $U submodule update --init workspace            # never --remote
PKGS="workspace $(python3 -I -c 'import json, sys; c = json.load(open(sys.argv[1])); print(" ".join(r["url"].rstrip("/").rsplit("/", 1)[-1] for r in c.get("repositories", []) if r.get("type") == "path"))' $U/workspace/composer.json)"
git -C $U submodule update --init $PKGS
X=~/exports/$(git -C $U rev-parse --short HEAD)       # a new folder: the export refuses an existing one
$U/bench/scripts/clean-export.py export --out $X $(printf -- '--only %s ' $PKGS)
docker build -f $X/workspace/docker/prod/Dockerfile -t waffle-workspace:prod $X
$U/bench/scripts/clean-export.py check-image waffle-workspace:prod --record $X.image-check.json
```

Archive `$X/EXPORT-MANIFEST.json` and `$X.image-check.json` with the run.

## 6. Run

For every run:

- Start every long run inside `tmux` (or a `systemd-run` unit), so it survives a dropped SSH session.
- Record the environment with the run (`bench/README.md`, *Where results land*): CPU model and topology, RAM, kernel,
  Docker version, the CPU sets, image IDs, commits, `MAX_REQUESTS` (above the run's total), the limiter thresholds
  (above the offered rate) and the offered rate (300 rps per stack for STAB-01, D5).
- Monitoring stays on the VM's loopback; reach it with a tunnel: `ssh -L <port>:127.0.0.1:<port> <vm>`.
- Each run has its own directory, never reused: `run-bench.sh` refuses to start over an existing series, and
  `soak.py prepare` and every `spk01.py` command that starts a run refuse an existing directory.
- A subject publishes on host 2's private address only, never `0.0.0.0`.

### Run a — `[SPK-01]`, the deferral runner's cost (host 2 + G)

- **When:** before runtime-final, Tuesday 22 December 2026 (D11): with no figure by then, the verdict returns to the
  maintainer. One run lasts about 64 minutes at the defaults; a run the analysis marks invalid is measured again.
- **Before the rental:** the VMs clone from GitHub (§5), and the run needs code that is still local: the runtime
  fix that hands the response over before the deferred work (runtime `dadc622`) and this harness. That is the
  separate push the 2026-12-05 decision provides for when SPK-01 needs newer code before the soak, on the
  maintainer's word.
- **Host 2:** the umbrella at the run's commit and the workspace image (§5). Nothing else runs there during the run.
- **G:** k6 (§4) and the umbrella at the same commit (the harness and the scenario: no submodule needed). `drive`
  reaches host 2 over SSH in batch mode, with a key made on G for the run:

  ```bash
  ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519   # then add ~/.ssh/id_ed25519.pub to host 2's ~/.ssh/authorized_keys
  ssh bench@<h2> true                                # once, to accept host 2's host key
  ```
- **Network:** host 2 admits SSH and TCP 18095 from G's private address.
- **CPU sets** on host 2, from `lscpu -e` with SMT siblings in the same set: the app on four vCPUs (`--app-cpus`),
  PostgreSQL and Redis on two (`--data-cpus`), the others idle.
- **The run and its record:** `bench/spk01/README.md`: one `spk01.py drive` on G in `tmux`, then `spk01.py analyze`;
  the record goes to `async/benchmarks/SPK-01-GATE-RESULT.md`.

### Run b — D14, Engine A against Engine D (`[X-DB-PATH-GAP]`, host 2 + G)

- **When:** after run a, before runtime-final, only if host 2 has a free slot (D14, plan 4.7): about 3–4 hours.
  Beta8 publishes the gap as measured, its cause unknown.
- **What:** `bench/scripts/run-remote.sh` on G (its header gives the arguments): the engine on host 2
  (`run-bench.sh --serve-start`, then `--serve-stop`, always), k6 on G in its pinned image. The pairs and their order:
  `bench/README.md`, *Engine D*.
- **Host 2:** a clean export of the run's commit with `--only skeleton`, its path given to `run-remote.sh` as the
  remote umbrella (Engine A builds from the skeleton, which takes the framework from Packagist; Engines B to D build
  from `bench/` alone). Network: SSH and the engines' ports (8081 to 8088) from G only.

### Run c — `[GATE-03]`, the FinOps benchmark (host 2 + G)

- **Not ready:** the gateway's production image from the local beta8 tree (D1) is still to come, and its harness
  (`bench/scripts/perf-run.sh` in the gateway) runs k6 on the measured host and reads the gateway through
  `docker exec`: driving it from G is still to come too.
- **Network:** set `LEGACY_BIND=<host 2's private address>` and `GATEWAY_BIND=<host 2's private address>` in the
  gateway's `.env`, so that G reaches the legacy reference path and the gateway over the private network and nothing
  else does. Never `0.0.0.0`: the bench monolith is a frozen legacy with known advisories (the gateway's
  `bench/legacy-symfony/README.md`), and the perf overlay turns the gateway's rate limiter off (`APP_ENV=bench`).

### Run d — `[STAB-01]`, the 72 h soak (host 1)

- **When:** the shakedown on Tuesday 22 December 2026, the soak from Wednesday 23 to Saturday 26.
- **The workspace stack:** the image (§5), then `bench/soak/README.md` (prepare, up, alert-test, run in `tmux`, the
  four faults, analyze, down). Its alert file lives in `~/.config/waffle-soak/alert.env` on host 1, never in the
  checkout.
- **The gateway stack:** on CPU sets disjoint from the workspace's, with its own k6; its image waits on D1, like
  run c.

### Run e — `[RC-04]`, the RC1 soak (host 1)

- From the `1.0.0-RC1` tag, four weeks or more, never shortened; an RC2 restarts the clock. Someone able to respond
  over the holidays.
- The SLOs are recorded in `Roadmap_RC1.md` before the tag (the `soak-endurance` skill).

## 7. Collect, then delete

```bash
# On the laptop: copy the whole run, never over an earlier one.
rsync -a <vm>:<the run's results folder>/ project_system/Audits/Beta8/<run id>/
```

- Keep every series, including an invalidated one, with the reason it was invalidated.
- Check the copy is complete (file count and sizes) **before** deleting anything.
- Delete the VM, its disks or volumes, snapshots and any reserved address, then check the billing page shows nothing
  still running.
