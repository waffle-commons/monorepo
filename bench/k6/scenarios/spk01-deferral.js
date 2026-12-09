// bench/k6/scenarios/spk01-deferral.js — the SPK-01 gate ([SPK-01] [ASYNC-01], D11): what a request's deferred
// tasks cost, and whether they stay off its response, on the workspace production image's /bench/defer route
// (workspace/app/Controller/BenchDeferralController.php, open only under APP_ENV=bench).
//
// Run it through bench/spk01/spk01.py: `drive` from generator G against host 2 (a figure), `local` on one machine
// (a function check, never a figure). spk01.py samples the subject's CPU on its own host; this file only offers
// the load and records what the client saw. Four groups of steps, each step its own k6 scenario, one at a time:
//
//   overhead    open model at RATE, work 0:  none · deferred 16 · deferred 64 · deferred 8 × 8 rounds
//               → the runner's own cost per deferred task at low load: CPU per request against the task count
//   saturation  closed model, VUS virtual users, work 0:  none · deferred 64
//               → the same cost with every worker of the subject busy, in CPU and in worker time
//                 (a method amendment of 2026-12-09; VUS at least twice the subject's workers)
//   latency     open model at RATE:  none · deferred · inline, for the light and the heavy profile
//               → the response's latency with the work deferred, done inline, or absent
//   capacity    closed model, VUS virtual users:  none · deferred · inline, same profiles
//               → the throughput each mode sustains on the subject's CPUs
//
//   light  4 tasks × 500 hashes (about a millisecond of work in all)   heavy  16 tasks × 2 500 hashes
//
// Each group runs REPEATS times, and odd repeats reverse the order of the modes, so that a drift over the run does
// not fall on one mode. Between steps, REST lets the last requests' deferred tasks finish. The plan, the knobs and
// the moment the first step's clock starts go into the summary, which spk01.py analyze reads.

import http from 'k6/http';
import exec from 'k6/execution';
import { TREND_STATS } from '../lib/common.js';

const BASE_URL = __ENV.TARGET || 'http://127.0.0.1:18095';
// The workspace trusts the host `localhost` (workspace/config/app.yaml): a generator reaching host 2 by address
// sends it explicitly.
const HOST = __ENV.HOST_HEADER || 'localhost';
const RATE = intOf('RATE', 100);
const VUS = intOf('VUS', 32);
const STEP = secondsOf('STEP', '60s');
const REST = secondsOf('REST', '10s');
const WARMUP = secondsOf('WARMUP', '30s');
const REPEATS = intOf('REPEATS', 3);
const RUN_ID = __ENV.RUN_ID || new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const RESULTS = __ENV.RESULTS || 'results';

export const PROFILES = {
  zero16: { tasks: 16, rounds: 1, work: 0 },
  zero64: { tasks: 64, rounds: 1, work: 0 },
  zero8x8: { tasks: 8, rounds: 8, work: 0 },
  light: { tasks: 4, rounds: 1, work: 500 },
  heavy: { tasks: 16, rounds: 1, work: 2500 },
};

const PARAMS = { headers: { Host: HOST } };

