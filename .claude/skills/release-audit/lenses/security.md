# Security lens cards (Phase 1)

Read by every `owasp-finder`. A finder owns one unit of `manifest.json` → `security_units`: a single
lens, or a bundle of four in a small run. It reads its own cards, the `[AUD-01]` surfaces its lenses own
(below), the threat notes and the evidence files named on each card. In full mode it also checks the
regression items of its lenses (`lenses/regressions.md`).

## The protocol's prompt (kept word for word)

> Analyze the entire provided source code based on the **OWASP Top 10**.
> 1. **Vulnerability Scan:** Identify potential attack vectors (SQL Injection, XSS, Deserialization, IDOR, CSRF).
> 2. **Input Validation:** Verify if input validation classes and sanitization methods are strict enough.
> 3. **Risk Assessment:** Classify identified risks by criticality (CRITICAL, HIGH, MEDIUM).
> Provide code snippets to show where the vulnerabilities are.

The edition is **OWASP Top 10:2025** (the current web edition; OWASP has published no web Top 10 for
2026). The 2026 list that applies to this repository is OWASP's **Top 10 for Agentic Applications
2026**, covered by the `AG` lens over the repository's own AI layer.

## How a finder works
1. Read `evidence/<repo>/SUMMARY.md` for every repository in scope. Psalm taint paths, `composer audit`
   advisories, igor KO lines and SEC-03 hits are candidates in their own right: confirm each in the code,
   or say why it does not hold.
2. Sweep the code for the card's patterns (`rg` first, then read). Follow a value from where it enters
   (PSR-7 request, CLI argument, queue payload, config, upstream response) to where it is used.
3. Check every control the card names. A control that holds goes under `## Checked` with its
   `path:line`, and that negative evidence is half the job.
4. Check the `[AUD-01]` surfaces your lenses own (the table below) and, in full mode, the regression
   items of your lenses at their current code (`lenses/regressions.md`).
5. Write the candidates file (`templates/candidates.md`). A candidate needs a `path:line` at the
   manifest commit, a snippet, a one-sentence claim, a severity from the rubric, and a native fix.

Reachability decides severity. Name the entry point (route, middleware, CLI command, queue consumer)
or say "library code: reachable only when an application wires it so".

## Severity rubric
| Severity | Meaning in Waffle |
|---|---|
| CRITICAL | Exploitable in the shipped defaults (skeleton, gateway) by an unauthenticated remote attacker: code execution, authentication bypass, another user's data, secret disclosure. |
| HIGH | Exploitable through shipped code paths under realistic preconditions (an authenticated user, a documented configuration, a common extension point). |
| MEDIUM | A missing defence-in-depth layer, or exploitable only through an extension point or a non-default configuration. |
| LOW | Hardening with an unlikely or theoretical path; a misleading security claim in a docblock. |
| INFO | Worth recording, no risk: a control that holds but is undocumented, a test gap on a security path. |

## The lens cards

### A01 Broken Access Control (SSRF included)
- **ABAC, fail-closed** (RFC-002): `SecureContainer` denies an action that has neither a voter nor
  `#[PublicAccess]`. Voters default to `false` and receive real subjects, resolved lazily and only for
  voted actions (`[FIX-01]` 5). Look for IDOR: object-level rules that check ownership, not just a role.
- **CORS** fail-closed (SEC-04); **path traversal** through `Assert::safePath()` / `within()` on every
  file path built from input (SEC-05, `[FIX-01]` 3 for uploads).
- **SSRF** (part of A01 since 2025): `SsrfGuard` default-on in `http-client`, resolve (IPv4 and IPv6) →
  validate → pin with `CURLOPT_RESOLVE`, no automatic redirects, the allow-list
  `waffle.security.ssrf.allowed_hosts` only. It re-runs on **every retry** (`[NET-02]`).
- **Exposure of non-public routes:** `/_docs` and the Swagger UI return 404 outside debug (`[API-01]`);
  `/waffle-metrics` exposure; `/healthz` and `/readyz` sit before `TrustedHostMiddleware` on purpose:
  check that nothing else does.
- **Gateway:** `Host` recomputed, `X-Forwarded-*` appended and never trusted, egress pinned.
- Evidence: Psalm `TaintedSSRF`, `TaintedFile`, `TaintedInclude`.

