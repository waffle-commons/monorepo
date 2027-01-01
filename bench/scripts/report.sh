#!/usr/bin/env bash
# bench/scripts/report.sh — merge k6 summary JSONs + RSS CSVs into markdown.
#
#   usage: report.sh [results-dir]      (default: bench/results)
#
# Produces the tables that feed bench/BENCH-GATE-RESULT.md:
#   - per engine x scenario x workload x rate: p50/p95/p99/p99.9, achieved
#     req/s, error %, RSS mean/peak (per-rate RSS sliced from the CSV timeline
#     for constant-load ladders)
#   - two engines measured in turn (run-pairs.sh): their difference, round by round
#   - RAM factor engine-b / engine-a (and engine-b / engine-c when present)
#   - BENCH-04 pool_exhausted counts
#   - BENCH-03 soak dM = mean(RSS last 10 min) - mean(RSS first 10 min
#     post-warmup); PASS if |dM| <= max(1%, 5 MB)
#
# Prints to stdout AND writes <results-dir>/REPORT.md.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RESULTS_DIR="${1:-$(dirname "$SCRIPT_DIR")/results}"

[[ -d "$RESULTS_DIR" ]] || { echo "error: results dir not found: $RESULTS_DIR" >&2; exit 1; }

python3 - "$RESULTS_DIR" <<'PY'
import csv, json, re, statistics, sys
from pathlib import Path

results = Path(sys.argv[1])
MB = 1024 * 1024

def dur_seconds(d, default=None):
    if d is None:
        return default
    d = str(d)
    parts = re.findall(r'(\d+(?:\.\d+)?)(h|m|s|ms)', d)
    if not parts:
        try:
            return float(d)
        except ValueError:
            return default
    mult = {'h': 3600, 'm': 60, 's': 1, 'ms': 0.001}
    return sum(float(v) * mult[u] for v, u in parts)

def fmt(v, nd=1):
    return 'n/a' if v is None else f'{v:.{nd}f}'

def load_mem(path):
    """[(epoch, used_bytes)] from a sampler CSV."""
    rows = []
    try:
        with open(path, newline='') as fh:
            for row in csv.DictReader(fh):
                try:
                    rows.append((int(row['epoch']), float(row['mem_used_bytes'])))
                except (KeyError, ValueError):
                    continue
    except FileNotFoundError:
        pass
    return sorted(rows)

def mem_stats(samples):
    if not samples:
        return (None, None)
    vals = [v for _, v in samples]
    return (statistics.fmean(vals) / MB, max(vals) / MB)

def t975(df):
    """Student's t 0.975 quantile, Cornish-Fisher expansion around the normal (< 1 % off for df >= 5)."""
    z = 1.959964
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2)

def ols_slope(samples):
    """Least-squares RSS slope in MB/h with its 95 % half-width and n, or None (AGENTS.md §7)."""
    n = len(samples)
    if n < 3:
        return None
    t0 = samples[0][0]
    xs = [(t - t0) / 3600.0 for t, _ in samples]
    ys = [v / MB for _, v in samples]
    mx, my = statistics.fmean(xs), statistics.fmean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return None
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    sse = sum((y - my - slope * (x - mx)) ** 2 for x, y in zip(xs, ys))
    return slope, t975(n - 2) * (sse / (n - 2) / sxx) ** 0.5, n

def slice_mem(samples, start_s, end_s):
    if not samples:
        return []
    t0 = samples[0][0]
    return [s for s in samples if start_s <= s[0] - t0 < end_s]

def trend(metrics, name):
    v = metrics.get(name, {}).get('values', {})
    return {k: v.get(k) for k in ('med', 'p(95)', 'p(99)', 'p(99.9)')}

loaded = []
for jf in results.glob('*.json'):
    try:
        data = json.loads(jf.read_text())
    except (json.JSONDecodeError, OSError):
        print(f'<!-- skipped unparseable {jf.name} -->', file=sys.stderr)
        continue
    if not data.get('bench'):  # not one of ours (host records included)
        continue
    loaded.append((data['bench'].get('run_id') or '', jf.name, data))

def run_file(stem, engine, scenario, run_id, suffix):
    """The run's file by its stem, else by engine, scenario and run id (plan 4.7: before the fix, an
    inherited WORKLOAD could name the k6 summary differently from the host and memory files)."""
    exact = results / f'{stem}{suffix}'
    if exact.is_file() or not run_id:
        return exact
    found = sorted(results.glob(f'{engine}-{scenario}-*-{run_id}{suffix}'))
    return found[0] if len(found) == 1 else exact

