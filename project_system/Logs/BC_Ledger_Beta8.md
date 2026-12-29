---
title: "BC Ledger Beta 8"
date_created: '2026-12-04'
date_updated: '2026-12-28'
type: project
status: decided
tags:
  - waffle
  - beta8
  - contracts
  - api-freeze
aliases: []
---

# [FRZ-01] Contracts BC ledger: `waffle-commons/contracts` for 0.1.0-beta8

**Status:** Decided, 2026-12-05 (§10): every row decided by the maintainer; the closing pass (3.3) follows.

This ledger merges the seven batch reviews of the beta8 API freeze into one record: every symbol of
`contracts/src`, its verdict, why, who uses it, and what would change. Nothing in the code changed during
the review. Every row that is not CONFIRM is a decision for the maintainer (§4); fixes land only once
decided, contracts first. Audit findings appear by ID only. The `BC-POLICY.md` draft that goes with this
ledger stays out of git until the maintainer has reviewed it.

**Contents:** 1. Scope and method · 2. Counts by verdict · 3. The ledger, one table per namespace ·
4. Decisions for the maintainer · 5. `mixed` · 6. Markers · 7. The FRZ-03 inventory · 8. Open questions ·
9. Hand-offs outside contracts · 10. Decisions, 2026-12-05

## 1. Scope and method

- **Scope.** Every PHP file under `contracts/src`, working tree of `pre-release/0.1.0-beta8`, on
  2026-12-04: 195 files in 35 top-level namespaces, one top-level symbol per file. The reviewers added a
  row for each member that needs its own verdict, and for each symbol they propose to add: 265 rows in
  all (195 symbols, 64 members, 6 proposed symbols).
- **Coverage.** The union of the seven batches' reviewed files was compared with
  `find contracts/src -type f -name '*.php'`: 195 of 195 files covered, no file missing, none reviewed
  twice.
- **Batches.** Seven `bc-reviewer` runs, one per area, read-only (no edit, no git, composer or Docker
  write). The areas and their sizes are in §2.
- **Checklist per symbol** (the `api-freeze` skill): final naming; explicit parameter, return and
  property types (the `[ARCH-01]` bar, no `mixed`); no leaked implementation (no sibling concrete class,
  vendor SDK or transport type in a signature); complete PHPDoc semantics (preconditions, failure modes
  through contract exception interfaces, side effects, `extends ResettableInterface` when request-scoped);
  extensibility (a method added to an interface later breaks every implementer).
- **Usage counts.** `wfl xref <Symbol> --tests` (fixed-string search, vendor excluded, sanity-checked),
  narrowed with namespace-qualified strings where one name prefixes another. Its blind spots were searched
  by hand: the gitignored EcoShield gateway, the extensionless `bin/waffle` scripts of the template apps,
  the Academy and the maker stubs. *Implementers* are classes outside contracts that implement or extend
  the symbol; *callers* are the other files outside contracts that reference it. Each batch states its
  inclusion rule, and the rules differ slightly, so counts compare within a namespace, not across batches:
  - auth: callers reference the symbol in code (docblock-only mentions excluded); the gateway counted by hand.
  - data: production implementers only (test doubles are named under "breaks"); callers are production
    files, template apps included; a member row counts that member's callers.
  - telemetry-runtime-spikes: implementers include tests and anonymous classes; callers include src, tests,
    template apps and docblock mentions.
  - security-routing: implementers include test doubles and the console stubs; callers are every other
    reference site (attribute uses count), imports and doc comments removed.
  - http-net: implementers include test doubles, not PHPUnit mocks; comment-only mentions excluded.
  - console-container: distinct files (src and tests, components and template apps); member rows count
    declarations and call-site lines.
  - queue-cache-api: files outside `contracts/src`, blind spots checked by hand.
- **Verdicts.**
  - CONFIRM: frozen for v1.x as it is. A CONFIRM row may still carry a documentation-only correction.
  - FIX: changed before the tag.
  - DEPRECATE: deprecated in beta8 (`[FRZ-02]`), removed at RC1 (`[RC-02]`).
  - INTERNAL: marked `@internal` and excluded from the promise in `BC-POLICY.md` (D12).
  - REMOVE: deleted before the tag.
  - OPEN: waits on a spike verdict (SPK-01, SPK-02, SPK-03); the row states its go and its no-go change.
- **Decisions.** Every FIX, DEPRECATE, INTERNAL, REMOVE and OPEN row is numbered D-001 to D-169 in ledger
  order and listed in §4 with its exact change and the consumers it breaks. Once decided, fixes land
  contracts-first, reach the consumers through `wfl sync:contracts` and are gated in each of them; the
  closing pass (3.3) re-reviews every namespace that changed.

## 2. Counts by verdict

| Batch | Namespaces | Files | Rows | CONFIRM | FIX | DEPRECATE | INTERNAL | REMOVE | OPEN |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| auth | Auth (with Assertion, Exception, Oauth, Token, WebAuthn, WebAuthn\Exception) | 33 | 46 | 11 | 19 | 0 | 0 | 1 | 15 |
| data | Data, Validation | 27 | 38 | 19 | 17 | 0 | 0 | 2 | 0 |
| telemetry-runtime-spikes | Telemetry, Health, Runtime, System, Async, Reactive | 30 | 36 | 14 | 9 | 0 | 0 | 2 | 11 |
| security-routing | Security, Attribute, Constant, Enum, Controller, Handler, Routing | 30 | 43 | 16 | 13 | 12 | 2 | 0 | 0 |
| http-net | HttpClient, CircuitBreaker, RateLimit, Http, Pipeline, ErrorHandler, Exception | 28 | 31 | 15 | 15 | 1 | 0 | 0 | 0 |
| console-container | Console, Config, Parser, Service, Core, Container, EventDispatcher | 24 | 41 | 5 | 28 | 0 | 3 | 5 | 0 |
| queue-cache-api | Queue, Cache, Mailer, OpenApi, Serializer | 23 | 30 | 16 | 13 | 1 | 0 | 0 | 0 |
| **Total** | **35 namespaces** | **195** | **265** | **96** | **114** | **14** | **5** | **10** | **26** |

The 169 decisions, grouped as in §4:

| Group | What it holds | Decisions |
|---|---|---:|
| A | Additive: documentation, new constants or interfaces, `@internal` markers; no consumer has to change (84 FIX, 5 INTERNAL) | 89 |
| B | A change to an existing signature, type, modifier or accepted input; the consumers named follow in the same wave | 30 |
| C | Deprecations (FRZ-02): nothing breaks at beta8, RC1 removes them | 14 |
| D | Removals before the tag | 10 |
| E | OPEN, waiting on a spike verdict (SPK-01: 5, SPK-02: 6, SPK-03: 15) | 26 |

## 3. The ledger, one table per namespace

Symbols are relative to `Waffle\Commons\Contracts\<Namespace>\`. "Impl. / callers" gives the
implementers, then the callers, as each batch counted them (§1). For a CONFIRM row, the change column holds
the change itself; for every other row it holds the decision number and a short summary, and §4 holds the
exact change.

### Async

Batch telemetry-runtime-spikes · 4 files · 5 rows: 5 OPEN (SPK-01).

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `DeferredTaskInterface` | interface | OPEN | Waits for SPK-01. Reviewed in full: name, types and the task-side failure rule (any Throwable is contained) are sound. The run() docblock still calls the Fiber an isolation boundary, which M-api-async-10 corrected in the runner and the async explanation but not in the contract. name() stays a method (M-foundation-07). | 5 / 3 | D-001 · go: PHPDoc only; no-go: deprecate, remove at RC1 |
| `TaskRunnerInterface` | interface | OPEN | Waits for SPK-01. Extends ResettableInterface, and async's DeferredTaskRunner declares the clause directly (igor). The run() docblock describes neither the drain rounds for tasks deferred during run() nor their bound (M-api-async-09), and repeats the per-task Fiber wording (M-api-async-10). | 4 / 10 | D-002 · go: PHPDoc only (drain rounds); no-go: deprecate |
| `Exception\AsyncExceptionInterface` | exception interface | OPEN | Waits for SPK-01. The namespace's root exception marker, extends Throwable; async's InvalidBudgetException implements it. Nothing catches it yet, which is normal for a root marker. | 1 / 0 | D-003 · go: none; no-go: deprecate |
| `Exception\DeferralBudgetExceededExceptionInterface` | exception interface | OPEN | Waits for SPK-01. Named and typed; extends AsyncExceptionInterface; TaskRunnerInterface::defer() declares it in @throws, so that failure mode goes through a contract interface as the checklist asks. | 1 / 0 | D-004 · go: none; no-go: deprecate |
| `Exception\DeferralBudgetExceededExceptionInterface::budget` | method | OPEN | M-api-async-14 left this getter to the BC review. Keep budget(): int. M-foundation-07 keeps contract getters as methods for v1, because replacing one with a property breaks implementers and callers, and every other getter in these namespaces stays a method. A property hook would cost only async's one implementer, but would be the single exception. | 1 / 0 | D-005 · go: keep the method; no-go: removed with the interface |

### Attribute

Batch security-routing · 2 files · 2 rows: 2 CONFIRM.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Dto` | attribute | CONFIRM | Final readonly class-level marker read by waffle's argument resolver, utils' DTO-shape reader and serializer's compile command. The docblock names only the resolver. | 0 / 102 | Docs only: name the three things #[Dto] drives: controller argument hydration, the compiled serializer, and the OpenAPI schema (through utils' DTO-shape reader). |
| `ListOf` | attribute | CONFIRM | Final readonly; `@param 'int'\|'float'\|'string'\|'bool'\|class-string $type` is exact, and the docblock states the one-level limit. Read by utils' DTO-shape reader, used by serializer and openapi. | 0 / 37 | none |

### Auth