### A02 Security Misconfiguration
- **Shipped defaults** in `skeleton/`, `workspace/` and the gateway:
  - production refuses to boot without `APP_SECRET` and `WAFFLE_AUTH_SECRET`;
  - `APP_ENV=prod` with `APP_DEBUG=true` fails closed (`[FIX-01]` 9);
  - debug-only routes and headers stay debug-only (`/_docs`, the `[DXP-01]` profiler headers);
  - no stack trace in a production error body.
- **Images:**
  - non-root (`[FIX-01]` 13), `read_only` and `no-new-privileges` in the production compose;
  - base images pinned by digest;
  - only the gateway publishes a port.
- **`php.ini`** (`skeleton/docker/frankenphp/conf.d/app.ini` and its siblings):
  - `expose_php`, `display_errors`;
  - the PHP2Shell interim settings: `session.upload_progress.enabled=0` and, on PHP 8.5,
    `fatal_error_backtraces=0` (threat notes). Waffle uses no PHP sessions, so turning upload progress
    off costs nothing.
- **Headers:** a CSP with `form-action` and `base-uri` (`[FIX-01]` 15), and `X-Content-Type-Options`.
- **Caddyfile:** `FRANKENPHP_CONFIG` honoured (`[CARRY-09]`), `shutdown_delay` and the drain.

### A03 Software Supply Chain Failures
- `composer audit` is clean in every lock (evidence). Locks include the 2026-11-04 Symfony fixes (threat
  notes).
- **The PHP runtime is at `.php-floor` (8.5.14) or later everywhere a request is served:** the skeleton, the
  workspace, `waffle-dev`, the gateway, the CI images. Check `ARG` lines, `FROM` tags and digests, and
  `wfl images:pin --verify` (report-only).
- `composer.json` `php` constraints: does any package still allow a PHP release that PHP2Shell affects?
- `minimum-stability` and `prefer-stable` (the `[FIX-01]` 10 pattern); path repositories pinned by commit.
- **Pinned tools:**
  - igor and Mago start only through `scripts/igor-pinned.sh` and `scripts/mago-pinned.sh`, which check the
    downloaded program's SHA-256 before every run (the same two files in every repository);
  - Psalm and Infection versions are pinned;
  - TruffleHog runs in CI;
  - Actions are pinned in workflows.
- The release wave: the `RELEASE_INCLUDE` allowlist, the ancestry check, the release-tag guard.

### A04 Cryptographic Failures
- Secrets of 32 bytes or more (`Constant::MIN_SECRET_BYTES`), enforced at boot.
- HS256 keys have a floor (`[FIX-01]` 8).
- The CSRF key derives from `APP_SECRET` through HKDF-SHA256 unless `WAFFLE_CSRF_SECRET` is set
  (`SecretFactory`).
- HMAC-SHA256 over canonical payloads.
- `random_bytes` for every token; `password_hash` / `password_verify`.
- JWT: algorithms allow-listed, no `alg:none`, no HS/RS key confusion, `exp` / `nbf` / `iss` / `aud`.
- No home-made crypto. One Base64url implementation, not several.

### A05 Injection
- **SQL and identifiers:** every dialect compiler quotes identifiers and binds values
  (`[FIX-01]` 1, 14). That includes SQL Server and Oracle, which have generation tests only.
- **Other query languages:** the GraphQL, Mongo, KV and Cassandra compilers.
- **Header and CRLF injection** in response headers, redirects and the gateway's forwarded headers.
- **The gateway proxy path:**
  - request smuggling: a `Content-Length` and `Transfer-Encoding` ambiguity, a duplicated
    `Content-Length`, obsolete line folding, on the way in and on the way upstream;
  - hop-by-hop handling: `Connection`, every field it names, `TE`, `Upgrade` and `Proxy-*` removed
    before forwarding.

  The gateway's perimeter campaign (280 assertions) is the regression baseline.
- **SSE frames:** `SseBroadcastTransport` strips CR, LF, NUL and C0 controls from the raw channel
  (REACTIVE-01).
- **Log injection.**
- **Code generation:** Waffle Maker allow-lists identifiers and runs `php -l` before writing
  (`[FIX-01]` 17); compiled artefacts (`serializer:compile`, `container:compile`, `route:compile`) embed
  no unescaped input.
