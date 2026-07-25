# External NTest Baseline — 2026-07-25

This note records a local external-engine baseline. It is a reproducible
short-match result, not an Elo estimate or a formal strength claim.

## Revisions and Inputs

The measurement executable was built from a clean worktree at the Vibe
revision below. This note was added later; its documentation commit does not
change the measurement revision.

| Component | Revision or content identity |
| --- | --- |
| Vibe source | `9430dd44738d53027a2c5f310ee7d43974882f22` |
| Vibe match executable SHA-256 | `207f53669ba36d9424e418ab2412f7c339257f7edbf5d603e966c0eff8c3cc1e` |
| Evaluation artifact | `pattern-v2-egaroucid-lv17-full-value-v1` |
| Artifact manifest SHA-256 | `f495c7d659fe2dfa1e6372b09080d4c013cc3adecbd4af14f545b57069fec1e2` |
| Artifact weights SHA-256 | `0b573aa86cc3e4749cf5760aba0e46cf81a3e05141f3f2bc66114d7f55591ae5` |
| NTest source | `266053d132b0acf51038a601373328ed4d43ce8a` |
| NTest executable SHA-256 | `9ff45dcb26e5f08184f7c6ce292378e7678b8f429daa9d0a246da3b1d1394bca` |
| Opening file SHA-256 | `d85e2b6df7468273d3b8d3f12dfa36e36aaeee1d89f028c1d26badb8676b389c` |
| Raw match report SHA-256 | `ded3bd3e3065f65ef0d5ae98b0e6574cd5c45fb5cb2ff571a40004cb041865b6` |

## Result

The match completed cleanly on 2026-07-25 JST. Vibe scored 30.5/100 against
NTest: 29 wins, 3 draws, and 68 losses. The mean final disc difference from
Vibe's perspective was -7.47 and the median was -10.

| Vibe side | Games | Wins | Draws | Losses | Score rate | Mean disc diff | Median disc diff |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Both | 100 | 29 | 3 | 68 | 30.5% | -7.47 | -10 |
| Black | 50 | 18 | 0 | 32 | 36.0% | -3.24 | -10 |
| White | 50 | 11 | 3 | 36 | 25.0% | -11.70 | -12 |

The statistical unit is an opening pair. Each of the 50 independent openings
was played twice with colors swapped. Pair score is the mean of the two game
scores from Vibe's perspective.

| Pair score | Pairs |
| ---: | ---: |
| 0.00 | 18 |
| 0.25 | 3 |
| 0.50 | 29 |
| 0.75 | 0 |
| 1.00 | 0 |

No opening pair favored Vibe: 29 pairs scored exactly 0.5 and 21 scored below
0.5. A post-match deterministic cluster bootstrap over opening pairs gave a
95% percentile interval of 24.0%-37.0% around the 30.5% score rate. This used
100,000 resamples, SplitMix64 seed `20260725`, and nearest-rank percentiles,
matching the method used by the full-game artifact arena.

## Conditions

Vibe:

* Release build with Apple clang 17.0.0
* `pattern-v2-egaroucid-lv17-full-value-v1` artifact
* `full` search configuration, 1,000 ms per move
* 256 MiB transposition-table budget
* exact endgame handoff at 12 empties
* one warm-up search before the match

NTest:

* 2026-05-16 version at commit
  `266053d132b0acf51038a601373328ed4d43ce8a`
* NBoard protocol v2 with process arguments `x a1`
* `set depth 1`, which preserves NTest's `a` control and resolves to `a1`, or
  an average of one second per move; it is not fixed-depth 1
* `OMP_NUM_THREADS=1`
* standard `JA` evaluator and search implementation
* book disabled in an isolated runtime copy; the source NTest runtime was not
  modified
* 256 MiB effective cache reported at startup
* 15-second external-response timeout, with no timeout observed
* one warm-up search before the match

Openings and environment:

* 50 independent 16-ply openings from
  `board-core-uniform-legal-v1`, seed `20260725`
* opening checksum `fnv1a64:e0997db9bbcae088`
* adjacent color-swapped games for every opening
* Apple M2, 8 GiB RAM, arm64, macOS 15.7.3
* wall time 2,692.78 seconds
* zero process failures, protocol failures, illegal moves, or incomplete pairs