# CARRY-02: every file of a run carries its id. Oldest first, unstamped (pre-CARRY-02)
# runs before any stamped one, so the newest run of a triple is the one the ratio table keeps.
runs, rows, factors_src, hosts, paired = [], [], {}, [], set()
rounds = {}  # (series, workload, rate) -> {round: {engine: its latencies}}, from run-pairs.sh's names
for run_id, _, data in sorted(loaded):
    bench = data['bench']
    engine, scenario, workload = bench['engine'], bench['scenario'], bench['workload']
    stem = f'{engine}-{scenario}-{workload}' + (f'-{run_id}' if run_id else '')
    label = run_id or 'unstamped'
    metrics = data.get('metrics', {})
    mem = load_mem(run_file(stem, engine, scenario, run_id, '-mem.csv'))
    host_file = run_file(stem, engine, scenario, run_id, '-host.json')
    if host_file.is_file():
        paired.add(host_file.name)
        hosts.append((label, engine, json.loads(host_file.read_text())))
    run_mem_mean, run_mem_peak = mem_stats(mem)
    runs.append({'run': label, 'engine': engine, 'scenario': scenario, 'workload': workload,
                 'mem': mem, 'mem_mean': run_mem_mean, 'mem_peak': run_mem_peak,
                 'metrics': metrics, 'env': bench.get('env') or {}})
    factors_src[(scenario, workload, engine)] = (run_mem_mean, run_mem_peak)

    if scenario == 'constant':
        env = bench.get('env') or {}
        rates = [int(r) for r in (env.get('RATES') or '50,100,200,400,800').split(',')]
        step_s = dur_seconds(env.get('STEP_DURATION'), 120.0)
        for i, rate in enumerate(rates):
            sub = f'{{scenario:rate_{rate}}}'
            t = trend(metrics, f'http_req_duration{sub}')
            count = metrics.get(f'http_reqs{sub}', {}).get('values', {}).get('count')
            errr = metrics.get(f'http_req_failed{sub}', {}).get('values', {}).get('rate')
            named = re.fullmatch(r'(.+)-r(\d+)(?:-try\d+)?', label)
            if named and t['med'] is not None:
                rounds.setdefault((named[1], workload, rate), {}).setdefault(int(named[2]), {})[engine] = t
            step_mem = slice_mem(mem, i * step_s, (i + 1) * step_s)
            m_mean, m_peak = mem_stats(step_mem)
            rows.append([label, engine, scenario, workload, str(rate),
                         fmt(count / step_s if count and step_s else None),
                         fmt(t['med']), fmt(t['p(95)']), fmt(t['p(99)']), fmt(t['p(99.9)']),
                         fmt(errr * 100 if errr is not None else None, 3),
                         fmt(m_mean), fmt(m_peak)])
    else:
        t = trend(metrics, 'http_req_duration')
        reqs = metrics.get('http_reqs', {}).get('values', {})
        errr = metrics.get('http_req_failed', {}).get('values', {}).get('rate')
        target = (bench.get('env') or {}).get('RATE') or ('150' if scenario == 'soak' else '-')
        rows.append([label, engine, scenario, workload, str(target),
                     fmt(reqs.get('rate')),
                     fmt(t['med']), fmt(t['p(95)']), fmt(t['p(99)']), fmt(t['p(99.9)']),
                     fmt(errr * 100 if errr is not None else None, 3),
                     fmt(run_mem_mean), fmt(run_mem_peak)])

out = []
out.append('# Bench report (generated by scripts/report.sh)\n')