- **Output escaping:** a controller's bare string return is escaped by default (`[FIX-01]` 15).
- Evidence: Psalm `TaintedSql`, `TaintedHtml`, `TaintedHeader`, `TaintedShell`, `TaintedEval`,
  `TaintedTextWithQuotes`.

### A06 Insecure Design
- **Fail-open choices, deliberate or not:**
  - the rate limiter fails open while Redis is down (warning and metric; `closed` is configurable);
  - the circuit breaker's state is shared, so check whether tenants that should be isolated share a key;
  - the dead-letter store keeps the full envelope, so check who can read it.
- **Retries:** non-idempotent methods are never replayed without an opt-in; the total time across
  attempts is bounded; `RetryPolicy`, `TimeoutPolicy` and `CircuitBreakerPolicy` refuse a value above
  their ceilings (decided 2026-12-05).
- **Trust boundaries:** `APP_SECRET` as the root secret; the gateway in front of a legacy monolith; the
  stateless design (no PHP sessions anywhere).

### A07 Authentication Failures
- Read the `auth-bridge-audit` checklist first: JWT and JWKS, OAuth2/OIDC with PKCE, HMAC identity
  assertions (5 s TTL, IP binding, replay), API keys, Basic auth, `AuthenticatedClient`.
- Basic auth is constant-time, with no username enumeration (`[FIX-01]` 7).
- Rate limiting now exists (`[NET-01]`): is it wired in front of every authentication scheme in the
  skeleton?
- Authentication failures are logged on the `SECURITY` channel (`[FIX-01]` 6).
- Passkeys belong to the `WA` unit (its card below), a unit of its own whenever `auth` is in scope.

### A08 Software or Data Integrity Failures
- **`unserialize()` anywhere** (route cache: `[FIX-01]` 2, now `var_export` or `allowed_classes`).
- **Queue payloads:**
  - never `unserialize`, never a class name taken from a payload;
  - envelope fields (attempts, available-at) validated;
  - trace-context headers sanitized.
- **Serializer:** hydration never bypasses a `set` hook; depth and size are bounded (`[API-02]`).
- **AOT artefacts:** compiled normalizers that are missing, damaged, not in the manifest or writable by the
  worker fall back to the interpreted serializer. Until RC1 removes it, so does the deprecated compiled
  container, to reflection (`aot-compilation`).
- **Caches:** no shared caching of `Authorization` or `Cookie` responses, in the PSR-16 adapters and in
  the gateway's shield.

### A09 Security Logging and Alerting Failures
- CSRF and authentication failures reach the `SECURITY` channel with the client IP (`[FIX-01]` 6).
- `ErrorHandlerMiddleware` logs by rendered status: 5xx at `critical` with the trace, 4xx at `notice`
  (`[CARRY-10]`).
- Secrets never reach a log: tokens, `Authorization`, cookies, DSNs.
- **Alerting signals:**
  - breaker transitions are counted on `/waffle-metrics`;
  - a Redis outage under the limiter emits a warning and a metric;
  - fatal errors and memory exhaustion in a worker are visible, which PHP2Shell detection depends on.

### A10 Mishandling of Exceptional Conditions
- **Fail-secure** (AGENTS.md §1): no `@`, no generic catch that swallows. `YamlParser` no longer
  swallows its parse exception (`[FIX-01]` 12).
- **Code that must never throw:** a finish-request deferral, a broadcast flush, a health check (each
  with its own timeout).
- **Limits:** no timeout of 0 or infinity; outages become a cache miss, not a crash (the 2026-11-04
  router fix).
- **Memory exhaustion:** `queue:work` exits at its memory ceiling, and `MAX_REQUESTS` recycles workers.
  Check how the kernel handles a request that dies on its memory limit; CVE-2026-109618 lives on that
  path.
- PHP 8.5.12's SimpleXML regression (php-src #24488): no component source used SimpleXML on 2026-11-05.
  Check that this still holds.

### W1 Worker-state leaks across requests
- **igor:** 0 KO, read from the evidence. Every WARN is reviewed.
- **`#[WorkerSafe]`:** each one carries a reason that still holds; spot-check the 78 from `[CARRY-05]`.
- **Resetting:** a class that mutates per-request state implements `ResettableInterface` directly.
  Check DBAL pool reset and request affinity, `RequestBroadcastBuffer`, and `kernel->reset()`.
- **No hidden state:** no superglobals outside `GlobalsFactory`, no mutable statics, no
  `sys_get_temp_dir()`.
