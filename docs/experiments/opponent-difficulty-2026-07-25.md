# Opponent Difficulty Calibration — 2026-07-25

This note records acceptance evidence for the ten-level `family-growth-v1`
play ladder and a supplementary all-pairs ordering check. It is a regression
and calibration record, not an Elo estimate, human win-rate claim, or proof
that adjacent levels are perceptually equidistant.

## Revisions and Input Identity

Both retained runs used a clean worktree at the revision below. The archive
note was added later and does not change the measurement revision.

| Component | Revision or content identity |
| --- | --- |
| Vibe source | `2c4e0343c9ca18cabb448c6491c3858f53cec0a3` |
| Difficulty Arena executable SHA-256 | `a1c5c5e2652f25626a15670d20ac831dc726ab9e50a3d0c529492d48fe4dc978` |
| Profile set | `family-growth-v1` |
| `difficulty-v1.json` SHA-256 | `5aea5b0a8722ece7a98d2f3f8818954649f5efc4df0de861826d6f098a699780` |
| Evaluation artifact | `pattern-v2-egaroucid-lv17-full-value-v1` |
| Artifact manifest SHA-256 | `f495c7d659fe2dfa1e6372b09080d4c013cc3adecbd4af14f545b57069fec1e2` |
| Artifact weights SHA-256 | `0b573aa86cc3e4749cf5760aba0e46cf81a3e05141f3f2bc66114d7f55591ae5` |
| Opening corpus SHA-256 | `b16eaf91a77b22c7f6ac56c51a9d59cb7f3113ce44da64469558219d2a5e0f12` |
| Opening generator report SHA-256 | `23c068415a90bdd149b20bdb574964ba92af40a6f914ef13a2a296e83a307da2` |
| Formal adjacent matrix SHA-256 | `81dcd858348890b55a1604bfb44d7d8e87f39902d2d5994485c5b92f0419511d` |
| Formal pair-report bundle SHA-256 | `cb72ff3eb0e96edadd0c32a415263a7779b6de92a858f703371a92eff6ed810d` |
| Formal summary SHA-256 | `83f8438015b8408208e47b1abd59e139688e778bed10930003782c15b041cfbb` |
| All-pairs matrix SHA-256 | `87983e82ecffe232b56ebc1bc6eebdb1a2592f033bd22316f62e8aa809394f52` |
| All-pairs report bundle SHA-256 | `d6df083104a2b14b94300552261ad45e30630f2c533ee4791fe534b5b30e87d3` |
| All-pairs summary SHA-256 | `4df7bcfffd4766c89f35d0c5ccde4afe3123911975278511aa06ead21194dbfc` |

The matrix identity also contains every encoded level config, so editing a
probability without changing `profile_set_id` produces a different profile
checksum and report identity. All play profiles used `normal`, depth 5, a
150-ms safety limit, no node limit, and no exact root solve. Rank-one selection
probabilities for levels 1 through 10 were 100, 250, 400, 530, 650, 760, 830,
900, 965, and 1000 permille. Level 10 additionally limited selection to rank 1.

## Formal Adjacent Result

The formal run completed on 2026-07-25 JST and passed the schema-v2 adjacent
gate. Each boundary used 32 independently generated openings, seeds `20260725`
and `20260726`, and two color-swapped games per opening and seed: 128 games per
boundary and 1,152 games total. No game was invalid.

| Stronger | Weaker | W-D-L | Score | Paired 95% CI | Mean disc diff |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 1 | 84-3-41 | 66.8% | 58.2%-75.0% | +6.84 |
| 3 | 2 | 81-3-44 | 64.5% | 56.6%-71.9% | +9.33 |
| 4 | 3 | 89-2-37 | 70.3% | 62.5%-78.1% | +10.34 |
| 5 | 4 | 88-3-37 | 69.9% | 62.1%-77.3% | +9.84 |
| 6 | 5 | 90-3-35 | 71.5% | 62.9%-80.1% | +12.45 |
| 7 | 6 | 91-1-36 | 71.5% | 61.7%-80.5% | +11.43 |
| 8 | 7 | 88-5-35 | 70.7% | 64.1%-77.3% | +8.95 |
| 9 | 8 | 90-3-35 | 71.5% | 65.6%-77.7% | +11.36 |
| 10 | 9 | 74-1-53 | 58.2% | 51.6%-65.2% | +5.62 |

Every two-seed point estimate was inside the required 50%-75% adjacent band.
Every confidence interval was inside the wider 40%-85% uncertainty guard band;
in this run, every lower bound also exceeded 50%. The statistical unit was the
color-swapped opening identity. Scores from the two seeds were averaged within
an opening before 10,000 deterministic bootstrap resamples. The base bootstrap
seed was `20260725`, with a deterministic boundary-specific derivation recorded
in each matrix cell.

## Supplementary All-Pairs Result

The supplementary matrix crossed all 45 stronger/weaker level combinations on
the first 16 openings with seed `20260727`, again swapping colors. All 1,440
games were valid, every stronger level scored at least 62.5%, and scores ranged
from 62.5% to 100%. This run establishes broad ordering only. Its single seed,
16-opening cells do not satisfy the formal adjacent acceptance floor, and the
matrix correctly records `adjacent_ladder_gate: null`.

## Conditions and Failure Handling

* opening generator `board-core-uniform-legal-v1`, seed `20260725`, eight plies,
  32 unique final boards, with no duplicate or early-terminal rejection;
* two games per opening with colors swapped and fresh sessions at each game;
* one retained WASM-profile search session per side within a game;
* Apple arm64, macOS 15.7.3, Release build with Apple clang 17.0.0;
* two independent pair processes in parallel, recorded as `parallel_jobs: 2`;
* a missing, illegal, or failed move counted as an invalid game and failed the
  clean gate;
* the formal runner required a clean repository, at least 32 opening pairs per
  seed, and at least two unique seeds before starting.

The 150-ms limit is cooperative and hardware/load-sensitive. This campaign
used the same machine and parallelism throughout, but a follow-up intended to
compare latency or completed depth should use an isolated fixed-load run.

## Decision

Accept `family-growth-v1` as the ten-level play ladder for this revision. The
formal adjacent gate passed at every boundary, and the all-pairs diagnostic
found no inversion. The separately configured coach profile remains outside
the play ladder and was not measured here. Any profile, evaluator, opening,
binary, pairing, seed-set, or gate change requires a new content identity and a
new dated record rather than updating these results in place.

## Local Evidence

Raw reports and inputs remain outside the repository under:

* `$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-family-growth-v1-20260725-formal-2c4e034/`
* `$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-family-growth-v1-20260725-all-pairs-2c4e034/`

The formal directory contains 18 pair reports, `matrix.json`, `summary.md`, the
opening corpus, and its generator report. The all-pairs directory contains the
corresponding 45 pair reports and the same inputs.
