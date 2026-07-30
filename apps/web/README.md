# Vibe Othello Web

This is the browser app for Vibe Othello.

The app uses React + Vite + TypeScript for UI and talks to the engine through a
Web Worker. React code consumes serializable worker snapshots only. It does not
import the Emscripten module, call `WasmCore` directly, or manipulate WASM
memory.

The app has separate opening and game screens connected with hash-based routing
that works on GitHub Pages. The opening screen supports local two-player games
and CPU games. CPU games let the human select Black or White and choose one of
ten gradual levels. A settings screen opened from the opening screen controls
move sound effects, the in-game position-evaluation bar, and whether undo is
available, and persists all three choices in browser local storage. The UI keeps
setup, turn, score, and action
state in visual controls and removes duplicated instructional copy from the
main play flow. Setup selections remain intact while visiting that settings
route. The game screen
applies checked legal moves, asks the user to acknowledge a required pass before
advancing the turn,
automatically plays every CPU turn, animates a placed disc landing and captured
discs popping into their new color with synchronized synthesized sound effects,
waits for each color-change sequence before enabling the next turn or showing
the result, holds a completed CPU choice briefly before revealing its move,
overlays transient preparation and CPU-thinking feedback without moving the
board, keeps a clear in-board pass dialog visible until its OK button is pressed, and
opens a game-style result overlay with the winner and final disc count when the
engine reports a terminal position. The pass dialog makes the rest of the game
temporarily inert. Restart asks for confirmation after play has begun, and
resignation always asks for confirmation, so an accidental tap cannot discard the
active game. Route changes return scroll and keyboard focus to the top of the next
screen. On short landscape screens, the HUD and board switch to
a compact side-by-side layout; wide desktop game screens use the same game-like
HUD/board split so the full board remains visible without horizontal overflow.
When the operating system requests reduced motion,
subsequent moves remove the color-change stagger and its gameplay wait together.
Changing that preference does not restart the active game or replay the current
move's animation or sounds.
When undo is enabled, local games restore the position before the latest placed
disc. CPU games restore the position before the human's latest move, discarding
the following CPU move and intervening passes so play resumes on the human turn.
The game screen presents undo as a prominent text action directly above the
board only while that setting is enabled, and always presents a matching
resignation action that returns to game setup.
CPU setup also has a coach-mode switch. When enabled, the human can explicitly
ask the stronger analysis profile for the best move, a genuinely close second
candidate when one is comparable, and short factual reasons. Coach controls are
not shown in local two-player games.

After a natural terminal result, the primary result action opens
`#/review`. The Worker-owned in-memory record contains every human, CPU, local,
and pass action with engine-produced before/after snapshots. Review can replay
the whole game immediately while a separate Worker analyzes completed
positions in the background. CPU games analyze human moves; local games analyze
both colors. The screen marks played and recommended squares, explains checked
facts in short non-judgmental Japanese, and links up to three important
moments. Passes, forced moves, unavailable comparisons, and per-position
failures remain replayable. Records are intentionally not persisted across
reloads in V1.

When enabled, the position-evaluation bar loads the same reviewed default
artifact used by CPU play in separate requests around presented board states.
Board setup and legal moves never wait for those optional requests; loading or
evaluation failure leaves only the bar unavailable. Non-terminal phase-aware
output is adapted into `ほぼ互角`, `少し有利`, `有利`, and `かなり有利`
stages. Different rising and falling thresholds keep small boundary noise from
moving the bar back and forth. CPU games name the sides as `あなた` and `CPU`,
and the bar updates only for positions currently presented for a player to act
or for a terminal result. It omits per-move commentary, keeping its height
stable across turns. The collapsed detail row also reserves its height while the
first evaluation is loading, so its arrival does not move the controls or board.
The first four moves stay centered, and display
sensitivity then increases gradually through 20 occupied squares so uncalibrated
opening-phase changes do not dominate the UI. The raw engine value is available
only in the collapsed details and is explicitly labeled uncalibrated. Terminal
results map Black wins to 100%, White wins to 0%, and draws to 50%; the final
disc difference remains available in details. Disabling the setting omits
position-evaluation requests entirely.

