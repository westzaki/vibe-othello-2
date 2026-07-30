# Web App and WASM Architecture

## Purpose

The browser app is a single-threaded React client backed by the native engine
compiled to WebAssembly. It is built with Vite, runs engine work in a Web
Worker, and is deployed to GitHub Pages.

The architecture keeps one rule and search implementation in C++. TypeScript
owns asynchronous orchestration and presentation; it must not reimplement
legal moves, flips, pass/terminal rules, evaluation, or move choice.

## Implemented Stack

```text
React App
  -> EngineWorkerClient
  -> typed postMessage request/response protocol
  -> engine.worker.ts
  -> wasm/js/wasmCore.mjs
  -> versioned flat C ABI in wasm/
  -> engine public C++ API
  -> board_core / evaluation / search
```

The current app supports:

* initial position and reset
* legal-move display, checked move application, and checked pass
* separate hash-routed opening, game, and post-game review screens
* a hash-routed settings screen with persistent sound-effects, position-bar,
  and undo toggles
* opening setup draft retention across settings navigation
* local two-player and human-versus-CPU modes
* human Black/White selection with automatic CPU turns and acknowledged passes
* optional undo of the latest local move or latest human move in a CPU game
* prominent undo and resignation actions above the board, with undo gated by its setting
* confirmation before restart or resignation can discard an active game
* ten CPU levels backed by the shared opponent profile set
* optional on-demand coach analysis during the human turn in CPU games
* live absolute-color disc counts and terminal winner display
* Worker-owned per-ply records with move, pass, undo-truncation, and terminal snapshots
* post-game replay with played/recommended markers, progressive bounded analysis,
  deterministic beginner explanations, and up to three important moments
* an optional live position bar backed by the default evaluator
* sequential disc placement/color-change presentation with synthesized Web Audio effects
* synchronized reduced-motion behavior across presentation, audio, and turn timing
* runtime loading of the committed default evaluation artifact
* GitHub Pages builds containing generated WASM and copied evaluation assets

The app uses a plain ESM `WasmCore` implementation shared by Node smokes and
the browser. `apps/web/src/types/wasmCore.d.ts` supplies the app-facing type
declarations. There is no separate TypeScript wrapper implementation.

## Dependency and Ownership Boundaries

### Engine

`engine/` owns board rules, relative position semantics, evaluation, search,
opponent candidate selection, exact endgame behavior, result semantics, and
reusable search sessions. It has no React, Vite, Worker, Emscripten, or
deployment dependency.

### WASM adapter

`wasm/` owns:

* ABI version and status codes
* C-compatible position, query, apply, and search-result structures
* layout-introspection exports used instead of hard-coded JavaScript offsets
* validation and conversion between wire values and engine public types
* opaque evaluation-artifact handles
* in-memory manifest-plus-weights loading
* phase-aware evaluation and bounded best-move search
* bounded opponent move selection using app-supplied engine configuration
* bounded score-ranked root candidate analysis
* easy/normal/hard algorithm presets
* evaluator-owned WASM-profile `SearchSession` state
* opt-in Emscripten module generation and Node smokes
* the Node/browser-neutral `WasmCore` JavaScript wrapper

The adapter links against public engine headers and never duplicates Othello
rules. Generated `.mjs` and `.wasm` files are build outputs, not source files.
The adapter does not own Worker commands, UI policy, static asset URLs, or
deployment behavior.

Each loaded evaluator owns a WASM-profile search session with an 8 MiB TT byte
budget. The power-of-two bucket allocator currently uses 5 MiB of that budget.
Session retention is disabled by default; explicit ABI/JavaScript methods
enable retention and reset it at a game boundary. The Worker enables retention
for the default evaluator, reuses TT, history, and killer state across
sequential CPU turns in one game, and resets the session with the board at an
explicit game reset.

