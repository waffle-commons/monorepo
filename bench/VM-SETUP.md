# Measurement VMs — rented for their runs, deleted after them (beta8 D4)

Every published soak or benchmark figure comes from a rented VM that exists for its runs and is deleted after them,
never from the laptop (AGENTS.md §7). The maintainer creates and pays for each VM; this page is what to create and
what to run on it.

The machines have the size a client rents (re-planned on 2026-12-16, completed on 2026-12-27). Each project has a
pair: a **client VM**, which holds the whole stack as a client's only server would, and a **generator**, which plays
the users over the private network.

> **Status (2026-12-28).** The harnesses of §6 were tried end to end on a laptop, through a stand-in for SSH where two
> machines are needed: a check that they work, never a figure. None has run on a VM yet. Still to write, for after the
> beta8 tag: GATE-03's limits under Kubernetes, and its settings exactly as shipped.

## 1. The runs and their machines

| Run | Machines | Rental | What it gives |
|---|---|---|---|
| a. `[SPK-01]` | the Waffle pair | half a day; one run lasts 64 minutes | the cost of a deferred task |
| b. D14, `[X-DB-PATH-GAP]` | the Waffle pair, with a database VM for its second half | 4 h, then 4 h | Waffle against Symfony on database requests |
| c. `[GATE-03]` | the EcoShield pair | a day; one campaign lasts about 4 h 30 | the FinOps benchmark, and the gateway's breaking point |
| d. `[STAB-01]` | the two pairs, created again | about 5 days: the rehearsal, 72 h, the collection | the soak |
| After the beta8 tag: GATE-03's eight single changes | an EcoShield pair each | a day each | what one setting changes |
| e. `[RC-04]` | the EcoShield pair | four weeks or more, never shortened | the RC1 soak; an RC2 restarts its clock |
| `[RC-05]` | another EcoShield pair | a day | run c again, on the RC, its third subject included |

Runs a to c go side by side. Nothing else runs on a machine while it measures.

| Machine | Spec | What it holds |
|---|---|---|
| Client VM | 2 dedicated vCPU, 4 GB RAM, 50 GB SSD | the stack, alone: no CPU set, no container limit |
| Generator | 4 dedicated vCPU, 8 GB RAM, 100 GB SSD | k6, the harnesses, the results |
| Database VM | as the client VM | PostgreSQL alone, for run b's second half and one of the single changes |

All of them: Linux x86_64 (Ubuntu 24.04 LTS), Docker Engine with compose v2, cgroup v2, synchronised clocks, one
region and one private network.

## 2. Before renting anything

- **Dedicated vCPUs only.** A shared or burstable instance lends its cores to its neighbours: its steal time shows up
  as latency and drift that belong to someone else.
- **Quota.** Everything side by side takes up to 16 vCPU, 32 GB of RAM and 5 instances. Ask early: a raise can take
  days, and the soak gates the tag.
- **Billing.** Set a spending alert. A stopped VM is usually billed like a running one: only deleting it ends the cost.
- **The images are built** (§5) from the commits to measure. A change to the code that runs, after the rehearsal has
  started, voids the soak.

## 3. Create the machines

1. Ubuntu 24.04 LTS, x86_64, the specs above, a public and a private address. Name each one after its role and its
   day, e.g. `waffle-client-<yyyymmdd>`.
2. SSH by key only. Firewall: the provider's, not `ufw`, which the ports Docker publishes bypass. Let in, and nothing
   else:

