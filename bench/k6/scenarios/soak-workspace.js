// bench/k6/scenarios/soak-workspace.js — the 72 h workspace soak ([STAB-01], bench/soak/).
//
// A fixed arrival rate (__ENV.RATE, default 300 rps per stack) for __ENV.DURATION (default 72h), through the
// soak stack's load balancer (__ENV.TARGET, e.g. http://127.0.0.1:18094). The mix covers what the workspace
// runs in production, each request kind tagged `kind` so the summary splits by it:
//
//   home 30 · db 20 · dto 15 · auth 10 · defer 10 · fanout 10 · trace 5   (per 100 requests)
//
//   home    GET /                       the plain pipeline, the HomeService and the cache
//   db      POST /data/users            a pooled PDO lease inside TransactionIsolationMiddleware
//   dto     POST /register              #[Dto] hydration and property-hook validation
//   auth    GET /hello/{name}           the RestrictedAccess voter
//   defer   GET /bench/defer            4 tasks deferred past the response (finish-request, SPK-01's route)
//   fanout  GET /async/fan-out          3 concurrent outbound calls, through the retry and breaker clients
//   trace   GET /trace-downstream       a W3C traceparent extracted by the TracingMiddleware
//
// The order is deterministic (indexed by the global iteration counter), never random: two runs send the same
// requests. The queue's load comes from the producer container, not from k6. The verdict does not come from
// this file: soak.py samples memory, workers, pools and logs on the host and computes the slopes; the
// thresholds below are recorded, never a reason to stop a run. Each failed request is logged with its time.

import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { TREND_STATS } from '../lib/common.js';

const BASE_URL = __ENV.TARGET || 'http://127.0.0.1:18094';
const RATE = parseInt(__ENV.RATE || '300', 10);
const DURATION = __ENV.DURATION || '72h';
const RUN_ID = __ENV.RUN_ID || new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const RESULTS = __ENV.RESULTS || 'results';
// Virtual users k6 may add when answers slow down: two seconds of the rate for a soak, one for a ladder's step.
const MAX_VUS = parseInt(__ENV.MAX_VUS || String(RATE * 2), 10);

// 20 slots == 100 %, interleaved so every half already approximates the mix.
const PATTERN = [
  'home', 'db', 'dto', 'home', 'auth', 'defer', 'home', 'fanout', 'db', 'trace',
  'home', 'dto', 'db', 'home', 'auth', 'defer', 'fanout', 'home', 'db', 'dto',
];

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

export const requests = {
  home: () => http.get(`${BASE_URL}/`, { tags: { kind: 'home' } }),
  db: () => http.post(`${BASE_URL}/data/users`, null, { tags: { kind: 'db' } }),
  dto: () =>
    http.post(
      `${BASE_URL}/register`,
      JSON.stringify({ email: 'soak@example.com', username: 'soak-k6', age: 30, signupIp: '192.0.2.10' }),
      { headers: JSON_HEADERS, tags: { kind: 'dto' } },
    ),
  auth: () => http.get(`${BASE_URL}/hello/soak`, { tags: { kind: 'auth' } }),
  defer: () => http.get(`${BASE_URL}/bench/defer?mode=deferred&tasks=4&work=200`, { tags: { kind: 'defer' } }),
  fanout: () => http.get(`${BASE_URL}/async/fan-out`, { tags: { kind: 'fanout' } }),
  trace: () => http.get(`${BASE_URL}/trace-downstream`, { headers: { traceparent: TRACEPARENT }, tags: { kind: 'trace' } }),
};

const KINDS = Object.keys(requests);

export const options = {
  scenarios: {
    soak: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: Math.min(MAX_VUS, Math.max(20, Math.ceil(RATE / 2))),
      maxVUs: MAX_VUS,
      gracefulStop: '30s',
    },
  },
  summaryTrendStats: TREND_STATS,
  // One series per kind in the summary, so a drift in one path is not averaged away.
  thresholds: Object.fromEntries(
    KINDS.flatMap((kind) => [
      [`http_req_duration{kind:${kind}}`, ['p(99)<2000']],
      [`http_req_failed{kind:${kind}}`, ['rate<0.001']],
    ]),
  ),
  discardResponseBodies: true,
};

export default function () {
  const kind = PATTERN[exec.scenario.iterationInTest % PATTERN.length];
  const response = requests[kind]();
  const ok = response.status >= 200 && response.status < 300;
  check(response, { 'status 2xx': () => ok }, { kind });
  if (!ok) {
    // One log line per failed request, stamped by k6 (soak.py runs it with --log-format=json): the harness dates
    // each failure against the chaos windows. Status 0 is a transport error (refused, reset, timeout).
    console.warn(JSON.stringify({ soak_failure: true, kind, status: response.status, error: response.error_code }));
  }
}

export function handleSummary(data) {
  data.soak = { run_id: RUN_ID, target: BASE_URL, rate: RATE, duration: DURATION, pattern: PATTERN };
  const path = `${RESULTS}/soak-workspace-${RUN_ID}.json`;
  const lines = KINDS.map((kind) => {
    const duration = data.metrics[`http_req_duration{kind:${kind}}`];
    const failed = data.metrics[`http_req_failed{kind:${kind}}`];
    const p99 = duration ? duration.values['p(99)'].toFixed(2) : 'n/a';
    const rate = failed ? (failed.values.rate * 100).toFixed(3) : 'n/a';
    return `  ${kind.padEnd(7)} p(99)=${p99}ms failed=${rate}%`;
  });
  const out = { stdout: ['', `soak-workspace ${RUN_ID}`, ...lines, `  json -> ${path}`, ''].join('\n') };
  out[path] = JSON.stringify(data, null, 2);
  return out;
}
