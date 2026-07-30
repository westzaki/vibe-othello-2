# Opponent Difficulty Architecture

## Purpose

Playable CPU strength is a versioned engine policy, not a collection of UI
timeouts. The policy provides ten gradual play levels while keeping a stronger
analysis profile in reserve for a future coach.

## Ownership

`engine/opponent` exposes root analysis and difficulty selection as separate
operations above `search`. `analyze_root` owns search-option construction and
full-root candidate validation, and returns a policy-neutral analysis with the
search result, candidate completeness, exact-bound coverage, and ProbCut state.
`select_move` consumes that immutable result plus a selection profile and
caller-owned random key; one analysis may therefore be reused across multiple
difficulty policies without another search. `choose_move` remains the CPU-turn
convenience composition of those operations.

Difficulty selection owns deterministic human-style preference resolution and
rank-weighted move selection. If an analysis does not report every legal root
candidate, or a non-best policy receives candidates without exact bounds,
selection fails closed to the search best move instead of sampling unsafe
reports.

For `choose_move`, deterministic best-move, corner-preference, and
immediate-flip-preference draws are resolved before analysis because their
inputs only depend on the legal candidate mask, configuration, and caller-owned
key. When the result is known to remain rank one, search uses single-PV
reporting. Midgame search still visits every legal root move, but non-best
siblings may keep bounds instead of being re-searched solely to publish exact
scores. Before best-only exact root search, the engine completes the normal
depth-five iterative search and spends only the remaining node/time budget on
the solve. A completed exact root move takes precedence; otherwise the bounded
depth-five move remains available. An explicit `analyze_root` call, a forced
corner, or a non-best draw retains exact all-root reporting. The fast path is
disabled when normalized ProbCut has a calibrated depth reachable below the
requested root depth, because a selective scout bound may require the
full-window root re-search to correct a false cut. A configured profile whose
shallow root limit cannot reach any such depth remains on the fast path.

`data/opponent/difficulty-v1.json` is the shared profile source. The Web app
loads its labels and engine parameters at build time; the native difficulty
Arena loads the same file at runtime. React only selects a level. The Worker
supplies a fresh game seed and ply, and the WASM adapter forwards the scalar
configuration to the engine policy.

The engine does not parse application JSON or own Japanese labels. The app
does not reproduce candidate ranking or random move selection.

## Play Ladder

All ten play levels use the same bounded depth-5 analysis. This deliberately
removes search-depth and latency cliffs from adjacent levels. Strength and play
style interpolate through three profile values:

* search-best probability rises from 100 to 1,000 permille;
* legal-corner promotion falls from 1,000 to 0 permille;
* immediate-flip preference on non-best draws falls from 1,000 to 0 permille.

If corner promotion resolves and at least one legal corner exists, the engine
selects the highest search-ranked corner. Otherwise, the search-best draw or a
descending triangular draw over the eligible non-best ranks applies. When
immediate-flip preference resolves for a non-best draw, those eligible non-best
moves are reordered by discs flipped now, with search rank as the stable tie
breaker. The rank cap and percentile are still defined by search rank, so a
human-style preference cannot promote an arbitrary move from outside the
configured eligible set.

Level 1 therefore always takes an available corner and otherwise treats a
large immediate capture as attractive. Those visible beginner heuristics fade
level by level while the search-best rate rises. Level 10 has both preferences
disabled, always chooses the best move found by the bounded play search, and
from thirteen empties attempts a best-only exact-score root solve after saving
the completed depth-five result as its same-budget fallback. Lower levels keep
exact root solving disabled.

`analysis_profiles.coach` is not a playable level and is not exposed by the
opening screen. It may be used by a future coaching flow with wider limits;
normal play must not silently consume that headroom.

## Reproducibility

Selection uses SplitMix64 with a caller-owned 64-bit key. The browser derives
the key from a fresh per-game seed and ply. Arena uses its measurement seed,
opening id, color swap, and ply. Equal inputs reproduce the same move, while a
new browser game does not repeat a fixed mistake script.

## Calibration

`vibe-othello-difficulty-arena` plays two games per opening with colors swapped.
`run_difficulty_matrix.py` reads the shared profile file, measures all adjacent
pairs by default, and can measure all 45 level pairs with `--all-pairs`.
Reports include W-D-L, score rate, mean disc difference, selected-rank rate,
candidate count, node count, invalid games, and per-opening color-swap scores.
Selected rank always reports the chosen move's original search rank, including
a promoted lower-ranked corner or a flip-count-preferred non-best move.
The pair reports and matrix bind the exact profile content and resolved configs,
artifact manifest and weights, opening corpus, measurement executable, source
revision, and complete seed set with SHA-256 identities.

Each side owns one search session per game and retains it across its turns,
matching the Web Worker policy. Color-swapped games start with fresh sessions.

A formal adjacent ladder requires at least 32 opening pairs for each of at least
two unique seeds. Every higher level must have a point estimate in 0.50-0.75,
zero invalid games, and a paired 95% bootstrap interval contained in the wider
0.40-0.85 uncertainty guard band. A clean repository revision is required.
The bootstrap first averages repeated seeds within each color-swapped opening,
then resamples opening identities as clusters.
This is a regression guard, not an Elo claim; profile changes still require a
paired measurement on independently generated openings and a cataloged record
under `docs/experiments/`.

## Invariants

* Play profiles are exactly levels 1 through 10 and remain ordered.
* Every search is bounded.
* Opponent search has `max_depth >= 1`; node-only and time-only opponent configs
  are invalid because depth zero has no ranked root candidates.
* Exact root search requires a node or time limit.
* Move selection only uses a complete legal candidate set.
* Root analysis does not accept or apply a difficulty selection profile.
* A completed root analysis may be reused by multiple selection profiles.
* Level 1 always promotes a legal corner and always applies immediate-flip
  preference to a non-best draw.
* Level 10 applies neither human-style preference and always selects search
  rank one.
* A non-best selection only uses exact all-root scores; a rank-one selection
  may use bounded midgame siblings or best-only exact-root reporting when
  selective ProbCut cannot run below the root at the requested depth.
* Level configuration changes are made in the shared profile, not duplicated
  in React or the Worker.
* The coach profile is separate from all playable levels.