- **PHP2Shell CVE-2026-109619 lives at the engine level:** freed state from one request is reused by
  the next request on the same worker. The framework cannot fix the engine. It can make sure that:
  - every image runs the PHP of `.php-floor` or later;
  - an upgrade restarts every worker (the `[OPS-02]` rolling restart and drain);
  - `MAX_REQUESTS` recycling bounds a worker's life;
  - the deployment docs say so.

### W2 Timing-safe comparisons
- **SEC-03:** the evidence's `compare-audit.txt`, then the sites the scanner cannot see.
- `hash_equals` for every secret, token, HMAC, signature and CSRF comparison.
- No early return on a length mismatch before the constant-time compare.
- **Lookups that leak timing:** an API key found by an array key or SQL `WHERE` on the raw key is a
  lookup oracle; compare digests instead. The Basic-auth dummy-hash path (`[FIX-01]` 7).

### WA WebAuthn passkeys (scope: `auth`)
A unit of its own whenever `auth` is in scope. Read the `webauthn-passkeys` skill first. (The
`webauthn-auditor` agent applies fixes, so it stays out of an audit run.)
- User verification is enforced as configured, at registration and at assertion (`AUTH-01`).
- Challenges are bound to their ceremony, single use and expiring: a replayed assertion fails.
- Sign counters only move forward: a counter that goes back flags a cloned authenticator.
- The authenticator is stateless across requests (W1); the challenge store holds the only state.
- Test fixtures use fixed key pairs, and the Mago permit for the WebAuthn library covers the adapter only.
- Evidence: `evidence/auth/SUMMARY.md`.

### AG Agentic layer (OWASP Top 10 for Agentic Applications 2026)
- **Scope:** the umbrella only:
  - `.claude/`: skills, agents, `settings.json`, and the plugins (the `waffle-cockpit` hooks and the
    vendored `mattpocock-skills`);
  - `.mcp.json` and `scripts/mcp/`;
  - `AGENTS.md` and `CLAUDE.md`;
  - `scripts/claude/`;
  - the agent helpers in `bin/wfl`.
- **Evidence:** `evidence/umbrella/SUMMARY.md` (`wfl ai:check`).
- **Category names:** from the OWASP GenAI Security Project (published December 2025). Check the
  wording at genai.owasp.org before quoting it.

| ID | Risk | What to check here |
|---|---|---|
| ASI01 | Agent Goal Hijack | Untrusted text (issues, PR bodies, fetched pages, vendored skills, MCP results, subagent reports) is treated as data; AGENTS.md §6 and §9 rules hold. |
| ASI02 | Tool Misuse | The permission rules (allow / ask / deny) and the cockpit Bash guard cover what AGENTS.md §6 promises: release tags, force pushes, squash merges, host PHP, secret reads, `wfl audit:sign` and ledger writes. They are guard rails: find a spelling that slips past them. |
| ASI03 | Identity and Privilege Abuse | The GitHub MCP server is read-only; tokens are scoped; `gh auth token` is denied; each agent's `disallowedTools` matches its contract. |
| ASI04 | Agentic Supply Chain | MCP launchers pinned by digest; the vendored skills pinned to a commit and curated; the cockpit's code reviewed and validated. |
| ASI05 | Unexpected Code Execution | Hooks run only repository scripts; the mod runs only the commands its README lists; the guard parses chains, `sh -c`, `eval`, wrappers and `env` prefixes. |
| ASI06 | Memory and Context Poisoning | What agents load as trusted (`CLAUDE.md` imports, skills, memory) can be changed only through review. |
| ASI07 | Insecure Inter-Agent Communication | Subagent hand-backs and messages carry no authority; no permission is granted through them. |
| ASI08 | Cascading Failures | Background agents, loops and the release wave stop on failure instead of continuing. |
| ASI09 | Human-Agent Trust Exploitation | Human-only steps stay human: risk sign-off, release tags, merges; "done" means evidence. |
| ASI10 | Rogue Agents | Guard rails, not a sandbox (stated in the catalogue): is every irreversible action covered twice? |

## `[AUD-01]` surfaces: the lens that owns each
`[AUD-01]` names these surfaces. Each has one owning lens, and in a bundled run the bundle that holds that
lens owns it. The owner checks it as its card says.