| Machine | Port | From |
|---|---|---|
| Every VM, public side | 22 | your own address |
| Waffle client VM, private side | 22; 18095 (run a); 8081 and 8087 (run b); 18094 (the soak) | the Waffle generator |
| EcoShield client VM, private side | 22; 8099 (the gateway, and its soak's load balancer); 8098 (the old application) | the EcoShield generator |
| Database VM, private side | 5432 | the client VM that uses it |

A stack publishes on its machine's private address, never on `0.0.0.0`: the bench databases have public passwords, and
the old application of the benchmark is a frozen one with known advisories. Nothing lets a client VM reach its
generator. Monitoring goes through an SSH tunnel (`ssh -L <port>:127.0.0.1:<port> <vm>`).

## 4. Prepare each machine

```bash
# Docker Engine and compose v2, from Docker's own repository.
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get -y install ca-certificates curl chrony tmux rsync netcat-openbsd
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"

# Ubuntu's own updates start at random times of the day. They stay off for the life of a measurement VM, a few days;
# run e lasts four weeks and decides this again.
sudo systemctl disable --now apt-daily.timer apt-daily-upgrade.timer
sudo reboot                      # loads the upgrade's kernel, and gives this user the docker group

# Checks, once it is back: each must hold before a run starts.
test ! -e /var/run/reboot-required && echo ok    # ok: no update waits for a restart
systemctl list-timers 'apt-daily*'               # 0 timers listed
stat -fc %T /sys/fs/cgroup/      # cgroup2fs
chronyc tracking                 # "Leap status : Normal", a small system time offset
docker compose version           # v2
vmstat 5 12                      # the "st" column (steal) stays at 0 on dedicated vCPUs
```

On the generators only, k6 at the version the benches pin:

```bash
K6=v2.3.0
curl -fsSLO https://github.com/grafana/k6/releases/download/$K6/k6-$K6-linux-amd64.tar.gz
# The sha256 GitHub records for this release asset (read 2026-12-09):
echo "39c3117b6af817592dcd0ce4242105c0a7af10948c2a425306f0be8f7a8a8ab1  k6-$K6-linux-amd64.tar.gz" | sha256sum -c
tar -xzf k6-$K6-linux-amd64.tar.gz
sudo install -m 0755 k6-$K6-linux-amd64/k6 /usr/local/bin/k6
k6 version                       # k6 v2.3.0
```

Each generator reaches its client VM with a key made for the occasion:

```bash
ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519     # then add the .pub to the client VM's ~/.ssh/authorized_keys
ssh ubuntu@<client> true                             # once, to accept its host key
```

No other tuning: a kernel or limit change that the run's method does not record would bias the figures.

## 5. Build at home, then send

A measured machine builds nothing: a harness stops when an image it was not sent is missing. The images rehearsed are
then the ones measured, and nothing has to be on GitHub first. The public images (PostgreSQL, Redis, nginx, Ember, k6)
are pulled there by digest. Each command takes the commits the umbrella records, never the working tree, refuses an existing folder, and
writes the image's record next to its export: keep those records with the results.

```bash
U=<the umbrella checkout>; G=$U/contributions/ecoshield-gateway
K=~/campaign-$(git -C $U rev-parse --short HEAD); mkdir $K

$U/bench/scripts/workspace-image.sh  $K/workspace       # waffle-workspace:prod (runs a and d)
$U/bench/scripts/engine-images.sh    $K/engines         # waffle-bench-engine-a and -d (run b)
$G/bin/export-image.sh               $K/gateway         # ecoshield-gateway:prod-export (runs c and d)
$G/bench/legacy-symfony/image.sh     $K/legacy          # ecoshield-legacy:prod (runs c and d)
```

Engine D's application is generated first, once, by `bench/scripts/bootstrap-symfony.sh`.

Send each pair its files and images, to the generator, which hands them to its client VM over the private network:

```bash
# The Waffle pair. From home:
rsync -a $K/engines/umbrella/ ubuntu@<waffle generator>:waffle/
docker save waffle-workspace:prod waffle-bench-engine-a waffle-bench-engine-d | gzip -1 \
  | ssh ubuntu@<waffle generator> 'gunzip | docker load'
# From the generator:
rsync -a ~/waffle/ ubuntu@<client>:waffle/
docker save waffle-workspace:prod waffle-bench-engine-a waffle-bench-engine-d | ssh ubuntu@<client> docker load

# The EcoShield pair. From home (gateway/ and umbrella/, side by side):
rsync -a $K/gateway/ ubuntu@<ecoshield generator>:eco/
docker save ecoshield-gateway:prod-export ecoshield-legacy:prod | gzip -1 \
  | ssh ubuntu@<ecoshield generator> 'gunzip | docker load'
# From the generator:
rsync -a ~/eco/ ubuntu@<client>:eco/
docker save ecoshield-gateway:prod-export ecoshield-legacy:prod | ssh ubuntu@<client> docker load
```

To check what a machine received, compare the commit labels, not the image IDs, which depend on its image store:
`docker image inspect -f '{{json .Config.Labels}}' <image>`.

## 6. Run

For every run:

- Everything starts on the **generator**, inside `tmux`, so that it survives a dropped SSH session.
- Each run has its own directory, never reused: every tool here refuses to write over an earlier run.
- Two settings differ from production, and each record says so: `MAX_REQUESTS` above the run's total, because
  recycling a worker would hide a leak, and the rate limiter's threshold above the load.

### Run a — `[SPK-01]`, the deferral runner's cost

```bash
RUN=spk01-$(date -u +%Y%m%d-%H%M)
~/waffle/bench/spk01/spk01.py drive --run-dir ~/spk01-runs/$RUN --ssh ubuntu@<client> --bind <client> \
  --remote-umbrella /home/ubuntu/waffle --remote-run-dir /home/ubuntu/spk01-runs/$RUN --image waffle-workspace:prod
~/waffle/bench/spk01/spk01.py analyze --run-dir ~/spk01-runs/$RUN
```

The method, the thresholds and the record: [`spk01/README.md`](./spk01/README.md).

### Run b — D14, Engine A against Engine D (`[X-DB-PATH-GAP]`)

```bash
# On the client VM, once: the work each engine is credited with is really done.
~/waffle/bench/scripts/check-features.sh engine-a engine-d

# On the generator: everything on one machine, then PostgreSQL on its own.
RUN_ID=b1 ~/waffle/bench/scripts/run-pairs.sh ubuntu@<client> <client> /home/ubuntu/waffle

# On the database VM (send it ~/waffle too), then on the generator:
BENCH_DB_BIND=<database> docker compose -f ~/waffle/bench/docker-compose.bench.yml \
  -f ~/waffle/bench/docker-compose.db.yml up -d --wait bench-postgres
RUN_ID=b2 BENCH_DB_HOST=<database> ~/waffle/bench/scripts/run-pairs.sh ubuntu@<client> <client> /home/ubuntu/waffle
```

Each half takes about 3 h 40. `~/waffle/bench/results/REPORT.md` gives the difference between the two engines, round by
round. Beta8 publishes it as measured: neither pass nor fail (D14).

### Run c — `[GATE-03]`, the FinOps benchmark

```bash
# On the client VM, in ~/eco/gateway: the whole stack, published on the private address.
export GATEWAY_IMAGE=ecoshield-gateway:prod-export LEGACY_IMAGE=ecoshield-legacy:prod GATEWAY_BIND=<client> LEGACY_BIND=<client>
docker compose -f docker-compose.yml -f docker-compose.perf.yml -f docker-compose.symfony.yml \
  -f docker-compose.client.yml up -d --wait

# On the generator: 3 h of steady load, the ladder, the memory curve, the perimeter.
CLIENT=ubuntu@<client> TARGET=http://<client>:8099 LEGACY_TARGET=http://<client>:8098 DURATION=3h \
  ~/eco/gateway/bench/scripts/perf-run.sh full
```

Then the third subject, the old application with its database connection kept open. PHP-FPM opens a PostgreSQL
connection for every request by default, and that cost weighs heavily in the comparison: a reader who sets
`persistent: true` in Doctrine gets another figure, so the report gives both. It is the same image with one setting,
its two curves alone, about 27 minutes:

```bash
# On the client VM, same directory and same exports. Nothing else restarts.
LEGACY_DB_PERSISTENT=1 docker compose -f docker-compose.yml -f docker-compose.perf.yml -f docker-compose.symfony.yml \
  -f docker-compose.client.yml up -d --no-deps legacy-fpm

# On the generator.
CLIENT=ubuntu@<client> TARGET=http://<client>:8099 LEGACY_TARGET=http://<client>:8098 \
  LADDER_WORKLOADS=legacydb MEMSCALE_SUBJECTS=legacydb ~/eco/gateway/bench/scripts/perf-run.sh compare
```

It informs the report and does not gate the tag. The report names the setting that ran, counts the open connections
after each phase against PostgreSQL's limit (100), and says how many the server refused. The soak keeps the old
application as it is.

The gateway's `README.md` describes the campaign. A step where the generator itself fell short is not published: the
report says which side gave way.

### Run d — `[STAB-01]`, the 72 h soak

The same tool drives both projects from their generators; [`soak/README.md`](./soak/README.md) explains it. Three
parts, on machines created for them:

1. **The breaking point**, about 20 minutes: the highest rate the client VM holds with no failed request, none dropped
   and no growing queue, while the generator still has CPU to spare. The soak runs at half of it.
2. **The rehearsal**, 45 minutes of load: every fault once, and the phone must ring. It also answers whether the stack
   fits in 4 GB of RAM and 72 hours of records in 50 GB of disk.
3. **The soak**, 72 hours: 48 h of clean load, then one fault at a time.

```bash
# Waffle. For EcoShield: soak=~/eco/umbrella/bench/soak/soak.py, and on every prepare line
#   --subject ~/eco/gateway/bench/soak/subject.json --port 8099
#   --image GATEWAY_IMAGE=ecoshield-gateway:prod-export --image LEGACY_IMAGE=ecoshield-legacy:prod
soak=~/waffle/bench/soak/soak.py
to="--client ubuntu@<client> --bind <client> --image waffle-workspace:prod"

$soak prepare --ladder --rate 3000 --ember 5s $to --run-dir ~/runs/ladder --client-dir /home/ubuntu/runs/ladder
$soak up --run-dir ~/runs/ladder && $soak ladder --run-dir ~/runs/ladder && $soak down --run-dir ~/runs/ladder

$soak prepare --shakedown --half-of ~/runs/ladder/breaking-point.json --ember 5s $to --run-dir ~/runs/rehearsal --client-dir /home/ubuntu/runs/rehearsal
$soak up --run-dir ~/runs/rehearsal && $soak alert-test --run-dir ~/runs/rehearsal && $soak run --run-dir ~/runs/rehearsal
$soak down --run-dir ~/runs/rehearsal

$soak prepare --half-of ~/runs/ladder/breaking-point.json --ember 60s $to --run-dir ~/runs/stab01 --client-dir /home/ubuntu/runs/stab01
$soak up --run-dir ~/runs/stab01 && $soak alert-test --run-dir ~/runs/stab01 && $soak run --run-dir ~/runs/stab01
$soak down --run-dir ~/runs/stab01
```

The alert file is `~/.config/waffle-soak/alert.env` on each generator, never in the export. **Never restart a
container by hand during a soak**: a restart erases the evidence and ends the run.

### After the beta8 tag — GATE-03's eight single changes

Each repeats run c with one difference. On another size of machine: 2 vCPU / 8 GB, 4 vCPU / 8 GB, and shared cores at
2 / 4 and 4 / 8. On the same one:

- **PostgreSQL on its own VM, and container limits under compose:** the variables at the head of the gateway's
  `docker-compose.client.yml`.
- **Limits under Kubernetes, and the settings exactly as shipped:** still to write.

### Run e — `[RC-04]`, the RC1 soak

Run d's commands on the EcoShield pair, from the `1.0.0-RC1` tag, for four weeks or more. The SLOs are recorded in
`Roadmap_RC1.md` before the tag, and someone can respond during the whole run.

## 7. Collect, then delete

```bash
# At home: copy the whole run, never over an earlier one, and without the soaks' env/, which holds their secrets.
rsync -a --exclude /env/ ubuntu@<generator>:<the run's folder>/ project_system/Audits/Beta8/<run id>/
```

- Keep every series, an invalidated one included, with the reason.
- Check that the copy is complete (file count and sizes) **before** deleting anything.
- Delete the VM, its volumes, snapshots and any reserved address, then check that the billing page shows nothing still
  running.
