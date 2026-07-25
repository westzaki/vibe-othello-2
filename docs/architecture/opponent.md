# Opponent Difficulty Architecture

## Purpose

Playable CPU strength is a versioned engine policy, not a collection of UI
timeouts. The policy provides ten gradual play levels while keeping a stronger
analysis profile in reserve for a future coach.

## Ownership

`engine/opponent` owns search-option construction, full-root candidate
validation, deterministic rank-weighted move selection, and configuration
validation. It sits above `search` and returns both the chosen move and search
diagnostics. If a stopped search does not report every legal root candidate,
selection fails closed to the search best move instead of sampling a partial
list.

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
hard-coded bad squares.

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
candidate count, node count, and invalid games.

Each side owns one search session per game and retains it across its turns,
matching the Web Worker policy. Color-swapped games start with fresh sessions.

An adjacent ladder is accepted when every higher level scores at least 0.50,
no adjacent score exceeds 0.75, and every game is valid. This is a regression
guard, not an Elo claim; profile changes still require a paired measurement on
independently generated openings.

## Invariants

* Play profiles are exactly levels 1 through 10 and remain ordered.
* Every search is bounded.
* Exact root search requires a node or time limit.
* Move selection only uses a complete legal candidate set.
* Level configuration changes are made in the shared profile, not duplicated
  in React or the Worker.
* The coach profile is separate from all playable levels.