| Surface | Owner | What it checks |
|---|---|---|
| `/waffle-metrics` | A01 | who can read it; no secret or topology in the series |
| Connection pooling | W1 | per-request reset and affinity; no connection or transaction left open |
| Rate limiter storage | A06 | fail-open or fail-closed by choice; keys that tenants cannot collide on |
| The resilient client and breaker | A10 | timeouts, the retry ceiling, non-idempotent replays, shared breaker keys |
| Queue payloads | A08 | no class name or `unserialize` from a payload; envelope fields bound |
| The serializer | A08 | hydration through `set` hooks; depth and size bounded |
| OpenAPI and Swagger dev routes | A02 | 404 outside debug |
| Health endpoints | A02 | no topology in public bodies; no query per hit; placement before `TrustedHostMiddleware` |
| WebAuthn | WA | its card |
| The EcoShield proxy path | A05 | smuggling, hop-by-hop handling, header injection; A01 checks egress and `X-Forwarded-*` trust, A08 shared caching |

## Threat notes (dated: refresh before each run)
**2026-12-29** (public advisories since 2026-11-21; the stack the audit reads runs PHP 8.5.14, FrankenPHP 1.14.3,
Caddy 2.11.9 and Predis 3.9.0, all fixed for what follows)
- **PHP 8.5.14** (2026-12-17, now the floor): 15 CVEs. Those a worker SAPI can reach:
  - CVE-2024-8928 (the temporary files of aborted requests fill the disk), CVE-2026-150739 (an unbounded loop in
    `DateTimeZone::getTransitions()`), CVE-2026-150728 (the files session handler);
  - CVE-2026-150690 and CVE-2026-150691 (OPcache shared-cache type confusion, JIT memory corruption);
  - CVE-2026-128988 and CVE-2026-150185 (shell escaping: a bypass with legacy charsets, a hang on ZTS builds);
  - CVE-2026-151070 and CVE-2026-151083 (MySQL escaping with gb18030, mysqlnd over-reads).
  - The others touch the Apache module, FPM, SOAP and PDO Firebird.
