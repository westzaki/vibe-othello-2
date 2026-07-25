# Opponent Difficulty Architecture

## Purpose

Playable CPU strength is a versioned engine policy, not a collection of UI
timeouts. The policy provides ten gradual play levels while keeping a stronger
analysis profile in reserve for a future coach.

## Ownership

`engine/opponent` owns search-option construction, full-root candidate
validation, obvious-corner protection, deterministic rank-weighted move
selection, and configuration validation. It sits above `search` and returns
both the chosen move and search diagnostics. If a stopped search does not
report every legal root candidate, selection fails closed to the search best
move instead of sampling a partial list.

The deterministic selection draw is resolved before search because its inputs
only depend on the legal candidate count, configuration, and caller-owned key.
When it resolves to rank one, the midgame uses single-PV reporting: search still
visits every legal root move, but non-best siblings may keep bounds instead of
being re-searched solely to publish exact scores. A non-best draw retains exact
all-root reporting. The fast path is also disabled when normalized ProbCut has
a calibrated depth reachable below the requested root depth, because a
selective scout bound may require the full-window root re-search to correct a
false cut. A configured profile whose shallow root limit cannot reach any such
depth remains on the fast path. Root exact-endgame solves retain all-root
reporting so their complete solved candidate set remains available for
diagnostics.

`data/opponent/difficulty-v1.json` is the shared profile source. The Web app
loads its labels and engine parameters at build time; the native difficulty
Arena loads the same file at runtime. React only selects a level. The Worker
supplies a fresh game seed and ply, and the WASM adapter forwards the scalar
configuration to the engine policy.

The engine does not parse application JSON or own Japanese labels. The app
does not reproduce candidate ranking or random move selection.

## Play Ladder

All ten play levels use the same bounded depth-5 analysis. This deliberately
removes search-depth and latency cliffs from adjacent levels. Strength changes
through the exact probability of selecting rank one; the remaining choice is
a deterministic triangular draw over ranks 2 through the last legal root
candidate. Lower levels therefore make more plausible mistakes without using
hard-coded bad squares. If the bounded search ranks a corner first, every level
keeps that move instead of applying difficulty noise. This removes the most
visible artificial mistake without making lower levels perfect in ordinary
positions. It never promotes a lower-ranked corner over the search result;
level 10 continues to select the bounded search's rank-one move.

The rank-one probabilities are non-linear: larger gaps at the beginner end and
smaller gaps near perfect selection. This compensates for the greater game
impact of a single mistake between strong opponents. Level 10 always chooses
the best move found by the bounded play search.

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
The selected-rank rate includes protected searched-best corners as rank one.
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
* A searched-best corner is selected at every playable level.
* A non-best selection only uses exact all-root scores; a rank-one selection
  may use bounded sibling reports only when selective ProbCut cannot run below
  the root at the requested depth.
* Level configuration changes are made in the shared profile, not duplicated
  in React or the Worker.
* The coach profile is separate from all playable levels.
