---
name: reactive-broadcast
description: "Deprecated #[Broadcast] write-hook broadcast (REACTIVE-01): no-go 2026-12-05, removed at RC1; real-time push via explicit events until the 1.1 hub design"
when_to_use: >-
  #[Broadcast], RequestBroadcastBuffer, BroadcastFlushListener, SseBroadcastTransport, MutationRecord,
  REACTIVE-01 or SPK-02; a request for real-time / SSE / Mercure push; a bug in the deprecated surface
  before RC1; its removal at RC1 ([RC-02]).
---

## What I do
I hold the reactive broadcast surface that v1.0 drops: a `#[Broadcast]` property whose `set` hook records a
`MutationRecord` into a request-scoped buffer, flushed over SSE after the response. It is deprecated since
`0.1.0-beta8` and deleted in `1.0.0-RC1`. Until then I keep it as shipped, answer real-time requests with what
v1.0 offers, and carry its removal. See `[[api-freeze]]` (deprecations), `[[rc-certification]]` (`[RC-02]`),
`[[worker-safety]]`, `[[async-concurrency]]`.

## The verdict
`[SPK-02]`, decided by the maintainer on 2026-12-05: **no-go**. A product call: the written go bar was met, but
no subscriber was ever served, and a symbol added in 1.1 costs nothing while one removed after the tag waits for
2.0. The record: `project_system/Logs/BC_Ledger_Beta8.md` (D-127 to D-132, §10), `Roadmap_Post_v1.md` §2 (a
hub-tested design, a 1.1 candidate), the non-goals of `Roadmap_v1_Master.md`, and RFC-015 §3.3 (the Mercure hub
wrapper, not in v1.0). The design began as `Roadmap_Beta5.md` `[REACTIVE-01]`.

## A request for real-time push
Real-time push is a v1.0 non-goal, and the freeze admits no new capability. Give the deprecation's own answer:
the application dispatches an explicit event through the PSR-14 dispatcher, and its listener does the push. The
1.1 candidate covers anything more. The surface stays exactly as shipped, bug fixes only: the template demos and
the three documentation pages left in beta8, and nothing new builds on it.

## The deprecated surface, until `1.0.0-RC1`
Each docblock reads "deprecated since 0.1.0-beta8 … removed in 1.0.0-RC1". The contract symbols carry
`@deprecated` docblocks, since the native `#[\Deprecated]` is fatal on a class or an interface.
- contracts: `contracts/src/Reactive/Attribute/Broadcast.php`, `contracts/src/Reactive/BroadcastBufferInterface.php`,
  `contracts/src/Reactive/BroadcastTransportInterface.php`, `contracts/src/Reactive/MutationRecord.php`.
  `MutationRecord::$value` keeps its native `mixed` through beta8 and leaves with the class, so v1.0 has none.
- waffle: `waffle/src/Reactive/RequestBroadcastBuffer.php`, `waffle/src/Reactive/Sse/SseBroadcastTransport.php`,
  `waffle/src/Event/Listener/BroadcastFlushListener.php`.
- tests: `contracts/tests/src/Reactive/` (its `ReactiveDeprecationTest` checks each contract symbol's
  deprecation text), `waffle/tests/src/Reactive/` (with the `BroadcastArticle` fixture) and
  `waffle/tests/src/Event/Listener/BroadcastFlushListenerTest.php`.

## Invariants while the code lives
The regression guards for a bug fix before RC1:
- **No I/O in the `set` hook:** it only calls `$this->buffer?->record(new MutationRecord(...))`; the push
  happens in the finish-request flush.
- **Hooked DTO shape:** a broadcast DTO is a `final class` with `public private(set)` hooked properties
  (hooked properties cannot be `readonly`). The buffer is attached after construction, so the constructor's
  assignment is not broadcast.
- **Direct `ResettableInterface`:** `RequestBroadcastBuffer` declares
  `implements BroadcastBufferInterface, ResettableInterface` itself, for igor's shallow scan; `drain()`
  snapshots then clears, `reset()` empties.
- **Contained teardown:** `BroadcastFlushListener` drains on `TerminateEvent`; a transport that throws is logged
  and swallowed, as `DeferredTaskFlushListener` does, since the response is already sent.
- **SSE framing:** `SseBroadcastTransport::frame()` passes the channel through `sanitizeChannel()`, which strips
  every C0 control character and DEL (`preg_replace('/[\x00-\x1F\x7F]/', '', $channel)`) before the `event:`
  line is written, so a channel cannot add a field. The payload is JSON-encoded; a value that cannot encode becomes `{}`.

Gate each touched component with `wfl dod <component>`.

## The removal at RC1 (`[RC-02]`)
One change per repository, after the beta8 tag:
1. contracts: delete `contracts/src/Reactive/` and `contracts/tests/src/Reactive/`; drop the Reactive rows and the
   `MutationRecord::$value` line from `contracts/BC-POLICY.md`; a CHANGELOG `### Removed` entry.
2. waffle: delete the three classes, their tests and the fixture; a CHANGELOG `### Removed` entry.
3. documentation: the deprecation notes in `documentation/reference/index.md`, `documentation/reference/async.md`
   and `documentation/README.md` say "removed in 1.0.0-RC1"; make them past tense.
4. Search the tree for `Broadcast`, `MutationRecord` and `Reactive\`, the template apps, the Academy and the
   gateway included: nothing is left, and each passes against the post-removal tree (`[RC-02]`'s criterion).
5. Retire this skill in the same change: delete its directory, its row in `docs/reference/claude-skills.md` and
   the `[[reactive-broadcast]]` link in `async-concurrency`. `wfl ai:check` flags this file's paths once they
   are gone.