out.append('## Latency / throughput / RSS — per engine x workload x rate\n')
out.append('| run | engine | scenario | workload | target rps | achieved req/s | p50 ms | p95 ms | p99 ms | p99.9 ms | err % | RSS mean MB | RSS peak MB |')
out.append('|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for r in rows:
    out.append('| ' + ' | '.join(r) + ' |')
out.append('')
out.append('> constant-load RSS columns are sliced per rate step from the sampler')
out.append('> timeline; other scenarios show whole-run RSS.\n')

# Paired by round, so that what drifts on the machine cancels out. The range is over the rounds: with three of them it
# is what was seen, not a confidence interval.
gaps = []
for (series, workload, rate), measured in sorted(rounds.items()):
    engines = sorted({engine for both in measured.values() for engine in both})
    common = [both for _, both in sorted(measured.items()) if len(both) == 2]
    if len(engines) != 2 or not common:
        continue
    cells = []
    for point in ('med', 'p(95)', 'p(99)'):
        deltas = [both[engines[0]][point] - both[engines[1]][point] for both in common]
        cells.append(f'{statistics.mean(deltas):+.2f} ({min(deltas):+.2f} to {max(deltas):+.2f})')
    gaps.append(f"| {series} | {workload} | {rate} | {' − '.join(engines)} | {len(common)} | " + ' | '.join(cells) + ' |')
if gaps:
    out.append('## Two engines measured in turn: the difference, round by round\n')
    out.append('| series | workload | target rps | difference | rounds | p50 ms | p95 ms | p99 ms |')
    out.append('|---|---|---:|---|---:|---:|---:|---:|')
    out.extend(gaps)
    out.append('')
    out.append('> Mean over the rounds, with the lowest and the highest. A positive value: the first engine is slower.\n')

if hosts:
    GB = 1024 ** 3
    out.append('## Runs and hosts (CARRY-02: the hardware travels with every run)\n')
    out.append('| run | engine | host CPU | cores | RAM GB | Docker VM CPUs / RAM GB | engine CPUs / RAM GB | PostgreSQL | umbrella commit |')
    out.append('|---|---|---|---:|---:|---:|---:|---|---|')
    for label, engine, h in hosts:
        host, docker, eng = h.get('host') or {}, h.get('docker') or {}, h.get('engine') or {}
        commit = (h.get('umbrella_commit') or 'unknown')[:10] + (' (dirty)' if h.get('umbrella_dirty') else '')
        database = 'its own machine' if (h.get('knobs') or {}).get('BENCH_DB_HOST') else 'same machine'
        out.append(f"| {label} | {engine} | {host.get('cpu', 'unknown')} | {host.get('cores', 0)} | "
                   f"{fmt((host.get('memory_bytes') or 0) / GB)} | "
                   f"{docker.get('NCPU') or 'n/a'} / {fmt((docker.get('MemTotal') or 0) / GB)} | "
                   f"{fmt(eng.get('cpus'), 2)} / {fmt((eng.get('memory_limit_bytes') or 0) / GB, 2)} | {database} | {commit} |")
    out.append('')

# A host record without a k6 summary is an aborted or remote run: list it, never drop it.
orphans = sorted(p.name for p in results.glob('*-host.json') if p.name not in paired)
if orphans:
    out.append('## Host records without a k6 summary (aborted runs, or a remote run whose summary is elsewhere)\n')
    for name in orphans:
        out.append(f'- `{name}`')
    out.append('')

# RAM ratio at PINNED, BOUNDED concurrency — deliberately NOT called a "RAM factor".
#
# This table must never be read as the 5-10x claim. BENCH-02 pins engine-b to
# `pm.static, max_children = 16` and caps every engine at `mem_limit: 1g`, so
# FPM's memory is constant by construction and the dependent variable is
# truncated: the rig cannot demonstrate OR refute the claim, and a ratio drawn
# from it is an artefact of the pinning, not a property of the runtimes.
# BENCH-05 (memory-scaling.js + engine-a-mem / engine-b-dyn) is the experiment
# that answers the question; quote that one.
out.append('## RSS ratio at pinned, bounded concurrency — NOT the 5-10x claim\n')
out.append('> **Do not quote these as the RAM factor.** BENCH-02 pre-forks FPM at a fixed 16\n'
           '> children and caps every engine at 1 GiB, which flattens FPM\'s memory curve before\n'
           '> the first sample. These ratios describe this rig, not the runtimes. The 5-10x claim\n'
           '> is tested by BENCH-05 (`run-bench.sh engine-b-dyn memscale`), which pins only CPU,\n'
           '> lets memory grow, and switches FPM to a dynamic pool.\n')
out.append('| scenario | workload | metric | engine-b / engine-a | engine-b / engine-c |')
out.append('|---|---|---|---:|---:|')
pairs = sorted({(s, w) for (s, w, _) in factors_src})
for s, w in pairs:
    b = factors_src.get((s, w, 'engine-b'))
    a = factors_src.get((s, w, 'engine-a'))
    c = factors_src.get((s, w, 'engine-c'))
    for idx, label in ((0, 'RSS mean'), (1, 'RSS peak')):
        fa = fmt(b[idx] / a[idx], 2) if b and a and b[idx] and a[idx] else 'n/a'
        fc = fmt(b[idx] / c[idx], 2) if b and c and b[idx] and c[idx] else 'n/a'
        if fa != 'n/a' or fc != 'n/a':
            out.append(f'| {s} | {w} | {label} | {fa} | {fc} |')
out.append('')

# BENCH-04 pool exhaustion counts.
starve = [r for r in runs if r['scenario'] == 'starve']
if starve:
    out.append('## BENCH-04 pool starvation (expected bounded 5xx once VUs > pool)\n')
    out.append('| engine | pool_exhausted (5xx count) | total reqs | p99.9 ms (hang detector, must be < 10000) |')
    out.append('|---|---:|---:|---:|')
    for r in starve:
        pe = r['metrics'].get('pool_exhausted', {}).get('values', {}).get('count', 0)
        total = r['metrics'].get('http_reqs', {}).get('values', {}).get('count')
        p999 = r['metrics'].get('http_req_duration', {}).get('values', {}).get('p(99.9)')
        out.append(f"| {r['engine']} | {int(pe)} | {int(total) if total else 'n/a'} | {fmt(p999)} |")
    out.append('')

# BENCH-03 soak dM.
#
# Windows ADAPT to the sampled span instead of demanding a fixed 30 min. A soak
# launched as `DURATION=30m` samples ~1799s once teardown is subtracted, and a
# hard `span >= 1800` gate reported INSUFFICIENT DATA for a run that had 289
# usable samples — a verdict lost to two seconds of arithmetic. The shape of the
# measurement (settle, then compare an early window against the final one) is
# what matters; its size should follow the data.
#
# Floor of 900s: below ~15 min a dM verdict is too weak to mean anything, and
# saying so is more useful than printing a confident number from 3 samples.
MIN_SPAN_S = 900
soaks = [r for r in runs if r['scenario'] == 'soak' and r['mem']]
if soaks:
    out.append('## BENCH-03 soak dM (leak verdict, PASS if |dM| <= max(1%, 5 MB))\n')
    out.append('| run | engine | span | first-window mean MB | last-window mean MB | dM MB | tolerance MB | slope MB/h ± 95 % (n) | verdict |')
    out.append('|---|---|---:|---:|---:|---:|---:|---:|---|')
    for r in soaks:
        mem = r['mem']
        span = mem[-1][0] - mem[0][0]
        if span < MIN_SPAN_S:
            out.append(f"| {r['run']} | {r['engine']} | {span}s | n/a | n/a | n/a | n/a | n/a | INSUFFICIENT DATA "
                       f"(need >= {MIN_SPAN_S}s for a meaningful verdict) |")
            continue
        # Settle = 20% of the run (capped at 10 min); windows = 30% (capped at 10 min).
        warm = min(600, int(span * 0.2))
        win = min(600, max(120, int(span * 0.3)))
        first = slice_mem(mem, warm, warm + win)
        last = slice_mem(mem, span - win, span + 1)
        m1, _ = mem_stats(first)
        m2, _ = mem_stats(last)
        dm = m2 - m1
        tol = max(0.01 * m1, 5.0)
        verdict = 'PASS' if abs(dm) <= tol else 'FAIL (drift -> AXE 2 native fix, not accepted)'
        # A short soak bounds the leak RATE it can detect; say so next to the verdict
        # so a PASS is never read as "no leak" when it means "no leak this fast".
        if verdict == 'PASS' and span < 3 * 3600:
            rate = tol / (span / 3600.0)
            verdict += f' (bounds leak rate at ~{rate:.0f} MB/h — window is {span // 60}min, not multi-hour)'
        fit = ols_slope(slice_mem(mem, warm, span + 1))
        slope = f'{fit[0]:+.2f} ± {fit[1]:.2f} (n={fit[2]})' if fit else 'n/a'
        out.append(f"| {r['run']} | {r['engine']} | {span // 60}min | {fmt(m1)} | {fmt(m2)} | {fmt(dm, 2)} | "
                   f"{fmt(tol, 2)} | {slope} | {verdict} |")
    out.append('')
    out.append('> dM windows adapt to the sampled span: settle for 20% (max 10min), then compare '
               'that window against the final one (30% of span, max 10min). Engine-a must have run '
               'with MAX_REQUESTS=1000000 (Trap 3) or worker recycling masks a leak. `docker stats` '
               'quantises to ~0.1 MiB, so treat sub-MB deltas as flat, not as precision.\n')
    out.append('> The slope is the least-squares fit of RSS over the settled window (everything after '
               'the settle), with its 95 % bound (Student t). RSS samples are autocorrelated, so the '
               'bound understates the true uncertainty: a leak claim needs the whole interval above '
               'zero, and a flat run is "no leak above this rate", not "no leak" (AGENTS.md §7).\n')

report = '\n'.join(out) + '\n'
(results / 'REPORT.md').write_text(report)
print(report)
print(f'-- written to {results / "REPORT.md"} --', file=sys.stderr)
PY
