---
name: aot-compilation
description: "AOT compilation (RFC-019): compiled DTO normalizers behind WAFFLE_AOT=1, the in-memory RouteTrie; the compiled container is deprecated, removed at RC1"
when_to_use: >-
  The WAFFLE_AOT=1 fast path or its fallback, serializer:compile artefacts, the RouteTrie and its
  parity with the sequential matcher, the deprecated compiled container (container:compile,
  route:compile, CompiledContainerLoader) and its removal at RC1, "should we compile X?", AOT-01..04.
---

## What I do
I maintain what Waffle compiles ahead of time (RFC-019, amended 2026-12-28) and the rule behind it: compile what
**each request** repeats, never what a worker does once. A resident worker resolves its services and its routes once in
its life, so compiling them saves nothing worth an artefact that can go stale. See `[[api-surface]]`,
`[[contracts-first]]`, `[[worker-safety]]`, `[[benchmark-gate]]`.

## State
| Artefact | Where | State |
|---|---|---|
| DTO normalizers (`[API-02]`) | `serializer`: `Compiler\NormalizerCompiler`, `serializer:compile`, `Normalizer\CompiledNormalizerLoader` | **Supported**, loaded with `WAFFLE_AOT=1` |
| `RouteTrie` (AOT-02, AOT-03) | `routing/src/Trie/RouteTrie.php`, `build()` and `match()` | **Supported**: `Router::boot()` builds it in memory; no file, no flag |
| Compiled container (AOT-01, AOT-04) | contracts' `CompilableContainerInterface` and `CompiledContainerInterface`; console's `ContainerCompiler` and `container:compile`; `Container::classDefinitions()` and `memoise()`; `SecureContainer::classDefinitions()`; waffle's `CompiledContainerLoader` | **Deprecated** in beta8, removed in `1.0.0-RC1` |
| Route export | `route:compile`; `RouteTrie::FORMAT`, `toArray()`, `fromArray()`, `isCompatible()`; `TrieArtifact`; `IncompatibleRouteTrieException` | **Deprecated** in beta8, removed in `1.0.0-RC1` |

Why the last two go: behind the `SecureContainer` the kernel boots with, the compiled container handed every service back
to the runtime container, and no router read the exported table. Decided by the maintainer on 2026-12-28. Do not extend
either, and do not wire them into an app again.

## Invariants that MUST hold
**Compiled normalizers**
- The compiled and the interpreted paths give the same output, byte for byte, and refuse the same payloads with the same
  words: both run their checks through `Normalizer\Payload`. The generated code is pinned by golden files and passes Mago.
- `WAFFLE_AOT` on (`1`, `true`, `on`, `yes`) and a build that loads: the compiled index serves, with the interpreted
  provider behind it for a DTO the build missed. Anything else: the interpreted provider, with a warning that says why.
- The loader requires only the files the manifest names, each matching its SHA-256. Outside `dev` and `test` it refuses
  a build that the worker can write.
- There is **no check against the current code**: a successful load warns that the build must be compiled again after any
  change to a DTO. Compile in the image build, never by hand.

**RouteTrie**
- **Priority parity (AOT-02):** it does NOT hardcode "static beats dynamic". Each route is tagged with its index in the
  priority-sorted list; the lookup collects ALL path-matching candidates from every branch, then sorts them by that
  index, so its winner is the sequential matcher's. 405 handling and HEAD/OPTIONS are the same too.
- **Root catch-all (AOT-03):** a root-mounted `/{path:.*}` matches `/`: the catch-all is evaluated at every node,
  including when the path is exhausted.

**Until RC1, the compiled container still works**
- The compiled graph is identical to the runtime graph (`ContainerCompilerTest`), and any miss returns the runtime
  container unchanged. No artefact is the normal case, since the same flag serves the normalizers: a debug line.
- A container compiled by beta7 declares `get(): mixed` and is a fatal error to load, not a fallback.

## Removal at RC1 (`[RC-02]`)
`contracts/BC-POLICY.md` §8.2 lists what goes. **`CompiledContainerLoader` carries no deprecation marker**, because the
kernel builds it: remove it by name, with its call in `AbstractKernel::configure()` and the
`waffle.paths.compiled_container` key. `WAFFLE_AOT` stays.

## Compile
```bash
docker exec -w /waffle-commons/workspace waffle-dev php bin/waffle serializer:compile --source=app   # → var/cache/serializer
```
Use the `php` CLI (the command runs `php -l`). The skeleton wires no serializer; the workspace's production image
compiles its own (`workspace/docker/prod/Dockerfile`).

## Gate
A new artefact needs a benchmark first (`[[benchmark-gate]]`): what each request costs without it, on the production image
and through the kernel, not the class alone. The compiled container shipped without that record. Definition of done
unchanged: `wfl dod` per component.