function intOf(name, fallback) {
  const value = parseInt(__ENV[name] || String(fallback), 10);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a whole number above 0`);
  }
  return value;
}

function secondsOf(name, fallback) {
  const text = __ENV[name] || fallback;
  const match = /^(\d+)(s|m|h)$/.exec(text);
  if (match === null) {
    throw new Error(`${name} must read like 30s, 5m or 1h, got ${text}`);
  }
  return parseInt(match[1], 10) * { s: 1, m: 60, h: 3600 }[match[2]];
}

function url(step) {
  return `${BASE_URL}/bench/defer?mode=${step.mode}&tasks=${step.tasks}&rounds=${step.rounds}&work=${step.work}`;
}

function orderFor(modes, repeat) {
  return repeat % 2 === 1 ? modes.slice().reverse() : modes;
}

// The steps, in the order they run, with their offsets from the start of the first scenario.
function plan() {
  const steps = [];
  let offset = WARMUP + REST;
  const add = (repeat, group, profile, mode, model) => {
    const shape = profile === 'none' ? { tasks: 0, rounds: 1, work: 0 } : PROFILES[profile];
    const name = `r${repeat + 1}_${group}_${profile}_${mode}`;
    steps.push({ name, repeat: repeat + 1, group, profile, mode, model, offset_s: offset, duration_s: STEP, ...shape });
    offset += STEP + REST;
  };
  for (let repeat = 0; repeat < REPEATS; repeat++) {
    // overhead: `none` is the zero-task point of the line; the 8 × 8 step costs the drain rounds.
    const overhead = [['none', 'none'], ['zero16', 'deferred'], ['zero64', 'deferred'], ['zero8x8', 'deferred']];
    for (const [profile, mode] of orderFor(overhead, repeat)) {
      add(repeat, 'overhead', profile, mode, 'open');
    }
    // saturation: the line's two ends again, with every worker of the subject busy.
    for (const [profile, mode] of orderFor([['none', 'none'], ['zero64', 'deferred']], repeat)) {
      add(repeat, 'saturation', profile, mode, 'closed');
    }
    for (const group of [['latency', 'open'], ['capacity', 'closed']]) {
      for (const profile of ['light', 'heavy']) {
        for (const mode of orderFor(['none', 'deferred', 'inline'], repeat)) {
          add(repeat, group[0], profile, mode, group[1]);
        }
      }
    }
  }
  return steps;
}

export const PLAN = plan();

function scenarioOf(step) {
  const common = {
    startTime: `${step.offset_s}s`,
    gracefulStop: '5s',
    env: { MODE: step.mode, TASKS: String(step.tasks), ROUNDS: String(step.rounds), WORK: String(step.work) },
    tags: { group: step.group, profile: step.profile, mode: step.mode, repeat: String(step.repeat) },
  };
  if (step.model === 'closed') {
    return { executor: 'constant-vus', vus: VUS, duration: `${step.duration_s}s`, ...common };
  }
  return {
    executor: 'constant-arrival-rate',
    rate: RATE,
    timeUnit: '1s',
    duration: `${step.duration_s}s`,
    preAllocatedVUs: Math.max(10, Math.ceil(RATE / 5)),
    maxVUs: Math.max(50, RATE * 2),
    ...common,
  };
}

const scenarios = {
  // Not measured: opcache, JIT and the pools warm up on every mode before the first step.
  warmup: {
    executor: 'constant-arrival-rate',
    rate: RATE,
    timeUnit: '1s',
    duration: `${WARMUP}s`,
    preAllocatedVUs: Math.max(10, Math.ceil(RATE / 5)),
    maxVUs: Math.max(50, RATE * 2),
    gracefulStop: '5s',
    env: { MODE: 'warmup' },
    tags: { group: 'warmup' },
  },
};
const thresholds = {};
for (const step of PLAN) {
  scenarios[step.name] = scenarioOf(step);
  // Conditions that always hold: they only make k6 keep each step's own series in the summary.
  thresholds[`http_req_duration{scenario:${step.name}}`] = ['max>=0'];
  thresholds[`http_req_failed{scenario:${step.name}}`] = ['rate>=0'];
  thresholds[`http_reqs{scenario:${step.name}}`] = ['count>=0'];
  if (step.model === 'open') {
    thresholds[`dropped_iterations{scenario:${step.name}}`] = ['count>=0'];
  }
}

export const options = {
  scenarios,
  thresholds,
  summaryTrendStats: TREND_STATS,
  discardResponseBodies: true,
  // The subject's logs name the generator's requests.
  userAgent: 'waffle-spk01/1',
};

// The route must be open (APP_ENV=bench) and answer each shape as planned, or nothing is measured.
export function setup() {
  const shapes = [{ mode: 'none', tasks: 0, rounds: 1, work: 0 }];
  for (const name of Object.keys(PROFILES)) {
    for (const mode of ['deferred', 'inline']) {
      shapes.push({ mode, ...PROFILES[name] });
    }
  }
  for (const shape of shapes) {
    const response = http.get(url(shape), Object.assign({ responseType: 'text' }, PARAMS));
    if (response.status !== 200) {
      throw new Error(`${url(shape)} answered ${response.status}: is the subject running with APP_ENV=bench?`);
    }
    const body = JSON.parse(response.body);
    const same = body.mode === shape.mode && body.tasks === shape.tasks && body.rounds === shape.rounds
      && body.work === shape.work;
    // At the response, a deferred request still holds its first round's tasks: none has run yet.
    const pending = shape.mode === 'deferred' ? shape.tasks : 0;
    if (!same || body.pending !== pending) {
      throw new Error(`${url(shape)} answered ${response.body}`);
    }
  }
  // The steps' offsets count from here. The log line backs the summary's setup_data up.
  const t0 = Date.now();
  console.log(JSON.stringify({ spk01_t0_ms: t0 }));
  return { t0_ms: t0 };
}

const WARMUP_SHAPES = [
  { mode: 'none', tasks: 0, rounds: 1, work: 0 },
  { mode: 'deferred', ...PROFILES.light },
  { mode: 'inline', ...PROFILES.light },
  { mode: 'deferred', ...PROFILES.zero64 },
];

export default function () {
  const step = __ENV.MODE === 'warmup'
    ? WARMUP_SHAPES[exec.scenario.iterationInTest % WARMUP_SHAPES.length]
    : { mode: __ENV.MODE, tasks: __ENV.TASKS, rounds: __ENV.ROUNDS, work: __ENV.WORK };
  const response = http.get(url(step), PARAMS);
  if (response.status !== 200) {
    // One line per failed request, stamped by k6 (spk01.py runs it with --log-format=json).
    console.warn(JSON.stringify({ spk01_failure: true, step: exec.scenario.name, status: response.status,
      error: response.error_code }));
  }
}

export function handleSummary(data) {
  data.spk01 = {
    run_id: RUN_ID, target: BASE_URL, host: HOST, rate: RATE, vus: VUS, step_s: STEP, rest_s: REST,
    warmup_s: WARMUP, repeats: REPEATS, profiles: PROFILES, plan: PLAN,
  };
  const path = `${RESULTS}/spk01-${RUN_ID}.json`;
  const lines = PLAN.map((step) => {
    const count = data.metrics[`http_reqs{scenario:${step.name}}`];
    const duration = data.metrics[`http_req_duration{scenario:${step.name}}`];
    const failed = data.metrics[`http_req_failed{scenario:${step.name}}`];
    const rps = count ? (count.values.count / step.duration_s).toFixed(1) : 'n/a';
    const med = duration ? duration.values.med.toFixed(2) : 'n/a';
    const p99 = duration ? duration.values['p(99)'].toFixed(2) : 'n/a';
    const rate = failed ? (failed.values.rate * 100).toFixed(3) : 'n/a';
    return `  ${step.name.padEnd(30)} ${String(rps).padStart(8)} rps  med=${med}ms p99=${p99}ms failed=${rate}%`;
  });
  const out = { stdout: ['', `spk01-deferral ${RUN_ID}`, ...lines, `  json -> ${path}`, ''].join('\n') };
  out[path] = JSON.stringify(data, null, 2);
  return out;
}