Root analysis creates a fresh WASM-profile session for every request. It never
reads or mutates the evaluator-owned session retained for CPU turns, so asking
the coach cannot clear the game's TT or exchange history/killer ordering state
with later CPU searches. Repeating an analysis also starts from the same empty
search state. The adapter calls the policy-neutral opponent root-analysis API
directly and requests exact-bound reports for every legal candidate; it does
not construct a placeholder CPU difficulty or run difficulty selection.

### Engine Worker

`apps/web/src/workers/engine.worker.ts` is the transport entrypoint. It owns the
Worker message listener and request/response envelope conversion. It does not
own the live engine session, queue requests, or interpret board commands.

The `EngineRuntime` class in `engineWorkerRuntime.ts` owns the serialized
mutation queue, concurrent position-evaluation dispatch, live `WasmCore`,
current position, undo history, loaded default evaluator, per-game random seed,
difficulty profile lookup, authoritative in-memory `GameRecordV1`, and command
dispatch. Every accepted move or pass records engine-produced before/after
snapshots. Undo truncates both live history and the abandoned record suffix;
reset creates a new record identity. The internal
`runtimeAssets.ts` module dynamically imports the generated Emscripten module
using Vite's `BASE_URL` and fetches the default evaluation pointer, manifest,
and weights from the same base. The runtime converts C/WASM results into
serializable domain snapshots and validates a searched move against the
pre-move legal mask before applying it. It has no `postMessage` or Worker-global
dependency, so reset, queue recovery, undo, seed/ply reset, and artifact-load
failure behavior are directly testable with injected loaders and a seed source.

Undo history stores pre-action engine positions and game-ply values. A local
undo restores the position before the latest placed disc and removes later
passes. A CPU-game undo searches backward for the latest placed disc by the
configured human color, thereby removing that move plus later CPU actions and
passes. Restoring history resets the retained search session so future search
state cannot leak backward across the restored position.

The Worker runtime is the only app layer that calls `WasmCore`.

`review/reviewRuntime.ts` owns a separate review job lifecycle. A review Worker
replays the immutable record once from the engine initial position using checked
WASM move/pass operations, validates every recorded position key, then analyzes
eligible moves in order. CPU games analyze human moves; local games analyze
both colors; passes and single-legal-move positions do not start a heavy
search. Each analyzed position uses the existing complete-root adapter, which
creates a fresh search session and cannot mutate the retained CPU session.
Jobs publish partial progress between positions, continue after a per-position
failure, and reject stale review/record identities. Successful results are
cached by record, position, and review-profile identity.

`analysis/positionAnalysis.ts` converts a complete-root WASM result into the
shared app-level `PositionAnalysis` contract. That contract preserves the
position key, side-to-move perspective, score kind, bound, depth, exact flag,
candidate count, and factual one-ply move properties. Coach policy is a
separate adapter over that result; future review or display-evaluation policy
must not be added to the recursive search or board core.

### Worker client and protocol

`protocol.ts` defines the app boundary. Current commands are:

* `init`
* `reset`
* `applyMove`
* `applyPass`
* `undo`, optionally carrying the human color to restore a CPU game to the
  previous human turn
* `cpuMove`, carrying the selected difficulty
* `analyzeCoach`
* `evaluatePosition`
* `getGameRecord`
* `startReview`
* `getReviewStatus`
* `cancelReview`

Each request has an id; each response echoes the id and command. Success
responses carry a `BoardSnapshot` and optionally a CPU move/search summary or
coach analysis. An `evaluatePosition` response instead carries a typed position
evaluation with its own position key. Dedicated responses carry a cloned game
record or review status.
Failure responses carry a user-readable message. `EngineWorkerClient` owns the
Worker and the pending request map and rejects outstanding requests when the
Worker fails or is disposed.

### React UI

