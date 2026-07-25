# Vibe Othello WASM Adapter

`wasm/` is the top-level adapter layer for browser/WASM-facing engine
boundaries.

This directory currently contains a native-buildable C ABI adapter for the board
core, an opt-in Emscripten module target for that same adapter, and a minimal
plain ESM JavaScript wrapper around the generated module. It links against the
engine public C++ API and does not duplicate Othello rules.

The current adapter exposes:

* ABI version query
* initial position
* position query for legal moves, legal-move availability, and terminal state
* checked move application
* checked pass application
* loading an evaluation artifact from manifest text plus weights bytes
* side-to-move-relative phase-aware position evaluation through the loaded artifact
* legacy bounded best-move search through the same phase-aware artifact evaluator
* preset-based bounded best-move search with independent depth/node/time limits
* deterministic bounded opponent move selection from search and selection config
* bounded complete-root analysis with score-ranked candidate output
* ABI layout introspection for the C structs read by JavaScript

The plain JavaScript wrapper lives in `wasm/js/wasmCore.mjs`. It converts the raw
C ABI memory layout into small domain objects such as:

```js
{
  player: 0n,
  opponent: 0n,
  sideToMove: "black",
}
```

The wrapper is intentionally Node/browser-neutral and uses the exported layout
introspection functions instead of hardcoded struct offsets.

Evaluation artifact ownership is explicit:

```js
const artifact = core.loadEvaluationArtifact(manifestText, weightsBytes);
try {
  const score = artifact.evaluatePosition(position);
  const result = artifact.searchBestMove(position, { maxDepth: 1 });
  const normal = artifact.searchBestMoveWithPreset(
    position,
    { maxDepth: 64, maxTimeMs: 500 },
    "normal",
    14,
  );
  const opponent = artifact.chooseOpponentMove(
    position,
    {
      limits: { maxDepth: 5, maxTimeMs: 150 },
      preset: "normal",
      exactEndgameEmpties: 0,
      bestMoveProbabilityPermille: 650,
      candidateRankLimit: 0,
      candidatePercentPermille: 1000,
      cornerPreference: "probabilistic",
      cornerPreferencePermille: 650,
      flipCountPreferencePermille: 400,
    },
    123n,
    0,
  );
  const analysis = artifact.analyzeRootMoves(
    position,
    {
      limits: { maxDepth: 64, maxNodes: 500_000, maxTimeMs: 1500 },
      preset: "hard",
      exactEndgameEmpties: 14,
    },
    2,
  );
} finally {
  artifact.free();
}
```

Search requests must be bounded with `maxDepth`, `maxNodes`, or `maxTimeMs`.
The WASM path does not support infinite search, advanced cancellation, threaded
WASM, or browser pthreads.

`searchBestMove()` preserves the legacy C ABI behavior, which uses empty
`SearchOptions`. `searchBestMoveWithPreset()` exposes only `easy`, `normal`,
and `hard` algorithm presets instead of individual search internals. Limits are
always caller-provided; `normal` and `hard` currently enable the same algorithm
set, while callers choose wider limits for hard play. A nonzero final argument
enables exact-score endgame search at or below that empty-square threshold and
requires `maxNodes` or `maxTimeMs`: exact root search intentionally ignores a
depth limit. For `normal` and `hard`, internal midgame-leaf handoff remains
capped at eight empties even when this root threshold is wider.

`normal` and `hard` select the checked-in Multi-ProbCut profile only when the
loaded evaluator family, artifact ID, weights checksum, score scale,
trained-phase mask, fallback-additive phase boundary, move-search mode, and
matching 8-empty internal exact handoff all match its reviewed identity. A
wider root threshold keeps Multi-ProbCut while the root is above that threshold;
at or below it, the adapter clears Multi-ProbCut before direct exact solving
and reports `probcutEnabled = false`.
The speed-gated production schedule tries threshold-directed `7:3` and then
`7:4` null-window probes in the reviewed phase 2, 3, 4, 6, 7, 9, and 10
domains, with a 20% cumulative shallow-search ceiling. `easy`, the legacy API,
nonmatching artifacts, and other internal exact thresholds remain disabled.
Search results expose the position-aware effective selection as
`probcutEnabled`. They also preserve `scoreKind` and `bound`, allowing callers
to distinguish heuristic, exact-disc-difference, and bounded results before
applying display or review policy.

