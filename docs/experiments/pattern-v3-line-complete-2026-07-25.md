# Pattern v3 Line-Complete Evaluation — 2026-07-25

## Purpose and Scope

This bounded campaign rechecked a local `pattern-v3-line-complete` candidate
against the committed `pattern-v2-egaroucid-lv17-full-value-v1` default. It
tests whether five added line and short-diagonal tables improve play enough to
justify their runtime cost. It is not an Elo, publication-strength, or default
promotion claim.

The runtime under test was based on revision `a23576a` plus the line-complete
schema, compact 16-byte TT entries, compact evaluator metadata, and the
iterative-search emergency-move fix described in the corresponding change.
The candidate artifact checksum was `0x5b457b8a`. Raw reports and artifacts
remain in the local measurement area and `/private/tmp`; they are not committed.
The 512-pair fixed-time report predates the final conditional 16-bit color-swap
lookup compaction; that follow-up preserves evaluator scores and benefits both
schemas, so the recorded candidate/default throughput ratio is still the
relevant v3-cost estimate.

## Prior Fixed-Depth Evidence

The final untouched fixed-depth-3 suite used 1,000 independent opening pairs
and scored 52.55% over 2,000 games, with paired 95% CI 50.93–54.20. The run had
zero gate failures. Its opening-source checksum was
`fnv1a64:05a6c19e48127170` and report checksum was
`fnv1a64:1115966f9b80e3a5`.

## Fresh Fixed-Time Gate

A new random 16-ply corpus was generated with seed `2026072501`; its 1,000-pair
source checksum was `fnv1a64:ed216f4253ed44aa`. The arena selected 512 pairs
with checksum `fnv1a64:ae070db976c40f0b` and played both color assignments.
Each move used the full search preset, 10 ms, exact handoff at eight empties,
a persistent session, a 16 MiB TT budget, and no ProbCut.

| Metric | v3 candidate | v2 default |
| --- | ---: | ---: |
| Games | 1,024 | 1,024 |
| Score rate | 51.5625% | 48.4375% |
| Paired 95% CI | 49.6094–53.4668% | — |
| Nodes/s | 4,559,226 | 5,006,808 |
| Evaluations/s | 1,730,336 | 1,945,017 |
| Completed depth p50 | 7 | 7 |
| Completed depth p90 | 8 | 9 |
| Emergency move calls | 0 | 0 |

There were 514 candidate wins, 482 losses, 28 draws, zero failed games, and
zero illegal games. An audit of all per-move records found zero calls with both
`stopped == true` and `completed_depth == 0` for either engine, so the run did
not rely on emergency moves. The strength gate was eligible. The report
checksum was `fnv1a64:803b4a243a725afa`.

## Decision

Keep the schema available for research, but do not promote this artifact. The
fresh fixed-time point estimate agrees with the fixed-depth advantage, yet its
confidence interval still crosses 50%. The candidate is also about 8.9% slower
in nodes/s and loses one p90 completed depth. The next v3 cycle should reduce
incremental update/evaluation cost, then repeat a larger independent
fixed-time gate and the required corpus-overlap audit before promotion.