The React app uses a hash router for the opening, game, settings, and review
screens. The game-flow provider owns the configuration and completed in-memory
record that cross route boundaries. A direct review URL without a completed
record returns to opening. Entering review replaces the completed game history
entry, so browser Back never remounts a new game and Forward can return to the
same in-memory record. A game route reached while a completed record is still
owned redirects back to review; only the explicit replay action starts a new
game and clears that record. The
game screen's `useGameSession` hook owns Worker lifecycle and game UI state,
and composes the dedicated progression, coach, and position-evaluation hooks.
`usePositionEvaluation.ts` owns position-evaluation loading and failure state,
position-key freshness checks, and the last visible stage used for hysteresis.
The React-independent `gameTurnOrchestrator.ts` owns the
automatic pass/CPU turn scheduler, explicit pass-confirmation wait, CPU reveal
delay, move-feedback wait, and
lifecycle cancellation checks through explicit callbacks. `useCoachRequest.ts`
owns coach request eligibility, exclusive-operation locking, lifecycle checks,
and freshness validation against both returned snapshot and analysis position
keys. Screen components render serializable
`BoardSnapshot` and summary objects only. They do not import the Emscripten
module, inspect pointers, interpret C structs, or calculate engine rule state.

The result dialog reserves its primary review control from its first render.
It stays disabled with preparation copy until the completed record arrives.
When review is ready on the first render it receives initial focus; otherwise
the restart action receives initial focus and later record delivery does not
move focus away from an action the user already selected. Completed-record
delivery is also bound to the terminal position that requested it, so a late
response after undo or restart cannot restore an obsolete review. Review
creates a new Worker after the game Worker is disposed, can replay every
recorded before/after snapshot before analysis finishes, and polls partial
status while remaining interactive. The shared memoized board accepts
purpose-specific played/recommended markers. Review explicitly disables move
feedback, so timeline navigation never creates game animation or sound DOM.

The opening screen stores `coachEnabled` only in CPU-game configuration. The
coach option and controls are absent from local two-player games. Disabling the
option prevents both the controls and coach requests rather than hiding only
the rendered result.

The sound, position-bar, and undo settings are app-level UI state persisted
under browser-local storage keys. All three default to enabled and fail open in
memory when storage is unavailable.
The game-flow provider separately owns an in-memory opening setup draft, the
configuration of an active game, and the completed record selected for review.
Navigating between the opening and settings
routes therefore preserves mode, human color, and CPU level without treating
those unfinished selections as a started game or persisting them across reloads.
Route transitions reset the document scroll position before paint and focus the new
screen's main landmark for keyboard and assistive-technology users. The game screen
uses a side-by-side HUD and board layout on short landscape and wide desktop
viewports; portrait and narrower layouts retain the vertical game flow.
The board compares consecutive snapshots only to identify the newly occupied
square and changed-color squares for presentation; the Worker snapshot remains
the source of truth for which discs actually flipped. Short placement and flip
tones are synthesized with the Web Audio API, so no audio asset is fetched.
After the final color-change animation ends, the board clears the transient
two-face feedback markup and returns the affected discs to their static form.
Before enabling the next turn, applying the next automatic action, or showing a
terminal result, turn orchestration keeps each move snapshot visible through the
computed end of its staggered color-change sequence.
After CPU search returns, orchestration also keeps the pre-move snapshot visible
for 900 ms before revealing and animating the selected move.

An app-level motion-preference provider observes
`(prefers-reduced-motion: reduce)`. Both board presentation and turn
orchestration consume that single value. The board captures the current
preference when it creates a move-feedback object, so preference changes affect
the next move without replacing the active feedback DOM. Reduced motion
collapses color-change and sound staggering to zero and skips the corresponding
feedback wait, while leaving the deliberate CPU reveal delay unchanged. Pass
advancement remains gated by the dialog's OK action in either motion mode.
Turn orchestration reads the latest preference without making it part of the
Worker lifecycle, so changing the media query during a game cannot recreate the
client or reset the current position.
Audio playback separately consumes each active move-feedback object once,
including moves received while sound is disabled. Changing sound or motion
preferences therefore cannot replay feedback for the previous move.

## Boundary Data