React owns screen routing, game configuration, asynchronous turn orchestration,
and presentation. The current game state stays local to the game screen and is
not encoded in router state. Reloading or directly opening the game route without
an active configuration returns to the opening screen.

## Runtime WASM assets

The Worker loads generated Emscripten runtime assets from:

```text
apps/web/public/wasm/vibe_othello_wasm_module.mjs
apps/web/public/wasm/vibe_othello_wasm_module.wasm
```

These files are generated build artifacts and are not committed to git.

Build the module from an Emscripten CMake environment:

```sh
emcmake cmake -S . -B build-wasm -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON -DVIBE_OTHELLO_BUILD_WASM_MODULE=ON
cmake --build build-wasm --target vibe_othello_wasm_module
cmake --build build-wasm --target vibe_othello_copy_web_wasm_assets
```

The copy target places the generated `.mjs` and `.wasm` files from the build
tree into `apps/web/public/wasm/`.

If the files are missing, the Vite build still works, but browser runtime engine
initialization reports a readable error.

## Runtime evaluation artifact assets

The committed default evaluation artifact can be copied from `data/eval/` into:

```text
apps/web/public/eval/default-artifact.json
apps/web/public/eval/artifacts/<artifact-id>/manifest.json
apps/web/public/eval/artifacts/<artifact-id>/weights.bin
```

`data/eval/` remains the source of truth. `apps/web/public/eval/` is only an
ignored runtime asset directory for local browser runs, Web CI, and GitHub
Pages builds.

Copy the current default artifact with:

```sh
cmake --build build-wasm --target vibe_othello_copy_web_eval_artifact_assets
```

The Worker fetches the default pointer from
`${BASE_URL}eval/default-artifact.json`, resolves the manifest and `weights.bin`
from that static path, loads the bytes through `WasmCore.loadEvaluationArtifact()`,
and uses the loaded artifact for CPU moves and the optional position-evaluation
bar.

The browser imports the ten play profiles from
`data/opponent/difficulty-v1.json`. Every level uses the same bounded depth-5
analysis and 150 ms safety limit. Level 1 always promotes an available corner;
when it makes a non-best choice, it orders the eligible alternatives by how
many discs they flip immediately. As the level rises, corner and flip-count
preference fall while search-best probability rises. Level 10 ignores both
human-style preferences, always selects the bounded search's best move, and
from thirteen empty squares attempts a best-only exact-score root solve after
saving the completed depth-five result as a same-budget fallback. Lower levels
keep exact root solving disabled. The separate coach analysis profile is not
exposed as a play level.
Its result is adapted from a reusable position-analysis contract that preserves
a stable position key, side-to-move perspective, score kind, bound, and
completed depth. The UI never presents the raw score as calibrated win
probability.

The Worker retains the evaluator-owned search session across sequential CPU
turns in one game, reusing transposition-table, history, and killer state. A
game reset clears that state together with the board. There is no hard search
cancellation inside a synchronous WASM search, threaded WASM, dedicated result
route, record persistence, or production-strength claim yet. Review uses a
separate finite depth-4, 100,000-node, 100-ms profile with exact root solving
disabled. Each analyzed position receives fresh search state and does not alter
CPU play or coach sessions; cancellation is cooperative between positions.

## GitHub Pages deployment

The repository has a dedicated GitHub Pages workflow at
`.github/workflows/pages.yml`. It runs on pushes to `main` and
`workflow_dispatch`; it does not deploy pull requests.

The workflow builds the Emscripten runtime module, copies the generated runtime
assets into `apps/web/public/wasm/`, copies the committed default evaluation
artifact into `apps/web/public/eval/`, builds the Vite app, uploads
`apps/web/dist` as a Pages artifact, and deploys it to GitHub Pages.

The generated `.mjs` and `.wasm` runtime files, copied eval payloads under
`apps/web/public/eval/`, and `apps/web/dist/` remain build artifacts and are not
committed to git. Repository Pages settings must use GitHub Actions as the Pages
source. After merge and a successful Pages workflow, the expected public URL is:

```text
https://westzaki.github.io/vibe-othello-2/
```

## Development

```sh
npm ci
npm run dev
npm test
npm run typecheck
npm run build
```