- **FrankenPHP 1.14.3** (2026-12-24): GHSA-gvm3-m7rw-gpvq (HTTP/3 0-RTT runs PHP with an unverified
  `REMOTE_ADDR`), GHSA-7hvr-6rhf-jcf9 (double slashes kept in `SCRIPT_NAME`), GHSA-73h6-mgvj-fg8v (a crash in
  extension workers).
  - 1.14.1 and 1.14.2 fixed three high ones: a placeholder document root (GHSA-629j-9g2w-m748,
    GHSA-h69m-723r-5w86) and a use-after-free of `getenv()` under the JIT (GHSA-2v8j-j26h-cpx5). Also
    GHSA-3qrj-qhp9-8p3c and GHSA-8m4q-mprv-2j9v (request targets and escaped paths that skip Caddy's path rules).
  - Two name no fixed release, but end at 1.14.2: GHSA-232x-8crf-5xq4 (embedded apps) and GHSA-qvv6-x7vg-cj95 (a
    document root on a FAT file system). Neither applies here.
- **Caddy** (published 2026-12-24, fixed in 2.11.5 or 2.11.9): GHSA-mwj6-mfrc-8vvq (high: a dot-form header spoofs a
  `$_SERVER` key), GHSA-78xx-29qj-496p (high: `handle_path` and `strip_prefix` against path rules),
  GHSA-88g7-23pf-hgq3 (escaped exact paths), GHSA-vcm3-56cf-hwwg (`read_body` ignored over HTTP/3).
- **Predis** GHSA-76pm-m236-89rf (2026-12-28, every release before 3.9.0): a persistent connection reused with the
  unread replies of an interrupted request. `cache` requires `^3.9.0`. The gateway's lock keeps 2.4.1 and its four
  advisories until the beta8 wave: known, do not report them again.
- **Symfony:** the 2026-11-04 advisories entered GitHub's database on 2026-12-01; every range ends below 8.1.11, and
  the locks are above it. **Guzzle** CVE-2026-147643: no lock holds Guzzle.
- **CISA KEV** (catalogue 2026.12.28): nothing new for this stack. CVE-2026-52910 (Linux kernel, added 2026-12-09)
  concerns the hosts: `bench/VM-SETUP.md` upgrades and restarts a machine before a run.
- Not checked: PostgreSQL, MySQL, MariaDB and MongoDB since November, and the CI actions.
- Sources: the security advisories of php/php-src, php/frankenphp, caddyserver/caddy and redis/redis on GitHub, the
  GitHub Advisory Database (Composer), CISA KEV.

**2026-11-21** (public advisories since 2026-11-05; the stack the audit reads ran PHP 8.5.12, FrankenPHP 1.13.2,
Caddy 2.11.7 and Redis 7.4.10 on that date)
- **PHP security release of 2026-11-19** (8.5.13, 8.4.28, 8.3.37, 8.2.36), rated critical by PHP for
  non-default or uncommon setups; **8.5.12 is affected**. Among its 18 CVEs, those a worker SAPI can reach:
  - session: CVE-2026-115560 (the 2026-10-23 advisory) is **now fixed**; CVE-2026-126714 (a partly overwritten
    session file, code execution); CVE-2026-129481 (use-after-free after an interrupted session shutdown);
  - core: CVE-2026-129474 (use-after-free in magic-method backtraces) and CVE-2026-129182
    (`last_fatal_error_backtrace` after shutdown);
  - date: CVE-2026-129496 (a timezone-cache use-after-free);
  - URI: CVE-2026-129438, and uriparser 1.0.3 (CVE-2026-48841);
  - standard: CVE-2026-128064 (a mixed-case `HTTPS://`/`FTPS://` URL sent in plain text) and CVE-2026-127960
    (folded response headers, denial of service);
  - Phar: CVE-2026-128090 (a signature bypass); DOM and SOAP fixes; FPM and CGI fixes do not apply here.
  - Upgrade, and restart every worker.
- **FrankenPHP:** 1.13.2 lacks the security fixes of 1.13.3 (2026-10-21), 1.13.4 (2026-10-26) and 1.13.5
  (2026-11-05); 1.13.6 (2026-11-19) bundles PHP 8.5.13 and Caddy 2.11.9. It lacks those of 1.14.1 (2026-12-03),
  1.14.2 (2026-12-17) and **1.14.3** (2026-12-24, PHP 8.5.14 in its `php8.5` image; `php8` is PHP 8.6 since 1.14.0).
  Worker-mode state across requests (lens W1):
  - GHSA-75j9-f38w-7vc9: a request refused for its body size re-runs the previous request's post-handler code;
  - GHSA-6ch7-hcgm-ch56: the `SID` constant keeps a previous request's session ID;
  - GHSA-hcv2-j2xv-j358: a body leaks when `php://input` is closed after its request ended;
  - GHSA-8qcf-v46r-g2mc: code of a previous request runs while the next client's output is active;
  - GHSA-8386-64gm-3m8q: per-request environment variables leak into later requests;
  - GHSA-pmvg-8483-mw84: `http_get_last_response_headers()` leaks upstream headers across requests;
  - GHSA-4gfw-9v29-gp9h: libxml's error state leaks across requests;
  - GHSA-cm3q-jw2q-9rh5 (SplTempFileObject streams) and GHSA-rgpj-f2qx-xwhf (`putenv()` at shutdown):
    use-after-free across requests;
  - GHSA-fq24-r53r-xcx3: queued requests run after their client disconnected.
  - Server, routing and headers (lenses A01, A02, A07): GHSA-j99q-3wr8-xj43 (high: non-PHP files run as PHP),
    GHSA-2x4j-r638-wxff (dot segments bypass path rules), GHSA-2725-rh2w-9j9w (an HTTP/2 `host` overrides
    `HTTP_HOST`), GHSA-388m-835f-7723 (a Basic auth header overrides `REMOTE_USER` and `env` values),
    GHSA-jvmv-5538-pqpg (open redirect), GHSA-v7hf-4gqv-hf8p (source served with a worker match rule),
    GHSA-j45x-h238-h4xx (`request_body_timeout` does not stop slow bodies).
  - Crashes (lens A10): GHSA-5f4m-ff4w-g458 (high: a client disconnect with an uncommon header name),
    GHSA-5359-vg53-5464, GHSA-q6vv-3p75-53wr, GHSA-ccgp-ch9h-533f.
  - Static binaries: GHSA-p746-jj3f-94p8 (the Brotli of CVE-2026-111497).
- **Caddy 2.11.9** (2026-11-05; 2.11.7 is affected): GHSA-q34h-28rj-5hjm (a request header overrides FastCGI
  `env` `HTTP_*`), a FastCGI path-matcher bypass through encoded slashes and dot segments, an HTTP/2 `host`
  that changes `HTTP_HOST`, a stricter `client_auth` dropped when TLS policies merge, go-jose
  GHSA-mgcc-cww5-fp2q.
- **Redis 7.4.12** (2026-10-26): a cluster-bus heap overflow, cluster mode only. No Redis advisory in November.
- **PostgreSQL** 18.7 / 17.12 / 16.16 / 15.20 / 14.25 (2026-11-12): 52 CVEs; the dev and bench images only.
- **Symfony:** the 2026-11-04 advisories now carry CVE ids (serializer CVE-2026-118515, -121623, -122053;
  http-client CVE-2026-121971, -123119); every range ends below 8.1.11, so the locks are not affected.
  CVE-2026-121619 (trusted proxies) touches framework-bundle and http-foundation, which no lock holds.
- **Composer packages:** no advisory published 2026-11-05 → 11-20 names a locked package (the GHSA Composer
  feed and FriendsOfPHP; ~110 packages were checked through the feed only, not one by one). PHPUnit's
  GHSA-9vw2-f4vp-x7gf covers 13.4.0–13.4.3 only.
- **CISA KEV:** CVE-2026-109619 is in the catalogue since 2026-10-26, with CVE-2026-109618 (this settles the
  2026-11-05 note); CVE-2026-111497 since 2026-10-27. Nothing added for this stack after 2026-11-05.
- **php-src #24488:** fixed in 8.4.28; the 8.5.13 changelog does not list it (unconfirmed for 8.5).
- Not checked: MongoDB and the Docker official images, the CI actions, OWASP's news.
- Sources: php.net/archive/2026.php and ChangeLog-8, github.com/php/frankenphp releases and security
  advisories, github.com/caddyserver/caddy releases, Redis and PostgreSQL release notes, Symfony's security
  blog, the GitHub Advisory Database, CISA KEV (catalogue of 2026-11-20).

**2026-11-05**
- **PHP2Shell** (PHP security release of 2026-10-21, CVSS 4.0 9.2 for both CVEs, exploited in the
  wild; CVE-2026-109618 has been in CISA's KEV catalogue since 2026-10-26, and sources differ on
  CVE-2026-109619):
  - CVE-2026-109618: memory exhaustion interrupts PHP while request data is half initialized, and the
    cleanup trusts it, so remote code execution.
  - CVE-2026-109619: state left by one request points at freed memory, and the next request on the same
    worker uses it, so remote code execution and memory disclosure.
  - Every SAPI that serves web requests is affected, FrankenPHP included. Fixed in 8.5.12 (8.4.27,
    8.3.36, 8.2.35).
  - Upgrading is the only complete fix, and **every worker must restart** afterwards.
  - PHP's interim settings: `memory_limit=-1` that applications cannot override (CVE-2026-109618);
    `session.upload_progress.enabled=0`, plus `fatal_error_backtraces=0` on 8.5 (CVE-2026-109619).
- **CVE-2026-115560** (advisory of 2026-10-23): an unlikely code-execution path in session upload
  progress, **not fixed in 8.5.12**. Until the next regular release PHP suggests
  `session.upload_progress.enabled=0`.
- **CVE-2026-111497**: the Brotli decoder bundled in PHP's Windows builds (fixed in `8.5.12-1`). Linux
  images are not those builds. Still check whether any shipped image decodes Brotli request bodies, and
  through which library.
- **php-src #24488:** 8.4.27 and 8.5.12 can crash SimpleXML applications (a separate garbage-collector
  change).
- **Symfony security releases of 2026-11-04:**
  - `symfony/filesystem` GHSA-6prc-h956-hxjq (fixed in 8.1.11);
  - `symfony/serializer` CVE-2026-118515 and two more;
  - `symfony/http-client` GHSA-gq53-v8w2-gjhj and GHSA-c7hm-wqwp-f9v8.

  Every lock was refreshed on 2026-11-05; check that none regressed.
- Sources: PHP's 2026 news archive (php.net/archive/2026.php), Tenable's PHP2Shell FAQ, watchTowr's
  CVE-2026-109618 FAQ, Help Net Security (2026-10-21), and Log_Beta7 §5 for the Symfony releases.