The C ABI position is the engine's relative representation:

```text
player bitboard
opponent bitboard
side_to_move
```

The Worker converts that representation into a stable position key, 64-cell
absolute-color array, side to move, legal square indices, `hasLegalMove`,
`isTerminal`, absolute disc counts, and a terminal-only winner. React reorders
square indices only for visual rank-8-to-rank-1 display; engine square identity
remains `a1 = 0`.

Search results exposed to the app currently include chosen move/pass, selected
rank, candidate count, score, score kind, bound, completed depth, nodes, elapsed
milliseconds, stopped, and exact. The score is still the engine's
side-to-move-relative search score. The current UI does not show the search
summary or claim calibrated win probability. The result contract also includes
`probcutEnabled`, which reports effective production-profile selection rather
than whether a cut occurred.

Coach responses adapt the common position analysis into at most two ranked
moves. The strongest move is always present. A second move is comparable only
when score kind, exact bound, and completed depth match and its score gap is at
most two. The common analysis derives factual one-ply properties by calling
WASM board operations on position copies: flipped count, opponent mobility,
corner capture or concession, and forced pass. Review policy separately
requires matching record, position, side-to-move perspective, score kind,
exact bound, completed depth, legal membership, and non-stopped lifecycle
before calculating a score gap. Its Japanese explanation and important-moment
selection are deterministic pure adapters over those checked facts. Neither UI
displays a heuristic score as a calibrated probability. The coach hook compares
both the returned snapshot and analysis position
keys with the requested key, not only the side to move, before accepting a
result.

Position evaluation is intentionally separate from `BoardSnapshot`:

```text
positionKey
perspective: black
sideToMove
occupiedCount
value
kind: heuristic | predictedDiscDiff | exactDiscDiff
```

The current phase-aware evaluator reports non-terminal values as `heuristic`
because reviewed early and middle phases can add the hand-written fallback to
the learned score. Only a future pure disc-difference API may report
`predictedDiscDiff`. Terminal positions report `exactDiscDiff` from absolute
disc counts. React accepts a result only when its position key still matches the
presented board. `sideToMove` and `occupiedCount` let the app-level adapter
identify a single intervening move and apply opening display policy without
parsing the position key or moving UI policy into the Worker.

The position bar maps heuristic output to four stable presentation stages:
`ほぼ互角`, `少し有利`, `有利`, and `かなり有利`. The stateful adapter uses
hysteresis around each boundary. From neutral it enters slight advantage at
absolute display value 5 and returns at 2. Slight becomes advantage at 11 and
returns at 7; advantage becomes strong at 19 and returns at 14. The rules are
symmetric for Black and White and may traverse multiple stages immediately for
a large change. Exact terminal disc differences bypass hysteresis. The adapter
also forces the first four moves to the neutral stage and linearly restores
sensitivity from 9 through 20 occupied squares. This is a conservative display
policy, not statistical calibration. Stage-specific fixed bar widths plus
hysteresis prevent raw score noise inside or near a stage boundary from moving
the meter. CPU games render the same fixed-color value from the human
perspective as `あなた` or `CPU`.

The `usePositionEvaluation` hook retains only the last visible stage for
hysteresis. It requests an evaluation after the session returns to `ready` for
a currently presented human or local-player turn, and for terminal positions.
It does not evaluate the hidden human-move position before CPU search, because
the UI no longer compares adjacent evaluations or renders a move comment,
keeping the bar height stable across turns. The raw heuristic value is
available only in collapsed details and is labeled black-perspective and
uncalibrated. The collapsed-detail slot keeps the same reserved height while the
first request is idle, loading, ready, or failed, preventing evaluation arrival
from moving the action controls or board. Exact results map a Black win to the full Black side of the bar, a
White win to the full White side, and a draw to the midpoint; final disc
difference remains in collapsed details. Neither route claims calibrated win
probability.

## Evaluation Artifact Flow