Batch auth · 33 files · 46 rows: 11 CONFIRM, 19 FIX, 1 REMOVE, 15 OPEN (SPK-03). The four proposed symbols at
the end of the table do not exist in contracts yet.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `AuthenticationBridgeInterface` | interface | FIX | Name, types and perimeter are final: `authenticate(ServerRequestInterface): ?UserIdentityInterface`, where null (anonymous) is a real state, with @throws AuthenticationExceptionInterface and the first-match, fail-closed order documented. One docblock sentence says the bridge records 'the original client IP'. The implementation records the peer address the server observed (REMOTE_ADDR), and the Http namespace uses 'client IP' for the address ClientIpResolverInterface resolves (S-A07-05 wording). Call-only seam. | 1 / 5 | D-006 · docblock only: peer-address wording |
| `AuthenticatorInterface` | interface | CONFIRM | supports() is a presence-only check. authenticate() returns a verified UserIdentityInterface or throws AuthenticationExceptionInterface. Statelessness is stated, and the only types are PSR-7. App-implemented (5 implementers), so it must not grow: if 1.x wants an RFC 9110 WWW-Authenticate challenge, it goes in a separate optional interface, never in a new method here. | 5 / 2 | none |
| `Constant` | final class (typed constants) | FIX | Already final (M-foundation-06 does not apply here), every constant typed, and contracts' ConstantTest asserts every value. Missing: the bridge's key-derivation labels. A bridge peer must reproduce them to verify assertions, which makes them wire protocol like ASSERTION_HEADER and the `CLAIM_*` names. Yet they exist only as constants of the two templates' SecretFactory, as a literal in the workspace legacy receiver, and in the template tests, the READMEs and the documentation pages (S-A04-03). | 0 / 46 | D-007 · additive: three HKDF label constants |
| `Constant::SECRET_ENV_KEY` | class constant | FIX | Value final. The docblock calls it 'the shared authentication signing secret'. Since S-A04-03 the templates treat it as the bridge's root secret and derive one key per purpose from it. | 0 / 6 | D-008 · docblock only: the root secret |
| `Constant::CLAIM_IP_HASH` | class constant | FIX | Value 'iph' final. The docblock gives hex(HMAC-SHA256(clientIp, WAFFLE_AUTH_SECRET)). Since S-A04-03 the HMAC is keyed with the derived assertion key, and the hashed value is whatever address AssertionSignerInterface::hashClientIp() receives (S-A07-05 wording). | 0 / 5 | D-009 · docblock only: derived key, passed address |
| `Constant::OAUTH_TRANSACTION_COOKIE` | class constant | REMOVE | No code outside contracts uses it: the auth OAuth transaction codec names no cookie, and no template wires OAuth. Only contracts' ConstantTest, the auth reference page and RFC-021 §4.5 mention it. The usage-map rule makes it a removal candidate before the freeze, not after. OAUTH_TRANSACTION_TTL has a user and stays. | 0 / 0 | D-010 · delete the constant |
| `Constant::BEARER_PREFIX` | class constant | FIX | Value 'Bearer ' final. The docblock does not say this is the canonical outbound spelling, but RFC 9110 §11.1 makes the authentication scheme case-insensitive. Auth's JwtAuthenticator compares the exact spelling, so a conforming client that sends 'bearer' is not recognised as using that scheme. Interop observation, not an audit finding. | 0 / 4 | D-011 · docblock only: canonical outbound form |
| `Constant::BASIC_PREFIX` | class constant | FIX | Value 'Basic ' final. Same gap as BEARER_PREFIX: auth's BasicAuthenticator compares the exact spelling, while RFC 9110 §11.1 and RFC 7617 §2 make the scheme case-insensitive. Interop observation, not an audit finding. | 0 / 7 | D-012 · docblock only: canonical outbound form |
| `CredentialsProviderInterface` | interface | FIX | Names and PSR-7 types final. Neither method documents a failure, yet the auth implementations throw. supports() throws an exception that is both a PSR-18 RequestExceptionInterface and an AuthExceptionInterface (S-A04-01). The client-credentials provider's apply() throws an OauthExceptionInterface that is not a PSR-18 exception. Through the auth decorators, that exception escapes AuthenticatedClient::sendRequest() outside PSR-18's documented types. It also escapes AuthenticatedSettlingClient::settleRequests(), whose contract (HttpClient\SettlingClientInterface) promises one outcome per request and no throw. A contract-conformance observation, not an audit finding. App-implemented (5 implementers), so it must not grow. | 5 / 4 | D-013 · docblock: PSR-18 @throws on both methods |
| `SecurityContextInterface` | interface (extends ResettableInterface) | FIX | Request-scoped state, and it extends ResettableInterface as it must. Types final: ?UserIdentityInterface and ?string are real anonymous states. Two docblock gaps. First, it says the context records 'the original client IP (from REMOTE_ADDR)': that is the peer address, not what Http\ClientIpResolverInterface calls the client IP (S-A07-05). Second, the state invariants that every implementer already honours are not written down. The authenticate() name (it records, it does not verify) was weighed and kept: renaming it breaks 5 implementers and 34 callers, gateway included, for no gain in meaning. | 4 / 32 | D-014 · docblock only: peer address, state invariants |
| `UserIdentityInterface` | interface | CONFIRM | PHP 8.5 interface property hooks. ?string $email is a real state (the email claim may be absent), roles is `list<string>`, and every type comes from contracts. App-implemented (6 implementers). The only defect is the $claims docblock type, which has its own row. The gateway adds 2 callers. | 6 / 16 | none (see the $claims row) |
| `UserIdentityInterface::$claims` | interface property (get hook) | FIX | `@var array<string, mixed>` is one of the three mixed sites in Auth (M-foundation-01). The docblock already calls the claims JSON-shaped, and M-security-02 introduced the `array<string, scalar\|array\|null>` shape in auth. Only four auth tests read it; nothing outside auth does. | 6 / 4 | D-015 · `@var array<string, scalar\|array\|null>` |
| `Assertion\AssertionSignerInterface` | interface | FIX | Signatures final: sign(UserAssertionInterface): string and hashClientIp(string): string. The docblock names the shared secret (WAFFLE_AUTH_SECRET) as the signing key and states the floor as 'shorter than Constant::MIN_SECRET_BYTES'. Since S-A04-03 the key is the derived assertion key, and since S-A04-07 the floor counts bytes of key material after hex or base64 decoding. Call-only (one implementer). | 1 / 1 | D-016 · docblock only: assertion key, key-material floor |
| `Assertion\AssertionVerifierInterface` | interface | FIX | Signature final: `verify(#[\SensitiveParameter] string $headerValue, string $expectedClientIp): UserAssertionInterface`, and its four @throws are contract markers. Their triggers are imprecise. The implementation raises the expired marker when exp is not in the future or iat is in the future. A window wider than ASSERTION_TTL raises the base InvalidAssertion marker instead (from the value object). The key wording predates S-A04-03. Call-only. | 1 / 2 | D-017 · docblock only: precise @throws triggers |
| `Assertion\UserAssertionInterface` | interface | CONFIRM | The seven claims (usr, eml, rol, ten, iat, exp, iph, matching Constant's `CLAIM_*` names) and the signed payload are bridge protocol v1, exposed as property hooks. ?email and ?tenant are real states (the claim may be absent). Call-only: the verifier returns it. | 2 / 3 | none |
| `Exception\AuthExceptionInterface` | exception marker interface | FIX | Root marker (extends WaffleExceptionInterface); name and hierarchy final. Its status map lists only 401, 403 and 500. The shipped markers also default to 502 (OAuth provider), 403 (OAuth transaction), 401 (WebAuthn assertion) and 400 (WebAuthn registration). | 1 / 2 | D-018 · docblock only: complete the status list |
| `Exception\AuthenticationExceptionInterface` | exception marker interface | CONFIRM | 401 marker for credential failures. The bridge throws it, and the WebAuthn assertion marker extends it. Final. | 1 / 5 | none |
| `Exception\ClientIpHijackingExceptionInterface` | exception marker interface | CONFIRM | 403 marker; name, place and docblock final. | 1 / 1 | none |
| `Exception\ExpiredAssertionExceptionInterface` | exception marker interface | FIX | The docblock says it fires when iat exceeds the TTL window ('Constant::ASSERTION_TTL, 5 seconds by default'). The implementation fires it when exp is not in the future or iat is in the future. An over-wide window raises the base InvalidAssertion marker instead. And Constant's class docblock makes the TTL a fixed mandate, not a default. | 1 / 1 | D-019 · docblock only: the actual triggers |
| `Exception\InvalidAssertionExceptionInterface` | exception marker interface | CONFIRM | 403 marker for a malformed assertion: its structure, payload or claims, or a window wider than the TTL. Final. | 1 / 1 | none |
| `Exception\InvalidTokenExceptionInterface` | exception marker interface | CONFIRM | 401 marker for token validation and key resolution failures. Final. | 1 / 1 | none |
| `Exception\MissingAuthSecretExceptionInterface` | exception marker interface | FIX | Default 500 (fail-closed boot). The docblock names only WAFFLE_AUTH_SECRET and says '(256 bits)'. The auth implementations raise it for any bridge key that is missing or weaker than the key-material rule: the assertion key, the HS256 JWT key, the OAuth transaction secret, API keys and the WebAuthn decoy secret. That rule counts decoded bytes (S-A04-07). The name stays, since renaming breaks every catch site; the RFC-021 §4.2 drift is fixed in the documentation. | 1 / 1 | D-020 · docblock only: any bridge key, decoded bytes |
| `Exception\OauthExceptionInterface` | exception marker interface | FIX | Name final. The docblock states no status and lists 'userinfo resolution failures'. The auth implementation defaults to 502, the transaction codec's rejections use 403, and no v1 operation resolves userinfo. | 1 / 1 | D-021 · docblock only: 502 and 403, drop userinfo |
| `Exception\SignatureVerificationExceptionInterface` | exception marker interface | CONFIRM | 403 marker for a MAC mismatch. Final. | 1 / 1 | none |
| `Oauth\DiscoveryInterface` | interface | CONFIRM | discover(string $issuer): ProviderMetadataInterface, with @throws OauthExceptionInterface. One implementer and no caller, because no template wires OAuth. It stays: it is the app's entry point to OIDC metadata. Call-only. | 1 / 0 | none |
| `Oauth\OauthClientInterface` | interface | FIX | The three operations are typed and final: createAuthorizationUrl, exchangeCode, and clientCredentials, whose null scope means the provider default. But the interface will obviously grow: refresh grant, userinfo and revocation are absent from v1 auth. A method added to an interface breaks every implementer, so its 1.x evolution depends on BC-POLICY classing it call-only. Also, exchangeCode()'s $code and $codeVerifier lack `#[\SensitiveParameter]`, which TokenValidatorInterface::validate() and AssertionVerifierInterface::verify() carry and which the auth implementation has had since M-security-04. | 1 / 1 | D-022 · call-only class; `#[\SensitiveParameter]` |
| `Oauth\ProviderMetadataInterface` | interface | FIX | Property hooks; nullable jwksUri and userinfoEndpoint are real states (the provider may not publish them). The docblock does not say endpoints are absolute https URLs, which auth enforces since S-A04-02. It also calls userinfoEndpoint a mandatory identity source for OAuth2-only providers, although no v1 operation reads it. It will grow as more discovery metadata is added (end-session, revocation). | 1 / 2 | D-023 · docblock only: https endpoints; call-only class |
| `Token\KeyResolverInterface` | interface | CONFIRM | resolve(string $algorithm, ?string $keyId = null): string, with @throws InvalidTokenExceptionInterface. A null key id is a real state (tokens without kid). App-implemented. | 3 / 1 | none |
| `Token\TokenSetInterface` | interface | CONFIRM | The RFC 6749 §5.1 token response, plus the OIDC id_token and a local issuedAt, as property hooks. The nullable fields are optional in the response, so null is a real state. Call-only. isExpired() has its own row. | 1 / 1 | none (see the isExpired() row) |
| `Token\TokenSetInterface::isExpired()` | interface method | FIX | isExpired(?int $now = null): here null is not a state but a 'read the clock yourself' sentinel (the checklist allows nullable only where null is real), and since CARRY-04 time comes from an injected PSR-20 clock. No production caller: two auth tests call it, one without an argument. Its Security twin, Csrf\CsrfTokenInterface::isExpired(?DateTimeImmutable $now = null), has the same shape with another time type. | 1 / 2 | D-024 · `isExpired(int $now): bool` |
| `Token\TokenValidatorInterface` | interface | FIX | Signature final: `validate(#[\SensitiveParameter] string $token, ?string $expectedNonce = null): UserIdentityInterface`, where a null nonce is real for non-OIDC tokens. The docblock carries a stale 'in Beta 3'. | 1 / 1 | D-025 · docblock only: drop 'in Beta 3' |
| `WebAuthn\AssertionOptionsInterface` | interface | OPEN | Depends on the SPK-03 (AUTH-01) verdict. The shape (challenge(), toArray(), toJson()) suits a call-only value. It uses methods rather than the namespace's property hooks, following the M-foundation-07 precedent (deferred post-v1). The toArray() member has its own row. | 1 / 10 | D-026 · go: confirm; no-go: deprecate |
| `WebAuthn\AssertionOptionsInterface::toArray()` | interface method | OPEN | SPK-03. `@return array<string, mixed>` is one of the three Auth mixed sites (M-foundation-01). No @throws is documented, yet the auth implementation throws a WebAuthnExceptionInterface when the stored options JSON is not a decodable object. Both template controllers and two auth tests call it. | 1 / 4 | D-027 · go: typed without mixed, @throws; no-go: deprecate |
| `WebAuthn\RegistrationOptionsInterface` | interface | OPEN | SPK-03. Same shape as the assertion options (challenge(), toArray(), toJson()), a call-only value. It uses methods per the M-foundation-07 precedent. The toArray() member has its own row. | 1 / 11 | D-028 · go: confirm; no-go: deprecate |
| `WebAuthn\RegistrationOptionsInterface::toArray()` | interface method | OPEN | SPK-03. `@return array<string, mixed>` is one of the three Auth mixed sites (M-foundation-01). No @throws is documented, yet the auth implementation throws a WebAuthnExceptionInterface when the stored options JSON is not a decodable object. Both template controllers and two auth tests call it. | 1 / 4 | D-029 · go: typed without mixed, @throws; no-go: deprecate |
| `WebAuthn\CredentialRepositoryInterface` | interface | OPEN | SPK-03. App-implemented (6 implementers; 6 more files mention it only in docblocks). Its docblock names two auth classes outside the contracts perimeter: Waffle\Commons\Auth\WebAuthn\SignCountCompareAndSetInterface and WebAuthnAuthenticator. save() and updateSignCount() document no failure, yet both template repositories throw (credential id already registered; counter not advancing). It will grow if v1 stores the WebAuthn L3 backup flags, which change at assertion time: a persistence method added in 1.x would break every implementer. | 6 / 6 | D-030 · go: docblock, decide the L3 flags; no-go: deprecate |
| `WebAuthn\RegisteredCredentialInterface` | interface | OPEN | SPK-03. Five accessors: credentialId(), publicKey(), userHandle(), signCount(): int and transports(): `list<string>`. The WebAuthn L3 credential record also defines backup eligibility, backup state and uvInitialized, which this contract does not model. It uses methods rather than property hooks, per the M-foundation-07 precedent. | 2 / 13 | D-031 · go: decide the L3 fields and the accessor style; no-go: deprecate |
| `WebAuthn\WebAuthnUserInterface` | interface | OPEN | SPK-03. id(), name() and displayName() make up the WebAuthn user entity, complete for v1. App-implemented. It uses methods per the M-foundation-07 precedent. | 1 / 5 | D-032 · go: confirm; no-go: deprecate |
| `WebAuthn\WebAuthnVerifierInterface` | interface | OPEN | SPK-03. Its docblock names the vendor library (web-auth/webauthn-lib), an implementation detail a contract should not carry. It also mentions a 'challenge store' that has no contract. verifyAssertion() returns the new sign count as int; if v1 stores the L3 flags, it needs a result value instead. Call-only seam. | 4 / 3 | D-033 · go: docblock (a result value if the L3 flags enter v1); no-go: deprecate |
| `WebAuthn\Exception\WebAuthnExceptionInterface` | exception marker interface | OPEN | SPK-03. Marker under AuthExceptionInterface. Its docblock gives no default statuses (base 500, assertion 401, registration 400). On an SPK-03 go, toArray() of both options interfaces would document it in @throws. | 1 / 1 | D-034 · go: list the default statuses; no-go: deprecate |
| `WebAuthn\Exception\InvalidWebAuthnAssertionExceptionInterface` | exception marker interface | OPEN | SPK-03. It extends WebAuthnExceptionInterface and AuthenticationExceptionInterface, so the bridge's 401 path catches it. Sound. | 3 / 3 | D-035 · go: confirm; no-go: deprecate |
| `WebAuthn\Exception\InvalidWebAuthnRegistrationExceptionInterface` | exception marker interface | OPEN | SPK-03. Its docblock does not state the default status, 400. | 1 / 3 | D-036 · go: state 'default 400'; no-go: deprecate |
| `WebAuthn\SignCountCompareAndSetInterface` (proposed) | proposed interface (lives in auth today, unreleased; not in contracts yet) | OPEN | SPK-03. An app-implemented seam: both templates' shared credential repositories implement it, and this namespace's CredentialRepositoryInterface docblock already names it. Contracts-first puts app-implemented seams in contracts. It has not shipped in auth yet, so moving it costs no deprecation. | 3 / 5 | D-037 · go: move into contracts before the tag |
| `WebAuthn\WebAuthnRegistrationStoreInterface` (proposed) | proposed interface (lives in auth today, unreleased; not in contracts yet) | OPEN | SPK-03. App-implemented (both templates' shared registration stores, plus test fixtures) and consumed by auth's WebAuthnCeremony. Unreleased in auth, so moving it costs no deprecation. | 5 / 1 | D-038 · go: move into contracts before the tag |
| `WebAuthn\WebAuthnChallengeStoreInterface` (proposed) | proposed interface (released in auth since beta5; not in contracts yet) | OPEN | SPK-03. App-implemented (both templates' shared challenge stores). It is the 'challenge store' that WebAuthnVerifierInterface's docblock refers to. Already released in auth, so moving it needs one deprecation cycle. | 3 / 1 | D-039 · go: add to contracts, the auth name deprecated |
| `Constant::WEBAUTHN_CEREMONY_HEADER` (proposed) | proposed class constant (lives on an auth class today) | OPEN | SPK-03. Every other inbound wire name (ASSERTION_HEADER, API_KEY_HEADER, AUTHORIZATION_HEADER) is in Auth\Constant. The WebAuthn ceremony header 'X-Wfl-Webauthn-Ceremony' exists only as WebAuthnAuthenticator::CEREMONY_HEADER, on an auth class that the planned BC-POLICY leaves outside the promise. Yet browsers and both templates depend on the name: 7 files use the auth constant. | 0 / 7 | D-040 · go: add the constant, auth aliases it |

### Cache

Batch queue-cache-api · 7 files · 8 rows: 5 CONFIRM, 2 FIX, 1 DEPRECATE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `CacheInterface` | interface (PSR-16 marker) | CONFIRM | Its docblock already commits to adding no method beyond PSR-16; capabilities come as separate interfaces (StampedeProtectionInterface). Its mixed is PSR-16 v3's own (get, set, getMultiple, setMultiple): it is bound by PSR and kept, because narrowing an inherited PSR signature breaks the interchangeability the marker exists for (M-foundation-01). Caches hold state across requests by design, so it does not extend ResettableInterface (ArrayCache implements it directly). Used by routing, console, telemetry, both template apps and the gateway's own code. | 9 / 25 | none |
| `CacheItemPoolInterface` | interface (PSR-6 marker) | FIX | One implementer (cache CachePool); no caller types against it. Its docblock announces future Waffle methods (tags, cache-warming hooks); after the tag, any such method breaks CachePool and every application pool. Removal was weighed (no caller) and not proposed: as a pure marker, the PSR-6 twin of CacheInterface costs nothing. Its PSR-6 items carry PSR-6's own mixed, which is bound by PSR and kept. | 1 / 0 | D-041 · docblock only: never gains a method in v1.x |
| `Constant` | constant holder (final class) | CONFIRM | Final, like the sibling holders M-foundation-06 cites. Readers: RESERVED_CHARACTERS and MAX_KEY_LENGTH feed cache KeyValidator; DEFAULT_BETA is the adapters' compute() default; `BACKEND_*` feed CacheFactory and both template apps' waffle.cache.adapter checks. DEFAULT_TTL, the one member with no reader, has its own row. | 0 / 13 | none |
| `Constant::DEFAULT_TTL` | class constant | DEPRECATE | No reference anywhere (src, tests, template apps, the gateway); the DEFAULT_TTL hits are the CSRF constant. Its docblock ('Default TTL when callers omit one, 1 hour') is false: ArrayCache, FileCache and RedisCache apply their configured default_ttl, else no expiry. Deprecate in beta8 and remove in RC1 (RC-02), the beta8 deprecation path. Removing it now is the alternative. | 0 / 0 | D-042 · native `#[\Deprecated]`, removed at RC1 |
| `StampedeProtectionInterface` | interface | FIX | Holds both of these namespaces' literal mixed lines: an interface-level template bounded by mixed and a native mixed return. An interface-level T binds one value type per cache instance (the adapters bind `scalar\|array\|null`), where each compute() call has its own. Values go through the cache's single JSON codec (M-kernel-27), so a callback returning an object is returned once, then read back as an array. The docblock promises a single $callback run across colliding workers, but neither adapter takes a lock (XFetch only spreads early recomputation). RFC-013 asks only for stampede protection, and the same docblock already says the callback may run more than once. The 1.0 default duplicates Constant::DEFAULT_BETA, and there is no @throws although both adapters throw the key and backend exceptions. No production code calls compute() (cache's own tests only); removal was weighed and rejected, because this is RFC-013's only stampede API. The cache part of M-kernel-03 waits on this row. | 2 / 6 | D-043 · method-level template, native union return, no lock promised |
| `Exception\CacheExceptionInterface` | exception interface | CONFIRM | The root marker; it extends Throwable and PSR-16's CacheException, so callers can catch either. Its concrete classes live in cache only, with no duplicate across components (M-kernel-23). Its docblock calls its two sub-interfaces 'concrete exceptions' (a nit, listed in §9). Three more classes implement it through its sub-interfaces. | 1 / 3 | none |
| `Exception\CacheBackendUnavailableExceptionInterface` | exception interface | CONFIRM | The graceful-degradation catch used by routing's Router and the gateway's ResponseCache. getBackend() is a getter on an exception interface, consistent with Throwable's own getters; M-foundation-07 is post-v1 in any case. | 2 / 2 | none |
| `Exception\InvalidCacheKeyExceptionInterface` | exception interface | CONFIRM | Joins the Waffle root to PSR-16's InvalidArgumentException, which PSR-16 requires for a bad key. getKey() is kept for the same reason as getBackend(). | 1 / 1 | none |

### CircuitBreaker

Batch http-net · 6 files · 6 rows: 3 CONFIRM, 3 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `CircuitBreakerPolicy` | final class (value object) | FIX | Final value object, five promoted parameters (at Mago's threshold). Its window and cool-down ceilings (3600 s) are literals in the hooks, unlike TimeoutPolicy's and TokenBucket's public `MAX_*` constants, and minimumCalls and halfOpenTrials have floors only, so the 'bounded number of trial calls' of RFC-024 §3.2 is not bounded by the contract. A ceiling added after v1 is a BC break; publishing the existing literals is additive and could wait. | 0 / 8 | D-044 · (a) a trial ceiling; (b) public `MAX_*` constants |
| `CircuitDecision` | final readonly class (value object) | CONFIRM | Built by storage implementations (data) and read by the breaker (http-client). previous is nullable because 'no transition' is a real state; isTransition() is the one derived member. A field added later with a default is additive. | 0 / 4 | none |
| `CircuitStateStorageInterface` | interface | FIX | Atomic, shared and transport-free (data implements it over its Redis pool; http-client depends on the contract only), with @throws on the shared StateStorageExceptionInterface. PHPDoc gaps on side effects and idempotency: acquire() is not idempotent (an open circuit past its cool-down turns half-open, and a half-open call takes one of the policy's trial slots); a slot whose outcome is never recorded comes back after one cool-down (RFC-024 §3.3, as data implements it); the thresholds come from the policy passed on each call, so one circuit must always get the same policy. | 2 / 4 | D-045 · docblock only: not idempotent, slot release |
| `Enum\CircuitState` | enum (string-backed) | CONFIRM | closed, half_open, open. The backing values are written to Redis by data's Lua scripts and read back with tryFrom(), and exported as metric label values: frozen in practice, as renaming one would be a data migration. | 0 / 5 | none |
| `Event\CircuitStateChanged` | final readonly class (PSR-14 event) | CONFIRM | In contracts so listeners never import http-client (RFC-024 §3.2); dispatched by http-client's CircuitBreakerClient. No listener exists yet in the components or template apps (skeleton and workspace mention it in comments only), as expected of an application extension point: not a removal candidate. A field added later with a default is additive. | 0 / 2 | none |
| `Exception\CircuitOpenExceptionInterface` | exception interface (marker) | FIX | Extends Throwable only. Its one implementer (http-client's CircuitOpenException) extends HttpClientException, which is what lets a refusal fit SettlingClientInterface's `ResponseInterface\|ClientExceptionInterface` outcome and ConcurrentClientInterface's @throws, but no contract says a breaker's refusal is a PSR-18 ClientExceptionInterface. Its 503 relies on the error renderer's exception-code rule, which no contract states yet (ErrorRendererInterface row). | 1 / 3 | D-046 · docblock: the refusal is a PSR-18 exception, code 503 |

### Config

Batch console-container · 2 files · 3 rows: 3 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ConfigInterface` | interface | FIX | The interface has no docblock, yet every consumer depends on its rules. Keys are dot paths (waffle.paths.root). A missing key or a null value returns $default. A value of another type throws: config's Config throws its InvalidConfigurationException. YAML floats have no getter: getInt() and getString() both throw on 0.5. Growth: 9 implementers in the umbrella (config's Config and 8 test doubles) plus the gateway's StubConfig, so a getter added after the tag breaks them all. | 9 / 39 | D-047 · docblock: the rules and @throws; no getFloat() |
| `ConfigInterface::getArray` | interface method | FIX | The `?array` return and `?array $default` carry no value type: an implicit mixed against the ARCH-01 bar. Each of the 10 src call sites narrows the elements again. | 9 / 18 | D-048 · docblock: the YAML value set |
| `Exception\InvalidConfigurationExceptionInterface` | exception interface (marker) | FIX | It is the only exception interface in these namespaces that does not extend Throwable, and it has no docblock, so a catch on it gives analysers no Throwable API. Two identical concretes implement it, config's and waffle's InvalidConfigurationException (M-kernel-23). Both extend Exception, so the change breaks no implementer. | 2 / 1 | D-049 · `extends Throwable` |

### Console

Batch console-container · 10 files · 19 rows: 4 CONFIRM, 10 FIX, 2 INTERNAL, 3 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `CommandInterface` | interface | CONFIRM | Name, namespace and native types are final: five methods on string and int, no mixed, no leaked type. The getter style stays (the same pattern was placed post-v1 under M-foundation-07). Every application command implements it, mostly through console's AbstractCommand, so it stays closed in v1.x: a new command capability arrives as a separate optional interface checked with instanceof. The member rows carry the fixes. | 5 / 4 | none |
| `CommandInterface::execute` | interface method | FIX | The docblock states the exit-code rule but no failure mode. Console's run() turns any exception escaping execute() into one stderr line and exit 1, and an InvalidArgumentExceptionInterface into exit 64 (M-console-ops-10, fixed in console). | 5 / 49 | D-050 · docblock: @throws and exit codes |
| `CommandInterface::getHelp` | interface method | FIX | No production caller anywhere: 0 src call sites, 14 test assertions. The docblock promises a `help <command>` command that console never shipped, so the help texts the commands write (dead-letter store, --steps, --purge, ...) never reach a user. After the tag it can be neither removed nor given new semantics. | 14 / 14 | D-051 · console `help <command>` built-in |
| `CommandInterface::getSynopsis` | interface method | FIX | No production caller: 0 src call sites, 17 test assertions. Same cause as getHelp(): nothing prints it, and `list` shows only the description. | 19 / 17 | D-052 · printed by the `help` built-in |
| `ConsoleApplicationInterface` | interface | INTERNAL | One implementer (console's ConsoleApplication) and no typed caller anywhere: the skeleton and workspace binaries build the concrete ConsoleApplication, and no contract signature exposes the interface (D12: @internal for what no public signature exposes). If it stayed public, the freeze would lock in run() reading argv from the environment, while the concrete takes argv through its constructor. | 1 / 0 | D-053 · `@internal`, BC-POLICY exclusion |
| `Constant` | final class (constants) | INTERNAL | Final with typed constants, the rule M-foundation-06 applies to Routing\Constant. Only console's ConsoleApplication and ArgvInput read it: option prefixes, the `list` name and the default application name. These are parsing details of one component that no contract signature exposes (D12). Two of its six constants have no reader (rows below). | 0 / 2 | D-054 · `@internal`, BC-POLICY exclusion |
| `Constant::COMMAND_NAME_SEPARATOR` | class constant | REMOVE | No reader in any component, template app or the gateway. The `domain:action` naming rule belongs to the FRZ-03 pass, and nothing checks names against this constant. | 0 / 0 | D-055 · delete the constant |
| `Constant::COMMAND_HELP` | class constant | FIX | It reserves the `help` name, but nothing reads it. It gains its reader with the console `help` built-in proposed on CommandInterface::getHelp. Under the REMOVE alternative it goes with getHelp() and getSynopsis(). | 0 / 0 | D-056 · read by the `help` built-in |
| `Enum\ExitCode` | backed enum (int) | CONFIRM | The cases mirror BSD sysexits(3) by documented design, so the short names DATA_ERR, NO_INPUT and NO_PERM follow EX_DATAERR, EX_NOINPUT and EX_NOPERM and stay. NO_PERM has no reader yet and completes the mirror. Adding a case in a minor (EX_SOFTWARE 70, EX_TEMPFAIL 75) stays additive only if BC-POLICY.md tells consumers to keep a default arm when matching on it. | 0 / 46 | none |
| `Enum\ExitCode::isSuccess` | enum method | REMOVE | No caller outside contracts; only contracts' ExitCodeTest uses it. Commands return int, and ExitCode::from() throws for any status outside the seven cases (2, 70, ...), so the helper cannot classify a real exit status. The contract's own rule is `0 = success`. | 0 / 0 | D-057 · delete, with isFailure() |
| `Enum\ExitCode::isFailure` | enum method | REMOVE | No caller outside contracts. It is defined as !isSuccess() and has the same limit. | 0 / 0 | D-058 · deleted with isSuccess() |
| `Enum\Verbosity` | backed enum (int) | CONFIRM | Five levels and a tested permits() rule (3 call sites outside contracts). The cases match console's --quiet, -v, -vv and -vvv flags. Inserting a level later would change what permits() lets through, so the enum is closed for v1. | 0 / 13 | none |
| `Exception\CommandNotFoundExceptionInterface` | exception interface | FIX | The shape is right: it extends ConsoleExceptionInterface and has one typed accessor. Its docblock names ConsoleApplicationInterface::find(), which this review proposes to mark @internal. run() answers an unknown command with exit 1 while a usage error gets 64; whether an unknown command is a usage error is the maintainer's call, in console only. | 1 / 1 | D-059 · docblock: name console's class |
| `Exception\ConsoleExceptionInterface` | exception interface (marker) | FIX | The docblock says the waffle binary's top-level handler catches this marker. In fact console's run() catches every Throwable and maps only InvalidArgumentExceptionInterface (to 64), so the stated contract and the shipped behaviour differ (M-console-ops-10). | 1 / 1 | D-060 · docblock: the actual exit-code mapping |
| `Exception\InvalidArgumentExceptionInterface` | exception interface | CONFIRM | It extends the console marker. ?string getArgumentName() has a real null state (malformed overall syntax). The exit code it documents (64) is what console returns since M-console-ops-10. | 1 / 2 | none |
| `InputInterface` | interface | FIX | getArgument() works only once argument names are bound, and the contract offers no way to bind them. Console's commands (2 commands and AbstractMakerCommand) downcast to the concrete ArgvInput and call its mutating bindArgumentNames(), which also contradicts the docblock's `immutable once constructed`. Commands in openapi and serializer cannot import ArgvInput (perimeter), so they can only read options or raw tokens. Adding a method after the tag breaks every implementer, so this is a now-or-v2 change. | 3 / 32 | D-061 · add `withArgumentNames()` |
| `InputInterface::getOption` | interface method | FIX | Console's ArgvInput stores a flag given without a value (--force) as true, and getOption() then returns $default, so it cannot tell a flag from its absence. The docblock only says `or $default if absent`. | 3 / 27 | D-062 · docblock: a flag returns $default |
| `InputInterface::getOptions` | interface method | FIX | The bool arm only ever holds true (a flag given without a value); `string\|bool` lets callers expect false. | 3 / 3 | D-063 · `@return array<string, string\|true>` |
| `OutputInterface` | interface | FIX | write(), writeLine(), getVerbosity() and setVerbosity() carry no docblock. Newline handling is unstated: console's StreamOutput appends PHP_EOL in writeLine() and writeError(), never in write(). It is also unstated whether QUIET silences writeError(); it does not. | 4 / 32 | D-064 · docblocks: newlines and verbosity |

### Constant

Batch security-routing · 1 file · 8 rows: 1 CONFIRM, 1 FIX, 5 DEPRECATE, 1 INTERNAL.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Constant` | constant holder (final class) | CONFIRM | Final. The members in use are frozen: APP_ENV, APP_DEBUG, ENV_DEV/TEST/STAGING/PROD, ATTR_CLASSNAME/METHOD/PARAMS and their bases CLASSNAME/METHOD/PARAMS, and ENABLED/DISABLED behind Failsafe. They are read across 8 components. Every other member is triaged in its own row below. The kind-named namespace is kept (§8.4). | 0 / 315 | Docs only: a class docblock grouping the members (environment keys and names, routing request-attribute keys, Failsafe values). |
| `Constant::SECURITY_LEVEL0` to `::SECURITY_LEVEL10` (11 constants) | class constants | DEPRECATE | Nothing outside contracts reads them: security reads its level as a plain int from waffle.security.level. | 0 / 0 | D-065 · native `#[\Deprecated]` on the eleven |
| `Constant::ENV_DEFAULT`, `::ENV_EXCEPTION`, `::FAILSAFE_DEFAULT` | class constants | DEPRECATE | Only contracts' own ConstantTest reads them, and nothing applies these defaults. 'exception' is not an environment any code accepts, and S-A02-02's fix defines the accepted environments from the `ENV_*` set, which should not include it. | 0 / 0 | D-066 · native `#[\Deprecated]` |
| `Constant::QUESTIONMARK`, `::DEFAULT`, `::DEFAULT_DATA`, `::WEB`, `::REQUEST_URI`, `::TYPE_STRING`, `::TYPE_INT`, `::DS_STORE` | class constants | DEPRECATE | Nothing outside contracts reads them (DS_STORE appears once, in a waffle test comment). They are generic literals with no contract meaning, and DEFAULT_DATA is a demo payload ('Welcome to Waffle!') frozen in an API package. | 0 / 0 | D-067 · native `#[\Deprecated]` |
| `Constant::METHOD_GET`, `::METHOD_POST` | class constants | DEPRECATE | Nothing reads them. They duplicate Routing\Constant::METHOD_GET/METHOD_POST, which the template apps use. | 0 / 0 | D-068 · native `#[\Deprecated]`, use Routing\Constant |
| `Constant::ATTR_CONTROLLER`, `::CONTROLLER` | class constants | DEPRECATE | ATTR_CONTROLLER advertises a `_controller` request attribute that nothing writes or reads: routing publishes `_classname` (ATTR_CLASSNAME). CONTROLLER only feeds ATTR_CONTROLLER. | 0 / 0 | D-069 · native `#[\Deprecated]` |
| `Constant::ARGUMENTS`, `::PATH`, `::NAME` | class constants | FIX | Unused today, while pipeline publishes `_arguments`, `_path` and `_name` as literals; M-kernel-18 left these three keys to this review. | 0 / 0 | D-070 · add ATTR_ARGUMENTS, ATTR_PATH, ATTR_NAME |
| `Constant::CURRENT_DIR`, `::PREVIOUS_DIR`, `::PHPEXT`, `::EMPTY_STRING`, `::ARRAY_SEPARATOR_ALL`, `::TYPE_MIXED`, `::TYPE_VOID` | class constants | INTERNAL | Read only inside framework internals: routing's controller finder, waffle's container factory, security's audit message and level rules, and a utils test. They are file-system and reflection literals, not a cross-component contract, and no public signature exposes them (D12). | 0 / 13 | D-071 · `@internal`, BC-POLICY exclusion |

### Container

Batch console-container · 4 files · 8 rows: 7 FIX, 1 INTERNAL (two of the FIX rows are proposed new symbols).

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `CompiledContainerInterface` | interface (marker) | INTERNAL | A marker between two framework components: console's ContainerCompiler emits it into the generated artefact, and waffle's CompiledContainerLoader checks it with instanceof. No application code references it, and no contract signature exposes it (D12). Keeping it public would freeze the AOT artefact's shape. | 2 / 3 | D-072 · `@internal`, BC-POLICY exclusion |
| `ContainerInterface` | interface | FIX | Implemented by container's Container, security's SecureContainer and 13 test doubles, and read everywhere, yet its docblock says only `Interface for the Waffle service container`. The rules implementers already follow are unstated. has() is also true for an autowirable class name. reset() resets every built ResettableInterface service in isolation and rethrows the first failure (S-W1-02). Registration closes when the container locks (M-kernel-20). Growth: closed for v1; locking and the compiler's map arrive as separate interfaces (rows below). | 15 / 43 | D-073 · docblock: has(), reset() and lock rules |
| `ContainerInterface::get` | interface method | FIX | The native mixed return comes from PSR-11 (psr/container 2 declares no return type) and is kept as the documented inherent exception decided under M-foundation-01. The docblock is garbled: `@return mixed No entry was found for **this** identifier.` merges PSR-11's @throws text into @return and drops both @throws. For the record: no parameter-style id is registered or read anywhere in the repo, and SecureContainer (the skeleton's and workspace's container) already returns object. A native `object` return is therefore possible, but only before the tag or at v2. It would need container's get() to refuse a non-object factory result, which M-kernel-04 placed post-v1. | 15 / 120 | D-074 · docblock: PSR-11 wording, two @throws |
| `ContainerInterface::set` | interface method | FIX | In `object\|callable\|string`, the callable arm adds only array callables and function-name strings, and container's build() cannot run either: a non-Closure callable ends as NotFound, and a function name is read as a class name. No caller passes one. The docblock does not say that a string is a class name to autowire, what a Closure receives, or that set() throws once the container is locked (M-kernel-20). | 15 / 149 | D-075 · `set(string $id, object\|string $concrete): void` |
| `LockableContainerInterface` (proposed) | interface (new, proposed) | FIX | New symbol for M-kernel-20 (decided: fix). The kernel finds lock() by name with method_exists(); a typed capability replaces that. It is optional rather than a ContainerInterface method, so no existing implementer breaks, and the kernel then refuses a container it cannot lock instead of skipping the call. | 0 / 0 | D-076 · new interface, kernel fails closed |
| `CompilableContainerInterface` (proposed) | interface (new, proposed, @internal) | FIX | New symbol for M-console-ops-11 (decided: fix). Console's ContainerCompiler reads the container's private definitions property by reflection and by name, and keeps only the class-name definitions; a typed read accessor replaces that. The seam joins two framework components, so it is @internal (D12) and can change. memoise(), the second by-name call the generated code makes, can join it once M-kernel-04 settles memoise()'s return type. | 0 / 0 | D-077 · new `@internal` interface |
| `Exception\ContainerExceptionInterface` | exception interface (marker) | FIX | Empty, with no docblock. For M-kernel-23: container and waffle each define a ContainerException implementing it, and security defines a third that implements only PSR-11's interface. A catch on this contract therefore misses SecureContainer's failures; console's ContainerCompileCommand catches them only through RuntimeException. The perimeter forbids sharing one concrete class, so the rule is: catch the contract interface, and every concrete implements it. | 3 / 2 | D-078 · docblock; security's exceptions implement it |
| `Exception\NotFoundExceptionInterface` | exception interface (marker) | FIX | It extends only PSR-11's NotFoundExceptionInterface, so a contract-level not-found is not a contract-level ContainerExceptionInterface. The hierarchy holds today only because both concretes (container's and waffle's) happen to extend their own ContainerException. M-kernel-23's catching rule needs it stated in the contract. | 2 / 1 | D-079 · `extends ContainerExceptionInterface` |

### Controller

Batch security-routing · 1 file · 1 row: 1 DEPRECATE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `BaseControllerInterface` | interface | DEPRECATE | An empty marker with one implementer (waffle's AbstractController) and no reader: no dispatcher, router or security check tests for it. Only a waffle test asserts the implements clause. | 1 / 2 | D-080 · `@deprecated` docblock, removed at RC1 |

### Core

Batch console-container · 2 files · 4 rows: 1 CONFIRM, 3 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `KernelInterface` | interface | FIX | The lifecycle every implementer and the runtime rely on is not written down. boot() then configure() run once per worker, both idempotent (AbstractKernel guards them). configure() closes container registration (M-kernel-20). handle() may boot lazily. The runtime calls reset() after every request, and terminate() only through TerminableInterface. There is no @throws: configure() throws an InvalidConfigurationExceptionInterface without an application root (M-kernel-21), and handle() throws a ContainerExceptionInterface when the terminal handler is unusable. Growth: 4 direct implementers (AbstractKernel and 3 test doubles); a new kernel capability arrives as a separate optional interface, as TerminableInterface did. | 4 / 22 | D-081 · docblock: lifecycle, @throws |
| `KernelInterface::$container` | interface property (get) | CONFIRM | A get-only interface property decided under CARRY-04 for the testing bridge. Testing's KernelClient and WaffleTestCase read it (23 reads, 4 in src). The compiled-container swap inside configure() keeps the type. | 4 / 23 | none |
| `KernelInterface::reset` | interface method | FIX | The kernel's reset() is the root of the per-request cascade: container, then logger, each step isolated, the first failure rethrown (S-W1-02). The docblock says none of this. It rightly does not come from ResettableInterface: if the kernel implemented it and an application registered the kernel in its own container, the container's cascade would call the kernel, which calls the container again. | 4 / 27 | D-082 · docblock: the reset cascade |
| `TerminableInterface` | interface | FIX | It is precise about when terminate() runs and silent about failure. The response is already sent, so nothing can report a throw to the client, and the runtime's worker loop does not isolate a throw from terminate(). It is used by waffle's AbstractKernel (TerminateEvent), runtime and testing. It stands on its own whatever the SPK-01 and SPK-02 verdicts: both use the post-response phase, neither defines it. | 3 / 2 | D-083 · docblock: must not throw |

### Data

Batch data · 23 files · 31 rows: 18 CONFIRM, 11 FIX, 2 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Connection\ConnectionInterface` | interface | CONFIRM | Backend-neutral lease base. Name, namespace and types are final; no driver type leaks (handles stay behind PdoConnectionInterface and RedisConnectionInterface). The symbol stays; its members carry their own rows: isAlive() needs its failure rule written, kind() and id() have no production caller. Implemented through the sub-interfaces by data's PdoConnection and RedisConnection (test doubles in skeleton, queue and the gateway). | 2 / 3 | none (see the member rows) |
| `Connection\ConnectionInterface::isAlive` | method | FIX | The docblock promises false on a dropped socket but not that the probe never throws, so data's ConnectionPoolHealthCheck wraps it in `catch (Throwable)`, and a third-party lease could throw through heal-on-lease. RedisConnection already returns false on any Throwable, PdoConnection on PDOException. Writing the rule adds an implementer obligation, so it belongs before the tag. | 2 / 2 | D-084 · docblock: one round-trip, never throws |
| `Connection\ConnectionInterface::kind` | method | REMOVE | No production caller anywhere (two data tests only). Consumers narrow with instanceof PdoConnectionInterface or RedisConnectionInterface, as the interface docblock itself says, and the DIAG-03 tracker takes the kind as its own argument. Dropping an unused member is free now; after the tag every future lease (a Mongo or Cassandra pool in 1.x) must implement it for all of v1.x. Alternative if kept: document that `kind()->value . ':' . id()` is the lease's tracker id and let the pools build their trace ids from it. | 2 / 0 | D-085 · delete kind() |
| `Connection\ConnectionInterface::id` | method | REMOVE | No production caller (two data tests assert it); the pools key their lease books on spl_object_id() of the raw handle, never on id(). The docblock also overstates it: spl_object_id() is reused once a handle is destroyed, so the value is unique only among live handles, not 'stable'. Alternative if kept: the docblock 'Unique among the live handles of one kind; PHP may reuse it after the handle is destroyed.' | 2 / 0 | D-086 · delete id() |
| `Connection\ConnectionKind` | enum (string-backed) | CONFIRM | The DIAG-03 label; cases final. Used by cache, data, http, runtime and waffle. An open set (a new pool kind may add a case in 1.x), but no consumer matches on it exhaustively (waffle's OrphanedConnectionListener compares one case), so a new case breaks no in-repo code; the growth rule goes in BC-POLICY.md. It lives in Data\Connection although http streams use it: an FRZ-03 observation, and moving it would break six packages for no gain. | 0 / 8 | none |
| `Connection\ConnectionPoolInterface` | interface | FIX | Pools hold request-scoped state (borrowed handles, the pinned lease, open transactions), yet the docblock only says implementations 'are expected to implement' ResettableInterface; the checklist wants the contract to extend it, as ConnectionTrackerInterface in the same namespace already does. Both data pools implement reset() and keep declaring ResettableInterface directly, so igor's direct-declaration rule still holds (runtime's ConnectionTracker already declares both). The docblock's 'Stateless' is also wrong for a pool. A parent interface cannot be added in 1.x without breaking every implementer. | 2 / 5 | D-087 · `extends ResettableInterface` |
| `Connection\ConnectionPoolInterface::acquire` | method | FIX | The failure mode omits saturation: data's pools throw at once when every connection is borrowed (PdoHandleFactory) instead of waiting, and the contract does not say whether acquire() may block. | 2 / 13 | D-088 · docblock: saturation in @throws |
| `Connection\ConnectionPoolInterface::release` | method | FIX | Caller preconditions are unwritten. release() returns the handle to the idle set as it is: a transaction left open passes to the next acquire() in the same request (data's SQLStatementExecutor then enlists in it instead of committing) until reset() rolls it back. A stale second release() of a lease whose handle was lent again puts that handle back in the idle set while another caller holds it (PdoLeaseBook::giveBack() checks that the pool issued the handle, not who holds it). | 2 / 11 | D-089 · docblock: caller preconditions |
| `Connection\ConnectionTrackerInterface` | interface | FIX | Request-scoped and already extends ResettableInterface. The id format is unwritten: every caller builds a kind-prefixed id (`pdo:`, `redis:`, `stream:` followed by spl_object_id()), but the contract only says 'latest open wins', so an owner reporting bare object ids can overwrite another handle's entry and hide a connection leak. The `{@param $id}` inline tags are not valid PHPDoc. Implemented by runtime's ConnectionTracker; fed by data, cache and http; read by waffle's OrphanedConnectionListener. | 1 / 12 | D-090 · docblock: the id format |
| `Connection\PdoConnectionInterface` | interface | CONFIRM | The one relational escape hatch: pdo(): PDO, a PHP-bundled extension class, never a sibling type, so the perimeter holds. pdo() is called by data (5 files), skeleton (2) and workspace (1). Packaging note for the RC-03 pass: contracts/composer.json names no ext-pdo; a suggest entry would be non-breaking. | 1 / 8 | none |
| `Connection\RedisConnectionInterface` | interface | CONFIRM | client(): object keeps ext-redis out of contracts, and says so; consumers narrow it (the skeleton's and workspace's RedisSharedStore narrow to `\Redis`). client() is called by data (3 files), queue (2), skeleton (1) and workspace (1). | 1 / 7 | none |
| `Connection\RedisConnectionPoolInterface` | interface | CONFIRM | Covariant acquire() narrowing with its failure mode documented; inherits the ConnectionPoolInterface rows. Implemented by data's RedisConnectionPool (and a queue test fixture); consumed by queue (RedisLease, RedisFailedMessageStore, RedisStreamsQueue, StreamsHealthCheck) and data (RedisCircuitStateStorage, RedisLimiterStateStorage). | 1 / 6 | none |
| `Connection\RelationalConnectionPoolInterface` | interface | CONFIRM | Request-scope pair documented and idempotent. The name keeps the family (relational) where the lease names the handle (Pdo), unlike RedisConnectionPoolInterface; renaming would break data, skeleton, workspace and the gateway for no gain. Implemented by data's PDOConnectionPool; consumed by data (4 files), skeleton (3), workspace (2) and the gateway (2, not counted). | 1 / 9 | none |
| `Connection\RelationalConnectionPoolInterface::endRequestScope` | method | FIX | Same missing precondition as release(): ending the scope returns the pinned lease to the idle set as it is. data's TransactionIsolationMiddleware settles its transaction before ending the scope, but the contract does not require it of other callers. | 1 / 1 | D-091 · docblock: settle before ending the scope |
| `Enum\Direction` | enum | CONFIRM | Closed set (ASC, DESC); the backing value is the SQL keyword, translated by non-relational compilers. Used only inside data (4 files) and by the code console's make:repository generates. | 0 / 4 | none |
| `Enum\Operator` | enum | FIX | The enum most likely to grow (NOT LIKE, BETWEEN, null tests), and four data matches on it are exhaustive without a default arm (MongoCompiler, GraphQLCompiler, CassandraCompiler, InMemoryEvaluator): a case added in a minor throws UnhandledMatchError in any third-party compiler written the same way. The pattern language of Like is also unwritten. isSetOperator() is fine. | 0 / 8 | D-092 · docblock: open set, Like patterns |
| `Exception\DatabaseExceptionInterface` | exception interface | CONFIRM | Extends Throwable; getSqlState(): ?string, where null is a real state for non-relational backends. The persistence catch target: console (four commands) and queue's RedisLease catch it, data's MigrationRunner declares it. One concrete, data's DatabaseException (WarmupException and the two Firestore exceptions extend it); concretes stay outside the promise. | 1 / 6 | none |
| `Exception\SecurityPathViolationExceptionInterface` | exception interface | CONFIRM | Firestore-scoped marker extending DatabaseExceptionInterface; name and suffix consistent. One implementer and one thrower (FirestoreRepository), both in data; no catch site elsewhere, which is normal for an exception interface the promise covers. | 1 / 1 | none |
| `Exception\UnauthenticatedAccessExceptionInterface` | exception interface | CONFIRM | Firestore-scoped marker extending DatabaseExceptionInterface; name and suffix consistent. One implementer and one thrower (FirestoreRepository), both in data; no catch site elsewhere, which is normal for an exception interface the promise covers. | 1 / 1 | none |
| `Mapper\DataMapperInterface` | interface | CONFIRM | Generic over T; identify(): `int\|string\|null` (null = not yet persisted) and toRow()'s bound-safe scalars are justified unions; pure and stateless. Userland implements it by construction (console's make:repository generates `implements DataMapperInterface`), so any added method would break every generated mapper: growth goes through a new sub-interface. Consumed by the seven data repositories; in-repo implementers are data test fixtures only. | 0 / 7 | none |
| `Migration\Enum\MigrationStatus` | enum | CONFIRM | Closed set (applied, pending, missing), each case documented. console's MigrationStatusCommand counts the cases without an exhaustive match; data's MigrationRunner produces them. | 0 / 2 | none |
| `Migration\MigrationRunnerInterface` | interface | FIX | Two semantics are unwritten. Concurrency: the runner takes no lock, yet documentation/how-to/database-migrations.md offers an init container, which runs once per replica; a second concurrent run fails on the migration log's primary key or on the DDL, and on engines whose DDL commits implicitly (MySQL, MariaDB, Oracle) part of its script may already be applied. Side effect: status() and rollback() open the same log session as run(), which creates the log table when absent; the contract says so for run() only. | 1 / 5 | D-093 · docblock: one runner per deploy; the log table |
| `Migration\MigrationState` | class (final readonly DTO) | CONFIRM | Final readonly DTO with four promoted properties (below the five-parameter threshold; not part of M-foundation-05). appliedAt stays the engine's text by design, null while pending. A minor can append a defaulted property without a break. Constructed by data's MigrationRunner, read by console's MigrationStatusCommand. | 0 / 2 | none |
| `Query\ComparisonInterface` | interface | CONFIRM | Interface properties (`{ get; }`) with a typed operand list; injection-safe by construction (values bound, never interpolated). Implemented by data's Comparison; read by six data compilers and the in-memory evaluator. The operand semantics need one rule (the `::$values` row). | 1 / 7 | none (see the `::$values` row) |
| `Query\ComparisonInterface::$values` | property | FIX | A null operand has no defined meaning. data's Criteria::eq() and ::neq() accept null; SQLCompiler compiles it to `= ?` bound to null, which matches no row, while InMemoryEvaluator compares with === and matches null rows, so one SQR returns different rows per backend. Defining it now is free; after the tag it changes results. | 1 / 7 | D-094 · docblock: a null operand only with Equal and NotEqual |
| `Query\OrderInterface` | interface | CONFIRM | Two interface properties, nothing to add. Implemented by data's Order; read through QueryInterface::$orderings by six data compiler files and the in-memory evaluator. | 1 / 7 | none |
| `Query\QueryInterface` | interface | CONFIRM | Immutable, I/O-free, interface properties with element types; nullable from, limit and offset are real states. Implemented by data's Query (a telemetry test double too); consumed by 16 data files and telemetry's TracingRepositoryDecorator. | 1 / 17 | none |
| `Repository\RepositoryInterface` | interface | CONFIRM | Read surface: `list<T>`, `?T`, `Generator<int, T>`; failures through contract interfaces plus SPL InvalidArgumentException. Implemented directly only by telemetry's TracingRepositoryDecorator (the seven data repositories implement it through WritableRepositoryInterface), so that decorator cannot wrap the write surface: an additive telemetry class, not a contract change. Growth (count, exists) goes through a new sub-interface. Hydration failures are Exception\Validation\ValidationExceptionInterface, which is the M-kernel-23 catching rule. | 8 / 1 | none |
| `Repository\WritableRepositoryInterface` | interface | CONFIRM | The write surface of RFC-022 §3.2; findById(`int\|string`) and delete() are sound, and delete() stays void (idempotent: the store ends in the requested state either way). Implemented by the seven data repositories; no consumer outside data type-hints it (console's generated repositories compose the concrete SQLRepository). save() needs its rule written (the `::save` row). | 7 / 0 | none (see the `::save` row) |
| `Repository\WritableRepositoryInterface::save` | method | FIX | 'updates (or upserts)' lets backends disagree, and they do. For an entity whose identity has no record yet, Mongo, Cassandra, key-value, Firestore and JSON-file upsert, while SQLRepository runs a plain UPDATE (SQLWriteCompiler) and GraphQLRepository an `update_*_by_pk`; neither checks what was written, so save() returns normally having stored nothing. A mapper reaches the SQL INSERT only by returning null from identify() (the data fixtures map id 0 to null), which an entity created with a client-generated id cannot signal. The insert path does not report a backend-assigned identity either (void, readonly entity). The rule binds implementers, so it belongs before the tag; the signature can stay, as a minor can add a sub-interface whose insert returns the assigned identity. | 7 / 0 | D-095 · docblock: persist or throw |
| `Warmup\DataWarmerInterface` | interface | FIX | No failure mode: data's QueryWarmer throws WarmupException (a DatabaseException) and console's DataWarmupCommand catches DatabaseExceptionInterface, but the contract declares no @throws. Otherwise sound (stateless, idempotent, CLI only). | 1 / 1 | D-096 · docblock: @throws |

### Enum

Batch security-routing · 1 file · 1 row: 1 CONFIRM.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Failsafe` | backed enum | CONFIRM | Two cases taken by config's Config constructor and passed by the skeleton, workspace and academy factories. The enum has no docblock. The kind-named namespace is kept (§8.4). | 0 / 12 | Docs only: an enum docblock. ENABLED makes Config skip the application's configuration files and load minimal built-in defaults (the recovery path the apps use outside production); DISABLED is the normal boot. The case values keep reading Constant::ENABLED/DISABLED. |

### ErrorHandler

Batch http-net · 1 file · 1 row: 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ErrorRendererInterface` | interface | FIX | One method on PSR-7. Two contract rules live only in error-handler's JsonErrorRenderer: render() must never throw (it is the last resort; M-console-ops-09), and how the status is chosen, a rule CircuitOpenExceptionInterface's 503 relies on. A second renderer (HTML, say) has nothing to follow. A renderer chain would later need a supports() method: a sub-interface. | 1 / 2 | D-097 · docblock: never throws; the status rule |

### EventDispatcher

Batch console-container · 3 files · 3 rows: 2 FIX, 1 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `EventDispatcherInterface` | interface | FIX | It redeclares PSR-14's dispatch() to add the native `object` return, but carries neither `#[\Override]` (ContainerInterface's redeclared PSR-11 methods do) nor the PSR-14 rules its consumers rely on: waffle's kernel and http-client's CircuitObservers. | 1 / 7 | D-098 · `#[\Override]` and the PSR-14 rules |
| `EventListenerInterface` | interface (marker) | FIX | An empty marker without a docblock, yet the template apps' discovery (skeleton, workspace) requires it: a class is registered only when it implements this interface and carries the event-dispatcher component's `#[AsEventListener]`. The maker's listener stub omits the marker (a known console follow-up), which shows the rule is not written where implementers look. The attribute can stay in event-dispatcher: no other framework component uses it. | 2 / 2 | D-099 · docblock: the discovery rule |
| `ListenerProviderInterface` | interface | REMOVE | Zero references outside contracts (umbrella, template apps, gateway). The event-dispatcher component's ListenerProvider and EventDispatcher use PSR-14's ListenerProviderInterface directly, and this interface does not even extend it. It is a parallel abstraction that would be frozen unused. | 0 / 0 | D-100 · delete the interface |

### Exception

Batch http-net · 2 files · 3 rows: 1 CONFIRM, 2 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Validation\ValidationExceptionInterface` | exception interface (marker) | FIX | The catch type of every validation failure (422), implemented in utils, waffle, runtime, data and serializer. Its docblock names concrete classes (ControllerArgumentResolver, JsonErrorRenderer) and omits the catching rule M-kernel-23 needs: four ValidationException classes (utils, waffle, runtime, data) implement it with three bases and two codes (data 0, the others 422); the renderer answers 422 for the marker whatever the code, so only getCode() readers see the difference. Naming: it sits in Exception\Validation while every other marker sits in `<Domain>\Exception` and a Validation namespace exists; a move would touch 50 files in 10 components and the template apps. | 7 / 43 | D-101 · docblock: the catching rule; one concrete class (utils) |
| `Validation\ValidationExceptionInterface::getField` | interface method | CONFIRM | `?string`, null being a real state (a failure tied to no single field). An interface property hook would fit the standard, but M-foundation-07 moved getter-to-hook changes after v1 (deferred on 2026-12-04); a getter also sits naturally beside Throwable's getMessage(). | 7 / 17 | none |
| `WaffleExceptionInterface` | exception interface (marker) | FIX | Documented as 'the base interface for all exceptions within the Waffle framework', but only two contract markers extend it (Auth's AuthExceptionInterface, Routing's MethodNotAllowedExceptionInterface). Sixteen other root markers do not: Routing's RouteNotFoundExceptionInterface and the HttpClient, CircuitBreaker, RateLimit, Validation, Async, Cache, Config, Console, Container (two), Data, Mailer, Queue, Security and Serializer roots. Four component exceptions (pipeline three, telemetry one) implement it, and waffle's own WaffleException does not. A catch on it misses most framework failures; FRZ-03's exception sweep settles it. | 4 / 1 | D-102 · make it the actual root |

### Handler

Batch security-routing · 3 files · 3 rows: 2 CONFIRM, 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ArgumentResolverInterface` | interface | FIX | The `string\|object $controller` union obliges every implementer to support class-strings for all of v1.x, yet the only caller (waffle's dispatcher) passes the resolved instance. Route values are strings in both routing matchers, but the contract says `array<string, mixed>`. The return is `array<int, mixed>`, but the dispatcher spreads it, so a string key would turn into a named argument. No failure mode is documented. Waffle's ControllerArgumentsResolvedEvent waits on this row (M-kernel-03). | 1 / 22 | D-103 · `object $controller`, string route values, `list<mixed>` |
| `ResponseConverterInterface` | interface | CONFIRM | `convert(mixed $result)` stays: the dispatcher hands over whatever the controller action returned. That is the inherent exception M-foundation-01's fix names, and narrowing it would bake the default converter's policy into the contract. Implemented by waffle's ControllerResponseConverter. Its `@throws \RuntimeException` omits the JsonException that the implementation can throw. | 1 / 3 | Docs only: state why mixed stays; state that the default dispatcher never passes a ResponseInterface and an implementation passes one through unchanged; `@throws \RuntimeException` when no strategy accepts the value; and note that an encoding failure may surface as `\JsonException`. |
| `ResponseFactoryAwareInterface` | interface | CONFIRM | The typed replacement for a method_exists() check (ARCH-05). Implemented by waffle's AbstractController, which every app controller inherits, and checked with instanceof by the dispatcher. The docblock does not say the call repeats on every dispatch. | 2 / 1 | Docs only: the dispatcher calls it on every dispatch with the same factory, created at boot, so an implementation stores it and nothing else (idempotent, no per-request state). |

### Health

Batch telemetry-runtime-spikes · 3 files · 3 rows: 2 CONFIRM, 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `HealthCheckInterface` | interface | FIX | The shape is right, with three component implementers (cache, data, queue). The PHPDoc omits two rules the readiness probe applies: names must be unique, and a probe is critical when isCritical() returns true (the shipped probes take it as a constructor flag) or when its name is listed in waffle.health.required. The timeout sentence predates the S-A10-07 decision. name() and isCritical() stay methods (M-foundation-07). | 5 / 1 | D-104 · docblock: unique names, criticality, timeout |
| `HealthResult` | DTO (final readonly class) | CONFIRM | Final readonly with a private constructor and up()/down() named constructors, so a later field can arrive without breaking a caller; binary by decision (RFC-023 §5.4). | 0 / 10 | none |
| `Enum\HealthStatus` | enum | CONFIRM | Binary by decision (RFC-023 §5.4); a third state would fall under the enum rule BC-POLICY.md states. | 0 / 7 | none |

### Http

Batch http-net · 4 files · 4 rows: 3 FIX, 1 DEPRECATE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ClientIpResolverInterface` | interface | FIX | One method on PSR-7, the trust algorithm stated in the docblock, null when the request carries no address. The form of the returned address is not stated: http's TrustedProxyClientIpResolver returns a literal inet_pton() accepts, spelled as the request carried it. Consumers that compare or key addresses need that promise, and a different form after v1 would change every key. | 1 / 2 | D-105 · docblock: the returned address form |
| `GlobalsFactoryInterface` | interface | FIX | Clear purpose, distinct from PSR-17's factory, stateless. createFromGlobals() declares no failure mode, while http's GlobalsFactory throws RuntimeException and the request and URI constructors throw InvalidArgumentException; its caller needs to know. | 1 / 4 | D-106 · docblock: @throws; once per request |
| `ResponseEmitterInterface` | interface | FIX | Right shape on PSR-7 and stateless, but no docblock at all: no side effects and no failure mode, although http's ResponseEmitter throws RuntimeException when headers were already sent. | 1 / 4 | D-107 · docblock: side effects; @throws |
| `ServerRequestFactoryInterface` | interface | DEPRECATE | An empty extension of PSR-17's ServerRequestFactoryInterface: one implementer (http's ServerRequestFactory) and no signature, binding or test in any component or template app that types against it; consumers use the PSR-17 interface. Superseded by its own parent. | 1 / 0 | D-108 · `@deprecated` docblock: type against PSR-17 |

### HttpClient

Batch http-net · 9 files · 10 rows: 6 CONFIRM, 4 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ConcurrentClientInterface` | interface | FIX | Name, types (array shapes in docblocks, no mixed) and perimeter (PSR-7 and PSR-18 only) hold, and growth already goes through a sub-interface (SettlingClientInterface), the v1.x pattern. PHPDoc gaps: sendRequests() does not say which failure it throws (every implementation throws the first in key order once the batch has been driven), that the other requests may already have reached the upstream, or that an empty batch returns []; promise() declares no @throws although http-client's Client refuses a target synchronously, and 'begin without blocking' does not describe the decorators, which defer the whole call to wait(). The name promise() is kept: HTTPlug's sendAsyncRequest() would touch 9 implementers for no behavioural gain. | 9 / 9 | D-109 · docblock: failure order, empty batch, @throws |
| `Enum\PromiseState` | enum (string-backed) | CONFIRM | Three states with one terminal transition, exactly what PromiseInterface::state() needs; Enum subnamespace like CircuitState. A later case (a cancelled state) would break exhaustive matches, so cancellation, if ever wanted, comes with a new promise contract rather than a new case. | 0 / 7 | none |
| `Exception\HttpClientExceptionInterface` | exception interface (marker) | CONFIRM | Root of the HTTP-client failures, extending Throwable and PSR-18's ClientExceptionInterface so either catch works; implemented by http-client's HttpClientException, which NetworkException, RequestException, SsrfException and CircuitOpenException extend. Frozen as is; the only edit it may receive (WaffleExceptionInterface as a parent, and its docblock calling the two sub-interfaces 'sub-interfaces' rather than 'concrete exceptions') rides on the WaffleExceptionInterface row. | 1 / 1 | none (see D-102) |
| `Exception\NetworkExceptionInterface` | exception interface (marker) | CONFIRM | Waffle marker plus PSR-18's NetworkExceptionInterface (getRequest() comes from PSR-18). Its examples (DNS resolution, connect and read timeouts, TLS, reset) match PSR-18 and RFC-024 §3.3. Implemented by http-client's NetworkException and testing's SimulatedNetworkException. | 2 / 2 | none |
| `Exception\RequestExceptionInterface` | exception interface (marker) | FIX | Shape is right (Waffle marker plus PSR-18's RequestExceptionInterface). Its docblock lists an 'unresolvable host' as a request failure, contradicting PSR-18 (a host that cannot be resolved is a network failure), RFC-024 §3.3 (an unresolvable host is a NetworkException) and NetworkExceptionInterface's own docblock. | 2 / 1 | D-110 · docblock: drop 'unresolvable host' |
| `PromiseInterface` | interface | FIX | Types are explicit and the settle-callback design keeps results typed. PHPDoc gaps: catch() types its callback `callable(Throwable)` although both implementations (http-client's Promise, testing's SettledPromise) pass a PSR-18 ClientExceptionInterface, the type wait() documents; nothing says when queued callbacks run, in which order, that then() on a rejected promise (and catch() on a fulfilled one) is never called, or what a throwing callback does (in http-client it escapes from wait() and skips the rest); nor that a promise is a per-call value (its implementation is marked per-request for igor). The class docblock holds one of the kickoff's 26 `mixed` lines, as prose. Growth (cancel(), finally()) would break both implementers: in v1.x it comes as a sub-interface. | 2 / 11 | D-111 · docblock: callback type and order, per-request value |
| `RetryPolicy` | final class (value object) | FIX | Final value object validated by property hooks, five promoted parameters (at Mago's threshold). maxAttempts has a ceiling (a literal 10), but the back-off cap and the retry budget are bounded from below only, and base ≤ cap ≤ budget is not checked; http-client makes up for it with its own one-day budget ceiling (RetryingClient::MAX_BUDGET_MS). A ceiling added after v1 refuses input v1 accepts, a BC break: the plan's D12 puts it here, before the tag. | 0 / 7 | D-112 · public ceilings and the order rule (values: §8.1) |
| `RetryPolicy::RETRYABLE_STATUSES` | class constant (`list<int>`) | CONFIRM | 429, 502, 503 and 504, a typed array constant with a `list<int>` docblock, read by http-client's RetryingClient. Retrying an upstream 429 is intended: with its Retry-After, within the remaining budget (RFC-024 §3.1 and decision 4); D12 has RFC-024 say so in words. The list is per class, not per policy: a per-policy list later would be a constructor parameter with a default, additive for a final class. | 0 / 1 | none |
| `SettlingClientInterface` | interface | CONFIRM | Added in beta7 as a sub-interface of ConcurrentClientInterface rather than a new method on it, the v1.x growth pattern. The union outcome `ResponseInterface\|ClientExceptionInterface` is justified (one success or failure per request); nothing is thrown, an empty batch returns [], key order is kept, and its implementations in http-client and auth keep the perimeter. | 7 / 2 | none |
| `TimeoutPolicy` | final class (value object) | CONFIRM | Public typed `DEFAULT_*` and `MAX_*` constants; hooks refuse ≤ 0 and anything above the ceilings, so no infinite timeout can be built (RFC-024 §3.1). Its `DEFAULT_*` constants replace http-client's Client::CONNECT_TIMEOUT_MS and TIMEOUT_MS, already deprecated for removal at RC1 (M-http-05). A connect timeout above the total is not refused and needs no check: cURL's total timeout bounds the connect phase. Its public ceilings are the convention RetryPolicy and CircuitBreakerPolicy should follow. | 0 / 6 | none |

### Mailer

Batch queue-cache-api · 3 files · 3 rows: 2 CONFIRM, 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Email` | DTO (final class, hooked properties) and queue message | CONFIRM | Hooks validate every address and keep the subject on one line. A null text or html body is a real state, and at least one is required. The eight-parameter constructor was accepted under M-foundation-05. Display names or attachments would be optional trailing parameters (additive). It throws SPL InvalidArgumentException, the contracts DTO convention that Envelope shares. | 0 / 5 | none |
| `MailerInterface` | interface | FIX | Single method. Its network side effect is documented, its idempotency is not. Mail sent through the queue is delivered at least once, and send() never sees the envelope id, so only the handler can de-duplicate. The workspace EmailHandler's docblock says the opposite: that a real transport de-duplicates on `$envelope->id`. A message-id result or batch sending, if wanted in 1.x, would go in a separate interface. | 2 / 2 | D-113 · docblock: not idempotent; the handler de-duplicates |
| `Exception\MailerExceptionInterface` | exception interface | CONFIRM | No implementer or catch in the repository, which is expected: transports are post-v1 and supplied by the application, and LogMailer and MailerSpy never fail. Removal was weighed and rejected: it is send()'s only failure contract, the one way to catch a transport failure without coupling to the transport. | 0 / 0 | none |

### OpenApi

Batch queue-cache-api · 3 files · 3 rows: 3 CONFIRM.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Attribute\Operation` | attribute (final readonly class) | CONFIRM | Targets class and method; every property typed; tags documented as `list<string>`. A future operationId or security field is an optional trailing parameter (additive). Read only by openapi's AttributeReader; no template app uses it yet. | 0 / 2 | none |
| `Attribute\Property` | attribute (final readonly class) | CONFIRM | Targets parameter and property; a null example means none was given, which is a real state. An array example cannot be expressed yet; if wanted in 1.x, an optional trailing parameter adds it without changing $example's type. openapi's SchemaCatalog writes the value as given. | 0 / 5 | none |
| `Attribute\Response` | attribute (final readonly class, repeatable) | CONFIRM | openapi's AttributeReader enforces the documented status range (100 to 599) and the `#[Dto]` type when the spec is generated. Headers or a content type, if wanted later, are additive parameters. | 0 / 3 | none |

### Parser

Batch console-container · 1 file · 1 row: 1 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `YamlParserInterface` | interface | REMOVE | No caller types against it anywhere (umbrella, template apps, gateway): config's Config instantiates its concrete YamlParser, and nothing else parses YAML. Its one implementer is that class. It also lacks the array shape and the failure rule (an unreadable file now throws, M-console-ops-08), so keeping it means fixing a seam nobody uses. Removing it also drops the one-interface Parser namespace. | 1 / 0 | D-114 · delete the interface (and the namespace) |

### Pipeline

Batch http-net · 1 file · 1 row: 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `MiddlewareStackInterface` | interface | FIX | Boot-time mutable collection with fluent static returns. Its lifecycle is undocumented: pipeline's MiddlewareStack freezes on the first createHandler() and then refuses add() and prepend() with a RuntimeException (its worker safety rests on that freeze), waffle's test double does not, and the kernel calls createHandler() on every request. getMiddlewares() says 'the ordered list' but is typed `array<MiddlewareInterface>`; both implementations return a list. Growth (insert-before, remove) would come as a sub-interface. | 2 / 11 | D-115 · docblock: assembled at boot; `list<MiddlewareInterface>` |

### Queue

Batch queue-cache-api · 8 files · 14 rows: 4 CONFIRM, 10 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Envelope` | DTO (final class, hooked properties) | CONFIRM | Every property typed. Hooks keep id and queue non-empty and attempts ≥ 0. receipt is null until a consumer receives the envelope, which is a real state. The seven-parameter constructor was accepted by the maintainer under M-foundation-05. S-B1-03's contracts part is already in place, with no signature change. A future field (a priority, headers) is an optional trailing constructor parameter, which is additive. Not request-scoped. | 0 / 25 | none |
| `FailedMessage` | DTO (final readonly class) | CONFIRM | Three typed properties with their semantics documented. It is built by the two dead-letter stores and by one console test. A future field is an optional trailing parameter, which is additive. | 0 / 4 | none |
| `FailedMessageStoreInterface` | interface | FIX | The shape holds. Paging or a count, if ever needed, fits a separate optional interface in 1.x. The docblocks are silent on three behaviours that callers already rely on. (1) Re-storing an id: both stores replace the record and make it the newest. (2) list() with a limit below 1: Redis returns nothing, while the testing double returns all but the last records for a negative limit. (3) remove() of an id the store does not hold: both stores do nothing, and console's queue:failed relies on it. The settle recommendation (the QueueConsumerInterface rows) also depends on rule (1). | 4 / 5 | D-116 · docblock: keyed by envelope id; three rules |
| `MessageHandlerInterface` | interface | CONFIRM | Two small methods. Failure (a throw) and at-least-once delivery with de-duplication on the envelope id are documented. handle() gets the message although the envelope already carries it: redundant but harmless, and changing it would break the workspace EmailHandler. A docblock generic was considered and rejected: it would make the implementers' runtime instanceof check look redundant to static analysis. The workspace's extensionless `bin/waffle` also registers a handler through this type. | 2 / 3 | none |
| `MessageInterface` | marker interface | CONFIRM | The payload rule is documented: data only, rebuilt through the constructor, never unserialize(). The name is shared with PSR-7's MessageInterface, but the namespace qualifies it and no file imports both (checked in queue, testing, console, workspace and contracts). A rename would touch Email and every message class. Implementers: Email plus nine message classes in tests. | 10 / 7 | none |
| `QueueConsumerInterface` | interface | FIX | Consider a settle whose delivery is no longer in flight (another worker reclaimed it after the claim idle time and settled it). The two shipped implementers disagree: the Redis driver logs a warning and returns, while the testing InMemoryQueue throws UnknownDeliveryException, a QueueExceptionInterface that stops queue:work. Because the methods return void, no worker can see that case. Console's MessageSettler prints handled, retry or failed and logs a release that never happened (S-B3-04 fix-check, residual 2). The likely 1.x growth, lease extension for long handlers, fits a separate optional interface (additive). | 4 / 4 | D-117 · settle methods return bool (§8.2) |
| `QueueConsumerInterface::acknowledge` | method | FIX | Recommendation on the settle question: return a bool now, not an enum. The caller's decision is binary (did this call settle the delivery?). All four implementers are in-house, callers that ignore the value keep compiling, and after the tag the same change would need 2.0 or a parallel interface. An enum would freeze a closed list of outcomes whose next case breaks exhaustive match. Limit: on the dead-letter path the worker stores before it acknowledges, so a failed store keeps the message queued; a false acknowledge can therefore leave a dead letter for a message settled elsewhere. The worker should log it and must not remove() it: the store keys records by envelope id and a second store replaces the first, so a blind remove() can drop the other worker's record. That residue stays inside the documented at-least-once delivery. Both Redis scripts already return 0 for a no-op and 1 for a settle. | 4 / 4 | D-118 · `acknowledge(Envelope $envelope): bool` |
| `QueueConsumerInterface::release` | method | FIX | Same case and same recommendation as acknowledge(). Today a release that queued nothing still produces queue:work's 'released ... for another attempt' log and its retry line. | 4 / 3 | D-119 · `release(Envelope $envelope, DateTimeImmutable $availableAt): bool` |
| `QueueConsumerInterface::receive` | method | FIX | The signature holds. The docblock misses three behaviours: a null return also after the entry taken was unreadable and set aside (S-B2-05); a negative timeout behaving as 0; and the error for a queue name that is not portable. The Redis driver throws InvalidQueueNameException, a QueueExceptionInterface, while the testing double throws a plain InvalidArgumentException. | 4 / 4 | D-120 · docblock: null cases, timeout, @throws |
| `QueueDispatcherInterface` | interface | FIX | It holds the only interface constants in contracts, and an implementer can redefine them; dispatch()'s failure contract omits invalid names and the payload limits. Not a removal candidate: it has three implementers and is the producer-side seam. No component or template app dispatches through it in production code yet (tests only; the template apps wire only the worker side). | 3 / 5 | D-121 · final constants; dispatch() @throws |
| `QueueDispatcherInterface::DEFAULT_QUEUE` | interface constant | FIX | Every other contracts constant sits in a final class (Routing's holder becomes final under M-foundation-06), but since PHP 8.1 an implementer can redefine an interface constant. A redefinition would also move that implementer's own `self::DEFAULT_QUEUE` dispatch default away from the queue queue:work reads by default (console's WorkerOptions uses the interface's value). No implementer redefines it, so final costs nothing now; after the tag it would be a break. | 3 / 2 | D-122 · `final public const string DEFAULT_QUEUE` |
| `QueueDispatcherInterface::QUEUE_NAME_PATTERN` | interface constant | FIX | This is the portable name every driver must accept (S-B1-06). A driver may reserve names, but it must never change the pattern by redefining it. queue's StreamOptions keeps its own copy as a class constant, which is unaffected. | 3 / 3 | D-123 · `final public const string QUEUE_NAME_PATTERN` |
| `QueueDispatcherInterface::dispatch` | method | FIX | @throws covers only 'the queue cannot take the message'. What ships: the Redis driver throws InvalidQueueNameException (a QueueExceptionInterface) for a name that is not portable, except an empty name, which the Envelope hook refuses first with a plain InvalidArgumentException. The testing double throws a plain InvalidArgumentException for every such name. A payload past the consumer's limits throws QueueException (S-B2-07). A caller catching QueueExceptionInterface misses the plain ones. Only tests call dispatch() today. | 3 / 3 | D-124 · docblock: @throws for names and limits |
| `Exception\QueueExceptionInterface` | exception interface | FIX | Its docblock says 'a transport failure', but its implementers already cover caller errors: queue's InvalidQueueNameException, QueueException for an envelope without a receipt, and testing's UnknownDeliveryException. With the receive(), dispatch() and settle rows, every queue failure goes through it. It extends Throwable directly, like most domain roots (see the WaffleExceptionInterface row). | 4 / 8 | D-125 · docblock: any queue failure |

### RateLimit

Batch http-net · 5 files · 6 rows: 5 CONFIRM, 1 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Exception\StateStorageExceptionInterface` | exception interface (marker) | FIX | Shared by both storage contracts (LimiterStateStorageInterface and CircuitStateStorageInterface, the RFC-024 §5.1 refinement) and caught by both consumers, yet its docblock describes the rate limiter only. Its home in RateLimit\Exception is a naming oddity, kept: a move to a neutral namespace would touch data, security and http-client for no behavioural gain. | 3 / 5 | D-126 · docblock: both storages |
| `LimiterStateStorageInterface` | interface | CONFIRM | Complete contract: atomic consume, storage-side time, a first-seen bucket starts full, key and cost preconditions, both failure modes in @throws; transport-free (Redis in data, in-memory in testing, single worker only as stated). | 2 / 3 | none |
| `RateLimitDecision` | final class (value object) | CONFIRM | Every header value validated in a hook, the cross-field rules (remaining ≤ limit; denied exactly when Retry-After ≥ 1) in the constructor, and enforced=false documents the storage-outage path. Hooked properties cannot be readonly, so final class plus `public private(set)` is the right form. | 0 / 6 | none |
| `RateLimitDecision::__construct` | constructor | CONFIRM | Six promoted parameters, over Mago's five: M-foundation-05 was accepted by the maintainer on 2026-12-04 (splitting a released DTO constructor is a BC break for no gain). Built in data, security and testing. | 0 / 5 | none |
| `RateLimiterInterface` | interface | CONFIRM | One method; a storage outage never throws (the decision says enforced=false); key and cost preconditions documented. Growth risk noted: resetting a key (a `login:<account>` bucket after a successful login, say) is a plausible 1.x need, and adding it here then would break the implementer, so it would come as a sub-interface. | 1 / 2 | none |
| `TokenBucket` | final class (value object) | CONFIRM | Two validated parameters, the period ceiling public (MAX_PERIOD_SECONDS, one day), and a worked example in the docblock. | 0 / 9 | none |

### Reactive

Batch telemetry-runtime-spikes · 4 files · 6 rows: 6 OPEN (SPK-02).

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Attribute\Broadcast` | attribute | OPEN | Waits for SPK-02. Final readonly, property-targeted, one typed argument. No framework code reads it: no component has a reflection reader for it, and each set hook repeats the channel in the MutationRecord it builds (skeleton's OrderStatus, workspace's LiveOrder, waffle's fixture). The channel argument therefore has no effect and can drift from the hook's. | 0 / 3 | D-127 · go: PHPDoc only; no-go: deprecate, remove at RC1 |
| `BroadcastBufferInterface` | interface | OPEN | Waits for SPK-02. Extends ResettableInterface, and waffle's RequestBroadcastBuffer declares the clause directly. record() and drain() are typed (`list<MutationRecord>`) and their semantics are stated. | 3 / 12 | D-128 · go: none; no-go: deprecate |
| `BroadcastTransportInterface` | interface | OPEN | Waits for SPK-02. Typed, no SDK type in a signature. Failure modes and the delivery guarantee are unstated, although the finish-request flush now logs and contains a failing transport (S-A10-06). | 3 / 2 | D-129 · go: PHPDoc (at-most-once delivery); no-go: deprecate |
| `BroadcastTransportInterface::push` | method | OPEN | No production caller: the flush calls pushBatch() only, and SseBroadcastTransport::pushBatch() loops over its own push(). Every transport still has to write both. | 3 / 0 | D-130 · go: drop push() from the contract; no-go: removed with the interface |
| `MutationRecord` | DTO (final readonly class) | OPEN | Waits for SPK-02. Final readonly DTO with four promoted properties; $value carries the only mixed in these namespaces (its own row). The other three are plain strings whose docblocks can say more. | 0 / 11 | D-131 · go: PHPDoc types; no-go: deprecate |
| `MutationRecord::$value` | property | OPEN | M-foundation-01: the one mixed in these namespaces (the native type and its @param). SPK-02's go needs it typed without mixed (plan D11). Every shipped value is a string, or an int in tests; the SSE transport json_encodes the value. | 0 / 11 | D-132 · go: a typed union without mixed; no-go: removed with the class |

### Routing

Batch security-routing · 8 files · 10 rows: 4 CONFIRM, 4 FIX, 2 DEPRECATE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Attribute\Route` | attribute | FIX | `array<string> $methods` should be a list. The docblock does not say what a class-level `#[Route]` contributes, or how the final route name is composed. Read by routing's RouteParser. | 0 / 96 | D-133 · PHPDoc: `list<string>`, class-level use, the composed name |
| `Attribute\Route::$arguments` | attribute property | DEPRECATE | Nothing reads it: discovery builds the argument table by reflection. The template apps pass routing's concrete Argument objects here, so a sibling component's class reaches the contract through usage. Its type `array<mixed>\|null` is a mixed site. | 0 / 2 | D-134 · `@deprecated` docblock, removed at RC1 |
| `Constant` | constant holder (class) | FIX | The one constant holder in contracts that is not final (M-foundation-06), so it can be extended. Used by the skeleton and workspace for HTTP method names. | 0 / 32 | D-135 · `final class Constant` |
| `Exception\MethodNotAllowedException` | exception class | CONFIRM | The single final 405 concrete, thrown by routing's RouteSelector. It carries `list<string>` allowed methods and defaults to code 405. M-kernel-23: one home, no duplicate. | 0 / 10 | none |
| `Exception\MethodNotAllowedExceptionInterface` | exception interface | CONFIRM | Extends WaffleExceptionInterface. getAllowedMethods(): `list<string>` is read by pipeline (its OPTIONS answer) and by the error renderer (the Allow header). The getter stays, as exceptions conventionally use getters and M-foundation-07 was decided post-v1. Implemented only by the contracts concrete. | 0 / 18 | none |
| `Exception\RouteNotFoundException` | exception class | CONFIRM | The canonical final 404 concrete, thrown by pipeline, skeleton and workspace. M-kernel-23: waffle's duplicate Waffle\Exception\RouteNotFoundException is thrown by no src (waffle tests only), so deprecate it in waffle in beta8 and delete it at RC1. That is a waffle change, not a contracts one. The catch rule is RouteNotFoundExceptionInterface. | 0 / 7 | none (waffle's duplicate: §9) |
| `Exception\RouteNotFoundExceptionInterface` | exception interface | FIX | Extends `\Throwable` while its sibling MethodNotAllowedExceptionInterface extends WaffleExceptionInterface, so the routing exceptions sit under two roots. Read by the error renderer (404) and pipeline; implemented by the contracts concrete and by waffle's duplicate. | 1 / 8 | D-136 · `extends WaffleExceptionInterface` |
| `MatchedRoute` | DTO (final readonly class) | FIX | Three `array<string, mixed>` docblocks are wider than what routing produces. $arguments maps parameter name to declared type name and is built by reflection, not 'from `#[Argument]` attributes'. $params are path values, strings in both matchers. $methods is a list, and $name is a composed name. It plays two roles, route-table entry (getRoutes) and match result (matchRequest); the name is kept, given 113 reference sites. The eight-parameter constructor stays (M-foundation-05 accepted), and so does the clone-with wither (M-foundation-04). | 0 / 113 | D-137 · PHPDoc: string maps, `list<string>`, the two roles |
| `RouterInterface` | interface | CONFIRM | matchRequest() and getRoutes() are the surface its consumers use (pipeline, openapi, console, skeleton's ExcludingRouter). The contract omits that matchRequest() throws the 405 interface, and getRoutes() claims 'declaration order' while routing sorts by priority. | 3 / 50 | Docs only: matchRequest() returns null when no route matches the path, and throws MethodNotAllowedExceptionInterface when the path matches but the method does not (HEAD falls back to GET). getRoutes() lists routes in match order (priority descending, declaration order within a priority) and is empty before boot. Reverse routing, if it comes, comes as a separate interface, never as a new method here. |
| `RouterInterface::boot` | interface method | DEPRECATE | Nothing calls it through the contract: every caller boots the concrete Router it has just built (the skeleton, workspace and academy sandbox factories, and routing's tests). Neither implementation reads the container: routing passes it to discover(), whose parameter is already deprecated (M-http-16), and skeleton's ExcludingRouter is a no-op. Keeping it obliges every decorator to carry a no-op boot() for all of v1.x. | 3 / 0 | D-138 · `@deprecated` docblock, removed at RC1 |

### Runtime

Batch telemetry-runtime-spikes · 2 files · 2 rows: 2 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `AuditRunnerInterface` | interface | FIX | Typed (`list<string>` arguments, a typed Closure callback), no shell, CLI-only stated, no leaked type. Failure modes are missing: since the M-kernel-07 and M-kernel-11 fixes the runtime reports a start failure and its deadline as exit codes 127 and 124 plus an error line, which '@return the script's exit code' does not cover. | 2 / 1 | D-139 · PHPDoc: preconditions; 127 and 124 |
| `RuntimeInterface` | interface | FIX | No PHPDoc at all on a frozen contract. One implementer (runtime's WaffleRuntime) and no typed caller: skeleton, workspace and the academy sandbox build WaffleRuntime directly; kept as the runtime seam. The loop's obligations exist only in WaffleRuntime: boot once, reset after every request even on failure, terminate() for TerminableInterface kernels, one request outside worker mode, and what $maxRequests accepts. | 1 / 0 | D-140 · PHPDoc: the worker loop's obligations |

### Security

Batch security-routing · 14 files · 18 rows: 6 CONFIRM, 7 FIX, 4 DEPRECATE, 1 INTERNAL.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `Attribute\PublicAccess` | attribute | CONFIRM | Final readonly method-only marker read by security's SecureContainer. Its docblock states the fail-closed rule and why class-level placement was removed. | 0 / 38 | none |
| `Attribute\Voter` | attribute | FIX | $name is typed string, but it must name a VoterInterface class: SecureContainer resolves it through the container and refuses anything else with a 500. The docblock does not state the consensus rule. Read by security's SecureContainer and console's security:audit. | 0 / 17 | D-141 · PHPDoc: `class-string<VoterInterface>`; consensus |
| `Csrf\Attribute\RequiresCsrfToken` | attribute | CONFIRM | Final readonly method-only marker read by security's CsrfMiddleware and console's security:audit. The signature is right. Its default repeats the literal '_default' instead of using Csrf\Constant::DEFAULT_TOKEN_ID, which nothing else reads. | 0 / 6 | Docs only (does not break anything; may land after the tag): write the default as `Constant::DEFAULT_TOKEN_ID` (same value). Replace 'looks up the active token' with 'validates the submitted token against $id and the request binding', since validation is stateless. |
| `Csrf\Constant` | constant holder (final class) | CONFIRM | Final. Every member except DEFAULT_TOKEN_ID is read by security, skeleton or workspace, and the header, cookie and field names are the wire contract with browsers. REQUEST_ATTRIBUTE's docblock says the middleware publishes the CsrfTokenInterface instance, but security publishes the validated token id, a string. | 0 / 57 | Docs only: document REQUEST_ATTRIBUTE as 'the validated token id (string)', value unchanged. DEFAULT_TOKEN_ID gets a reader through RequiresCsrfToken's default. |
| `Csrf\CsrfTokenInterface` | interface | FIX | `isExpired(?DateTimeImmutable $now = null)` reads the system clock inside a value object when no time is passed, while the project's clock is PSR-20, injected (CARRY-04). The getters stay as getters (M-foundation-07 was decided post-v1). Implemented by security's CsrfToken and returned by the manager. | 1 / 2 | D-142 · `isExpired(DateTimeImmutable $now): bool` |
| `Csrf\CsrfTokenManagerInterface` | interface | FIX | The contract calls the second parameter $sessionId and documents it as the WAFFLE_SID cookie value. Security's middleware validates against a binding instead: `auth:<subject>` when the request carries an identity, else `anon:<anonymous session id>`. An app that issues tokens as documented gets tokens the middleware refuses. The class docblock also pins one implementation's wire format and MAC layout, which have changed since (S-A04-08). Named arguments make parameter names part of the API, so the rename is cheap only before the tag. | 1 / 22 | D-143 · `$sessionId` becomes `$binding`; contract promises |
| `Csrf\CsrfTokenManagerInterface::refresh` | interface method | DEPRECATE | In the only implementation it is issue() with the default TTL. No component or template app calls it. | 1 / 0 | D-144 · `@deprecated` docblock; use issue() |
| `Csrf\CsrfTokenManagerInterface::revoke` | interface method | DEPRECATE | A documented no-op in the only implementation, with no caller outside security's tests. It takes no binding, so even a stateful implementation could not revoke one browser's token. | 1 / 1 | D-145 · `@deprecated` docblock; rotate the secret |
| `Csrf\CsrfTokenManagerInterface::hasValid` | interface method | DEPRECATE | Always false in the only implementation; the contract itself tells callers to call issue() regardless of the result. No caller outside security's tests, and no binding parameter either. | 1 / 1 | D-146 · `@deprecated` docblock; call issue() |
| `Csrf\Exception\CsrfExceptionInterface` | exception interface | CONFIRM | Marker extending SecurityExceptionInterface, so it inherits that row's FIX. Implemented by security's CsrfException, the base of both concrete CSRF failures. It is the catch target for any CSRF failure (M-kernel-23 catch rule). | 1 / 1 | none |
| `Csrf\Exception\InvalidCsrfTokenExceptionInterface` | exception interface | CONFIRM | getTokenId(): string is the right surface; implemented by security's InvalidCsrfTokenException. Its docblock speaks of 'the active token', a stateful notion that the stateless design dropped. | 1 / 0 | Docs only: 'thrown when the submitted token is malformed, expired, tampered with, or bound to another id or binding'. |
| `Csrf\Exception\MissingCsrfTokenExceptionInterface` | exception interface | CONFIRM | getTokenId(): string; implemented by security's MissingCsrfTokenException. It lets audit logs tell a dropped token from a refused one. | 1 / 0 | none |
| `Exception\SecurityExceptionInterface` | exception interface | FIX | It extends Throwable directly, so the contracts exception hierarchy has two roots. MethodNotAllowedExceptionInterface already extends WaffleExceptionInterface (FRZ-03: every thrown exception implements a contracts interface under one root). It has no docblock. Implemented by security's SecurityException, and by CsrfException through CsrfExceptionInterface; caught by waffle's System and security's SecureContainer. | 2 / 5 | D-147 · `extends WaffleExceptionInterface`; docblock |
| `Exception\SecurityExceptionInterface::serialize` | interface method | DEPRECATE | No src calls it: the error renderer reads getMessage()/getCode(). It is an obligation on every implementer, its return is `array<string, mixed>`, and its name echoes PHP's old Serializable API. | 4 / 2 | D-148 · exact `@return` shape, then `@deprecated` |
| `SecurityInterface` | interface | FIX | `string[] $expectations` holds class or interface names checked with instanceof. `@throws ...\|ReflectionException` documents a failure no implementation can raise, because every level rule reflects the object it was given. The interface has no docblock saying what analyze() is: a structural audit of a service object at the configured level, not access control. The name stays (63 reference sites in waffle and security). | 4 / 63 | D-149 · PHPDoc: `list<class-string>`, one @throws |
| `SecurityRuleInterface` | interface | INTERNAL | Implemented only by security's ten level rules, which security's SecurityTrait instantiates itself. No public signature takes or returns it and apps cannot plug a rule in (D12). | 10 / 0 | D-150 · `@internal`, BC-POLICY exclusion |
| `SubjectResolverInterface` | interface | FIX | `resolve(): mixed` (M-foundation-01, M-security-01). Every subject in-tree is an object (entities, DTOs, the PSR-7 request fallback), except the skeleton template, which was narrowed to `?array` under M-app-01 and must now return an object. A third-party resolver declaring `mixed` stops loading once the contract narrows, so this must land before the tag. | 5 / 3 | D-151 · `resolve(ServerRequestInterface $request): ?object` |
| `VoterInterface` | interface | FIX | `decide(..., mixed $subject = null)` (M-foundation-01, M-security-01). SecureContainer passes the resolved object, else the PSR-7 request, else null. A later pre-check such as supports() would break every implementer if added here, so it belongs in a separate interface. | 11 / 5 | D-152 · `?object $subject` |

### Serializer

Batch queue-cache-api · 2 files · 2 rows: 2 CONFIRM.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `DtoSerializerInterface` | interface | CONFIRM | No mixed. Its four methods cover both directions. Lists travel as a wrapper `#[Dto]` with a `#[ListOf]` property, which openapi documents the same way, so no list method is expected. The concrete Serializer's extra public normalize() stays off the contract. denormalize()'s bare array is deliberate at a validation boundary: the serializer checks every value against the DTO shape, and a narrowed docblock would push that check onto callers such as waffle's DtoHydrator, which passes the parsed body as is. | 3 / 10 | none |
| `Exception\SerializerExceptionInterface` | exception interface | CONFIRM | The root marker. Its five concrete classes live in serializer only (M-kernel-23), and its docblock states that the exception code is the HTTP status the error handler renders. | 5 / 6 | none |

### Service

Batch console-container · 2 files · 3 rows: 3 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `ReflectionServiceInterface` | interface | FIX | It is app-facing: skeleton, workspace and the academy sandbox register and fetch it by id, and waffle's ControllerArgumentResolver and DtoHydrator take it. The docblocks omit the failure rules. hasAttribute() returns false for an unknown class. getMethodParameters() and getConstructorParameters() throw ReflectionException for an unknown class or method. newInstance() propagates whatever the constructor throws; DtoHydrator relies on that for its 422 responses. | 1 / 7 | D-153 · docblocks: the failure rules |
| `ReflectionServiceInterface::newInstance` | interface method | FIX | `@param array<string, mixed> $namedArgs` is one of the contract mixed lines (M-foundation-01). Its only caller, waffle's DtoHydrator (2 sites), passes request-body values. The value set is `scalar\|array\|object\|null`, and the return type can be the requested class. | 1 / 2 | D-154 · docblock: template T, no mixed |
| `ResettableInterface` | interface | FIX | It is the most implemented contract in scope: 30 files outside contracts (14 in src), 5 contract interfaces extend it, and the gateway implements it too. Yet it has a one-line docblock. The rules every implementer must honour live only in container code and the worker-safety gate: reset runs after every request through the container cascade, one throw does not stop the other resets (S-W1-02), and igor counts only a direct `implements`. | 30 / 20 | D-155 · class docblock: the reset rules |

### System

Batch telemetry-runtime-spikes · 1 file · 1 row: 1 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `SystemInterface` | interface | REMOVE | No PHPDoc; one implementer (waffle's AbstractSystem, extended by waffle's System) and no caller: AbstractKernel builds and stores the concrete System. documentation/reference/contracts.md already calls it an internal binding. It is the one internal-only contract in these namespaces (D12). | 1 / 0 | D-156 · delete it with the namespace (fallback: `@internal`) |

### Telemetry

Batch telemetry-runtime-spikes · 16 files · 19 rows: 12 CONFIRM, 6 FIX, 1 REMOVE.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `TracerInterface` | interface | FIX | Naming, types and perimeter are final: the OTel SDK stays in telemetry-otel. The PHPDoc does not state the span lifecycle (startSpan() activates the span, and ending order matters). Its reset rule covers only implementations that hold the active-context stack themselves; telemetry-otel's OtelTracer delegates that context to the SDK's context storage and declares no reset, so the rule does not reach it. The interface need not extend ResettableInterface: NullTracer and OtelTracer hold no state of their own, QueryCountingTracer already declares the clause, and igor reads it on the concrete class anyway. | 6 / 29 | D-157 · PHPDoc: span lifecycle; the reset rule |
| `SpanInterface` | interface | FIX | Typed and minimal; setAttribute() takes `string\|int\|float\|bool`, a deliberate subset of OTel (widening it later would break implementers, so the subset is frozen). Missing semantics: end() also deactivates the span (telemetry-otel detaches its scope before ending it), so spans must end in reverse start order; behaviour after end() and for an empty key is unstated. It will grow (events, links, a status description, isRecording()); v1.x can only add those as separate capability interfaces. | 3 / 8 | D-158 · PHPDoc: end(), after end(), capability interfaces |
| `SpanContextInterface` | interface | CONFIRM | Immutable W3C identity; every accessor typed and its format documented (lowercase hex, all-zero when invalid, the flags byte, opaque tracestate). The four accessors would fit interface property hooks but stay methods for v1, as M-foundation-07 decided for the contracts' getters. | 2 / 13 | none |
| `SpanContextInterface::toTraceparent` | method | CONFIRM | A removal candidate by the usage rule: no production caller, only telemetry-otel's tests. Kept: the telemetry references document it, every implementation derives it from the other accessors in one line, and it serves log correlation. W3CTraceContextPropagator serialises through TraceContextHeaders, which the wire-format test pins to it (M-api-async-11). | 3 / 3 | none |
| `TextMapPropagatorInterface` | interface | FIX | The shape is right: a by-reference `array<string, string>` carrier is the OTel convention. The PHPDoc leaves open what every caller (telemetry middleware, http-client, queue) and implementer must agree on: the carrier's key case, how a multi-valued header is passed, inject() for an invalid context, and whether extract() may throw. | 3 / 10 | D-159 · PHPDoc: key case, multi-valued headers, never throws |
| `NullTracer` | class (null object) | CONFIRM | Final, stateless, no-argument default; referenced in 23 files outside contracts, mostly as a constructor default. Covered as a null object (class name, no-argument constructor, inert behaviour). Unaffected by the TracerInterface docblock fix. | 0 / 23 | none |
| `NullSpan` | class (null object) | CONFIRM | Final inert span returned by NullTracer. No public signature names it, but telemetry's test doubles build it; covering a final no-argument null object costs nothing, so D12's @internal is not applied. | 0 / 2 | none |
| `NullSpanContext` | class (null object) | CONFIRM | Final all-zero, never-valid context with private typed constants; returned by NullSpan and built by the test doubles of data, telemetry and telemetry-otel. Same null-object coverage. | 0 / 3 | none |
| `NullTextMapPropagator` | class (null object) | CONFIRM | Final no-op default of http-client, queue, console's queue:work and the telemetry middleware; both template apps wire it. | 0 / 7 | none |
| `Enum\SpanKind` | enum (string-backed) | CONFIRM | Backed string enum mirroring OpenTelemetry's five span kinds, the complete set; telemetry-otel maps it with an exhaustive match, which the BC-POLICY enum rule must keep in mind. | 0 / 20 | none |
| `Enum\SpanStatus` | enum (string-backed) | CONFIRM | Backed string enum mirroring OpenTelemetry's three status codes, the complete set. | 0 / 13 | none |
| `Metrics\Enum\MetricType` | enum | CONFIRM | Name, backing values and docblocks are right; its Histogram case has its own row. | 0 / 12 | none |
| `Metrics\Enum\MetricType::Histogram` | enum case | REMOVE | Nothing emits it: the collectors produce counters and gauges, the shipped registry stores observe() as `_sum` and `_count` counters, and the single float of MetricSample cannot carry buckets. Only contracts' own MetricSampleTest uses it. | 0 / 0 | D-160 · delete the case |
| `Metrics\MetricSample` | DTO (final readonly class) | CONFIRM | Final readonly DTO, every property typed (labels `array<string, string>`). Five constructor parameters: at Mago's threshold, not over it, so M-foundation-05 does not apply. A later optional field is additive because the class is final. | 0 / 9 | none |
| `Metrics\MetricsCollectorInterface` | interface | CONFIRM | One method returning `iterable<MetricSample>`, sampled at scrape time; five telemetry classes and two test doubles implement it. | 7 / 5 | none |
| `Metrics\MetricsRegistryInterface` | interface | FIX | Typed (float values, `array<string, string>` labels); gauge() follows the StatsD naming next to increment(), so the name stays. The docblock says observe() feeds a histogram, while the shipped registry records `<name>_sum` and `<name>_count` counters. The name and label rules, the counter's sign and the never-throw guarantee every caller relies on are unstated. | 3 / 23 | D-161 · PHPDoc: naming, sign, observe(), never throws |
| `Metrics\NullMetricsRegistry` | class (null object) | CONFIRM | Final no-op default; its docblocks mirror the interface's label type. | 0 / 10 | none |
| `Metrics\PoolStatsInterface` | interface | FIX | No production implementer: no data pool implements it, and skeleton and workspace build PoolUtilizationCollector without a pool, so the three waffle_db_pool gauges stay at zero. The docblock still names 'the adaptive pooler (RFC-022 / AXE 4 DBAL-01)' as its implementer; that pooler shipped in beta5 without it. Keeping the contract costs nothing: a pool can implement it additively in 1.x. | 1 / 2 | D-162 · PHPDoc: no implementer yet; the snapshot invariant |
| `Metrics\PoolStatsInterface::idle` | method | FIX | Naming: activeLeases() and capacity() name quantities, while idle() reads as a predicate at the call site. With no production implementer the rename is free now and impossible after the tag. The maintainer's call; keeping idle() is acceptable. | 1 / 1 | D-163 · rename to idleConnections() |

### Validation

Batch data · 4 files · 7 rows: 1 CONFIRM, 6 FIX.

| Symbol | Kind | Verdict | Reason | Impl. / callers | Change |
|---|---|---|---|---|---|
| `SelfValidatingInterface` | interface | CONFIRM | Documented, typed, one method; implemented by userland DTOs by design (DX-05; in-repo only a utils test fixture) and called by utils' AssertValidator. Its catch target is Exception\Validation\ValidationExceptionInterface, so the M-kernel-23 rule (catch the interface, not one of the four component ValidationException classes) already holds here. | 0 / 1 | none |
| `ValidatorInterface` | interface | FIX | No PHPDoc at all. The docs call it the collecting validator that 'gathers every violation' (documentation/reference/utils.md, documentation/how-to/validate-input.md), while its only implementation, utils' AssertValidator, reports at most one because SelfValidatingInterface is fail-fast. Also unwritten: an object without rules is valid; a failing constraint is reported, not thrown; other exceptions propagate. Bound in skeleton and workspace for injection with no production call site: the DX-05 userland surface, so not a removal candidate. | 1 / 2 | D-164 · PHPDoc: what validate() reports |
| `ValidatorInterface::validate` | method | FIX | `array $groups` has no element type and no meaning in the contract; AssertValidator ignores it. Keep the parameter: removing it now and re-adding it in 1.x would break implementers. | 1 / 0 | D-165 · docblock: `list<string> $groups` |
| `ValidationResultInterface` | interface | FIX | No PHPDoc; how isValid() relates to getViolations() is unstated. The getter shape stays for v1.x: the maintainer placed M-foundation-07 post-v1 on 2026-12-04, and under strict SemVer the property form can then only come as a new interface in a minor or in 2.0. | 1 / 1 | D-166 · PHPDoc: immutable; isValid() rule |
| `ValidationResultInterface::getViolations` | method | FIX | Bare `array` return; utils' ValidationResult and the reference docs already say a list of ViolationInterface. | 1 / 0 | D-167 · `@return list<ViolationInterface>` |
| `ViolationInterface` | interface | FIX | No PHPDoc: getPropertyPath() returns an empty string for an object-level failure (AssertValidator maps a null field to ''), which nothing states. Getter shape kept for v1.x per the M-foundation-07 decision. | 1 / 1 | D-168 · PHPDoc: one failed constraint |
| `ViolationInterface::getInvalidValue` | method | FIX | The one native mixed in these namespaces (M-foundation-01; the deferred notes plan it narrowed). Its only producer, utils' AssertValidator, passes the validated object, and ValidatorInterface::validate() accepts only objects, so object is the exact type; with getPropertyPath() it locates the failing value. Alternative if a later validator must report leaf values: `int\|float\|string\|bool\|array\|object\|null`, the union planned for MutationRecord::$value. Neither choice can move within 1.x (widening breaks callers, narrowing breaks implementers). The getter name stays, per the M-foundation-07 decision. | 1 / 0 | D-169 · `getInvalidValue(): object` |

## 4. Decisions for the maintainer

Every FIX, DEPRECATE, INTERNAL, REMOVE and OPEN row of §3, with the exact change its batch reviewer
wrote and the consumers it breaks. Additive decisions come first (group A), then the changes to an
existing signature or behaviour (B), the deprecations (C), the removals (D) and the rows waiting on a
spike verdict (E). Symbols are relative to `Waffle\Commons\Contracts\`; "(proposed)" marks a symbol
that does not exist in contracts yet. A decision lands only once the maintainer has taken it, contracts
first; §8.11 says which ones cannot wait for the tag.

### 4.A Additive: 89 decisions (84 FIX, 5 INTERNAL)

Documentation, new constants or interfaces, `@internal` markers. No consumer has to change. Several rows
name a follow-up in a component, of the bug-fix class that stays allowed after the tag. A docblock that
adds an obligation on implementers is still a contract change, so it belongs before the tag (§8.11).

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-006 | `Auth\AuthenticationBridgeInterface` | FIX | S-A07-05 | Docblock only: replace 'the original client IP' with 'the peer address this server observed (REMOTE_ADDR), not the address Http\ClientIpResolverInterface resolves'. Signature unchanged. | none |
| D-007 | `Auth\Constant` | FIX | S-A04-03 | Additive: public const string ASSERTION_KEY_INFO = 'waffle-commons/auth/assertion/v1'; JWT_KEY_INFO = 'waffle-commons/auth/jwt-hs256/v1'; OAUTH_TRANSACTION_KEY_INFO = 'waffle-commons/auth/oauth-transaction/v1'. Document each as the HKDF-SHA256 info label (32-byte output) that derives that purpose's key from the root secret SECRET_ENV_KEY names. ConstantTest asserts the three values, and the templates' `SecretFactory::AUTH_*_KEY_INFO` constants alias them. Maintainer's call: after the tag they could only arrive in 1.1. | none (additive) |
| D-008 | `Auth\Constant::SECRET_ENV_KEY` | FIX | S-A04-03 | Docblock only: 'Environment key of the bridge's root secret. The templates derive each per-purpose key from it (HKDF-SHA256, with the `*_KEY_INFO` labels if adopted); its strength follows the key-material rule on MIN_SECRET_BYTES.' Value unchanged. | none |
| D-009 | `Auth\Constant::CLAIM_IP_HASH` | FIX | S-A04-03, S-A07-05 | Docblock only: 'hex(HMAC-SHA256(address, assertion key)). The assertion key is derived from the root secret (label ASSERTION_KEY_INFO if adopted); the address is the one passed to AssertionSignerInterface::hashClientIp().' Value unchanged. | none |
| D-011 | `Auth\Constant::BEARER_PREFIX` | FIX | none | Docblock only: 'Canonical form for outbound headers. Parsers compare the scheme case-insensitively and accept one or more spaces before the credentials (RFC 9110 §11.1, RFC 6750 §2.1).' Value unchanged. Auth follow-up (bug-fix class, allowed after the tag): JwtAuthenticator matches the scheme case-insensitively. | none |
| D-012 | `Auth\Constant::BASIC_PREFIX` | FIX | none | Docblock only: the BEARER_PREFIX sentence, citing RFC 9110 §11.1 and RFC 7617 §2. Value unchanged. Auth follow-up (bug-fix class): BasicAuthenticator matches the scheme case-insensitively. | none |
| D-013 | `Auth\CredentialsProviderInterface` | FIX | S-A04-01 | Docblock: supports() gains '@throws \Psr\Http\Client\RequestExceptionInterface when the provider refuses to credential this request'. apply() gains '@throws \Psr\Http\Client\ClientExceptionInterface' and one sentence: failures are PSR-18 exceptions, so they cross sendRequest() and settleRequests() as PSR-18 failures. Signatures unchanged. Auth follow-up (bug-fix class): ClientCredentialsProvider wraps its OAuth failure in an exception that implements both OauthExceptionInterface and ClientExceptionInterface, and AuthenticatedSettlingClient maps a provider exception to that request's outcome. | none in signatures; behaviour changes only inside auth (ClientCredentialsProvider, AuthenticatedSettlingClient); an app implementer that throws non-PSR-18 exceptions becomes non-conforming in the documentation only. |
| D-014 | `Auth\SecurityContextInterface` | FIX | S-A07-05 | Docblock only. (1) '$clientIp is the peer address the server observed (REMOTE_ADDR), not the address Http\ClientIpResolverInterface resolves.' (2) Invariants: isAuthenticated() is true exactly when getIdentity() is non-null; authenticate() replaces any identity and address already held; reset() returns the context to the anonymous state (both getters null); a null-object context may discard the identity and stay anonymous (fail-closed). Signatures unchanged. The gateway adds 1 implementer and 2 callers. | none: auth's SecurityContext, the gateway's AnonymousSecurityContext, the data test double and the academy sandbox null object already conform; the academy labs test double drops the address (test-only). |
| D-016 | `Auth\Assertion\AssertionSignerInterface` | FIX | S-A04-03, S-A04-07 | Docblock only: 'Signs with the assertion key (the templates derive it from WAFFLE_AUTH_SECRET, label ASSERTION_KEY_INFO if adopted). An implementation refuses to construct, with MissingAuthSecretExceptionInterface, when the key is weaker than Constant::MIN_SECRET_BYTES bytes of key material (hex or base64 decoded first).' | none |
| D-017 | `Auth\Assertion\AssertionVerifierInterface` | FIX | S-A04-03 | Docblock only: '@throws ExpiredAssertionExceptionInterface when exp is not in the future, or iat is in the future'; '@throws InvalidAssertionExceptionInterface for a malformed header, payload or claims, or exp - iat wider than Constant::ASSERTION_TTL'; key wording as on the signer. | none |
| D-018 | `Auth\Exception\AuthExceptionInterface` | FIX | none | Docblock only: complete the status list with those defaults and refer to each marker's own docblock. | none |
| D-019 | `Auth\Exception\ExpiredAssertionExceptionInterface` | FIX | none | Docblock only: 'Raised when exp is not in the future, or iat is in the future. A window wider than Constant::ASSERTION_TTL (a fixed mandate) raises InvalidAssertionExceptionInterface instead.' | none |
| D-020 | `Auth\Exception\MissingAuthSecretExceptionInterface` | FIX | S-A04-07 | Docblock only: 'Raised at construction (fail-closed boot, default 500) when a key the bridge needs is missing or weaker than Constant::MIN_SECRET_BYTES bytes of key material (the rule stated on that constant)'; drop '(256 bits)'. | none |
| D-021 | `Auth\Exception\OauthExceptionInterface` | FIX | none | Docblock only: 'Default 502 (the provider is unreachable or answers out of contract); 403 when an OAuth transaction is rejected'; drop 'userinfo resolution failures'. | none |
| D-022 | `Auth\Oauth\OauthClientInterface` | FIX | M-security-04 | (1) BC-POLICY lists it as call-only (methods may be added in 1.x minors), and its docblock says so. (2) Add #[\SensitiveParameter] to exchangeCode()'s $code and $codeVerifier (attributes do not affect signature compatibility). Alternative, the maintainer's call: add refresh() and userinfo() now, which is a new capability at the freeze. | none; an app implementer is affected only by a later 1.x addition, which the classification announces. |
| D-023 | `Auth\Oauth\ProviderMetadataInterface` | FIX | S-A04-02 | Docblock only: 'Every endpoint is an absolute https URL'; on userinfoEndpoint: 'published for apps; no v1 auth operation reads it'. BC-POLICY classes it call-only (properties may be added in 1.x minors). | none |
| D-025 | `Auth\Token\TokenValidatorInterface` | FIX | none | Docblock only: drop 'in Beta 3'. | none |
| D-041 | `Cache\CacheItemPoolInterface` | FIX | M-foundation-01 | Docblock only: 'Waffle marker over PSR-6 (RFC-013), the twin of CacheInterface. It never gains a method in v1.x: a Waffle capability over PSR-6 (tags, warming) comes as a separate optional interface, as StampedeProtectionInterface does for PSR-16.' | none |
| D-045 | `CircuitBreaker\CircuitStateStorageInterface` | FIX | none | Docblock only. acquire(): 'Not idempotent: when half-open, each admitted call takes one of $policy->halfOpenTrials slots; a slot whose outcome is never recorded is released after one cool-down.' Both methods: '$circuit is a non-empty key; pass the same policy on every call for one circuit.' | none (docblock only) |
| D-046 | `CircuitBreaker\Exception\CircuitOpenExceptionInterface` | FIX | none | Recommended, docblock only (the marker stays transport-neutral): 'An HTTP client's breaker reports a refusal with an exception that is also a \Psr\Http\Client\ClientExceptionInterface: sendRequest() and sendRequests() throw it, settleRequests() returns it as the request's outcome. Its code is 503. It is never retried.' Alternative, binding the marker to HTTP: `extends \Waffle\Commons\Contracts\HttpClient\Exception\HttpClientExceptionInterface`. Either way its parent list gains WaffleExceptionInterface if that row is taken. | none: the only implementer already extends HttpClientException under either option. |
| D-047 | `Config\ConfigInterface` | FIX | none | Class docblock stating that the config is read-only, loaded at boot and never request-scoped; keys are dot-separated paths; a missing key or null value yields $default; a value of another type throws, with `@throws InvalidConfigurationExceptionInterface` on the four getters; floating-point values have no getter in v1 (write them as strings and parse them). Decide now whether getFloat(string $key, ?float $default = null): ?float joins the interface. No consumer reads a float today, so the recommendation is the documented rule and no new method. | none (docblock). A getFloat() addition would break config's Config, the 8 test doubles (data, skeleton x3, waffle, workspace x3) and the gateway's StubConfig. |
| D-048 | `Config\ConfigInterface::getArray` | FIX | none | Docblock: `@param array<array-key, string\|int\|float\|bool\|array\|null>\|null $default` and `@return array<array-key, string\|int\|float\|bool\|array\|null>\|null` (the YAML value set; nested maps stay `array`), plus `returns the subtree under $key as loaded; lists keep their integer keys`. Config's own docblock follows. | none (docblock) |
| D-049 | `Config\Exception\InvalidConfigurationExceptionInterface` | FIX | M-kernel-23, M-console-ops-08 | `interface InvalidConfigurationExceptionInterface extends Throwable {}` with the docblock: `Configuration cannot be loaded or a value has the wrong type: an unreadable or non-map configuration file, malformed YAML, a typed getter meeting another type, a required key missing at boot. Catch this interface: config and waffle each throw their own concrete.` | none (both implementers extend Exception) |
| D-050 | `Console\CommandInterface::execute` | FIX | M-console-ops-10 | Docblock only, add: `@throws ConsoleExceptionInterface A failure the command reports; InvalidArgumentExceptionInterface for malformed or missing input, which the application answers with ExitCode::USAGE. Any other exception escaping execute() is answered with ExitCode::FAILURE and one stderr line.` | none (docblock only) |
| D-051 | `Console\CommandInterface::getHelp` | FIX | none | Contract unchanged. Console adds the reserved `help <command>` built-in in ConsoleApplication::run(), with the name taken from Console\Constant::COMMAND_HELP. It prints getSynopsis(), then getHelp() when not empty; `list` keeps getDescription(). Alternative for the maintainer: REMOVE getHelp() and getSynopsis() before the tag. | none (additive console built-in). The REMOVE alternative breaks every declaration outside contracts that carries #[\Override]: 14 getHelp() and 19 getSynopsis() in console AbstractCommand and its commands, openapi GenerateCommand, serializer CompileCommand and the console test doubles. It also breaks 31 test assertions. |
| D-052 | `Console\CommandInterface::getSynopsis` | FIX | none | Printed first by the console `help <command>` built-in proposed on CommandInterface::getHelp. Under the REMOVE alternative it goes with getHelp(). | none (additive console built-in); the REMOVE alternative breaks the same declarations as on getHelp(). |
| D-053 | `Console\ConsoleApplicationInterface` | INTERNAL | none | Add to the interface docblock: `@internal The console component's application shape (RFC-012); the waffle binaries build console's ConsoleApplication directly. Not covered by the BC promise (BC-POLICY.md).` and list it under the exclusions of BC-POLICY.md. Alternative: REMOVE, where ConsoleApplication drops the implements clause and its seven #[\Override] attributes. | none (docblock and policy) |
| D-054 | `Console\Constant` | INTERNAL | M-foundation-06 | Add `@internal Console's parsing and naming constants. Not covered by the BC promise (BC-POLICY.md).` to the class docblock and list the class in BC-POLICY.md. | none |
| D-056 | `Console\Constant::COMMAND_HELP` | FIX | none | Console's ConsoleApplication::run() compares the command name with Console\Constant::COMMAND_HELP for the new built-in. Under the REMOVE alternative, delete it with the two methods. | none |
| D-059 | `Console\Exception\CommandNotFoundExceptionInterface` | FIX | none | Docblock: `Thrown when a requested command name resolves to no registered command (console's ConsoleApplication::find() and run()).` | none |
| D-060 | `Console\Exception\ConsoleExceptionInterface` | FIX | M-console-ops-10 | Replace the second paragraph with: `ConsoleApplication::run() answers an exception escaping a command with one stderr line and a non-zero exit code: ExitCode::USAGE (64) for InvalidArgumentExceptionInterface, ExitCode::FAILURE (1) for anything else. Implement this marker so callers can catch every console failure with one type.` | none |
| D-062 | `Console\InputInterface::getOption` | FIX | none | Docblock: `Returns the option's string value, or $default when the option is absent or was given without a value (a flag such as --force): test flags with hasOption().` | none |
| D-063 | `Console\InputInterface::getOptions` | FIX | none | Docblock: `@return array<string, string\|true>` plus `a flag given without a value maps to true`. Console's ArgvInput narrows its own @var to match. | none (docblock narrowing) |
| D-064 | `Console\OutputInterface` | FIX | none | Docblocks. write(): `writes $message as is, without a newline, when getVerbosity()->permits($threshold)`. writeLine(): `the same, followed by PHP_EOL`. writeError(): `writes $message followed by PHP_EOL to the error stream at every verbosity, QUIET included`. setVerbosity(): `sets the level later writes are gated by; the application sets it once from --quiet/-v/-vv/-vvv before execute()`. | none |
| D-070 | `Constant\Constant::ARGUMENTS, ::PATH, ::NAME` | FIX | M-kernel-18 | Add `public const string ATTR_ARGUMENTS = '_' . self::ARGUMENTS;`, `ATTR_PATH = '_' . self::PATH;` and `ATTR_NAME = '_' . self::NAME;`. Pipeline's CoreRoutingMiddleware, and waffle's test routing helpers, write them. If the maintainer declines, deprecate the three bases like the other unread members. | none (additive) |
| D-071 | `Constant\Constant::CURRENT_DIR, ::PREVIOUS_DIR, ::PHPEXT, ::EMPTY_STRING, ::ARRAY_SEPARATOR_ALL, ::TYPE_MIXED, ::TYPE_VOID` | INTERNAL | none | `@internal` docblock on each constant and a BC-POLICY.md exclusion row. Alternative: deprecate them and let routing, waffle and security own the literals. | none |
| D-072 | `Container\CompiledContainerInterface` | INTERNAL | none | Add to the docblock: `@internal The AOT artefact's marker (RFC-019): generated by console's container:compile, checked by waffle's loader. Not covered by the BC promise (BC-POLICY.md).` | none |
| D-073 | `Container\ContainerInterface` | FIX | S-W1-02, M-kernel-20 | Class docblock stating those three rules. has(): `true when an entry is registered under $id or $id names a class the container can autowire`. reset(): `@throws Throwable The first failure a service's reset() raised, after every service was reset`. | none |
| D-074 | `Container\ContainerInterface::get` | FIX | M-foundation-01, M-kernel-04 | Replace the docblock with: `Returns the entry for $id. PSR-11 types an entry as any value; Waffle containers hold services, so callers narrow with instanceof.` plus `@throws NotFoundExceptionInterface No entry is registered and $id names no autowirable class.` and `@throws ContainerExceptionInterface The entry exists but cannot be built (circular dependency, failing factory).` (Waffle's Container\Exception interfaces). The native return type stays. | none |
| D-077 | `Container\CompilableContainerInterface` (proposed) | FIX | M-console-ops-11 | New file: `interface CompilableContainerInterface extends ContainerInterface { public function classDefinitions(): array; }` with the class docblock `@internal Build-time seam between a container and the AOT compiler (RFC-019, container:compile). Not covered by the BC promise (BC-POLICY.md).` and the method docblock `The registered ids whose definition is a class name, mapped to that class name; Closure factories and pre-built instances are left out (the compiler passes them through). @return array<string, string>`. Consumers: container's Container implements it. Security's SecureContainer forwards to its inner container. Console's ContainerCompiler types on it (CompilerException otherwise) and drops the reflection read and its edge-case doubles (IntKeyedDefinitionsContainer, NonArrayDefinitionsContainer). | none (additive, @internal) |
| D-078 | `Container\Exception\ContainerExceptionInterface` | FIX | M-kernel-23 | Docblock: `A container failed to build or register an entry. Catch this interface (or PSR-11's), never a component's concrete: container, waffle and security each throw their own.` Consumer fix in security, same wave: Security\Exception\ContainerException and NotFoundException implement the contracts' Container\Exception\ContainerExceptionInterface and NotFoundExceptionInterface instead of PSR-11's alone. | none |
| D-079 | `Container\Exception\NotFoundExceptionInterface` | FIX | M-kernel-23 | `interface NotFoundExceptionInterface extends ContainerExceptionInterface, PsrNotFoundExceptionInterface {}` with the docblock `No entry is registered under the id, and the id names no autowirable class.` | none: the new parent is an empty interface, and both implementers already satisfy it. |
| D-081 | `Core\KernelInterface` | FIX | M-kernel-20, M-kernel-21 | Class docblock giving the order boot() -> configure() -> `handle()*` with reset() after each request, and stating that boot() and configure() are idempotent. configure(): `@throws InvalidConfigurationExceptionInterface`. handle(): `application errors become responses inside the pipeline; a throw is a kernel failure, which the runtime answers with a last-resort 500` plus `@throws ContainerExceptionInterface`. BC-POLICY.md: `KernelInterface is closed for v1: new kernel capabilities arrive as separate interfaces`. | none |
| D-082 | `Core\KernelInterface::reset` | FIX | S-W1-02 | Docblock: `Ends a request: resets the container (its cascade over every ResettableInterface service) and the kernel's own request-scoped collaborators, each step in isolation; the first failure is rethrown once every step ran. The runtime calls it after every request, after terminate(). KernelInterface deliberately does not extend ResettableInterface: the kernel is the cascade's root, never one of its services.` plus `@throws Throwable The first failure a reset step raised`. | none |
| D-083 | `Core\TerminableInterface` | FIX | none | Add to the method docblock: `Must not throw: catch and log post-response failures here; the client already holds the response, and the runtime still calls reset() afterwards.` The runtime owner should confirm how the worker loop handles a throwing terminate(). | none |
| D-084 | `Data\Connection\ConnectionInterface::isAlive` | FIX | S-A10-03 | Docblock only: 'Performs one round-trip on the handle. MUST NOT throw: any probe failure reports false.' This writes the S-A10-03 fix into the contract. Optional data follow-up: PdoConnection widens its catch from PDOException to Throwable. | none (additive; both data implementations comply in practice) |
| D-088 | `Data\Connection\ConnectionPoolInterface::acquire` | FIX | none | Docblock: '@throws DatabaseExceptionInterface When the pool is saturated or no healthy connection can be established. An implementation may wait for a release first; data's pools throw at once.' | none (additive) |
| D-089 | `Data\Connection\ConnectionPoolInterface::release` | FIX | none | Docblock: 'The caller commits or rolls back any transaction it began on the lease before releasing it, and never uses or releases a lease again once released. Releasing a lease this pool did not issue is a no-op.' | none (additive) |
| D-090 | `Data\Connection\ConnectionTrackerInterface` | FIX | none | Docblock: '$id is an opaque string prefixed with the handle's kind (pdo:, redis:, stream:), unique among the handles open in the request'; the two {@param $id} inline tags become plain `$id`. | none (additive) |
| D-091 | `Data\Connection\RelationalConnectionPoolInterface::endRequestScope` | FIX | none | Docblock: 'The caller commits or rolls back the transaction it began on the pinned lease before ending the scope; only reset() rolls back what is left.' | none (additive) |
| D-092 | `Data\Enum\Operator` | FIX | none | Docblock: 'Open set: a minor release may add a case; a compiler rejects a case it does not support with \InvalidArgumentException, as KeyValueCompiler does. Like takes an SQL LIKE pattern (% any run, _ one character); case sensitivity follows the backend.' | none (additive); data updates its exhaustive matches in the release that adds a case |
| D-093 | `Data\Migration\MigrationRunnerInterface` | FIX | none | Docblock: 'Runs are not coordinated across processes: run one runner per deploy (one Job), never one per replica.' and 'Every operation, status() included, creates the migration log table when it is absent.' | none (additive); documentation/how-to/database-migrations.md drops or qualifies the init-container option |
| D-096 | `Data\Warmup\DataWarmerInterface` | FIX | none | Docblock: '@throws DatabaseExceptionInterface When an artifact cannot be compiled or published.' | none (additive) |
| D-097 | `ErrorHandler\ErrorRendererInterface` | FIX | M-console-ops-09 | Docblock only on render(): 'Never throws: it is the error handler's last resort.' 'Status: 422 for a ValidationExceptionInterface; else the exception code when it is 400 to 599; else 404 for a RouteNotFoundExceptionInterface, 405 for a MethodNotAllowedExceptionInterface, 400 for an \InvalidArgumentException, 500 otherwise.' 'Outside debug, the body carries an exception's message only for the client-facing markers (validation, route not found, method not allowed).' Alternative the maintainer may prefer: a status-carrying exception marker instead of the code rule, a new symbol, so beta8 at the latest. | none (docblock only; JsonErrorRenderer already behaves so) |
| D-098 | `EventDispatcher\EventDispatcherInterface` | FIX | none | Add #[\Override] and the docblock: `Calls the provider's listeners for $event in order and returns the same event object. A StoppableEventInterface event is checked before each listener: once it is stopped, no further listener runs. A listener's exception propagates to the caller.` | none |
| D-099 | `EventDispatcher\EventListenerInterface` | FIX | none | Docblock: `Marks an application class as an event listener for discovery. Discovery instantiates only classes implementing this interface and registers their #[AsEventListener] methods (event-dispatcher component) with the listener provider. The marker declares no method; the listener's event type is its method's parameter type.` | none |
| D-102 | `Exception\WaffleExceptionInterface` | FIX | none | Recommended: make it the actual root. Every root exception marker in contracts extends it (here HttpClientExceptionInterface, CircuitOpenExceptionInterface, StateStorageExceptionInterface and ValidationExceptionInterface; elsewhere RouteNotFoundExceptionInterface and the Async, Cache, Config, Console, Container (both), Data, Mailer, Queue, Security and Serializer roots, Config's InvalidConfigurationExceptionInterface gaining Throwable through it), and waffle's WaffleException implements it. Fallback: reword its docblock as an optional marker and state in BC-POLICY.md that the domain markers are the catch types. | none (additive): it declares nothing beyond Throwable, so no implementer changes (both implementers of the Config marker already extend Exception); a catch on it widens, and the only such check in the repository is a pipeline test's assertInstanceOf. |
| D-104 | `Health\HealthCheckInterface` | FIX | S-A10-07, M-foundation-07 | PHPDoc only. name(): unique among registered probes (the readiness probe refuses a duplicate) and stable, because waffle.health.required and the per-check metric label key on it. isCritical(): the probe's own default; waffle.health.required can add critical probes but never demotes one, and a required name with no registered probe makes the instance not ready. check(): align the timeout sentence with the S-A10-07 decision and ReadinessProbe's docblock; a probe that throws anyway counts as down. | none (additive) |
| D-105 | `Http\ClientIpResolverInterface` | FIX | none | Docblock only on resolve(): 'Returns a valid IPv4 or IPv6 literal (one inet_pton() accepts), spelled as the request carried it, or null; it is not normalized, so compare or key addresses in packed form.' | none (docblock only) |
| D-106 | `Http\GlobalsFactoryInterface` | FIX | S-A10-01 | Docblock only on createFromGlobals(): '@throws \RuntimeException When the request body cannot be read'; '@throws \InvalidArgumentException When the ambient request is malformed (method, URI or host)'; 'Called once per request; reads the SAPI state afresh and keeps none of it.' | none (docblock only) |
| D-107 | `Http\ResponseEmitterInterface` | FIX | none | Docblock only. Interface: 'Sends a PSR-7 response to the client through the SAPI: status line, headers, then body. Called once per request, after the pipeline; keeps no state.' emit(): '@throws \RuntimeException When headers were already sent.' | none (docblock only) |
| D-109 | `HttpClient\ConcurrentClientInterface` | FIX | none | Docblock only. sendRequests(): 'An empty batch returns []. Every request is sent concurrently; on failure the first failure in key order is thrown once the batch has been driven, and the other outcomes are lost although their requests may have reached the upstream: use SettlingClientInterface::settleRequests() when they matter.' promise(): add '@throws \Psr\Http\Client\ClientExceptionInterface When the request is refused before any transfer starts' and 'The transfer may start at once or only when the promise is waited on.' | none (docblock only) |
| D-110 | `HttpClient\Exception\RequestExceptionInterface` | FIX | none | Docblock only: drop 'unresolvable host' from the examples and add 'a target the client's outbound policy refuses' (http-client's SsrfException implements this marker). | none (docblock only) |
| D-111 | `HttpClient\PromiseInterface` | FIX | M-foundation-01 | Docblock only. catch(): '@param callable(\Psr\Http\Client\ClientExceptionInterface): void $onRejected'. Interface: 'Callbacks run once, in registration order, when the promise settles (inside wait() or the fan-out that drives it); then() on a rejected promise and catch() on a fulfilled one are never called. A callback must not throw: what it throws escapes from the call that settles the promise. A promise belongs to the request that made it: never keep one across requests; one never waited on releases its transfer when destroyed.' Reword 'free of propagated `mixed` result types' as 'free of an untyped result'. | none (docblock only; both implementations already pass a ClientExceptionInterface) |
| D-113 | `Mailer\MailerInterface` | FIX | none | Docblock only, on send(): 'Each call sends one email: send() is not idempotent. Mail dispatched through the queue is delivered at least once, so the handler that calls send() de-duplicates on $envelope->id ({@see MessageHandlerInterface}); the mailer never sees that id.' | Nothing breaks at compile time. The workspace EmailHandler docblock (French) moves de-duplication to the handler. |
| D-115 | `Pipeline\MiddlewareStackInterface` | FIX | none | Docblock only. Interface: 'Assembled at boot: add and prepend before the first createHandler(); an implementation may refuse a later change with a \RuntimeException.' add() and prepend(): '@throws \RuntimeException When the stack no longer accepts changes.' getMiddlewares(): '@return `list<MiddlewareInterface>` In execution order.' createHandler(): 'Called once per request; the handler runs the stack as it stood then.' | none (docblock only; both implementations already return a list) |
| D-125 | `Queue\Exception\QueueExceptionInterface` | FIX | S-B3-05 | Docblock: 'Any failure of a queue operation, whatever the driver: a queue name that is not portable or that the driver reserves, an envelope that was never received, a message that cannot be encoded within the consumer's limits, or a broker that is unreachable, refuses a command or returns an unreadable reply. Lets callers catch it without coupling to a driver.' | none |
| D-126 | `RateLimit\Exception\StateStorageExceptionInterface` | FIX | none | Docblock only: 'The shared state of a rate limiter or a circuit breaker is unavailable: the storage backend is unreachable or refused an operation. Thrown by LimiterStateStorageInterface and CircuitStateStorageInterface; the limiter applies its on_storage_failure mode, the breaker behaves as closed (RFC-024 §5.2).' Its parent list gains WaffleExceptionInterface if that row is taken. Alternative, the maintainer's call: a neutral namespace, the old name deprecated. | none (docblock only); the namespace move would break data (StateStorageException), security (RateLimiter), http-client (CircuitBreakerClient) and their tests. |
| D-133 | `Routing\Attribute\Route` | FIX | none | PHPDoc: `@param list<string> $methods` (discovery upper-cases and de-duplicates them; an empty list accepts every method). Document the class-level use: path prefix, name prefix and default priority, with class-level `methods` ignored. Document the composed name: `<class name or 'default'>_<method name or 'default'>`. | none at runtime; static analysis only |
| D-136 | `Routing\Exception\RouteNotFoundExceptionInterface` | FIX | M-kernel-23 | `interface RouteNotFoundExceptionInterface extends WaffleExceptionInterface`; the marker is otherwise unchanged. | none (additive: no method added; no src catches WaffleExceptionInterface) |
| D-139 | `Runtime\AuditRunnerInterface` | FIX | M-kernel-07, M-kernel-11 | PHPDoc only. Preconditions: $scriptPath names an executable file and $workingDirectory an existing directory. run() does not throw for a process failure: a script that cannot be started, or a run stopped at the implementation's deadline, is reported as an error line through $onLine and a non-zero return (127 and 124, the shell convention ProcessAuditRunner follows). @return: the script's exit code, or one of those. | none (additive) |
| D-140 | `Runtime\RuntimeInterface` | FIX | S-A10-01 | PHPDoc only. loop() boots the kernel once (boot(), then configure()), then for each request builds it, handles it, emits the response, calls terminate() when the kernel implements TerminableInterface, and always calls reset(), even on failure. It returns after $maxRequests requests or on the worker's stop signal, and outside worker mode after the one current request. @param positive-int $maxRequests. A boot failure propagates; a request that cannot be built and a kernel that throws are answered by the runtime and do not propagate (S-A10-01). | none (additive) |
| D-141 | `Security\Attribute\Voter` | FIX | none | PHPDoc only: `@param class-string<VoterInterface> $name`. Document that class-level and method-level #[Voter] all apply, each is resolved through the container, and every voter must grant (consensus). Keep the parameter name `name`, because workspace, academy and the console stub pass it by name. | none at runtime; static analysis flags a class-string that is not a voter (none in-tree) |
| D-147 | `Security\Exception\SecurityExceptionInterface` | FIX | M-kernel-23, M-foundation-01 | `interface SecurityExceptionInterface extends WaffleExceptionInterface`. Add a docblock: the 403/500 denial family; catch this interface, not security's concrete classes (M-kernel-23). | none (additive: WaffleExceptionInterface declares no method, and no src catches WaffleExceptionInterface, so no handler changes branch) |
| D-149 | `Security\SecurityInterface` | FIX | none | PHPDoc: `@param list<class-string> $expectations` and `@throws SecurityExceptionInterface` only. Add an interface docblock stating the role, that analyze() has no side effect, and that a failed expectation or rule throws. | none at runtime; waffle System's `catch (SecurityExceptionInterface\|ReflectionException)` keeps a dead branch (optional cleanup) |
| D-150 | `Security\SecurityRuleInterface` | INTERNAL | none | `@internal` class docblock and a BC-POLICY.md exclusion row. Alternative for the maintainer: move it into security (Waffle\Commons\Security\Rule), since contracts holds cross-component seams. | none |
| D-153 | `Service\ReflectionServiceInterface` | FIX | none | Docblocks. hasAttribute(): `@param string $className any string; false when it names no class`. getMethodParameters() and getConstructorParameters(): `@throws ReflectionException when the class or method does not exist`. getConstructorParameters(): `null: no constructor; []: a constructor without parameters`. newInstance(): see its row. | none |
| D-154 | `Service\ReflectionServiceInterface::newInstance` | FIX | M-foundation-01 | Docblock: `@template T of object`, `@param class-string<T> $className`, `@param array<string, scalar\|array\|object\|null> $namedArgs Constructor arguments by parameter name`, `@return T`, `@throws ReflectionException When the class does not exist or cannot be instantiated`, plus `anything the constructor throws propagates unchanged`. Waffle's ReflectionService mirrors it. | none (docblock) |
| D-155 | `Service\ResettableInterface` | FIX | S-W1-02 | Class docblock: `A service holding request-scoped state. reset() runs after every request (the container's reset() cascade, driven by KernelInterface::reset()). It restores the state the service had after boot and must be idempotent and cheap. It should not throw; a throw does not stop the other services' resets and is rethrown once they all ran. Declare implements ResettableInterface on the class itself: the worker-safety gate (igor) does not follow inherited interfaces.` | none |
| D-157 | `Telemetry\TracerInterface` | FIX | none | PHPDoc only. startSpan(): $name is non-empty; the returned span is the active one until its end(); spans are ended in reverse start order, in a finally block. Replace the reset sentence with: an implementation whose active context can outlive a request, in its own state or in an SDK's process-wide context storage, MUST also implement ResettableInterface and clear that context in reset(). currentContext(): null when no span is active, never an invalid context. | none (additive). Component follow-up outside the contracts promise: telemetry-otel's OtelTracer declares ResettableInterface and detaches the scopes still attached at reset. |
| D-158 | `Telemetry\SpanInterface` | FIX | none | PHPDoc only. end(): closes and exports the span and restores its parent as the active context; children end before their parent; further calls do nothing. setAttribute(): an empty key is ignored; setAttribute(), recordException() and setStatus() after end() are ignored. Interface docblock: new span capabilities arrive in v1.x as capability interfaces checked with instanceof, never as methods added here. | none (additive) |
| D-159 | `Telemetry\TextMapPropagatorInterface` | FIX | M-api-async-11 | PHPDoc only. Carrier keys are lowercase field names (traceparent, tracestate); a multi-valued header is passed as one comma-joined string, as PSR-7 getHeaderLine() returns it. inject() writes nothing for an invalid context and only adds or overwrites its own fields. extract() never throws: an absent, malformed or invalid traceparent yields null. | none (additive) |
| D-161 | `Telemetry\Metrics\MetricsRegistryInterface` | FIX | M-api-async-05, M-api-async-06 | PHPDoc only. $name follows the Prometheus data model `([a-zA-Z_:][a-zA-Z0-9_:]*)` and label names `[a-zA-Z_][a-zA-Z0-9_]*`; an implementation may encode others. Label values come from a bounded set. increment(): $value >= 0. observe(): records one observation of a distribution, exported at least as `<name>_sum` and `<name>_count` (drop 'into a histogram'). gauge(): replaces the series' value. None of the three throws: metrics never fail the caller. | none (additive) |
| D-162 | `Telemetry\Metrics\PoolStatsInterface` | FIX | none | PHPDoc only: drop the roadmap reference, say that no pool shipped in 0.1.0-beta8 implements it, and state the snapshot invariant activeLeases() + idle() <= capacity(). Wiring call for the maintainer, outside contracts: data's PDOConnectionPool and RedisConnectionPool implement it (they already count active leases) and the apps pass a pool to PoolUtilizationCollector, before the tag or additively in 1.1; until then documentation/tutorials/first-async-and-telemetry.md stops promising non-zero pool gauges. | none (additive) |
| D-164 | `Validation\ValidatorInterface` | FIX | none | Interface PHPDoc: 'Validates an object and reports its violations in the result. An object that declares no rules is valid. A failing constraint is reported, never thrown; any other exception propagates. An implementation reports the violations it detects and may stop at the first, as AssertValidator does.' The two doc pages drop 'gathers every violation'. | none (additive) |
| D-165 | `Validation\ValidatorInterface::validate` | FIX | none | Docblock: '@param `list<string>` $groups Validation groups to run; an implementation without group support ignores it and runs every rule.' | none (additive) |
| D-166 | `Validation\ValidationResultInterface` | FIX | M-foundation-07 | Interface PHPDoc: 'Immutable outcome of ValidatorInterface::validate(): isValid() is true exactly when getViolations() is empty.' | none (additive) |
| D-167 | `Validation\ValidationResultInterface::getViolations` | FIX | none | Docblock: '@return `list<ViolationInterface>`' | none (additive) |
| D-168 | `Validation\ViolationInterface` | FIX | M-foundation-07 | Interface PHPDoc: 'One failed constraint. getMessage(): the failure message. getPropertyPath(): the failing property's path, or an empty string when the failure concerns the whole object.' | none (additive) |

### 4.B Changes to an existing signature, type, modifier or accepted input: 30 decisions (FIX)

The consumers under "Breaks" move in the same wave: contracts first, then `wfl sync:contracts`, then the
gates of each consumer (`composer mago && composer tests`, `wfl igor`).

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-015 | `Auth\UserIdentityInterface::$claims` | FIX | M-foundation-01, M-security-02 | @var `array<string, mixed>` becomes @var `array<string, scalar\|array\|null>` (Mago cannot express a recursive JSON alias). The native type stays array. | Runtime: none. Static analysis only: auth's UserIdentity docblocks (@var, @param) and the @param of the FakeIdentity test doubles in data, security and academy move off mixed. |
| D-024 | `Auth\Token\TokenSetInterface::isExpired()` | FIX | none | isExpired(?int $now = null): bool becomes isExpired(int $now): bool, documented as 'Unix seconds from the caller's PSR-20 clock'. Decide it together with the Security twin: one rule for both, each keeping its own time unit. | Runtime: none, since auth's TokenSet may keep its optional parameter (a compatible widening). Static analysis flags the call without an argument in auth's OauthClientTest, which must then pass a time. |
| D-043 | `Cache\StampedeProtectionInterface` | FIX | M-foundation-01, M-kernel-03, M-kernel-27, M-kernel-13 | Drop the interface-level @template. On compute(): @template T of string\|int\|float\|bool\|array\|null; @param callable(): T $callback; @return T; native return string\|int\|float\|bool\|array\|null; float $beta = Constant::DEFAULT_BETA; @throws InvalidCacheKeyExceptionInterface When $key breaks the PSR-16 key rules; @throws CacheBackendUnavailableExceptionInterface When the backend cannot be reached. Replace the atomicity paragraph with: 'XFetch spreads recomputation over time; it does not lock. On a miss, or when the early-recompute draw fires, each worker that sees it runs $callback, so it may run more than once at a time across workers: keep it free of side effects. An implementation MAY lock.' Add: 'A $ttl of 0 or less returns the value and deletes the entry; a $beta of 0.0 or less disables early recomputation; values follow the cache's JSON rule.' | cache RedisCache and FileCache: their native mixed return narrows to the union, and they drop their @implements `StampedeProtectionInterface<scalar\|array\|null>` (which lets their part of M-kernel-03 close). Behaviour: a callback returning an object now fails compute()'s return type instead of coming back as an array later. No caller outside cache's tests; the gateway does not call it. The contracts reference page calls the interface a marker: correct it. |
| D-044 | `CircuitBreaker\CircuitBreakerPolicy` | FIX | none | (a) The part that cannot wait, the maintainer's call and values: a ceiling on halfOpenTrials (and optionally minimumCalls) as public typed constants enforced in the hooks, as D12 does for RetryPolicy. (b) Additive, any time: `public const int MAX_WINDOW_SECONDS = 3600;` and `public const int MAX_COOL_DOWN_SECONDS = 3600;`, used by the hooks and their messages. No new constructor parameter. Tests: CircuitBreakerContractsTest. | (b) none (additive). (a) a `waffle.http_client.breaker.*` value above the ceiling fails at boot in skeleton and workspace HttpClientFactory::breakerPolicy() and in the EcoShield gateway's breaker configuration; every value in the repository today (minimumCalls up to 10, halfOpenTrials up to 2) fits any ceiling of at least 10 calls and 2 trials. |
| D-061 | `Console\InputInterface` | FIX | none | Add `public function withArgumentNames(array $names): static;` with the docblock `Returns a copy whose positional values are bound, in order, to $names ($names[0] takes the first positional value); a position with no value stays unbound and getArgument() returns its default. The instance itself is unchanged. @param list<non-empty-string> $names`. Reword the class docblock: arguments are read by name once bound with withArgumentNames(), and getArguments() returns the bound map. Console's ArgvInput implements it (clone, then bind). bindArgumentNames() is replaced: native #[\Deprecated] in beta8, removed at RC1. Its callers move to `$input = $input->withArgumentNames([...])`. Alternative: CommandInterface::getArgumentNames(): `list<string>`, bound by the application before execute(); that breaks every direct CommandInterface implementer instead. | InputInterface implementers: console ArgvInput (src) and the openapi and serializer ArrayInput test doubles. Console's callers of ArgvInput::bindArgumentNames (RouteCompileCommand, ContainerCompileCommand, AbstractMakerCommand and their tests) move to the wither. |
| D-075 | `Container\ContainerInterface::set` | FIX | M-kernel-04, M-kernel-20 | `public function set(string $id, object\|string $concrete): void;` with `@param object\|class-string $concrete A Closure is a factory, called once with the container and memoised; any other object is the shared instance; a string is a class name to autowire.` and `@throws ContainerExceptionInterface When registration is closed (the container is locked) or $id is a protected core service.` Implementations may keep the wider `object\|callable\|string` parameter (contravariance) and narrow it later. | none at runtime: implementations keep a compatible wider parameter. Static analysis flags a non-Closure callable argument; none exists in the repo. |
| D-076 | `Container\LockableContainerInterface` (proposed) | FIX | M-kernel-20 | New file: `interface LockableContainerInterface extends ContainerInterface { public function lock(): void; }` with the docblock `A container whose registrations can be closed. lock() runs once, at the end of KernelInterface::configure(); afterwards set() throws a ContainerExceptionInterface while get(), has() and reset() keep working. Idempotent; reset() never unlocks.` Same-wave consumers: container's Container implements it (lock() exists). Security's SecureContainer implements it by forwarding to its inner container, throwing a ContainerExceptionInterface when the inner one cannot lock. Waffle's AbstractKernel::configure() uses instanceof and throws when the container is not lockable. | none in contracts (additive). Behaviour: a kernel built on a non-lockable container fails at configure(), so the waffle test containers handed to AbstractKernel (StubContainer, MockContainer and the anonymous ones) implement it. |
| D-087 | `Data\Connection\ConnectionPoolInterface` | FIX | none | Signature: `interface ConnectionPoolInterface extends ResettableInterface` (import Waffle\Commons\Contracts\Service\ResettableInterface). Docblock: 'Worker-safe and resettable: reset() returns every borrowed lease to the idle set, rolls back any open transaction and ends any request scope', replacing 'Stateless' and the 'expected to implement' sentence. | Hand-written doubles without reset(): queue/tests/src/Fixture/RedisPool.php, the anonymous pool in skeleton/tests/src/Controller/WriteDemoControllerTest.php and the gateway's tests/src/Helper/StubConnectionPool.php (each gains `public function reset(): void {}`). The two data pools, createMock/createStub doubles and every caller are unaffected; a userland pool gains reset(). |
| D-094 | `Data\Query\ComparisonInterface::$values` | FIX | none | Docblock: 'A null operand is valid only with Equal and NotEqual, where it means IS NULL and IS NOT NULL on every backend; a compiler rejects a null operand with any other operator, or on a backend without null tests, with \InvalidArgumentException.' | none at contract level; data follow-up in the same wave: SQLCompiler emits IS [NOT] NULL for a null Equal or NotEqual operand, CassandraCompiler rejects it, and the other compilers are checked against the rule |
| D-095 | `Data\Repository\WritableRepositoryInterface::save` | FIX | none | Docblock: 'A non-null identity persists the entity whether or not a record with that identity exists; an implementation that cannot upsert throws a DatabaseExceptionInterface when nothing was written. save() never returns without persisting. A backend-assigned identity (null-identity insert) is not reported: give the entity a client-generated identity when the caller needs it.' | none at contract level; data follow-up: SQLRepository (a dialect upsert, or an affected-row check that throws) and GraphQLRepository (a null update result throws); documentation/reference/data.md and the RFC-022 §3.2 wording |
| D-101 | `Exception\Validation\ValidationExceptionInterface` | FIX | M-kernel-23, M-foundation-07 | (a) Docblock: 'Catch this interface, never a concrete class. The error renderer answers 422 whatever the exception code; the message and getField() are shown to the client, so write them for the client.' Name roles (the kernel's argument resolver, the error renderer), not classes. (b) M-kernel-23, components only: keep utils' Waffle\Commons\Utils\Exception\ValidationException (final, code 422) as the one concrete, its constructor gaining an optional ?Throwable $previous = null (data's copy needs it); deprecate Waffle\Exception\ValidationException (waffle), Waffle\Commons\Runtime\Exception\ValidationException and Waffle\Commons\Data\Exception\ValidationException with a class @deprecated docblock, move their throw sites to utils' class, remove them at RC1. (c) Its parent list gains WaffleExceptionInterface if that row is taken. (d) Optional, the maintainer's call: move it to Validation\Exception with the old name deprecated. | (a) none. (b) none at deprecation; the moves touch waffle (ControllerArgumentResolver, DtoHydrator, RouteParameterCoercer and their tests), runtime (IgorAuditConfig, ProcessAuditRunner and their tests), data (PropertyHookHydrator and its tests), skeleton (HelloInput, HelloInputTest) and workspace (HelloInput); the RC1 removal breaks code that catches or throws a copy. (d) every implementer and catcher: 50 files. |
| D-103 | `Handler\ArgumentResolverInterface` | FIX | M-foundation-01, M-kernel-03 | `resolve(object $controller, string $method, ServerRequestInterface $request, array $routeParams): array` with `@param array<string, string> $routeParams` and `@return list<mixed>`. The kept mixed is documented as inherent: one entry per parameter of an arbitrary controller method, default values included, so no exact type without mixed exists (the maintainer's call under M-foundation-01). Add `@throws ValidationExceptionInterface` when a route value or a #[Dto] body cannot be coerced or hydrated (422), and `@throws \RuntimeException` when a parameter has no source. | implementers: none (a wider string\|object parameter is still valid); callers passing a class-string: none in-tree; static only: waffle ControllerDispatcher narrows the `_params` attribute before the call |
| D-112 | `HttpClient\RetryPolicy` | FIX | none | Contracts first, constants only (no new constructor parameter: it stays at five). Add `public const int MAX_ATTEMPTS = 10;` (the existing literal, made public), `public const int MAX_DELAY_MS = <D12>;` and `public const int MAX_BUDGET_MS = <D12>;`. Hooks: maxAttempts 1..MAX_ATTEMPTS, baseDelayMs and maxDelayMs 1..MAX_DELAY_MS, budgetMs 1..MAX_BUDGET_MS. Constructor body: throw InvalidArgumentException unless baseDelayMs <= maxDelayMs <= budgetMs. Docblock: the ceilings, the order, RFC-024 decision 4 unchanged (a Retry-After above the cap is honoured when it fits the remaining budget). Tests: ResiliencePoliciesTest gains above-ceiling and out-of-order cases. The values are the maintainer's: they must admit the defaults (100, 2000, 15 000 ms) with MAX_DELAY_MS <= MAX_BUDGET_MS; the plan's example is MAX_BUDGET_MS = TimeoutPolicy::MAX_TOTAL_MS (120 000), while http-client accepts a budget up to one day today. Then http-client enforces the public ceilings and deprecates RetryingClient::MAX_BUDGET_MS (native #[\Deprecated] on the constant, removed at RC1); RFC-024 gains a decision 5, with the configuration-keys reference and the CHANGELOG. | http-client: RetryingClientTest (its out-of-order policy with base 10 000, cap 10 000 and budget 1, and its RetryingClient::MAX_BUDGET_MS case under a ceiling below one day); RetryingClient::MAX_BUDGET_MS and its check become redundant. skeleton and workspace HttpClientFactory::retryPolicy() and the EcoShield gateway's resilience configuration: a value above a ceiling or out of order now fails at boot (the shipped app.yaml values 100, 2000 and 15 000 fit); their French app.yaml comments gain the ceilings. |
| D-116 | `Queue\FailedMessageStoreInterface` | FIX | S-B3-04 | Docblock only, no signature change. Class: 'Records are keyed by the envelope id.' store(): 'Storing an id already stored replaces that record and makes it the newest.' list(): 'A limit below 1 lists nothing. A record the store can no longer read (its message class is no longer handled) is skipped, never thrown.' remove(): '@param string $id The envelope id ({@see Envelope::$id}). Removing an id the store does not hold does nothing.' | Nothing breaks at compile time. testing InMemoryFailedMessageStore::list() must return [] for a negative limit. The documentation pages reference/queue.md and reference/testing.md restate the rules. |
| D-117 | `Queue\QueueConsumerInterface` | FIX | S-B3-04, S-B1-03 | acknowledge() and release() return bool and define the not-in-flight case; the receive() docblock is completed. The exact lines are in the three member rows. | Implementers stay fatal until they change their return type: queue RedisStreamsConsumer and RedisStreamsQueue, testing InMemoryQueue, and the console test helper ScriptedConsumer. Callers keep compiling; console MessageSettler adapts its output and logs. Docs to update: reference/queue.md, reference/testing.md, how-to/test-through-the-kernel.md, how-to/run-background-jobs.md. |
| D-118 | `Queue\QueueConsumerInterface::acknowledge` | FIX | S-B3-04 | public function acknowledge(Envelope $envelope): bool; Docblock: 'Settles a delivery that was handled: the message is never delivered again. @param Envelope $envelope An envelope receive() returned: it carries the receipt of its delivery. @return bool True when this call settled the delivery; false when its receipt is not, or no longer, in flight (another worker reclaimed it after the claim idle time and settled it): nothing changed. @throws QueueExceptionInterface When the envelope carries no receipt, names a queue that is not portable, or the queue cannot record it.' | queue RedisStreamsConsumer: return its script result === 1. queue RedisStreamsQueue: return the delegate's result. testing InMemoryQueue: return false for a receipt not in flight instead of throwing UnknownDeliveryException, and keep throwing for an envelope without a receipt. Console test helper ScriptedConsumer. console MessageSettler: on false, print 'settled elsewhere' instead of handled or failed; after a dead-letter store, log that the record may duplicate a message settled elsewhere. |
| D-119 | `Queue\QueueConsumerInterface::release` | FIX | S-B3-04 | public function release(Envelope $envelope, DateTimeImmutable $availableAt): bool; Docblock: '@return bool True when the delivery was settled and its next attempt, $envelope->withNextAttempt($availableAt), queued; false when its receipt is not, or no longer, in flight: nothing queued. @throws QueueExceptionInterface When the envelope carries no receipt, names a queue that is not portable, cannot be encoded, or the queue cannot take it back.' | The same four implementers as acknowledge(). console MessageSettler logs and prints the no-op instead of a retry. |
| D-120 | `Queue\QueueConsumerInterface::receive` | FIX | S-B2-05, S-B1-06, M-kernel-23 | Docblock only: 'Null when no message became available, or when the entry it took could not be read and was set aside: call again. A negative timeout behaves as 0. @throws QueueExceptionInterface When $queue does not match QueueDispatcherInterface::QUEUE_NAME_PATTERN or is a name the driver reserves, or when the queue cannot be read.' | testing InMemoryQueue throws a QueueExceptionInterface for a name that is not portable: a testing exception that also extends InvalidArgumentException, as queue's InvalidQueueNameException does. Callers catch the interface (the M-kernel-23 rule). |
| D-121 | `Queue\QueueDispatcherInterface` | FIX | S-B1-06, S-B2-07 | Mark DEFAULT_QUEUE and QUEUE_NAME_PATTERN final, and widen dispatch()'s @throws; see the three member rows. | Nothing breaks at compile time: no implementer redefines either constant. queue RedisStreamsDispatcher and testing InMemoryQueue align their invalid-name errors (dispatch row). |
| D-122 | `Queue\QueueDispatcherInterface::DEFAULT_QUEUE` | FIX | M-foundation-06 | final public const string DEFAULT_QUEUE = 'default'; | none (no implementer redefines it) |
| D-123 | `Queue\QueueDispatcherInterface::QUEUE_NAME_PATTERN` | FIX | S-B1-06 | final public const string QUEUE_NAME_PATTERN = '/^[A-Za-z0-9._-]{1,200}$/D'; | none (no implementer redefines it) |
| D-124 | `Queue\QueueDispatcherInterface::dispatch` | FIX | S-B2-07 | Docblock only, no signature change: '@throws QueueExceptionInterface When $queue does not match QUEUE_NAME_PATTERN (the empty name included) or is a name the driver reserves, when the message cannot be encoded within the consumer's limits, or when the queue cannot take it.' | queue RedisStreamsDispatcher checks the name (StreamOptions) before it builds the Envelope. testing InMemoryQueue throws a QueueExceptionInterface, as in the receive row. |
| D-135 | `Routing\Constant` | FIX | M-foundation-06 | `final class Constant`, plus a class docblock. HEAD and OPTIONS can be added later, because adding a constant to a final class is additive. An enum is a post-v1 option. | a subclass in a consumer (none in-tree) |
| D-137 | `Routing\MatchedRoute` | FIX | M-foundation-01, M-foundation-05, M-foundation-04 | PHPDoc types: `@param array<string, string> $arguments` (parameter name to declared type name); `@param array<string, string> $params` in the constructor and in withParams(); `@param list<string> $methods`. Document $name as the composed route name and state the two roles. | none at runtime; static only: routing RouteTableCodec must keep string-only arguments when it reads a cached table back (it accepts scalars today); contracts MatchedRouteTest's nested-array fixture changes, as do tests that build a MatchedRoute with non-string params |
| D-142 | `Security\Csrf\CsrfTokenInterface` | FIX | M-foundation-07 | `public function isExpired(DateTimeImmutable $now): bool;` (the caller passes its clock's now()). Docblock: getValue() is the opaque base64url value sent to the client; getExpiresAt() returns null for a token that never expires (TTL 0). | implementers: none (security CsrfToken may keep its default, since an optional parameter still satisfies a required one); callers that rely on the default: security tests only |
| D-143 | `Security\Csrf\CsrfTokenManagerInterface` | FIX | S-A04-08 | Rename $sessionId to $binding in issue() and validate(), and in security's CsrfTokenManager. Document the binding format above. Replace the wire-format paragraphs with the contract promises: stateless; bound to (id, binding); validate() compares in constant time and never throws; issue() refuses an empty binding; $ttlSeconds is null (implementation default), 0 (no expiry) or a positive number of seconds. | named-argument callers using `sessionId:` (none in-tree); security CsrfTokenManager (parameter names) |
| D-151 | `Security\SubjectResolverInterface` | FIX | M-foundation-01, M-security-01, M-app-01 | `public function resolve(ServerRequestInterface $request): ?object;` with `@return` reading: the domain subject, or null when the route carries no resource. | every implementer whose declared return is not an object type (fatal at class load): skeleton RouteParamSubjectResolver (?array: return a readonly value object, owned by the template, that holds the route parameters), workspace DemoSubjectResolver (mixed to ?GreetedResource), three security test resolvers (mixed to ?object); security SecureContainer::resolveSubject() follows (M-security-01) |
| D-152 | `Security\VoterInterface` | FIX | M-foundation-01, M-security-01 | `public function decide(SecurityContextInterface $ctx, ?object $subject = null): bool;` PHPDoc: the subject is the resolved domain object, else the PSR-7 request, else null. | implementers: none (a mixed parameter is still a valid, wider override), but they narrow to meet the no-mixed rule: console's make:voter stub (generated code) and its test voter, workspace RestrictedAccess, academy sandbox RookieVoter and the lab voters (OwnerVoter, InvoiceEditVoter, the Lesson 4.01 voter), four security test voters. Callers: security SecureContainer analyze()/authorize()/vote() narrow to ?object (M-security-01); a non-object subject becomes a TypeError (none in-tree) |
| D-163 | `Telemetry\Metrics\PoolStatsInterface::idle` | FIX | none | Rename idle() to idleConnections(). | telemetry's PoolUtilizationCollector (one call) and the anonymous implementer in telemetry's PoolUtilizationCollectorTest |
| D-169 | `Validation\ViolationInterface::getInvalidValue` | FIX | M-foundation-01 | Signature: `public function getInvalidValue(): object;` documented as 'The validated object; the failing value is at getPropertyPath() when that is not empty.' Same wave in utils/src/Validation/Violation.php: `private object $invalidValue` and `getInvalidValue(): object`. | utils/src/Validation/Violation.php (its mixed return no longer satisfies the interface: a fatal error at class load until narrowed in the same wave); documentation/reference/contracts.md Validation section; a userland ViolationInterface returning a non-object (none known: neither a template app nor the gateway implements it). |

### 4.C Deprecations: 14 decisions (FRZ-02)

Nothing breaks at beta8. The native `#[\Deprecated(message: '…', since: '0.1.0-beta8')]` goes where the
engine allows it (methods, class constants, enum cases); interfaces and properties take a `@deprecated`
docblock, since the attribute is fatal on them. Each one is listed in the contracts CHANGELOG and in
`BC-POLICY.md`, and RC1 removes them (`[RC-02]`).

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-042 | `Cache\Constant::DEFAULT_TTL` | DEPRECATE | none | #[\Deprecated(message: 'Nothing applies it: an omitted TTL means the adapter\'s configured default_ttl, else no expiry.', since: '0.1.0-beta8')] on the constant (the native attribute is allowed on class constants). List it in BC-POLICY.md and the contracts CHANGELOG; RC1 deletes it. | none (no reader) |
| D-065 | `Constant\Constant::SECURITY_LEVEL0 to ::SECURITY_LEVEL10 (11 constants)` | DEPRECATE | none | beta8: native `#[\Deprecated(message: 'Unused; the security level is the int config key waffle.security.level.', since: '0.1.0-beta8')]` on each of the eleven constants. RC1: delete them. | none |
| D-066 | `Constant\Constant::ENV_DEFAULT, ::ENV_EXCEPTION, ::FAILSAFE_DEFAULT` | DEPRECATE | S-A02-02 | beta8: native `#[\Deprecated(since: '0.1.0-beta8')]` on each, with a message; drop their assertions from contracts ConstantTest. RC1: delete them. | contracts ConstantTest only |
| D-067 | `Constant\Constant::QUESTIONMARK, ::DEFAULT, ::DEFAULT_DATA, ::WEB, ::REQUEST_URI, ::TYPE_STRING, ::TYPE_INT, ::DS_STORE` | DEPRECATE | none | beta8: native `#[\Deprecated(since: '0.1.0-beta8')]` on each, with a message. RC1: delete them. | none |
| D-068 | `Constant\Constant::METHOD_GET, ::METHOD_POST` | DEPRECATE | none | beta8: native `#[\Deprecated(message: 'Use Waffle\\Commons\\Contracts\\Routing\\Constant.', since: '0.1.0-beta8')]` on both. RC1: delete them. | none |
| D-069 | `Constant\Constant::ATTR_CONTROLLER, ::CONTROLLER` | DEPRECATE | none | beta8: native `#[\Deprecated(since: '0.1.0-beta8')]` on both, with a message; drop the ATTR_CONTROLLER assertion from contracts ConstantTest. RC1: delete them. | contracts ConstantTest only |
| D-080 | `Controller\BaseControllerInterface` | DEPRECATE | none | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1` interface docblock (the native attribute is not allowed on interfaces), plus CHANGELOG and BC-POLICY rows. RC1: delete the file, which removes the Controller namespace, and drop it from waffle AbstractController's implements clause. | at RC1: waffle AbstractController and its BaseControllerTest; app code testing `instanceof BaseControllerInterface` (none in-tree) |
| D-108 | `Http\ServerRequestFactoryInterface` | DEPRECATE | none | Docblock `@deprecated 0.1.0-beta8 Type against \Psr\Http\Message\ServerRequestFactoryInterface.` (the native attribute is fatal on an interface); http's ServerRequestFactory implements the PSR-17 interface directly in the same wave; entries in the CHANGELOG, BC-POLICY.md and the documentation's contracts reference; removed at RC1 (RC-02). Alternative: remove it in beta8 outright, as nothing calls it. | none in the repository (no caller); http's implements clause moves in the same wave; at RC1, third-party code that names it. |
| D-134 | `Routing\Attribute\Route::$arguments` | DEPRECATE | M-foundation-01 | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1` on the promoted property (the native attribute is not allowed on properties), with an interim `@param list<object>\|null`. Skeleton HelloController and workspace HomeController stop passing `arguments:`, and routing's Attribute\Argument loses its only use (deprecate it in routing). RC1: drop the parameter. | at RC1: any #[Route] passing `arguments:` fails with an unknown-named-parameter error (skeleton and workspace are fixed in the wave); contracts and routing RouteTest assertions |
| D-138 | `Routing\RouterInterface::boot` | DEPRECATE | M-http-16 | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1; boot the concrete router` on the interface method (docblock), plus CHANGELOG and BC-POLICY rows. RC1: delete it from the interface; routing's Router keeps boot() as its own method. | at RC1: implementers drop #[\Override] from boot(), which is fatal otherwise: routing Router, skeleton ExcludingRouter (template code), openapi FakeRouter (test double); callers through the interface: none |
| D-144 | `Security\Csrf\CsrfTokenManagerInterface::refresh` | DEPRECATE | none | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1; use issue()` on the interface method (docblock), native `#[\Deprecated]` on security's implementation, and CHANGELOG and BC-POLICY rows. RC1: delete it from the interface and from security. | at RC1: security CsrfTokenManager (the method and its #[\Override]); callers: none in-tree |
| D-145 | `Security\Csrf\CsrfTokenManagerInterface::revoke` | DEPRECATE | none | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1; rotate the signing secret to invalidate tokens` on the interface method (docblock), native `#[\Deprecated]` on security's implementation, and CHANGELOG and BC-POLICY rows. RC1: delete it from the interface and from security. | at RC1: security CsrfTokenManager and one security test; callers: none in src |
| D-146 | `Security\Csrf\CsrfTokenManagerInterface::hasValid` | DEPRECATE | none | beta8: `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1; call issue()` on the interface method (docblock), native `#[\Deprecated]` on security's implementation, and CHANGELOG and BC-POLICY rows. RC1: delete it from the interface and from security. | at RC1: security CsrfTokenManager and one security test; callers: none in src |
| D-148 | `Security\Exception\SecurityExceptionInterface::serialize` | DEPRECATE | M-foundation-01 | beta8: `@return array{message: string, code: int}` (the exact shape both implementations return; removes the mixed) plus `@deprecated since 0.1.0-beta8, removed in 1.0.0-RC1; read getMessage() and getCode()`. RC1: delete it from the interface. | at RC1: security SecurityException and CsrfException drop the method or its #[\Override]; test doubles in waffle SystemTest and security SecureContainerAnalyzeTest; two security test assertions; no src caller |

### 4.D Removals before the tag: 10 decisions

Where the reviewer offered it, the row also gives the FRZ-02 path: deprecate in beta8, remove at RC1.

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-010 | `Auth\Constant::OAUTH_TRANSACTION_COOKIE` | REMOVE | none | Delete the constant and its ConstantTest assertion, and drop it from the auth reference page and from RFC-021 §4.5. Alternative, if the maintainer wants the cookie name promised: keep it and give it a consumer (the auth codec's documentation or a cookie helper names it). | none in the monorepo, the templates or the gateway; an external app that references the constant would need the literal 'WAFFLE_OAUTH_TX'. |
| D-055 | `Console\Constant::COMMAND_NAME_SEPARATOR` | REMOVE | none | Delete the constant before the tag. FRZ-02 path if preferred: `#[\Deprecated(message: 'unused', since: '0.1.0-beta8')]` now, removal at RC1. | none (no reader) |
| D-057 | `Console\Enum\ExitCode::isSuccess` | REMOVE | none | Delete isSuccess() and isFailure() and their contracts tests before the tag. FRZ-02 path if preferred: native `#[\Deprecated(since: '0.1.0-beta8')]` on both methods now, removal at RC1. | contracts' ExitCodeTest only |
| D-058 | `Console\Enum\ExitCode::isFailure` | REMOVE | none | Deleted with isSuccess() (see that row). | contracts' ExitCodeTest only |
| D-085 | `Data\Connection\ConnectionInterface::kind` | REMOVE | none | Delete `public function kind(): ConnectionKind;` and its docblock from ConnectionInterface. ConnectionKind itself stays (ConnectionTrackerInterface uses it). | data/src/Connection/PdoConnection.php and RedisConnection.php (their #[\Override] on kind() becomes a fatal error, so the method or the attribute goes); the kind assertions in data/tests/src/Connection/PDOConnectionPoolTest.php and RedisConnectionPoolTest.php; the same #[\Override] in the test doubles of skeleton/tests/src/Controller/WriteDemoControllerTest.php, queue/tests/src/Fixture/RedisPool.php and the gateway's tests/src/Helper/StubConnectionPool.php. No caller breaks. |
| D-086 | `Data\Connection\ConnectionInterface::id` | REMOVE | none | Delete `public function id(): int;` and its docblock from ConnectionInterface. | The same five implementers as ::kind (#[\Override] on id(): data PdoConnection and RedisConnection, the skeleton, queue and gateway test doubles) and the identity assertions in the two data pool tests. No caller breaks. |
| D-100 | `EventDispatcher\ListenerProviderInterface` | REMOVE | M-console-ops-14 | Delete EventDispatcher/ListenerProviderInterface.php before the tag. FRZ-02 path if preferred: an @deprecated docblock (`use Psr\EventDispatcher\ListenerProviderInterface`) now, removal at RC1. | none |
| D-114 | `Parser\YamlParserInterface` | REMOVE | M-console-ops-08 | Delete Parser/YamlParserInterface.php before the tag (FRZ-02 path: an @deprecated docblock now, removal at RC1). Config's YamlParser drops `implements YamlParserInterface` and the #[\Override] on parseFile(). Fallback if the maintainer keeps a parser seam: INTERNAL, with `@return array<array-key, string\|int\|float\|bool\|array\|null>` and `@throws InvalidConfigurationExceptionInterface`. | config's YamlParser, edited in the same wave; no caller. |
| D-156 | `System\SystemInterface` | REMOVE | none | Delete it, and with it the System namespace, before the tag. waffle's AbstractSystem drops implements SystemInterface and declares abstract public function boot(KernelInterface $kernel): static, so System::boot() keeps a parent for its #[\Override]. documentation/reference/contracts.md drops the section; the CHANGELOG and BC-POLICY.md record the removal. Fallback if waffle cannot move in this wave: keep it with @internal and a BC-POLICY.md exclusion (INTERNAL). | waffle's AbstractSystem (the one implementer, same wave); no caller |
| D-160 | `Telemetry\Metrics\Enum\MetricType::Histogram` | REMOVE | none | Delete the case before the tag. Alternative: native #[\Deprecated(since: '0.1.0-beta8')] on the case (allowed on enum cases), removed at RC1. A bucketed histogram can return in 1.x as an added case, under the enum rule BC-POLICY.md states, with a sample shape that carries buckets. | no consumer outside contracts; contracts' MetricSampleTest drops its Histogram assertion |

### 4.E OPEN, waiting on a spike verdict: 26 decisions

Each row gives its change on a go and on a no-go. On a no-go, interfaces, classes and the attribute take
a `@deprecated` docblock (the native attribute is fatal on them), RC1 removes them with their consumers
(`[RC-02]`), and the cut is recorded in `Roadmap_Post_v1.md` (§8.3).

#### SPK-01: ASYNC-01, finish-request deferral (5)

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-001 | `Async\DeferredTaskInterface` | OPEN | M-api-async-09, M-api-async-10, M-foundation-07 | go: PHPDoc only. run(): a throw is caught and logged by the runner and never stops the other tasks; drop 'isolated Fiber' (M-api-async-10); a task does not call Fiber::suspend(), so a runner may run it without a Fiber. name(): should not throw; a runner labels a task whose name() throws by its class (M-api-async-09). no-go: @deprecated docblock in beta8 (FRZ-02; native #[\Deprecated] is fatal on interfaces), removed at RC1 (RC-02). | go: none (additive). no-go: async's DeferredTaskRunner, waffle's DeferredTaskFlushListener, skeleton's LogAuditTask and AsyncDemoController, workspace's LoggingDeferredTask and DeferredDemoController, their tests and the async docs. |
| D-002 | `Async\TaskRunnerInterface` | OPEN | M-api-async-09, M-api-async-10 | go: PHPDoc only. run(): also runs, in later rounds of the same call, the tasks deferred while it drains, within the same per-request budget; an implementation may bound the rounds and leave what remains to reset() with a warning; it does not throw because a task failed; drop the Fiber sentence. defer(): the budget counts every task accepted since the last reset(), across rounds. no-go: @deprecated docblock in beta8, removed at RC1. | go: none (additive). no-go: as for DeferredTaskInterface. |
| D-003 | `Async\Exception\AsyncExceptionInterface` | OPEN | none | go: none (CONFIRM). no-go: @deprecated docblock in beta8, removed at RC1. | go: none. no-go: async's InvalidBudgetException. |
| D-004 | `Async\Exception\DeferralBudgetExceededExceptionInterface` | OPEN | none | go: none (CONFIRM). no-go: @deprecated docblock in beta8, removed at RC1. | go: none. no-go: async's DeferralBudgetExceededException. |
| D-005 | `Async\Exception\DeferralBudgetExceededExceptionInterface::budget` | OPEN | M-api-async-14, M-foundation-07 | go: none (CONFIRM the method; M-api-async-14 closes with it). no-go: removed with the interface. | go: none. no-go: async's DeferralBudgetExceededException. |

#### SPK-02: REACTIVE-01, write-hook broadcast (6)

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-127 | `Reactive\Attribute\Broadcast` | OPEN | none | go: PHPDoc only: a declarative marker for readers and tooling, not read at runtime; the hook passes the same channel to MutationRecord. A reader that builds the record from the attribute can come additively in 1.x. no-go: @deprecated docblock in beta8 (native #[\Deprecated] is fatal on classes), removed at RC1. | go: none (additive). no-go: skeleton's OrderStatus, workspace's LiveOrder, waffle's BroadcastArticle fixture. |
| D-128 | `Reactive\BroadcastBufferInterface` | OPEN | none | go: none (CONFIRM). no-go: @deprecated docblock in beta8, removed at RC1. | go: none. no-go: waffle's RequestBroadcastBuffer and BroadcastFlushListener; skeleton's OrderStatus, ReactiveDemoController and AppKernelFactory; workspace's LiveOrder, BroadcastDemoController and AppKernelFactory; their tests. |
| D-129 | `Reactive\BroadcastTransportInterface` | OPEN | S-A10-06 | go: PHPDoc only. pushBatch(): publishes in record order; delivery is at most once (no retry, nothing kept after a failure); it may throw on a delivery failure, which the finish-request flush logs and contains; never called from a write hook. no-go: @deprecated docblock in beta8, removed at RC1. | go: none (additive). no-go: waffle's SseBroadcastTransport and BroadcastFlushListener, their tests. |
| D-130 | `Reactive\BroadcastTransportInterface::push` | OPEN | none | go: remove push() from the contract; SseBroadcastTransport keeps it as its own public method, without #[\Override]. Alternative: keep it, documented as equivalent to pushBatch([$record]). no-go: removed with the interface. | go: waffle's SseBroadcastTransport and the two anonymous transports in waffle's BroadcastFlushListenerTest, which drop #[\Override] on push(). no-go: as for the interface. |
| D-131 | `Reactive\MutationRecord` | OPEN | none | go: PHPDoc: @param non-empty-string $channel, class-string $entityClass, non-empty-string $property. no-go: @deprecated docblock in beta8, removed at RC1. | go: none (every shipped constructor call passes literals that satisfy it). no-go: as for BroadcastBufferInterface. |
| D-132 | `Reactive\MutationRecord::$value` | OPEN | M-foundation-01 | go: public string\|int\|float\|bool\|array\|\JsonSerializable\|\BackedEnum\|null $value, with an @param that bounds arrays to JSON-encodable values without mixed (scalars, null, JsonSerializable, BackedEnum, two levels of nested arrays; deeper data goes through JsonSerializable, since Mago cannot resolve a recursive alias, M-security-02). Update the class docblock and MutationRecordTest's 'value is mixed' comment. no-go: removed with the class, which also removes the mixed. | go: no shipped consumer (skeleton, workspace, waffle's fixture and tests pass strings, ints, a list or null); third-party code passing another object type or a resource. no-go: as for MutationRecord. |

#### SPK-03: AUTH-01, WebAuthn (15)

| D | Symbol | Verdict | Audit IDs | Change | Breaks |
|---|---|---|---|---|---|
| D-026 | `Auth\WebAuthn\AssertionOptionsInterface` | OPEN | M-foundation-07 | Go: confirm the shape and class it call-only in BC-POLICY. No-go: add an @deprecated docblock tag (since 0.1.0-beta8; native #[\Deprecated] is fatal on an interface) and remove it at RC1 (RC-02). | Go: none. No-go: none at beta8; at RC1, the auth WebAuthn classes and the skeleton and workspace WebAuthn wiring. |
| D-027 | `Auth\WebAuthn\AssertionOptionsInterface::toArray()` | OPEN | M-foundation-01 | Go: @return `array<string, scalar\|array\|null>` and '@throws WebAuthnExceptionInterface when the stored options are not a decodable JSON object'. Typing it without mixed is a condition of go. No-go: deprecated with its interface. | Go: none at runtime; static analysis only (the auth implementation already returns that shape and throws that marker). No-go: as the interface. |
| D-028 | `Auth\WebAuthn\RegistrationOptionsInterface` | OPEN | M-foundation-07 | Go: confirm the shape and class it call-only in BC-POLICY. No-go: add an @deprecated docblock tag (since 0.1.0-beta8; native #[\Deprecated] is fatal on an interface) and remove it at RC1 (RC-02). | Go: none. No-go: none at beta8; at RC1, the auth WebAuthn classes and the skeleton and workspace WebAuthn wiring. |
| D-029 | `Auth\WebAuthn\RegistrationOptionsInterface::toArray()` | OPEN | M-foundation-01 | Go: @return `array<string, scalar\|array\|null>` and '@throws WebAuthnExceptionInterface when the stored options are not a decodable JSON object'. Typing it without mixed is a condition of go. No-go: deprecated with its interface. | Go: none at runtime; static analysis only. No-go: as the interface. |
| D-030 | `Auth\WebAuthn\CredentialRepositoryInterface` | OPEN | S-WA-01, S-WA-03 | Go, docblock: replace the two auth names with {@see SignCountCompareAndSetInterface} (in contracts, if promoted) and 'the WebAuthn authenticator'. save() gains '@throws InvalidWebAuthnRegistrationExceptionInterface when the credential id is already registered'. updateSignCount() gains '@throws InvalidWebAuthnAssertionExceptionInterface when the value does not advance the stored count'. Go, L3 flags: decide now, either a persistence method before the tag or a BC-POLICY line saying v1 does not store them. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go, docblock part: none. Go with an L3 method: all six implementers (the skeleton and workspace credential repositories, the auth test repositories). No-go: at RC1, the auth WebAuthn classes and both templates' WebAuthn wiring. |
| D-031 | `Auth\WebAuthn\RegisteredCredentialInterface` | OPEN | M-foundation-07 | Go, L3 fields, to decide before the tag: either add backupEligible(): bool, backupState(): bool and uvInitialized(): bool, or record in BC-POLICY that v1 does not model them. Go, accessor style: keep methods (M-foundation-07), or switch the WebAuthn value interfaces to { get; } hooks now for consistency with the rest of the namespace. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go with L3 accessors: both implementers and every repository that rebuilds credentials from storage. Go with hooks: both implementers and the call syntax of the 13 callers. Go with no change: none. No-go: at RC1, like the other WebAuthn rows. |
| D-032 | `Auth\WebAuthn\WebAuthnUserInterface` | OPEN | none | Go: confirm. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go: none. No-go: at RC1, its implementer and callers. |
| D-033 | `Auth\WebAuthn\WebAuthnVerifierInterface` | OPEN | none | Go, docblock: replace the vendor name with 'a WebAuthn L3 relying-party implementation', point 'challenge store' at the promoted WebAuthnChallengeStoreInterface, and class it call-only in BC-POLICY. Go, if the L3 flags enter v1: before the tag, verifyAssertion(): int returns a contracts result interface (sign count plus flags) instead. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go, docblock part: none. Go with a result value: the 4 implementers and 3 callers. No-go: at RC1, the auth adapter and its callers. |
| D-034 | `Auth\WebAuthn\Exception\WebAuthnExceptionInterface` | OPEN | none | Go: the docblock lists those defaults. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go: none. No-go: at RC1, the auth WebAuthn exceptions. |
| D-035 | `Auth\WebAuthn\Exception\InvalidWebAuthnAssertionExceptionInterface` | OPEN | none | Go: confirm. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go: none. No-go: at RC1, its three implementers (among them auth's exception and the skeleton's sign-count regression exception). |
| D-036 | `Auth\WebAuthn\Exception\InvalidWebAuthnRegistrationExceptionInterface` | OPEN | none | Go: the docblock states 'default 400'. No-go: an @deprecated docblock tag, removed at RC1 (RC-02). | Go: none. No-go: at RC1, the auth registration exception and its callers. |
| D-037 | `Auth\WebAuthn\SignCountCompareAndSetInterface` (proposed) | OPEN | S-WA-03 | Go: move it to Waffle\Commons\Contracts\Auth\WebAuthn before the tag. Auth deletes its unreleased copy; auth, skeleton and workspace switch the import; the S-WA-03 entry of bc-policy-rows.md follows. No-go: nothing to move. | none in contracts (additive); import edits in auth (WebAuthnAuthenticator, one test helper) and in the skeleton and workspace repositories and tests. |
| D-038 | `Auth\WebAuthn\WebAuthnRegistrationStoreInterface` (proposed) | OPEN | none | Go: move it to Waffle\Commons\Contracts\Auth\WebAuthn before the tag. Auth deletes its unreleased copy, and the implementers switch the import. No-go: nothing to move. | none in contracts (additive); import edits in auth (WebAuthnCeremony, one test helper) and in the skeleton and workspace stores and fixtures. |
| D-039 | `Auth\WebAuthn\WebAuthnChallengeStoreInterface` (proposed) | OPEN | none | Go: add it to Waffle\Commons\Contracts\Auth\WebAuthn. The auth interface becomes an empty extends of it, with an @deprecated docblock tag (since 0.1.0-beta8), and is removed at RC1 (RC-02). WebAuthnAuthenticator types the contract name. No-go: nothing. | none at beta8, since the auth name keeps working through extends; at RC1, the implementers still importing the auth name (both templates, one auth test helper). |
| D-040 | `Auth\Constant::WEBAUTHN_CEREMONY_HEADER` (proposed) | OPEN | none | Go: add public const string WEBAUTHN_CEREMONY_HEADER = 'X-Wfl-Webauthn-Ceremony' with a ConstantTest assertion; WebAuthnAuthenticator::CEREMONY_HEADER aliases it. No-go: nothing. | none (additive; the auth alias keeps every current reference working) |

## 5. `mixed`

The `[ARCH-01]` bar allows no `mixed` in a contract. The recount of 2026-12-04, `rg -n -w mixed contracts/src`,
gives 26 lines in 17 files, unchanged since the kickoff:

| Batch | Lines | Files | Note |
|---|---:|---:|---|
| auth | 3 | 3 | docblocks only |
| data | 1 | 1 | native |
| telemetry-runtime-spikes | 2 | 1 | the native type and its `@param` |
| security-routing | 14 | 8 | 13 type uses in 7 files, plus the value of `Constant\Constant::TYPE_MIXED` |
| http-net | 1 | 1 | prose in a docblock, not a type |
| console-container | 3 | 2 | |
| queue-cache-api | 2 | 1 | |
| **Total** | **26** | **17** | |

The table below lists every site the batches found: the 26 lines, the implicit sites (an `array` with no
value type) and the sites contracts inherits from a PSR without writing them, 27 rows in all. "PSR-bound"
means the type comes from a PSR interface the contract extends, so narrowing it would break that PSR's
interchangeability. File paths are relative to `contracts/src`.

| Symbol | File | How | PSR-bound |
|---|---|---|---|
| `Auth\UserIdentityInterface::$claims` | `Auth/UserIdentityInterface.php` | The docblock `@var array<string, mixed>` becomes `@var array<string, scalar\|array\|null>`, the shape M-security-02 introduced in auth (Mago cannot express a recursive JSON alias). The native type stays array, and runtime behaviour does not change. M-foundation-01 (D-015). | no |
| `Auth\WebAuthn\AssertionOptionsInterface::toArray()` | `Auth/WebAuthn/AssertionOptionsInterface.php` | The docblock `@return array<string, mixed>` becomes `@return array<string, scalar\|array\|null>`, plus `@throws WebAuthnExceptionInterface`. This is a condition of an SPK-03 go; on a no-go the method is deprecated with its interface. M-foundation-01 (D-027). | no |
| `Auth\WebAuthn\RegistrationOptionsInterface::toArray()` | `Auth/WebAuthn/RegistrationOptionsInterface.php` | Same fix as the assertion options: `@return array<string, scalar\|array\|null>` plus `@throws WebAuthnExceptionInterface`, as a condition of an SPK-03 go. M-foundation-01 (D-029). | no |
| `Validation\ViolationInterface::getInvalidValue` | `Validation/ViolationInterface.php` | Native return `mixed`, narrowed to `object`: the only producer (utils' AssertValidator) passes the validated object, which validate(object) guarantees, and the failing value is reached through getPropertyPath(). Alternative: `int\|float\|string\|bool\|array\|object\|null` if leaf values must be reportable. utils/src/Validation/Violation.php narrows its promoted property and return (its two native `mixed`) in the same wave (D-169). | no |
| `Reactive\MutationRecord::$value` | `Reactive/MutationRecord.php` | Native `mixed` on the promoted property. On SPK-02's go it becomes `string\|int\|float\|bool\|array\|\JsonSerializable\|\BackedEnum\|null`, what the SSE transport json_encodes; every shipped value is a string or an int. On a no-go the class is removed, and the `mixed` with it (D-132). | no |
| `Reactive\MutationRecord::__construct` | `Reactive/MutationRecord.php` | `@param mixed $value` in the constructor docblock. On SPK-02's go it becomes an `@param` that bounds arrays to JSON-encodable values (scalars, null, JsonSerializable, BackedEnum, two levels of nested arrays) without `mixed` and without a recursive alias, which Mago cannot resolve (M-security-02). | no |
| `Security\SubjectResolverInterface::resolve` | `Security/SubjectResolverInterface.php` | Native `: mixed` and `@return mixed` become `?object`: every in-tree subject is an object, and the skeleton template resolver changes to return an object (D-151). | no |
| `Security\VoterInterface::decide` | `Security/VoterInterface.php` | Native `mixed $subject` and `@param mixed` become `?object $subject = null`; existing `mixed` overrides stay valid by contravariance and narrow for the standard (D-152). | no |
| `Security\Exception\SecurityExceptionInterface::serialize` | `Security/Exception/SecurityExceptionInterface.php` | `@return array<string, mixed>` becomes `array{message: string, code: int}` in beta8 (the exact shape of both implementations); the method itself is deprecated and removed at RC1 (D-148). | no |
| `Handler\ResponseConverterInterface::convert` | `Handler/ResponseConverterInterface.php` | Native `mixed $result` is kept and documented as inherent: it receives whatever an arbitrary controller action returned, the exception M-foundation-01's fix names. | no |
| `Handler\ArgumentResolverInterface::resolve ($routeParams)` | `Handler/ArgumentResolverInterface.php` | `@param array<string, mixed>` becomes `array<string, string>`: both routing matchers produce string path values (D-103). | no |
| `Handler\ArgumentResolverInterface::resolve (return)` | `Handler/ArgumentResolverInterface.php` | `@return array<int, mixed>` becomes `list<mixed>` (positional, because the dispatcher spreads it). The element `mixed` is kept and documented as inherent: one entry per parameter of an arbitrary controller, default values included. This is the maintainer's call, because M-foundation-01's fix names only the converter and PSR-11 (D-103). | no |
| `Routing\MatchedRoute::__construct ($arguments)` | `Routing/MatchedRoute.php` | `array<string, mixed>` becomes `array<string, string>` (parameter name to declared type name, as discovery builds it) (D-137). | no |
| `Routing\MatchedRoute::__construct ($params)` | `Routing/MatchedRoute.php` | `array<string, mixed>` becomes `array<string, string>` (path values) (D-137). | no |
| `Routing\MatchedRoute::withParams` | `Routing/MatchedRoute.php` | `@param array<string, mixed> $params` becomes `array<string, string>` (D-137). | no |
| `Routing\Attribute\Route::__construct ($arguments)` | `Routing/Attribute/Route.php` | `array<mixed>\|null` goes with the deprecated parameter: interim `list<object>\|null` in beta8, removed at RC1 (D-134). | no |
| `Constant\Constant::TYPE_MIXED` | `Constant/Constant.php` | Not a type: a string constant whose value names the PHP type, read by security's level rules. Its value is unchanged, and it is marked `@internal` (D-071). | no |
| `HttpClient\PromiseInterface` | `HttpClient/PromiseInterface.php` | Prose in the class docblock ('free of propagated `mixed` result types'), not a type: one of the kickoff's 26 lines. Reword it as 'free of an untyped result' (D-111); contracts then counts 25 lines in 16 files, and the http-net namespaces carry no `mixed` at all. | no |
| `Container\ContainerInterface::get` | `Container/ContainerInterface.php` | Native return `mixed`, kept. PSR-11's get() declares no return type and types an entry as any value; this is the inherent exception recorded under M-foundation-01, together with the controller-result converter. Callers narrow with instanceof, as AbstractKernel already does. A native `object` is possible only before the tag or at v2 (D-074). | yes |
| `Container\ContainerInterface::get (docblock @return)` | `Container/ContainerInterface.php` | `@return mixed No entry was found for **this** identifier.` is a garbled copy of PSR-11's @throws text. It is replaced by PSR-11 wording and the two @throws (Waffle's NotFoundExceptionInterface and ContainerExceptionInterface), leaving no `mixed` in the docblock (D-074). | yes |
| `Service\ReflectionServiceInterface::newInstance` | `Service/ReflectionServiceInterface.php` | `@param array<string, mixed> $namedArgs` is narrowed to `array<string, scalar\|array\|object\|null>`: constructor arguments by name, and the only caller passes request-body values. Added alongside: `@template T of object`, `@param class-string<T> $className`, `@return T` (D-154). | no |
| `Config\ConfigInterface::getArray (implicit)` | `Config/ConfigInterface.php` | Implicit `mixed`: the `?array` return and `$default` have no value type. Typed as `array<array-key, string\|int\|float\|bool\|array\|null>\|null`, the YAML value set (D-048). | no |
| `Parser\YamlParserInterface::parseFile (implicit)` | `Parser/YamlParserInterface.php` | Implicit `mixed`: the `array` return has no value type. It is removed with the interface (D-114); if the interface is kept, the return becomes `array<array-key, string\|int\|float\|bool\|array\|null>`. | no |
| `Cache\StampedeProtectionInterface (interface-level @template T of mixed)` | `Cache/StampedeProtectionInterface.php` | Removed: the template moves to compute(), bounded to `string\|int\|float\|bool\|array\|null`, the values the cache's single JSON codec returns (D-043). | no |
| `Cache\StampedeProtectionInterface::compute (native mixed return)` | `Cache/StampedeProtectionInterface.php` | Native return `string\|int\|float\|bool\|array\|null` with `@return T`; cache's RedisCache and FileCache narrow theirs to match (D-043). | no |
| `Cache\CacheInterface (inherited PSR-16 get, set, getMultiple, setMultiple)` | `Cache/CacheInterface.php` | Kept. PSR-16 v3's own native `mixed`, not written in this file and not among the 26 counted lines; narrowing an inherited PSR signature would break PSR-16 interchangeability. | yes |
| `Cache\CacheItemPoolInterface (its PSR-6 items' get() and set())` | `Cache/CacheItemPoolInterface.php` | Kept. PSR-6 v3's own `mixed` on the item value; the pool's own methods have none, and nothing is written in this file. | yes |

What stays once the decisions land:

- `Container\ContainerInterface::get()`: the native `mixed` of PSR-11, recorded as an inherent exception
  under M-foundation-01 (D-074 fixes only its docblock).
- `Handler\ResponseConverterInterface::convert()`: the controller's result, the other inherent exception
  that M-foundation-01's fix names.
- `Handler\ArgumentResolverInterface::resolve()`: the `list<mixed>` return, if the maintainer keeps it
  (D-103).
- `Constant\Constant::TYPE_MIXED`: a string value, not a type, marked `@internal` (D-071).
- The `mixed` of PSR-16 and PSR-6, inherited by `Cache\CacheInterface` and `Cache\CacheItemPoolInterface`.

On a no-go of SPK-02 or SPK-03, `Reactive\MutationRecord::$value` and the two WebAuthn `toArray()` keep
their `mixed` until RC1 removes them.

## 6. Markers

The recount of 2026-12-04 over `contracts/src` (`rg -F` for `TODO`, `FIXME`, `@internal`, `@deprecated`
and `#[\Deprecated`) finds none. The same search finds matches in http-client and routing, and
`declare(strict_types=1);` is found in all 195 files, so the search works. Every batch reports the same
for its own files. There is no TODO or FIXME to list.

| Marker | In `contracts/src` today | Proposed by this review |
|---|---|---|
| TODO, FIXME | none | none; the freeze exit gate requires zero |
| `@internal` | none | D-053 `Console\ConsoleApplicationInterface`, D-054 `Console\Constant`, D-071 seven `Constant\Constant` members, D-072 `Container\CompiledContainerInterface`, D-077 `Container\CompilableContainerInterface` (new), D-150 `Security\SecurityRuleInterface`, and `System\SystemInterface` if D-156 takes its fallback. Each is deliberate under D12: no public signature exposes it and only framework components consume it. |
| `@deprecated` docblock | none | D-080 and D-108 (interfaces), D-134 (a promoted property), D-138, D-144, D-145, D-146 and D-148 (interface methods), the FRZ-02 alternatives of D-100 and D-114, and every OPEN row on a no-go of its spike. |
| native `#[\Deprecated]` | none | D-042 and D-065 to D-069 (class constants), the FRZ-02 alternatives of D-055, D-057, D-058 (an enum's methods) and D-160 (an enum case), and, in the components, the methods that implement a deprecated interface method (D-144 to D-146). |

Engine rules: the native attribute works on functions, methods, class constants, enum cases, global
constants and traits, and is a fatal error on classes, interfaces, enums and properties (the `api-freeze`
skill, PHP 8.5.11). One case the rule does not spell out was checked on PHP 8.5.13 in `waffle-dev`: on an
interface method the attribute compiles but never fires, since every call reaches the implementation. An
interface method therefore takes the docblock, and its implementation the attribute.

## 7. The FRZ-03 inventory

The `[FRZ-03]` naming and convention pass, read-only, on 2026-12-04: `src/` of the 25 framework components
that `scripts/list-components.sh` lists, contracts included (skeleton, workspace, academy, documentation,
component-template and vendor excluded). Exceptions come from a parse that skips comments and strings,
resolves each exception's full hierarchy and finds every throw site; `rg` confirms the class count. The
inventory records what the pass must decide; nothing in it is decided here, except where a contracts row
above already proposes it (cited by decision number). Class names are relative to `Waffle\Commons\`.

### 7.1 Console commands

25 `domain:action` names, all lowercase kebab-case: the 24 names of the beta7 baseline (checked again at
the 0.1.0-beta7 tags of console, openapi and serializer) plus queue:failed, the one new name, which matches
the 25 of plan-v2. console holds 23, openapi one and serializer one. The two reserved built-ins of
`Console\Constant` are not `domain:action`: `list`, which is handled, and `help`, which is declared but
never handled.

| Command | Component | Class | `domain:action` | Note |
|---|---|---|---|---|
| `cache:clear` | console | `Console\Command\CacheClearCommand` | yes | In the beta7 baseline. |
| `container:compile` | console | `Console\Command\ContainerCompileCommand` | yes | In the beta7 baseline. Its help text names WAFFLE_AOT. |
| `data:warmup` | console | `Console\Command\DataWarmupCommand` | yes | In the beta7 baseline. The only data-layer command under `data:`; the migration commands use `db:`. |
| `db:migrate` | console | `Console\Command\MigrateCommand` | yes | In the beta7 baseline. The domain is db, but the component is data and the config section is waffle.database. The class name has no domain. |
| `db:rollback` | console | `Console\Command\MigrationRollbackCommand` | yes | In the beta7 baseline. The class says Migration, the command says db. |
| `db:status` | console | `Console\Command\MigrationStatusCommand` | yes | In the beta7 baseline. The class says Migration, the command says db. The action is a noun, not a verb. |
| `igor:audit` | console | `Console\Command\MemoryAuditCommand` | yes | In the beta7 baseline. The name is held in the class constant NAME. The domain is a tool (Igor), not a framework domain, and the class says MemoryAudit. It exits 1 (FAILURE) on findings, but security:audit and security:compare-audit exit 64 (USAGE). |
| `make:command` | console | `Console\Maker\Command\MakeCommandCommand` | yes | In the beta7 baseline. The `make:<artefact>` family reads verb:noun, as in Symfony's MakerBundle. A generated command defaults to the name app:custom-task. |
| `make:controller` | console | `Console\Maker\Command\MakeControllerCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:dto` | console | `Console\Maker\Command\MakeDtoCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:entity` | console | `Console\Maker\Command\MakeEntityCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:event-pair` | console | `Console\Maker\Command\MakeEventPairCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:http-client` | console | `Console\Maker\Command\MakeHttpClientCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:middleware` | console | `Console\Maker\Command\MakeMiddlewareCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:migration` | console | `Console\Maker\Command\MakeMigrationCommand` | yes | In the beta7 baseline. Its docs name waffle.database.migrations_path. |
| `make:repository` | console | `Console\Maker\Command\MakeRepositoryCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `make:voter` | console | `Console\Maker\Command\MakeVoterCommand` | yes | In the beta7 baseline. Maker family (verb:noun). |
| `openapi:generate` | openapi | `OpenApi\Command\GenerateCommand` | yes | In the beta7 baseline. Implements the contracts CommandInterface directly. The class name has no domain. |
| `queue:failed` | console | `Console\Command\QueueFailedCommand` | yes | New since beta7: added by console commit 0797452 (finding S-B2-09) and not among the 24 baseline names. It has the `domain:action` form, but the action is a state rather than a verb, and one name covers listing, `--remove=<id>` and `--purge`. |
| `queue:work` | console | `Console\Command\QueueWorkCommand` | yes | In the beta7 baseline. |
| `route:compile` | console | `Console\Command\RouteCompileCommand` | yes | In the beta7 baseline. |
| `route:list` | console | `Console\Command\RouteListCommand` | yes | In the beta7 baseline. |
| `security:audit` | console | `Console\Command\SecurityAuditCommand` | yes | In the beta7 baseline. Exits 64 (USAGE) when a route is unguarded. |
| `security:compare-audit` | console | `Console\Command\SensitiveComparisonAuditCommand` | yes | In the beta7 baseline. The name is held in the class constant NAME, and the class name differs from it. Exits 64 (USAGE) on findings. |
| `serializer:compile` | serializer | `Serializer\Command\CompileCommand` | yes | In the beta7 baseline. Implements the contracts CommandInterface directly. The class name has no domain. Its help text names WAFFLE_AOT. |
| `list` | contracts, console | `Contracts\Console\Constant::COMMAND_LIST` (handled in `Console\ConsoleApplication`) | no | A reserved built-in, one word by design. It prints each registered name with its description. |
| `help` | contracts | `Contracts\Console\Constant::COMMAND_HELP` | no | Reserved in contracts but never implemented. ConsoleApplication handles only `list`, so `help` ends in CommandNotFoundException (exit 1). Nothing prints CommandInterface::getHelp() or getSynopsis(). |

Points for the pass:

- The data layer has two command domains: data:warmup and `db:*`.
- igor:audit names a tool, not a domain.
- Some actions are not verbs (db:status, queue:failed, security:compare-audit), and the `make:<artefact>`
  family reads verb:noun.
- Seven class names do not match their command: MemoryAuditCommand, SensitiveComparisonAuditCommand,
  MigrateCommand, MigrationRollbackCommand, MigrationStatusCommand, openapi's GenerateCommand and
  serializer's CompileCommand.
- Audit exit codes differ: security:audit and security:compare-audit exit 64 on findings, igor:audit
  exits 1. An unknown command exits 1, while a usage error exits 64 (§9).
- `help` is reserved but unhandled, so getHelp() and getSynopsis() are never printed (D-051, D-052, D-056).

### 7.2 Exceptions outside a contract interface

76 exception classes are declared: 2 in contracts and 74 across 20 components (error-handler, http, log
and telemetry-otel declare none). `rg` finds 77 classes named `*Exception` or `*Error`; one of them, utils'
`Error\CapturedError`, is a value object, not a Throwable. 64 classes implement a contracts exception
interface, directly or through a parent; these 12 do not:

| Class | Component | Note |
|---|---|---|
| `EventDispatcher\Exception\InvalidListenerException` | event-dispatcher | Extends LogicException and implements no interface. Thrown at 5 sites in `Dispatcher\EventDispatcher` and `Provider\ListenerProvider`. Contracts has no EventDispatcher exception interface. |
| `OpenApi\Exception\InvalidAttributeException` | openapi | Extends InvalidArgumentException and implements no interface. Thrown at 2 sites in AttributeReader. Contracts has no OpenApi exception interface. |
| `Routing\Exception\DuplicateRouteException` | routing | Extends LogicException and implements no interface. Thrown in RouteParser. The contracts `Routing\Exception` interfaces cover only 404 and 405. |
| `Routing\Exception\IncompatibleRouteTrieException` | routing | Extends UnexpectedValueException and implements no interface. Thrown at 3 sites in `Trie\RouteTrie`. |
| `Security\Exception\ContainerException` | security | Extends RuntimeException and implements only PSR-11's `Psr\Container\ContainerExceptionInterface`, not the contracts `Container\Exception\ContainerExceptionInterface` that extends it (D-078 makes it implement the contract). Thrown at 3 sites in `Container\SecureContainer`. The same short name exists in container and waffle. |
| `Security\Exception\NotFoundException` | security | Extends RuntimeException and implements only PSR-11's `Psr\Container\NotFoundExceptionInterface` (D-078 likewise). Thrown in `Container\SecureContainer`. The same short name exists in container and waffle. |
| `Testing\Exception\InvalidJsonException` | testing | Extends UnexpectedValueException and implements no interface. Thrown at 2 sites in `Kernel\TestResponse`. |
| `Testing\Exception\MissingServiceException` | testing | Extends LogicException and implements no interface. Thrown at 3 sites in `Kernel\KernelClient`. |
| `Testing\Exception\UnexpectedRequestException` | testing | Extends LogicException and implements no interface. Thrown in `Http\ReplayClient`. |
| `Utils\Exception\UnsupportedDtoShapeException` | utils | Extends LogicException and implements no interface. Thrown at 11 sites in `Dto\Shape\DtoShapeReader`. Contracts has no interface for DTO shapes. |
| `Waffle\Exception\WaffleException` (outside `Waffle\Commons`) | waffle | Extends Exception. It is the base of the waffle hierarchy, yet it does not implement `Contracts\Exception\WaffleExceptionInterface`. Thrown directly in `Core\System`. It has its own serialize() returning `{message, code, previous}`. Its namespace is outside `Waffle\Commons`. |
| `Waffle\Exception\RenderingException` (outside `Waffle\Commons`) | waffle | Extends WaffleException and implements no interface. Thrown in `Abstract\AbstractController::jsonResponse()` when json_encode fails (JsonException). |

There are 636 direct throw sites (`throw new X` or `throw X::factory()`):

- 403 throw a class that implements a contracts interface;
- 34 throw one of the 12 classes above;
- 199 throw PHP or PSR built-ins (InvalidArgumentException, RuntimeException, ReflectionException,
  `Psr\Log\InvalidArgumentException`): auth 30, cache 2, config 3, console 1, contracts 27 (its own value
  objects), data 53, http 46 (mostly required by PSR-7), http-client 1, log 1 (PSR-3), pipeline 3, queue 6,
  security 6, serializer 6, testing 5, utils 3, waffle 6.

So the roadmap rule "every thrown exception implements a contracts exception interface" fails at 233
sites, and JsonErrorRenderer turns any bare InvalidArgumentException into a 400. The 42 contracts exception
interfaces have four roots:

- the Auth interfaces (WebAuthn included) and Routing's MethodNotAllowedExceptionInterface extend
  WaffleExceptionInterface;
- Routing's RouteNotFoundExceptionInterface and the other domains extend Throwable directly;
- Container extends only PSR-11;
- Config's InvalidConfigurationExceptionInterface extends nothing, so it is not a Throwable (D-049).

As a result, `catch (WaffleExceptionInterface)` catches only 19 of the 76 classes; D-102 proposes the
single root (§8.5). Other points:

- ValidationExceptionInterface sits in `Contracts\Exception\Validation` rather than
  `Contracts\Validation\Exception` (kept, §8.4).
- SecurityExceptionInterface is the only one that declares a method: serialize(), documented as
  `array<string, mixed>` (D-148).
- Contracts has no interface for event-dispatcher, openapi, routing build errors, testing, DTO shapes,
  pipeline or telemetry; pipeline and telemetry use the bare WaffleExceptionInterface.
- Base classes vary: RuntimeException 42, Exception 15, InvalidArgumentException 10, LogicException 7,
  UnexpectedValueException 2.
- Short names repeat: ValidationException ×4 (data, runtime, utils, waffle), ContainerException ×3 and
  NotFoundException ×3 (container, security, waffle), InvalidConfigurationException ×2 (config, waffle),
  RouteNotFoundException ×2 (contracts, waffle).
- waffle's RouteNotFoundException and `Container\NotFoundException` are never thrown in src.
- data's StateStorageException is the only exception outside an Exception namespace
  (`Waffle\Commons\Data\RateLimit`).

### 7.3 Configuration keys and environment variables

Six keys are read through ConfigInterface (seven since GW-KERNEL-ENV landed on 2026-12-11), three more
are named for injected values, and the leaf on_storage_failure appears on its own. All are snake_case
under `waffle.*`.

| Key | Component | Consistent | Note |
|---|---|---|---|
| `waffle.security.level` | security | yes | Read through ConfigInterface::getInt in Security (default 1). Also in the config component's failsafe default and the SecureContainer docs. |
| `waffle.paths.root` | waffle | yes | Read in `Abstract\AbstractKernel`. Falls back to the global PHP constant APP_ROOT. |
| `waffle.paths.services` | waffle | yes | Read in `Abstract\AbstractKernel`. |
| `waffle.paths.controllers` | waffle | yes | Read in `Abstract\AbstractKernel`. |
| `waffle.paths.compiled_container` | waffle | yes | Read in `Abstract\AbstractKernel`. The value is absolute or relative to the root. |
| `waffle.env` | waffle | yes | Added 2026-12-11 (GW-KERNEL-ENV, decided 2026-12-05; waffle `6f04913`). Read in `Abstract\AbstractKernel::boot()`: the kernel's environment, before the `APP_ENV` process variable and the `prod` default. The template apps set it to `%env(APP_ENV)%`, and read it themselves too: the skeleton's `MetricsFactory` (when no environment is passed) and both apps' demo `AuthDemoController`. A value that is not a string refuses the boot. |
| `waffle.database.migrations_path` | data | no | Read in `Migration\MigrationRunner` through a private PATH_KEY constant (default: migrations), and named in the console make:migration docs. The data domain has three spellings: data (the component, data:warmup), db (the `db:*` commands, the span waffle.db.query, the health id db.pool) and database (this section). It is also the only path key outside `waffle.paths.*`. |
| `waffle.trusted_hosts` | pipeline | yes | Named in the `Middleware\TrustedHostMiddleware` docs and the InvalidTrustedHostsException message. The list is injected, not read through ConfigInterface. This request guard sits at the root of `waffle.*`, while CORS, CSRF and rate limiting sit under `waffle.security.*`. |
| `waffle.health.required` | pipeline, contracts | yes | Named in contracts `Health\HealthCheckInterface` and in pipeline's `Health\ReadinessProbe`, ReadinessReport and CheckOutcome. The value is injected. Its waffle.health prefix is shared with the cache key waffle.health.probe (cache's `CacheHealthCheck::PROBE_KEY`). |
| `waffle.health.drain_marker` | pipeline | yes | Named in `Health\ReadinessProbe`. The value is injected. |
| `on_storage_failure` (open \| closed) | security, contracts | yes | Only the leaf name appears, in security's `RateLimit\RateLimiter`, StorageFailureMode and RateLimitMiddleware and in the contracts RateLimit docs. The application chooses its full path. |
| `APP_ENV` | contracts, waffle | no | Environment variable, from contracts `Constant\Constant::APP_ENV`. Read with getenv() in waffle's `Abstract\AbstractKernel`; since 2026-12-11 only when the `waffle.env` key is absent or empty (GW-KERNEL-ENV), a fallback kept through 1.x. It uses the `APP_` prefix, while framework variables use `WAFFLE_`. |
| `APP_DEBUG` | contracts, config | no | Environment variable, from contracts `Constant\Constant::APP_DEBUG`. Cast to a boolean by config's DotEnv, which writes the literal instead of using the constant. It uses the `APP_` prefix. |
| `DEBUG` | config | no | Environment variable with no prefix. DotEnv casts it to a boolean next to APP_DEBUG, so there are two debug switches. |
| `WAFFLE_AOT` | waffle, serializer | yes | Environment variable. The name follows the convention, but it is declared twice outside contracts: `CompiledContainerLoader::ENV_FLAG` in waffle and `CompiledNormalizerLoader::ENV_FLAG` in serializer. Both read it with getenv() and accept the same values (1, true, on, yes). The help of container:compile and serializer:compile names it. |
| `WAFFLE_AUTH_SECRET` | contracts, auth | yes | Environment variable, from contracts `Auth\Constant::SECRET_ENV_KEY`. It reaches auth through an injected `%env()%` placeholder, never through getenv(). |
| `WAFFLE_CSRF_SECRET` | contracts | yes | Environment variable, from contracts `Security\Csrf\Constant::SECRET_ENV_KEY`. No component reads it; the application maps it. |
| `FRANKENPHP_WORKER` | runtime | yes | Environment variable set by FrankenPHP itself and read with getenv() in WaffleRuntime. A third-party name, so the `WAFFLE_` convention does not apply. |

The one split among the keys is the data domain, spelled three ways: data (the component, data:warmup),
db (the `db:*` commands, the span waffle.db.query, the health id db.pool) and database
(waffle.database.migrations_path, also the only path key outside `waffle.paths.*`). Among the environment
variables, APP_ENV, APP_DEBUG and an unprefixed DEBUG sit next to WAFFLE_AOT, WAFFLE_AUTH_SECRET and
WAFFLE_CSRF_SECRET; FRANKENPHP_WORKER belongs to FrankenPHP itself. WAFFLE_AOT is declared twice outside
contracts and read with getenv(), as APP_ENV is; the secrets arrive through injected `%env()%`
placeholders.

Wire names that also freeze at v1:

- Framework headers use two prefixes: X-Waffle-Time, X-Waffle-Memory and X-Waffle-Queries (telemetry's
  ProfilerHeadersMiddleware), and X-Wfl-Assert-User (contracts `Auth\Constant`) and X-Wfl-Webauthn-Ceremony
  (auth's WebAuthnAuthenticator; D-040).
- Cookies: WAFFLE_SID and WAFFLE_OAUTH_TX sit next to XSRF-TOKEN, the Angular and Axios default.
- Request attributes start with an underscore (`_classname`, `_auth_identity`, `_csrf_token`, `_anon_sid`;
  `_arguments`, `_path` and `_name` have no contracts constant, D-070), except http's `waffle.body_error`.
- The dotted `waffle.*` names also hold cache keys (waffle.routes.discovered, waffle.routes.trie,
  `waffle.auth.jwks.*`, `waffle.auth.oidc.*`, waffle.auth.client_credentials, waffle.health.probe) and span
  names (waffle.db.query, waffle.routing, waffle.security.authorize, waffle.response.convert).

The skeleton variables of plan-v2 row 5.4 are outside this scope.

### 7.4 Error response shapes

error-handler's JsonErrorRenderer renders every exception path as `application/problem+json`: type
about:blank, title, status, detail and instance, plus field on a 422, plus trace, file and line in debug.
Security and auth 401/403, routing 404/405, validation 422, serializer 400/406/413, the untrusted host's
400, the open circuit's 503 and OAuth's 502 all share that shape. Five other sources answer in another.

| Where | Shape | Consistent |
|---|---|---|
| error-handler's `Renderer\JsonErrorRenderer` behind `Middleware\ErrorHandlerMiddleware` (every exception that leaves the pipeline) | `application/problem+json` `{type: "about:blank", title, status, detail, instance}` (instance is the request path). A 422 adds field. trace, file and line appear only in debug. detail is masked to the title unless debug is on or the type is client-safe (validation, 404, 405). A 405 carries Allow. Status order: validation gives 422; then an exception code from 400 to 599; then 404 or 405 by interface; then 400 for any InvalidArgumentException; else 500. | yes |
| security and auth 401/403: auth's AuthenticationException (401), InvalidWebAuthnAssertionException (401), the InvalidAssertionException family (403), OauthException (403/502); security's SecurityException (403) from SecureContainer voter denials and the CsrfException family (403). Rethrown by auth's AuthenticationMiddleware and security's SecurityMiddleware and CsrfMiddleware. | The JsonErrorRenderer problem+json, with detail masked to Unauthorized or Forbidden. No 401 carries a WWW-Authenticate header, Basic auth included. A caller without credentials who is denied by a voter gets 403; no code path returns 401 for missing credentials. | yes |
| security's `Middleware\CorsMiddleware` (an origin that is not allowed, on a preflight or an actual request) | 403 with an empty body and no Content-Type. | no |
| security's `Middleware\RateLimitMiddleware` (the limiter's 429; 503 when the storage is down and the mode is closed) | `application/problem+json` with only `{"title":"Too Many Requests","status":429}` or `{"title":"Service Unavailable","status":503}`, without type, detail or instance. Adds Retry-After and RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset. | no |
| validation 422 (ValidationExceptionInterface: the waffle, data, runtime and utils ValidationException classes and serializer's InvalidPayloadException) | The JsonErrorRenderer problem+json with detail unmasked and a single field (a path such as `lines[2].quantity`). The multi-violation result of utils' AssertValidator has no HTTP shape. | yes |
| body errors: serializer's MalformedPayloadException (400), PayloadTooLargeException (413) and NotAcceptableException (406, from ContentNegotiationMiddleware) | The JsonErrorRenderer problem+json with detail masked. http's `Factory\GlobalsFactory` also tags a malformed JSON body with the request attribute `waffle.body_error` = `malformed_json`, which no component reads. | yes |
| routing 404/405 (contracts RouteNotFoundException thrown by pipeline's CoreRoutingMiddleware, and MethodNotAllowedException from the router) and pipeline's TrustedHostMiddleware (UntrustedHostException, 400) | The JsonErrorRenderer problem+json. 404 and 405 leave detail unmasked, and a 405 carries Allow. An OPTIONS request to a known path gets 204 with Allow. | yes |
| runtime's WaffleRuntime, last-resort fallback (the request factory refused the request, or an exception escaped the kernel's error handling) | `text/plain` "Bad Request" (400) or "Internal Server Error" (500), with `Cache-Control: no-store`. A hostile Host refused at this stage gets text/plain; the same refusal in TrustedHostMiddleware gets problem+json. | no |
| telemetry's `Middleware\MetricsMiddleware` (an unauthorised call to /waffle-metrics) | 404 with an empty body and no Content-Type. The router's 404 is problem+json, so a caller can tell this endpoint apart from an unknown path. | no |
| pipeline's `Middleware\ProbeMiddleware` (/readyz when not ready) | 503 `application/json` `{"status":"unavailable"}`. An authorised caller gets `{status, draining, checks: {<name>: {status, critical, duration_ms, detail}}, missing}`. This is a probe format, not problem+json. | no |
| contracts `Security\Exception\SecurityExceptionInterface::serialize()` (implemented by security's SecurityException and CsrfException) and waffle's `Exception\WaffleException::serialize()` | `{message, code}` and `{message, code, previous}`: declared error shapes that no response uses. | no |
| openapi's OpenApiGenerator and `Operation\Responses` (the generated document) | Documents only success responses: no 4xx or 5xx responses and no problem+json schema. | no |

Other points:

- SecurityExceptionInterface::serialize() and waffle's WaffleException::serialize() declare two more
  shapes that no response uses (D-148 deprecates the first).
- The generated OpenAPI document describes no error response.
- No 401 carries WWW-Authenticate, and a caller without credentials who is denied by a voter gets 403.
- Nothing reads the `waffle.body_error` attribute.

### 7.5 Namespaces outside the convention

Only the waffle component is outside `Waffle\Commons\*`: its 33 files use 13 namespaces under `Waffle\`
(PSR-4 maps `Waffle\` to `src/`, package waffle-commons/waffle), including the public kernel class
`Waffle\Kernel`. The other 24 components map to `Waffle\Commons\<Component>`. Minor: contracts uses
`Telemetry\Metrics`, the telemetry component `Metric`.

| Namespace | Holds |
|---|---|
| `Waffle` | waffle/src/Kernel.php |
| `Waffle\Abstract` | AbstractController, AbstractKernel, AbstractSystem |
| `Waffle\Core` | BaseController, System |
| `Waffle\Event` | 4 event classes |
| `Waffle\Event\Listener` | BroadcastFlushListener, DeferredTaskFlushListener, OrphanedConnectionListener |
| `Waffle\Exception` | InvalidConfigurationException, RenderingException, RouteNotFoundException, ValidationException, WaffleException |
| `Waffle\Exception\Container` | ContainerException, NotFoundException |
| `Waffle\Factory` | CompiledContainerLoader, ContainerFactory, DefaultTerminalHandlerFactory |
| `Waffle\Handler` | 6 classes |
| `Waffle\Reactive` | RequestBroadcastBuffer |
| `Waffle\Reactive\Sse` | SseBroadcastTransport |
| `Waffle\Service` | ReflectionService |
| `Waffle\Trait` | SystemTrait |

Already filed for this pass: release-audit issue 181 (M-foundation-07, the getters of the validation
contracts).

## 8. Open questions

The three questions the plan names (D12's ceilings, the queue settle result, the spikes) come first, then
the ones the merge found between batches, then the policy statements and the schedule. None is decided
here.

### 8.1 D12: the RetryPolicy ceilings, and the breaker's

D12 sets the shape (D-112): public typed constants enforced in the hooks, and base ≤ cap ≤ budget checked
in the constructor; no new constructor parameter, since RetryPolicy and CircuitBreakerPolicy both sit at
Mago's five. RFC-024 decision 4 is kept: a Retry-After above the cap is honoured when it fits the
remaining budget. Retrying an upstream 429 is intended (the RETRYABLE_STATUSES row), and RFC-024 is to say
so in words. The values are the maintainer's:

- MAX_ATTEMPTS = 10, the existing literal made public.
- MAX_DELAY_MS and MAX_BUDGET_MS must admit the shipped defaults (base 100 ms, cap 2 000 ms, budget
  15 000 ms, the values of the template apps) and keep MAX_DELAY_MS ≤ MAX_BUDGET_MS. The plan's example is
  MAX_BUDGET_MS = TimeoutPolicy::MAX_TOTAL_MS (120 000 ms). http-client accepts a budget of up to one day
  today (RetryingClient::MAX_BUDGET_MS); with a lower contract ceiling, that constant becomes redundant and
  is deprecated (native attribute, removed at RC1).
- The cost: a configuration above a ceiling, or out of order, fails at boot in the skeleton, the workspace
  and the EcoShield gateway. The shipped values fit.

The same question for CircuitBreakerPolicy (D-044): (a) a ceiling on halfOpenTrials, and optionally on
minimumCalls, cannot wait for 1.x, because a new ceiling refuses input v1 accepts; (b) publishing the
existing 3 600 s window and cool-down literals as `MAX_*` constants is additive at any time. Every value in
the repository today (minimumCalls up to 10, halfOpenTrials up to 2) fits a ceiling of at least 10 calls
and 2 trials.

### 8.2 The queue settle result

QueueConsumerInterface::acknowledge() and release() return void, so no worker can see a settle that
found its delivery no longer in flight (another worker reclaimed it after the claim idle time and settled
it). The Redis driver logs and returns, the testing double throws (which stops queue:work), and console's
MessageSettler reports a release that never happened. After the tag, a result needs 2.0 or a parallel
interface: for v1 it is now or never. The batches answer differently:

| Batch | Recommendation |
|---|---|
| queue-cache-api (the owner) | `bool`: true when this call settled the delivery, false when its receipt is not, or no longer, in flight; an envelope without a receipt keeps throwing. An enum's next case would break exhaustive matches. This is what D-117 to D-119 carry. |
| auth, data, console-container | `bool`. auth: `@throws QueueExceptionInterface` stays for backend failures only, since a stale receipt is an expected at-least-once condition, not an error. data: false means another consumer had already settled the delivery and nothing changed; two outcomes, nothing to grow. console-container: the result lets queue:work count and log a duplicate-delivery signal, and an enum's cases would be frozen too. |
| telemetry-runtime-spikes | A backed enum (Settled, AlreadySettled), a bool working too. Zero-churn alternative: keep void and document that a settle already done elsewhere is a no-op the implementation logs, never an exception. |
| http-net | A string-backed enum (Settled, NotHeld), not a bool, so that queue:work can log and count the outcome the way SettlingClientInterface reports every outcome. |

Whatever the type, the four implementers change their return (queue's RedisStreamsConsumer and
RedisStreamsQueue, testing's InMemoryQueue, console's ScriptedConsumer test double) and callers keep
compiling. One residue stays on the dead-letter path: the worker stores before it acknowledges, so a
false acknowledge can leave a dead letter for a message settled elsewhere. The worker should log it and
must not remove() it: the store keys records by envelope id and a second store replaces the first, so a
blind remove() can drop the other worker's record. The residue stays within the documented at-least-once
delivery.

### 8.3 The spikes

| Spike | Rows | On go | On no-go |
|---|---|---|---|
| SPK-01: ASYNC-01, finish-request deferral | 5: D-001 to D-005 | PHPDoc only: the drain rounds and their bound, the failure rule, the Fiber wording (M-api-async-09, M-api-async-10); budget() stays a method, which closes M-api-async-14. | The Async namespace takes `@deprecated` docblocks in beta8 and goes at RC1, with async's runner and exceptions, waffle's flush listener and the template apps' demo tasks. |
| SPK-02: REACTIVE-01, write-hook broadcast | 6: D-127 to D-132 | PHPDoc only, except two changes: push() leaves the transport contract (waffle's SseBroadcastTransport and two test doubles drop `#[\Override]`), and MutationRecord::$value takes a type without `mixed`, a condition of go (plan D11). | The Reactive namespace is deprecated in beta8 and removed at RC1, with waffle's buffer, transport and flush listener and the template apps' demo entities. |
| SPK-03: AUTH-01, WebAuthn | 15: D-026 to D-040 | The two toArray() typed without `mixed` (a condition of go). Before the tag: the L3 flags (backup eligibility, backup state, UV initialised), either accessors and a persistence method or a BC-POLICY line saying v1 does not model them; the accessor style (methods, or `{ get; }` hooks now); the promotion to contracts of three auth seams (SignCountCompareAndSetInterface, WebAuthnRegistrationStoreInterface, WebAuthnChallengeStoreInterface) and of the ceremony header constant. | Every WebAuthn row takes a `@deprecated` docblock in beta8 and is removed at RC1, with auth's WebAuthn classes and both templates' WebAuthn wiring; the four proposed additions are dropped. |

As the `api-freeze` skill sets it: a go keeps the item's gates (the full DoD, its benchmark record, and for
AUTH-01 green W3C test vectors and a passed security audit); a no-go means removal before RC1 and a formal
cut into `Roadmap_Post_v1.md` and the master roadmap's non-goals. Each verdict and its evidence go into
`Roadmap_Beta8.md`. No row outside Async, Reactive and Auth\WebAuthn depends on a spike: the promise
contracts belong to ASYNC-02, a committed beta5 item, and TerminableInterface and ResettableInterface
stand on their own.

### 8.4 Names kept as they are

The batches propose to keep these names and record them in BC-POLICY.md as deliberate exceptions, since
moving them would touch every consumer for no behavioural gain:

- the kind-named namespaces Attribute, Constant, Enum and Controller, against the `Contracts\<Domain>`
  rule. Moving Dto, ListOf, the Constant bag or Failsafe would touch 68, 15, 56 and 44 references, and an
  attribute lookup by name does not follow a class_alias. Controller disappears at RC1 with
  BaseControllerInterface (D-080);
- ValidationExceptionInterface in Exception\Validation rather than Validation\Exception: a move touches 50
  files in 10 components and the template apps (D-101, option d);
- StateStorageExceptionInterface in RateLimit\Exception, although CircuitBreaker shares it (D-126);
- ConcurrentClientInterface::promise() rather than HTTPlug's sendAsyncRequest();
- ConnectionKind in Data\Connection, although http streams use it;
- RelationalConnectionPoolInterface naming the family where its lease (PdoConnectionInterface) names the
  handle;
- MatchedRoute as both the route-table entry and the match result (113 reference sites);
- Queue\MessageInterface, which shares PSR-7's short name (no file imports both).

The waffle component's root namespace `Waffle\` (§7.5) is a component question for the FRZ-03 pass,
outside the contracts promise.

### 8.5 One root for the exception hierarchy

D-102 makes WaffleExceptionInterface the actual root: every root marker extends it, and waffle's
WaffleException implements it. It declares nothing beyond Throwable, so no implementer changes, but a
catch on it widens, which is a behaviour change after the tag: http-net lists it as freeze-critical. The
rows that ride on it are D-046, D-049, D-079, D-101 (c), D-126, D-136 and D-147. The fallback is to
reword its docblock as an optional marker and name the domain markers as the catch types in BC-POLICY.md.

The ValidationException family is the same question inside one domain, and the batches differ:

- http-net (D-101, part b): keep utils' `Waffle\Commons\Utils\Exception\ValidationException` (final, code
  422) as the one concrete, its constructor gaining an optional `?Throwable $previous`; deprecate the
  waffle, runtime and data copies in beta8 and remove them at RC1.
- data: the four classes stay component classes outside the promise; data keeps its copy (a
  RuntimeException suits a stored record that fails hydration, while utils' extends
  InvalidArgumentException, a caller-error type) and passes 422 for parity.
- telemetry-runtime-spikes: whether runtime keeps its own class or uses utils' is a component call.

All three agree on the catching rule: callers catch ValidationExceptionInterface, never a component class.
Only part b is bound to the tag, because RC1 removes only what beta8 deprecated.

### 8.6 The enum rule

BC-POLICY.md must say whether a minor may add a case. The batches propose two classes:

- **Open** (a minor may add a case; consumers keep a default arm, and a compiler rejects a case it does
  not support): Data\Enum\Operator (D-092), Data\Connection\ConnectionKind, Console\Enum\ExitCode.
- **Closed** (frozen for v1): Data\Enum\Direction, Data\Migration\Enum\MigrationStatus,
  Console\Enum\Verbosity (a new level would change what permits() lets through), HttpClient\Enum\PromiseState
  (cancellation would come with a new promise contract), CircuitBreaker\Enum\CircuitState (its values are
  persisted in Redis), Health\Enum\HealthStatus (binary by decision, RFC-023 §5.4), Telemetry\Enum\SpanKind
  and SpanStatus (the complete OpenTelemetry sets, matched exhaustively by telemetry-otel).

Still to classify: Telemetry\Metrics\Enum\MetricType (D-160 removes Histogram and notes that a bucketed
histogram could return in 1.x as an added case) and Enum\Failsafe.

### 8.7 How frozen interfaces grow

Every batch agrees that 1.x adds capability through new interfaces checked with instanceof (the
TerminableInterface and SettlingClientInterface pattern), never through a method added to a frozen
interface. One proposal conflicts with it: the auth batch would class some interfaces as "call-only",
allowed to gain members in 1.x minors (AuthenticationBridgeInterface, AssertionSignerInterface,
AssertionVerifierInterface, UserAssertionInterface, TokenValidatorInterface, TokenSetInterface,
OauthClientInterface, DiscoveryInterface, ProviderMetadataInterface, WebAuthnVerifierInterface and the two
WebAuthn options interfaces; see D-022 and D-023). A method added to any interface breaks every
implementer, applications' test doubles included, so the draft BC-POLICY keeps the general rule (adding a
method to an interface is a major) and leaves the call-only class to the maintainer.

### 8.8 Two pairs to decide together

- `isExpired()`: Auth\Token\TokenSetInterface (D-024: `int $now`, Unix seconds from the caller's PSR-20
  clock) and Security\Csrf\CsrfTokenInterface (D-142: `DateTimeImmutable $now`). One rule for both, each
  keeping its own time unit.
- The client address: the Auth bridge docblocks (D-006, D-009, D-014: the peer address the server
  observed, REMOTE_ADDR, "not the address Http\ClientIpResolverInterface resolves") and
  Http\ClientIpResolverInterface (D-105: the resolved address, a literal spelled as the request carried
  it). The auth batch asked the Http reviewer to reconcile the wording (S-A07-05); the auth rows now
  separate the two addresses, while D-105 states only the form of the resolved one and keeps the term
  "client IP". The closing pass (3.3) checks that the final words agree.

### 8.9 Smaller choices left to the maintainer

- Console help (D-051, D-052, D-056): the `help <command>` built-in (additive), or removing getHelp() and
  getSynopsis() before the tag (14 and 19 declarations, 31 test assertions).
- InputInterface (D-061): withArgumentNames() on the input, or CommandInterface::getArgumentNames() bound
  by the application, which breaks every direct CommandInterface implementer instead.
- SystemInterface (D-156): REMOVE, or INTERNAL if waffle cannot move in this wave.
- ArgumentResolverInterface (D-103): keep `list<mixed>` as an inherent exception.
- ConfigInterface (D-047): the documented rule and no getFloat() (recommended), or getFloat() now, which
  breaks config's Config, 8 test doubles and the gateway's StubConfig.
- ContainerInterface::get() (D-074): keep PSR-11's `mixed`; a native `object` is possible only before the
  tag, and it needs container's get() to refuse a non-object factory result, which M-kernel-04 placed
  post-v1.
- PoolStatsInterface (D-162, D-163): rename idle() to idleConnections() now or keep it; wire data's pools
  to it before the tag or additively in 1.1.
- Auth (D-007, D-010, D-022): the three HKDF info labels in contracts now (after the tag, only in 1.1);
  the OAuth transaction cookie constant removed, or given a consumer; refresh() and userinfo() on
  OauthClientInterface now, or not.
- ErrorRendererInterface (D-097): the status rule in the docblock, or a status-carrying exception marker,
  a new symbol and so beta8 at the latest.
- StateStorageExceptionInterface (D-126) and ValidationExceptionInterface (D-101, option d): kept in place
  (recommended), or moved with the old name deprecated.
- console: whether an unknown command is a usage error (exit 64 instead of 1); a console-only change.

### 8.10 Statements the batches ask BC-POLICY.md to make

- Obligations a docblock places on implementers are part of the contract; tightening them after 1.0 is a
  major change.
- Closed for growth in v1, new capabilities arriving as separate interfaces: ConfigInterface,
  KernelInterface (D-081), CommandInterface, ContainerInterface, InputInterface, CacheItemPoolInterface
  (D-041), RouterInterface, SpanInterface and MetricsRegistryInterface.
- Null objects (NullTracer, NullSpan, NullSpanContext, NullTextMapPropagator, NullMetricsRegistry) are
  covered: class name, no-argument constructor, inert behaviour.
- Catch the contract interface, never a component's concrete exception (M-kernel-23).
- The values of Auth\Constant and Security\Csrf\Constant are protocol and wire names: they never change in
  1.x; new constants may be added.
- The ceilings of RetryPolicy (and CircuitBreakerPolicy, if taken) and what fails at boot above them.
- The exclusion list (the INTERNAL rows), the RC1 removal list (the DEPRECATE rows, plus the no-go rows),
  and the names kept (§8.4).

### 8.11 Schedule: what cannot wait for the tag

After the tag only bug fixes, security fixes, documentation and the RC1 removals ship (`api-freeze` §5).
So:

- every group B, C and D decision, and the go-changes of group E, land before the tag or not in v1;
- in group A, the hierarchy changes (D-049, D-079, D-102, D-136, D-147) and the ceilings of D-044 (a)
  land before the tag too: after 1.0 the draft policy counts both as major changes;
- new public symbols (D-007, D-070, D-076, D-077, the D-112 constants, D-044 (b), and D-037 to D-040 on
  a go) land before the tag or wait for 1.1, and so does the console help built-in of D-051, a new
  feature;
- every deprecation lands in beta8, since RC1 removes only what beta8 deprecated: group C, and the
  component deprecations the rows name (the three ValidationException copies of D-101 (b),
  bindArgumentNames() of D-061, RetryingClient::MAX_BUDGET_MS if D-112's budget ceiling is under one
  day, routing's Attribute\Argument, waffle's RouteNotFoundException);
- a docblock-only row could land after the tag as documentation, but one that adds an obligation on
  implementers (D-013, D-045, D-084, D-089, D-091, D-092, D-094, D-095, D-097, D-116, D-155 and the like)
  is a contract change and belongs before it; landing every docblock row with the wave keeps the frozen
  text exact;
- each Constant change also edits contracts' ConstantTest, which asserts every value;
- the closing pass (3.3) re-reviews every namespace the wave changes.

## 9. Hand-offs outside contracts

Defects and follow-ups the batches found in components, template apps and documentation while mapping
usage. None is a contracts row; each goes to its owner, and nothing was changed.

- **auth.** The client-credentials provider throws a non-PSR-18 exception across the PSR-18 and settling
  boundaries (D-013 names the fix). Inbound Bearer and Basic matching is case-sensitive, unlike RFC 9110
  §11.1 (D-011, D-012). No 401 carries WWW-Authenticate (RFC 9110 §11.6.1); it can come later through an
  optional interface, never as a method on AuthenticatorInterface. RFC-021 §4.2 has drifted from the
  shipped key rules; RFC-021 §4.5 and the auth reference page name the cookie constant D-010 removes; the
  S-WA-03 entry of bc-policy-rows.md names auth's compare-and-set seam and changes if D-037 moves it.
- **console.** The make:command stub emits `final class … extends AbstractCommand`, but AbstractCommand is
  an `abstract readonly class`, which PHP 8.5.13 refuses
  (`Non-readonly class B cannot extend readonly class A`, reproduced in `waffle-dev`); the maker test
  runs `php -l`, which cannot see an inheritance error. Fix: `final readonly class` in command.stub. The make:controller stub imports
  `Waffle\Commons\Routing\Attribute\Route`, a class that does not exist (the attribute is
  `Waffle\Commons\Contracts\Routing\Attribute\Route`), so a generated controller's route is never
  discovered. The make:voter stub generates `mixed $subject` (D-152). The listener stub does not implement
  EventListenerInterface (already deferred; D-099). repository.stub type-hints the base
  ConnectionPoolInterface but passes it to SQLRepository, which requires RelationalConnectionPoolInterface
  (a type mismatch for static analysis, a TypeError at runtime when the bound pool is not relational), and
  builds `new SQLCompiler()`, which defaults to the MySQL dialect; repository_mapper.stub says the mapper
  maps the row 'and back', which DataMapperInterface does not do. The generated compiled container
  declares its inlined memo as `array<string, mixed>` where the values are objects
  (`array<string, object>`). An unknown command exits 1 while a usage error exits 64 (§8.9).
- **security, container, waffle.** SecureContainer::set() finds the inner container's set() with
  method_exists() (the M-kernel-20 pattern; typing its inner container on the contract removes it).
  waffle's System::boot() casts its KernelInterface argument to the concrete Kernel to read `config`;
  AbstractKernel can hand System its config instead. waffle's duplicate RouteNotFoundException is thrown
  by no src: deprecate it in beta8, delete it at RC1. InvalidConfigurationException is defined in both
  config and waffle (an M-kernel-23-style duplicate). No in-tree code issues a CSRF token that
  CsrfMiddleware then validates; an end-to-end test (issue in a controller, validate in the middleware)
  would have shown the `$sessionId` mismatch D-143 fixes.
- **routing.** Deprecate `Attribute\Argument`, which loses its only use with D-134.
- **runtime.** The owner confirms how the worker loop handles a throwing terminate() or reset() (D-083,
  D-140).
- **data.** Class names mix PDOConnectionPool and PdoConnection (FRZ-03, component classes). The
  follow-ups of D-084 (PdoConnection may widen its catch to Throwable), D-094 (null operands, compiler by
  compiler) and D-095 (SQLRepository and GraphQLRepository persist or throw).
- **http-client.** `Resilience\Settlement` appears in no public signature and carries no `@internal`, unlike
  its siblings Transfer, TransferErrors, ResponseHead, RequestFraming and `Security\OutboundTarget`.
- **telemetry-otel.** OtelTracer declares ResettableInterface and detaches the scopes still attached at
  reset (D-157).
- **contracts, nits with no decision.** Cache\Constant::MAX_KEY_LENGTH says 'PSR-16 maximum', but 64 is
  the minimum length PSR-16 requires every implementation to support. CacheExceptionInterface calls its
  sub-interfaces 'concrete exceptions'. Cache\Constant's docblock refers to 'Phase 4', and getBackend()'s
  docblock gives 'memcached' as an example although no shipped backend uses it.
  DtoSerializerInterface::serialize()'s @throws omits the unencodable-string case. For the RC-03 packaging
  pass: contracts/composer.json names no ext-pdo, and a suggest entry would be non-breaking.
- **documentation.** reference/contracts.md (the Validation section, the WritableRepositoryInterface row,
  the SystemInterface section if D-156 is taken, StampedeProtectionInterface called a marker);
  reference/data.md (save); reference/utils.md and how-to/validate-input.md ('gathers every violation');
  how-to/database-migrations.md (the init container); tutorials/first-async-and-telemetry.md (non-zero pool
  gauges that no shipped pool produces); explanation/reactive-broadcast.md (the attribute drives
  discovery, which no code does); reference/async.md ('isolated Fiber'); reference/telemetry-otel.md and
  explanation/observability-telemetry.md (inject() serialises through toTraceparent(); since
  M-api-async-11 it goes through TraceContextHeaders, with the same bytes); reference/queue.md,
  reference/testing.md, reference/cache.md and two how-to pages (the queue and cache rows); the workspace
  EmailHandler docblock, in French, moves de-duplication to the handler (D-113).
- **Wave order, if the decisions are taken.** Contracts first, then `wfl sync:contracts`, then each
  consumer's gates. The security-routing batch orders its consumers security, routing, pipeline, waffle,
  console, skeleton, workspace, academy; the queue-cache-api batch, queue, testing, console and cache, then
  the documentation. A merged order for every row is the closing pass's (3.3).

## 10. Decisions, 2026-12-05

The maintainer decided every row in one interview on 2026-12-05. Real choices were asked one at a time,
each checked first by a skeptic against the code. Rows with no alternative were approved as themed batches.
Unless this section says otherwise, every row of §4 is decided **as written**, and the group A, B, C and D
batches (§4.A–§4.D) are approved as written, contracts first, then `wfl sync:contracts` and each consumer's
gates.

### 10.1 Spike verdicts (AXE 1, dated 2026-12-05)

- **SPK-01 (ASYNC-01): go, measured.** A GATE-RESULT from hourly VMs (host 2 driven from G, on the workspace
  production image) before runtime-final. With no figure by then, the verdict returns to the maintainer.
  "Throughput budget enforced" means the existing task count: `DEFAULT_BUDGET` = 64, at most 8 drain rounds.
  The measured cost per task goes into the async docs with a sizing rule. D-001..D-005 as written (PHPDoc
  only); BC-POLICY §8.3 records that `run()` drains up to budget × 8 tasks.
- **SPK-02 (REACTIVE-01): no-go.** A product call: the written go bar is met, but no subscriber has ever been
  served, and a symbol added in 1.1 is free while one removed after the tag waits for 2.0. D-127..D-132
  become beta8 deprecations (`@deprecated` on the four contract symbols, with waffle's
  `RequestBroadcastBuffer`, `SseBroadcastTransport` and `BroadcastFlushListener`). The template demos and the
  broadcast docs go before runtime-final; RC1 deletes the surface, the S-A10-06 fix included.
  Roadmap_Post_v1 gains a 1.1 row (a hub-tested design), and Roadmap_v1_Master's REACTIVE non-goal is
  updated. Until then, SSE goes through explicit event dispatch. `MutationRecord::$value` keeps its native
  `mixed` through beta8 and leaves with the class at RC1, so v1.0 has none. The SPK-02-VALUE and SPK-02-PUSH
  questions lapse.
- **SPK-03 (AUTH-01): go.**
  - Evidence: the literal W3C test vectors as tests before the tag. If they are not in by the closing pass, a
    dated amendment makes the beta5 fixture the go criterion.
  - Level 3 backup flags: not modelled in v1.0. BC-POLICY carries a line, and the docs and the verifier
    docblock name the skipped check. 1.1 may add an optional interface on the stored credential.
  - The WebAuthn value interfaces keep getter methods (M-foundation-07 stays post-v1).
  - `SignCountCompareAndSetInterface`, `WebAuthnRegistrationStoreInterface`, `WebAuthnChallengeStoreInterface`
    and the ceremony header constant move to contracts. Auth's challenge store becomes a deprecated empty
    `extends`, removed at RC1.
  - D-026..D-040 as written, minus every "call-only" wording (§10.2, 8.7). Both `toArray()` methods return
    `array<string, scalar|array|null>` with `@throws`.

### 10.2 Section 8 answers

- **8.1 (plan D12).** RetryPolicy: `MAX_ATTEMPTS` = 10, `MAX_DELAY_MS` = 60 000, `MAX_BUDGET_MS` = 120 000.
  http-client's `RetryingClient::MAX_BUDGET_MS` is deprecated, removed at RC1. Retrying an upstream 429 is
  intended. CircuitBreakerPolicy: `MAX_HALF_OPEN_TRIALS` = 10; `minimumCalls` stays unbounded;
  `MAX_WINDOW_SECONDS` and `MAX_COOL_DOWN_SECONDS` (3600) become public. Covers D-044 and D-112.
- **8.2.** `acknowledge()` and `release()` return `bool`: true when this call settled the delivery, false when
  it was no longer in flight. A missing receipt still throws. D-117..D-119; this replaces the 2026-11-21 known
  limit.
- **8.4.** Every name on the list is kept and recorded in BC-POLICY §7. `StateStorageExceptionInterface` and
  `ValidationExceptionInterface` stay where they are (D-126, D-101 d).
- **8.5.** One root, D-102 as written; D-046, D-049, D-079, D-101 c, D-126, D-136 and D-147 follow. D-101 b:
  waffle's and runtime's `ValidationException` are deprecated, and their throws move to utils' class, which
  gains `?Throwable $previous`. data's copy stays. Callers catch the interface.
- **8.6.** The enum lists as proposed: MetricType open, Failsafe closed. An enum not on a list is closed.
- **8.7.** No call-only class. Adding a method to any interface is a major change; 1.x grows through
  capability interfaces. D-022, D-023, D-026, D-028 and D-033 drop their call-only wording.
- **8.8.**
  - `isExpired()` takes a required time in both interfaces, each in its own unit (D-024, D-142).
  - Two terms, names unchanged: "peer address (`REMOTE_ADDR`)" for auth (D-006, D-009, D-014), and "client
    address" for `ClientIpResolverInterface` (D-105). `$clientIp`, `$expectedClientIp` and `getClientIp()`
    keep their names.
- **8.9.**
  - D-007: the three HKDF labels join `Auth\Constant`.
  - D-010: `OAUTH_TRANSACTION_COOKIE` is removed. No `refresh()` or `userinfo()`; a 1.x capability interface
    may add them.
  - D-047: no `getFloat()`.
  - D-051, D-052, D-056: a `help <command>` built-in.
  - D-061: `InputInterface::withArgumentNames()`; `bindArgumentNames()` is deprecated.
  - D-074: `get()` returns `object`, and `Container::get()` refuses a factory result that is not an object.
    This brings M-kernel-04 forward for `get()` alone; `memoise()` keeps `object|string|null`. Upgrade note:
    rebuild a beta7 compiled container.
  - D-097: the current status rule is documented.
  - D-103: `list<string|int|float|bool|array<array-key, string|int|float|bool|array|object|null>|object|null>`,
    with no `mixed`.
  - D-156: `SystemInterface` is removed before the tag.
  - D-162, D-163: `idle()` is renamed `idleConnections()`; data's pools implement `PoolStatsInterface` in 1.1,
    and the tutorial stops promising non-zero pool gauges.
  - An unknown console command exits 64.
- **8.10.** Accepted, with two edits.
  - Every interface is closed for growth; the nine become examples.
  - Wire names in `Auth\Constant` and `Csrf\Constant` never change. Security floors such as `MIN_SECRET_BYTES`
    may only rise, as an announced security fix. Other values such as TTLs stay under the general rule: a value
    change is a major.
- **8.11.** The schedule follows the tag date, Tuesday 29 December 2026 (Roadmap_Beta8 D2).

### 10.3 `mixed` (§5)

- No `mixed` remains in contracts except where PSR-16 and PSR-6 declare it natively. `Cache\CacheInterface`
  keeps extending PSR-16, and `CacheItemPoolInterface` returns PSR-6 items. BC-POLICY names them as the one
  place where an external standard forces `mixed`, so the cache component's 12 PSR method sites stay.
  `compute()` is narrowed (D-043).
- `ResponseConverterInterface::convert()` takes
  `int|float|string|bool|array<array-key, string|int|float|bool|array|object|null>|object|null`, and the
  dispatcher refuses a resource. The two "inherent" exceptions in the 2026-11-22 M-foundation-01 fix text
  (PSR-11, the converter) are withdrawn.
- `getInvalidValue()` returns `object` (D-169).

### 10.4 Rows whose outcome the answers settle

- D-046 stays HTTP-neutral, with a docblock only.
- D-053, D-054, D-071, D-072 and D-150 are marked `@internal`, with D-077's new interface.
- D-055, D-057, D-058, D-100, D-114 and D-160 are deleted before the tag. D-108 is deprecated instead, and
  http keeps implementing it until RC1.
- D-070: `ATTR_ARGUMENTS`, `ATTR_PATH` and `ATTR_NAME` are added. The routing and pipeline reference pages drop
  their stale `array<string, mixed>` line.
- D-083 and D-140: the rule, plus a runtime guard.
  - `WaffleRuntime` catches a throw from `emit()` or `terminate()` and keeps serving.
  - It reports through a new optional PSR-3 logger parameter.
  - A failed `reset()` still ends the worker.
- D-095: SQL compiles an upsert per dialect, and GraphQL inserts with `on_conflict`.
- D-135: `Routing\Constant` becomes final before the tag.

### 10.5 FRZ-03 (§7) and hand-offs (§9)

- **Exceptions.** The 12 exception classes implement a contracts marker. The rule is restated: PHP and PSR
  built-ins thrown for caller errors, or required by a PSR, stay. waffle's `RouteNotFoundException`,
  `Container\NotFoundException` and `WaffleException::serialize()` are deprecated.
- **Names kept and documented:**
  - data/db/database, `igor:audit`, `waffle.trusted_hosts` and the `Waffle\` namespace;
  - both header prefixes, `X-Waffle-` and `X-Wfl-`;
  - `APP_ENV` and `APP_DEBUG`. DotEnv's unprefixed `DEBUG` handling is deprecated and dropped at RC1;
  - `waffle.body_error`, documented as a public attribute.
- **Error responses:**
  - The rate limiter's 429 and 503 bodies become problem+json.
  - The metrics endpoint's hidden 404 matches the router's.
  - CORS 403, the probe JSON and the runtime's text/plain are documented as deliberate.
  - 401 responses carry `WWW-Authenticate` through a new contracts exception interface that carries the
    challenge. Anonymous voter denials stay 403.
  - The 422 title becomes 'Unprocessable Content', and 506 and 510 are named.
  - `security:audit` and `security:compare-audit` exit 1 on findings.
- **Narrowed before the tag:**
  - `Router::$routes` becomes `public private(set)`.
  - `Uri` refuses numeric IPv4 shorthand hosts.
  - `ApiDocsMiddleware`, `CompiledNormalizerLoader` and `TrustedHostMiddleware` default to their safe values.
  - http-client's `Resilience\Settlement` is marked `@internal`.
- **Kernel environment.** `AbstractKernel::boot()` reads `waffle.env` first, then `getenv`, then `prod`. The
  `APP_ROOT` fallback stays through 1.x and is documented.
- **BC-POLICY.**
  - A 1.x minor may raise the PHP floor or require a new extension, when announced.
  - RC-02's removal check searches both deprecation markers.

### 10.6 Amendments, 2026-12-09 (the contracts wave's close-out)

The contracts wave implemented §4 and §10 on 2026-12-05. Its BC verification raised contract-text
questions, and so did its workers; the maintainer took all 32 on 2026-12-09, each as recommended
(register: `project_system/Notes/beta8-kickoff/c1-closeout-decisions-2026-12-09.md`). Text a worker
added beyond its decided row is kept when it matches the shipped code and closes an ambiguity.

- **Ratified wording (A1–A15):** D-043's template bound narrowed at the first array level, with its two
  obligations (an unencodable value is returned and its entry deleted; a callback's exception propagates
  and the entry stays); D-099 names the event an attribute declares and covers a class-level
  `#[AsEventListener]` (the method it names, else `__invoke()`); D-107's `emit()` also throws when the
  body cannot be read; D-139's `@throws ValidationExceptionInterface` for a blank script path; D-023's
  loopback-http exception and issuer check; D-007's salt-less HKDF with 32 bytes of output; the WebAuthn
  extras of D-030, D-033 and D-036; `DataMapperInterface::identify()` aligned with D-095; D-088's
  saturation `@throws` on the narrowed pools; the HttpClient and Serializer docblock edits; the four §9
  cache nits; the three CONFIRM docs-only CSRF corrections; D-154's `ReflectionException` scope (an
  abstract class, an interface or an enum raises `Error`); `KernelInterface::configure()` throws
  `ContainerExceptionInterface` for a container that cannot lock (D-076); `ATTR_CONTROLLER` written as
  the literal `'_controller'`.
- **B1, D-050/059/060:** exit 64 answers a command name not found at dispatch; a
  `CommandNotFoundExceptionInterface` escaping a command's own `execute()` is that command's failure
  (1). Console moves `find()` out of the try around `execute()`.
- **B2, D-061:** `withArgumentNames()` never modifies the instance; console's deprecated in-place
  `bindArgumentNames()` is the one exception until RC1. A later call replaces the earlier binding,
  surplus positional values stay out of `getArguments()`, and arguments an input was built with by name
  are kept.
- **B3 (no row before; next to D-041):** `CacheExceptionInterface` also extends
  `Psr\Cache\CacheException`, and `InvalidCacheKeyExceptionInterface` also extends
  `Psr\Cache\InvalidArgumentException`, as PSR-6 requires for an invalid key.
- **B4, D-139:** the precondition is a readable script the implementation runs with its interpreter, in
  argv form, never through a shell command string; 127 and 124 as decided, any other non-zero code is the
  script's or its interpreter's. ProcessAuditRunner is unchanged.
- **B5:** `AuthenticationChallengeExceptionInterface` (`challenge(): string`) extends
  `AuthExceptionInterface`, as written.
- **B6:** `SignCountCompareAndSetInterface::compareAndSetSignCount()` is forward-only, like
  `updateSignCount()` (0 over a stored 0 excepted).
- **B7, D-075:** `@param object|class-string $concrete` stays; waffle's `ContainerFactory` and
  security's `SecureContainer::set()` narrow their arguments.
- **B8:** security's `SecureContainer` refusal implements both `SecurityExceptionInterface` and
  `ContainerExceptionInterface`; `ContainerInterface::get()` is unchanged.
- **B9, D-143:** `issue()` throws `InvalidArgumentException` for a negative TTL (security implements it
  before runtime-final).
- **B10–B17:** `refresh()`'s parameter renamed `$binding` stays; the 401 and 405 header rules belong in
  error-handler's docs; event-dispatcher's `InvalidListenerException` and openapi's
  `InvalidAttributeException` implement the root marker; `waffle.body_error` is documented in http's
  reference and BC-POLICY §7; `ConstantTest` pins the frozen values and only the markers of the internal
  and deprecated ones; a test of a deprecated symbol carries a `@deprecated` docblock (one convention,
  found by RC-02's search); security's two `serialize()` implementations take `#[\Deprecated]`; the
  "non-empty" preconditions stay in prose.

### 10.7 Amendments, 2026-12-28

- **D-137:** routing has no `RouteTableCodec` any more. The router reads its routes from the code at every worker boot
  and caches none, so nothing reads a table back. The row's types for `MatchedRoute` stand.
- **Deprecations:** the current list is `contracts/BC-POLICY.md` §8.2, each entry with its replacement. RC-02 removes
  what that section names; this ledger is not kept in step with it.
- **D-072, D-077, and the rest of the compiled container (RFC-019):** retired on 2026-12-28, by the maintainer's
  decision. The two `@internal` interfaces stay in beta8 and carry `@deprecated`; `1.0.0-RC1` removes them with
  `container:compile`, `route:compile` and the export half of `RouteTrie`. `BC-POLICY.md` §8.2 has the full list.
  waffle's `CompiledContainerLoader` carries no marker, since the kernel builds it: RC-02 removes it by name.
- **data, the circuit breaker (no signature changes):** a closed circuit also opens after ten failures in a row,
  `minimumCalls` when that is higher. Its behaviour changes during the freeze; the maintainer confirmed it on
  2026-12-28 (`Log_Beta8.md`).
- **routing, a boot refusal (no signature changes):** a method that carries `#[Route]` in a class that does not was
  ignored. Discovery now throws the new `Routing\Exception\MissingClassRouteException`, which extends `LogicException`
  and implements `WaffleExceptionInterface`, as `DuplicateRouteException` does (the maintainer's decision, 2026-12-28).
- **Three exceptions under the framework's root (no signature changes, §7.2):** pipeline's
  `InvalidReadinessProbeException`, cache's `InvalidCacheConfigurationException` and waffle's
  `ControllerDispatchException`. Each extends the PHP class thrown before at the same place, so a catch keeps working
  and the HTTP status stays.

### 10.8 Amendments, 2026-12-29

- **D-095, on MySQL and MariaDB (no signature changes in `contracts`):** `ON DUPLICATE KEY UPDATE` fires on any unique
  index, so data no longer builds it as their upsert. `SQLWriteCompiler::compileUpsert()`, new in beta8, refuses the two
  dialects, and the new `upsertsByIdentity()` tells which ones it serves; `SQLRepository::save()` runs its statements in
  one transaction instead (RFC-022, amended the same day).
- **D-095, on every SQL engine but SQL Server and Oracle:** a mapper's row must hold each column the table requires, also
  for a record that exists. beta7 ran a plain update and accepted a partial row. The upgrade guide says so.
