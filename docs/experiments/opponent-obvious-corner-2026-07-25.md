# Obvious-Corner Opponent Policy Verification — 2026-07-25

This note records working-tree verification for the `obvious-corner-v1`
play policy. The policy preserves a corner when bounded play search ranks it
first, then uses the existing level-specific rank-weighted selection elsewhere.
The purpose is to remove a conspicuous artificial mistake while retaining the
ordered ten-level ladder. This is not an Elo estimate, a human win-rate claim,
or formal acceptance evidence from a clean revision.

## Revision and Inputs

The measurement ran from base revision
`ae4581124749acb1b702f1d534aeb32dcacc60c0` with the opponent policy, test,
profile identifier, and documentation changes present as an uncommitted patch.
The dirty state makes the formal adjacent gate ineligible even when all
per-boundary statistical checks pass.

| Component | Content identity |
| --- | --- |
| Difficulty Arena executable SHA-256 | `09d23b1c40063cef41060e806c36dcd2114468e073ee1cd5f97167795865b0c4` |
| Profile set | `obvious-corner-v1` |
| `difficulty-v1.json` SHA-256 | `fc3346615ccc934f25ea597d6de1eaca22e4426e5c01c9410956109f9583f7c5` |
| Evaluation artifact | `pattern-v2-egaroucid-lv17-full-value-v1` |
| Artifact manifest SHA-256 | `f495c7d659fe2dfa1e6372b09080d4c013cc3adecbd4af14f545b57069fec1e2` |
| Artifact weights SHA-256 | `0b573aa86cc3e4749cf5760aba0e46cf81a3e05141f3f2bc66114d7f55591ae5` |
| Opening corpus SHA-256 | `b16eaf91a77b22c7f6ac56c51a9d59cb7f3113ce44da64469558219d2a5e0f12` |
| Opening generator report SHA-256 | `23c068415a90bdd149b20bdb574964ba92af40a6f914be2a296e83a307da2` |
| Adjacent matrix SHA-256 | `e0158c3eafb4afd734a4f3c81af3db0c6f6908ce624a227fc2f683475b4b2550` |
| Adjacent pair-report bundle SHA-256 | `4e586fc13c71af80594503d97ade74491a7aad0989cea92699810a5409b0dec4` |
| Sampled all-pairs matrix SHA-256 | `c4d2d814e81dc1d24bd55ab60fd7011f7d2abdf11a508dec527704cea125f37c` |
| Sampled all-pairs report bundle SHA-256 | `f17e31af40242b6778ebebe568d5db6db3a1b779df73843dd132aa51d3bf046d` |

All play profiles retained the accepted `family-growth-v1` search limits and
rank-one probabilities: depth 5, a 150-ms safety limit, no node limit, and
probabilities of 100, 250, 400, 530, 650, 760, 830, 900, 965, and 1000
permille. Only the shared searched-best-corner protection changed.

## Adjacent Result

The adjacent run used all 32 independently generated eight-ply openings, seeds
`20260725` and `20260726`, and color-swapped games: 128 games per boundary and
1,152 games total. Every game was valid.

| Stronger | Weaker | W-D-L | Score | Paired 95% CI | Mean disc diff |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 1 | 82-2-44 | 64.8% | 57.4%-71.9% | +7.75 |
| 3 | 2 | 84-4-40 | 67.2% | 58.6%-75.4% | +9.59 |
| 4 | 3 | 82-4-42 | 65.6% | 56.2%-74.2% | +10.53 |
| 5 | 4 | 83-5-40 | 66.8% | 57.4%-75.4% | +11.42 |
| 6 | 5 | 87-3-38 | 69.1% | 59.0%-78.9% | +11.84 |
| 7 | 6 | 87-1-40 | 68.4% | 59.8%-76.6% | +12.50 |
| 8 | 7 | 86-3-39 | 68.4% | 61.3%-75.4% | +7.42 |
| 9 | 8 | 88-3-37 | 69.9% | 63.3%-77.0% | +11.52 |
| 10 | 9 | 76-1-51 | 59.8% | 53.1%-66.8% | +5.62 |

Every higher level scored inside the required 50%-75% point-estimate band, and
every paired interval remained inside the 40%-85% guard band. The matrix was
monotonic and clean. Its formal gate is `false` only because the repository
identity correctly records the working tree as dirty.

## Sampled All-Pairs Result

The supplementary run crossed all 45 higher/lower combinations using the first
eight openings, seed `20260727`, and color swaps. All 720 games were valid.
Every higher level won at least 56.25% of its games; pair scores ranged from
56.25% to 100%, so no inversion was observed. This small single-seed run is an
ordering diagnostic, not a formal all-pairs strength claim.

## Decision and Follow-up

Keep the existing level probabilities with searched-best-corner protection.
The measured ladder remained ordered without compensating probability changes.
The focused opponent test also verifies that a zero-percent rank-one policy
still selects a searched-best corner while retaining non-best selection on an
ordinary non-corner root. A separate best-only case verifies that a lower-ranked
corner does not override the search result.

A clean-revision rerun is still required before calling `obvious-corner-v1`
formally accepted. Raw reports remain local-only under:

`$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-obvious-corner-v1-20260725-working-tree/`