`data/eval/` is the committed source of truth. Repo-level CMake integration
copies only the current default pointer, selected manifest, and weights into
the ignored Web runtime tree:

```text
apps/web/public/eval/default-artifact.json
apps/web/public/eval/artifacts/<artifact-id>/manifest.json
apps/web/public/eval/artifacts/<artifact-id>/weights.bin
```

When CPU play, coach analysis, or the position bar needs evaluation, the Worker:

1. fetches `${BASE_URL}eval/default-artifact.json`
2. resolves `artifact_manifest` relative to that URL
3. resolves `weights_file` relative to the manifest URL
4. fetches manifest text and weight bytes
5. passes both to `WasmCore.loadEvaluationArtifact()`

Board commands stay on the serialized mutation queue and return snapshots
without loading the artifact. The separate `evaluatePosition` command captures
the current immutable position before awaiting artifact loading and runs outside
that queue, so a pending 9.7 MB weights fetch cannot block local moves. The
`usePositionEvaluation` hook tracks evaluation loading/failure independently
from game state and ignores stale position keys. When the bar is disabled, no
evaluation request is sent.
CPU search and coach analysis still load the artifact because their requested
behavior depends on it.

The C++ in-memory loader performs the same runtime compatibility and checksum
checks as the filesystem loader. Missing or invalid assets fail CPU search or
coach analysis visibly. A position-bar failure leaves the board ready and
interactive and renders a non-blocking unavailable state; the Worker does not
silently substitute static evaluation.

## Browser Search Policy

`data/opponent/difficulty-v1.json` defines exactly ten ordered play profiles.
The Web app validates and imports this file at build time, while the native
difficulty Arena reads the same file. The Worker passes the selected profile's
engine configuration to WASM; it does not maintain a second switch statement
for levels.

All playable levels request the `normal` preset with:

```text
max depth: 5
max nodes: 0
max time: 150 ms safety bound
exact-score root solve: disabled for levels 1-9; 13 empties for level 10
```

The engine analyzes every legal root move and sorts the completed candidates by
score. Levels raise the configured probability of selecting rank one from 100
through 1,000 permille. At the same time, the chance of promoting a legal corner
falls from 1,000 to 0 permille, and the chance of ranking non-best candidates by
immediate flips falls from 1,000 to 0 permille. When neither preference changes
the choice, non-best candidates use descending triangular weights by search
rank. Level 1 is therefore corner-first and greedily values visible captures;
level 10 always uses search rank one and, from thirteen empties, saves the
completed depth-five result before attempting a best-only exact-score root
solve with the remaining part of the same 150 ms budget. A fresh game seed plus
ply makes probabilistic choices varied across games and reproducible within
native measurements.

The separate `analysis_profiles.coach` entry has a wider 500,000-node/1500 ms
hard search. It powers an explicit coach-button request and is not available as
a play level, keeping full analysis headroom out of ordinary CPU turns. Coach
controls appear only when coach mode was enabled for a human-versus-CPU game.
The strongest move is always shown; rank two is shown only when both root
reports have matching score kinds, exact bounds, and completed depth and their
engine-score gap is at most two. The score-gap rule compares candidates from
one search and is not presented as win probability.

Post-game review uses a separate `normal` profile with depth 4, 100,000 nodes,
100 ms, and root exact solving disabled. Complete-root analysis requests all
legal candidates so the played move is available even when it is last in
engine order. The finite profile favors whole-game responsiveness and cannot
enter level 10's 13-empty exact/fallback path. Passes and forced moves are
handled from replayed engine facts without search.

`normal` and `hard` enable PVS, aspiration, IID, midgame/endgame TT, TT/history/
killer ordering, depth-gated internal mobility ordering, and parity ordering.
They can select the fail-closed production Multi-ProbCut profile only for the
exact reviewed evaluator, artifact, weights checksum, score scale,
trained-phase mask, fallback-additive phase boundary, move-search mode, and
matching 8-empty internal handoff identity. The level-10 13-empty and coach
14-empty root policies are position-aware: roots above their configured
threshold retain production MPC, while roots at or below it clear MPC before
direct exact solving and report `probcutEnabled = false`. `normal` and `hard`
currently differ through caller-supplied limits rather than algorithm flags.
`easy`, the legacy search API, and identity mismatch keep Multi-ProbCut
disabled.