## Interpretation

NTest was clearly stronger under this specific one-second, book-off setup. The
paired interval lies entirely below 50%, and Vibe did not win both colors for
any opening. Vibe also scored 11 percentage points better as Black than as
White, so retaining paired color swaps is important for future comparisons.

Treat this as the reference point for later external matches, not as an Elo
rating. A follow-up intended to make a broader strength claim should use more
opening pairs and seeds, randomize pair order, control CPU affinity, and report
book-on and book-off NTest configurations separately.

## Latest-main A/B Follow-up

A same-day follow-up compared clean latest main at
`a23576a877f077d998d97cb81b8a39f510b5ee8e` with the local optimization
candidate based on that revision. The candidate contains the compact
transposition-table representation and capacity fix, compact move and pattern
metadata, and the evaluator lookup fast path described by the related search
and evaluation experiment notes. Because the candidate was an uncommitted
working tree, the executable hashes below are the durable identities for this
measurement.

| Build | Match executable SHA-256 |
| --- | --- |
| Clean latest main | `0e697261e9042c95d05915e93a056c22617ff03415e09a1b37a716dedc55360b` |
| Optimization candidate | `20eb75a8e980afecef4614ec36dc1e98af1018114db11cd8cc7e9ef5339db337` |

Both builds played the first 20 openings from the same 50-opening suite, with
colors swapped, for 40 games per build. The campaigns ran concurrently to
match machine load. All other conditions matched the baseline above: the same
book-off NTest executable and parameters, one second per move, 256 MiB TT,
exact handoff at 12 empties, the same evaluation artifact, and one warm-up per
engine.

| Build | W-D-L | Score | Score rate | Pair bootstrap 95% | Mean disc diff | Median disc diff |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Clean latest main | 13-1-26 | 13.5/40 | 33.75% | 23.75%-42.50% | -4.95 | -12 |
| Optimization candidate | 12-1-27 | 12.5/40 | 31.25% | 21.25%-41.25% | -6.35 | -10 |
| Candidate minus main | - | -1.0 | -2.50 pp | -7.50-0.00 pp | -1.40 | - |

The candidate-minus-main interval is a deterministic 100,000-resample cluster
bootstrap over the 20 opening pairs using SplitMix64 seed `20260725`. The
candidate scored better in zero games, the same in 39, and worse in one. Full
move sequences were identical in 29 of 40 games. Final disc difference was
better for the candidate in 3 games, equal in 29, and worse in 8; its paired
bootstrap interval for mean disc-difference change was -3.75 to +0.45 discs.

The only score-changing game was the Black game from opening 11: main won by 4
while the candidate lost by 2. A targeted rerun with fresh NTest processes did
not reproduce that difference. Both builds then lost the Black game by 2 and
the White game by 20, with identical outcomes and disc differences.

This follow-up does **not** confirm an external strength gain. Its primary point
estimate favors main, but the only outcome difference failed to reproduce and
the paired sample is too small to establish a loss either. The optimization
candidate therefore remains a memory/performance improvement without an
external-strength claim. A strength decision needs a larger multi-seed match;
the current result also indicates that evaluation or search-quality changes,
not TT capacity alone, are the higher-priority path to a measurable gain.

The two raw report hashes are
`d54f28fe898340ada174523bd1039c9e1bf4c9d86ffdef846b3021704ecb0761`
for main and
`17b83817150583899a2cbd7a480d31da4a1061ddc980b2268b66648d80174409`
for the candidate. No process failure, protocol failure, timeout, illegal move,
or incomplete pair occurred.

## Local Evidence

Generated evidence remains outside the repository under
`$VIBE_OTHELLO_MEASUREMENTS/external-ntest-baseline-20260725/`. It includes the
raw schema-v3 match report, stdout and NTest stderr logs, opening suite and
generator report, isolated NTest parameters, run metadata, aggregate summary,
and the post-processing script.

The latest-main A/B reports, targeted rerun reports, analyzer, summary, opening
suite, and NTest parameters are under
`$VIBE_OTHELLO_MEASUREMENTS/external-ntest-ab-20260725/`.