`chooseOpponentMove()` forwards policy scalars to `engine/opponent`. The engine
requires a complete legal root candidate set before sampling and otherwise
falls back to the search best move. The supplied 64-bit game seed and ply make
the selected rank reproducible; the adapter does not own named UI levels or
profile JSON. The wrapper uses opponent-policy C ABI v2, which adds explicit
corner-promotion and immediate-flip probabilities. C ABI v1 remains available
for compatibility with the prior searched-best-corner behavior. Unlike the
general best-move search methods, opponent search requires `maxDepth >= 1`; a
node-only or time-only depth-zero request is rejected because it cannot produce
ranked legal root candidates.

`analyzeRootMoves()` runs the same complete-root search policy without applying
a move. It returns up to the caller-requested number of candidates in
descending score order, including each move's completed depth, exact flag, and
bound. Each candidate also preserves its score kind. Analysis requires
`maxDepth >= 1`; incomplete root candidate sets fail instead of presenting a
partial ranking. Every analysis request uses a fresh WASM-profile search
session and does not read or mutate the evaluator-owned session used by normal
and opponent searches. This keeps analysis repeatable and prevents it from
changing later CPU search ordering or TT contents.

Each loaded evaluator owns a WASM-profile search session with an 8 MiB
transposition-table byte budget. The power-of-two bucket allocator currently
uses 5 MiB of that budget. This reduces late-game collisions while keeping the
allocation bounded per loaded evaluator.

`VIBE_OTHELLO_ENABLE_PRODUCTION_PROBCUT=OFF` is the build-time rollback switch.
It defaults to `ON` for native and Emscripten builds. Low-level profile knobs are
not exposed as browser options.

## Native adapter build

The normal repository build compiles the C ABI adapter as a native static
library and runs the native adapter tests through CTest. It does not require
Node or Emscripten.

```sh
cmake -S . -B build
cmake --build build
ctest --test-dir build --output-on-failure
```

## Opt-in Emscripten module build

The Emscripten module is off by default. Build it explicitly with
`VIBE_OTHELLO_BUILD_WASM_MODULE=ON` from an Emscripten CMake environment.

```sh
emcmake cmake -S . -B build-wasm -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON -DVIBE_OTHELLO_BUILD_WASM_MODULE=ON
cmake --build build-wasm --target vibe_othello_wasm_module
ctest --test-dir build-wasm --output-on-failure
```

The module target emits an ES module `.mjs` file and companion `.wasm` file in
the build tree. These generated files are build artifacts and must not be
committed to git.

`wasm/` owns producing the generated module only. App-specific runtime asset
copying is repo-level CMake integration.

To run the browser app locally with the generated runtime assets, use the
repo-level copy target:

```sh
cmake --build build-wasm --target vibe_othello_copy_web_wasm_assets
```

This target copies:

```text
build-wasm/wasm/vibe_othello_wasm_module.mjs
build-wasm/wasm/vibe_othello_wasm_module.wasm
```

into:

```text
apps/web/public/wasm/
```

When Node is available, CTest runs `wasm/smoke/check_wasm_module.mjs` and
`wasm/smoke/check_wasm_core.mjs` against the generated module. The first smoke
checks raw module loading and C ABI calls. The second smoke checks the plain ESM
`WasmCore` wrapper, including committed evaluation artifact loading,
position evaluation, and a tiny bounded best-move search.

To run the Emscripten smokes through CTest:

```sh
ctest --test-dir build-wasm --output-on-failure
```

This directory does not currently contain:

* generated `.wasm` or `.mjs` runtime output
* TypeScript wrappers
* Web Worker protocol code
* React, Vite, or `apps/web`
* app-specific runtime asset copying
* GitHub Pages deployment workflow
* Worker fetching from `/eval/default-artifact.json`
* React CPU opponent UI or automatic CPU moves

The native default CMake build must keep working without Node or Emscripten.
Browser Worker, React, Vite, GitHub Pages, artifact fetching, and CPU-opponent
integration live under `apps/web`; this adapter remains their engine-facing ABI
boundary. A TypeScript wrapper is still deferred.

`engine/` must not depend on this directory.