Limits remain independent from presets. The ABI requires a node or time limit when
exact root search is enabled because exact root solving ignores `max_depth`.
Time stopping is cooperative and may overshoot slightly.
Opponent requests additionally require `max_depth >= 1`; the more general
best-move APIs retain their existing node-only and time-only behavior.

A long synchronous WASM search cannot consume a normal queued `postMessage`
until control returns to the Worker event loop. The current design therefore
relies on bounded C++ limits and does not promise interactive cancellation.

## Build and Deployment

The normal native build compiles and tests the C ABI adapter without requiring
Node or Emscripten. Emscripten module generation is opt-in with
`VIBE_OTHELLO_BUILD_WASM_MODULE=ON`.

Repo-level CMake targets copy generated runtime files into the app:

* `vibe_othello_copy_web_wasm_assets`
* `vibe_othello_copy_web_eval_artifact_assets`

Vite aliases `@vibe-othello/wasm-core` to `wasm/js/wasmCore.mjs`, uses the
repository Pages base `/vibe-othello-2/`, and emits `apps/web/dist`.

`.github/workflows/pages.yml` runs on pushes to `main` and manual dispatch. It
builds and tests the Emscripten module, copies WASM and evaluation assets,
typechecks and builds the app, checks the Pages artifact contents, and deploys
`apps/web/dist`. Pull requests do not deploy.

## Verification

The implemented boundaries are checked at several levels:

* native C ABI tests compare adapter behavior with engine board/search behavior
* engine opponent tests cover deterministic legal selection and invalid policy
* the paired native difficulty Arena measures adjacent or all 45 level pairs
* Emscripten Node smokes load the generated module and exercise raw ABI calls
* `WasmCore` Node smokes cover board operations, artifact loading, evaluation,
  and bounded search
* Web unit tests exercise runtime queue/reset/seed/artifact behavior without a
  Worker, record/undo/reset contracts, review replay/progress/cancellation and
  comparison policy, automatic turn scheduling without React, and coach
  freshness through its dedicated hook
* Web CI typechecks and builds React/Vite with generated runtime assets
* Pages CI verifies the output contains the module, WASM binary, and a complete
  copied default artifact

Detailed native-versus-WASM position/search parity and a browser interaction
smoke are not yet implemented.

## Current Limitations

The browser app has no dedicated result route, persisted/reloadable board
history, evaluator-feature attribution, opening book, hard in-search
cancellation, threaded WASM, or browser pthread support. A direct or reloaded
game route has no persistent position and returns to the opening screen; the
same applies to review after reload because V1 records are memory-only. The UI
and profiles make no Elo or production-strength claim.

Threaded WASM would require a separate design for shared state and hosting
headers. Review policy remains an app-level adapter over authoritative board
history and search results, not board core, recursive search, or evaluator hot
paths. V1 does not persist records, show an advantage graph, or add opening-book
explanations. A future advantage timeline must retain the typed evaluation kind
and fixed-color perspective for every ply. The
opening-confidence rule is also only a conservative temporary display policy; a
future phase-calibrated display score should replace it without changing
recursive evaluation. Raw search scores must not be labeled as win probability
without calibration.

## Change Checklist

When changing this boundary:

* update `wasm/README.md` for C ABI or wrapper behavior
* update `apps/web/README.md` for user-visible development or runtime behavior
* update `docs/repository-layout.md` if ownership moves
* update the C ABI version/layout checks when a wire structure changes
* keep generated WASM, copied evaluation files, and `dist/` out of git
* add boundary tests, or state why a relevant layer could not be tested
