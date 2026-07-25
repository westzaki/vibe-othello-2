# Human-Priority Opponent Calibration, 2026-07-25 to 2026-07-26

## Scope

This note records formal clean-revision acceptance and preliminary calibration
for the `human-priority-v1` ten-level opponent policy. The policy interpolates
from a corner-first, immediate-capture-oriented beginner to a level 10 opponent
that always selects the bounded search's best move. This is a play-ladder
regression check, not an Elo estimate or a human win-rate claim.

## Formal Measured Identity

| Input | Identity |
| --- | --- |
| Revision | `f482f3c5065305f58d87ccead4a0962d65123fb3` |
| Repository dirty | `false` |
| Profile set | `human-priority-v1` |
| Profile SHA-256 | `22b76edfc3d613676bb1d989d4aafa77c314c8a0cb8b139d334c307b1e5bdfaa` |
| Arena executable SHA-256 | `a9122e0dd949be62bc768b8a311da9c84abdd8e6f58468a289e94ae1d0fda737` |
| Artifact | `pattern-v2-egaroucid-lv17-full-value-v1` |
| Artifact manifest SHA-256 | `f495c7d659fe2dfa1e6372b09080d4c013cc3adecbd4af14f545b57069fec1e2` |
| Artifact weights SHA-256 | `0b573aa86cc3e4749cf5760aba0e46cf81a3e05141f3f2bc66114d7f55591ae5` |

All levels used the shared depth-5, 150 ms bounded search. The selected profile
values were:

| Level | Search-best permille | Corner permille | Flip-count permille |
| ---: | ---: | ---: | ---: |
| 1 | 100 | 1,000 | 1,000 |
| 2 | 250 | 1,000 | 850 |
| 3 | 400 | 900 | 700 |
| 4 | 560 | 750 | 500 |
| 5 | 650 | 650 | 400 |
| 6 | 740 | 540 | 290 |
| 7 | 830 | 350 | 100 |
| 8 | 900 | 200 | 0 |
| 9 | 965 | 75 | 0 |
| 10 | 1,000 | 0 | 0 |

## Formal Method

The clean formal run used 32 independently generated eight-ply opening pairs,
two games per opening with colors swapped, and selection seeds `20260729` and
`20260730`. Each adjacent boundary therefore contains 128 games and the full
nine-boundary matrix contains 1,152 games. The paired 95% interval clusters
repeated seeds by opening identity.

The opening suite used generation seed `20260728`, checksum
`fnv1a64:348910081d39f0b0`, and corpus SHA-256
`0cb61fed25c6e56dad180385c90eeba01788071545e68f90dae7d9e4a79f6495`.
The deterministic cluster bootstrap used seed `20260725` and 10,000
iterations. Six pair processes ran in parallel.

## Formal Adjacent Results

| Boundary | Stronger score | Paired 95% CI | Accepted |
| --- | ---: | ---: | ---: |
| 1 -> 2 | 68.36% | [61.72%, 74.61%] | yes |
| 2 -> 3 | 72.66% | [64.84%, 80.08%] | yes |
| 3 -> 4 | 69.53% | [62.50%, 76.17%] | yes |
| 4 -> 5 | 72.66% | [64.84%, 80.08%] | yes |
| 5 -> 6 | 67.97% | [60.94%, 74.22%] | yes |
| 6 -> 7 | 71.09% | [63.67%, 78.12%] | yes |
| 7 -> 8 | 64.06% | [56.25%, 71.88%] | yes |
| 8 -> 9 | 71.09% | [64.06%, 77.73%] | yes |
| 9 -> 10 | 59.38% | [54.69%, 64.84%] | yes |

Every point estimate was inside the configured 50%-75% adjacent band, every
paired interval stayed inside the 40%-85% guard band, all 1,152 games were
valid, and the repository was clean. The formal adjacent gate was accepted.

| Evidence | SHA-256 |
| --- | --- |
| Formal matrix | `9481f6f34cdac2f3e3b220ea59739b62d19b3fb89cbc85ebbe1f21da52d416bb` |
| Formal pair-report bundle | `88ec1ddd750cf29a6fb86a08a79bd245164b4bcd499e2ee1fa326fca728d8ab2` |

## Preliminary Working-Tree Evidence

Before the clean run, two independent adjacent matrices measured 2,304 valid
games on base revision `46f1df3a0d8cdc9101e4eb007edf555eeee9db29` plus
the recorded dirty implementation patch. All boundaries were ordered and
individually accepted, but the matrix-level formal flags were false because the
repository was dirty. The clean formal run reproduced the independent
validation matrix's point estimates exactly.

| Preliminary report | Matrix SHA-256 | Pair bundle SHA-256 |
| --- | --- | --- |
| Calibration adjacent | `7399545abbb5c12ef213f26abb9dea95222c630021725c3b47b3e380bbadfa4a` | `16d90dae94b48e014d5b6735836fd29402281a5683f07d12bc2ce75b3291b43b` |
| Validation adjacent | `73b5af37248fdbfc0d4d0a15d96b39cb803a7d42caa1fea930fab3ebd31aaa9c` | `06bf12ea7200dd2ad9909de29d69d817b59bec98f53084ec173a6b0ef2631761` |

A supplementary working-tree matrix measured all 45 stronger/weaker
combinations on eight independent openings with colors swapped and selection
seed `20260731`, for 720 valid games. Every stronger level scored at least
62.5%, and no pair reversed. Its matrix SHA-256 is
`d2404a0afdc3962018cda5f03bfcfb18a172fd45e23c19e4d9a477a9f16f3d6f`;
the pair bundle SHA-256 is
`585ccea0422071873bd7a9f3a310d93316d42029066a16a4f82304ba97fff32f`.

## Decision

Accept `human-priority-v1` as the playable ten-level profile. The clean formal
adjacent gate passed, the two preliminary independent adjacent matrices support
the same gradual ordered ladder, and the supplementary all-pairs check found no
strength inversion. Human playtesting remains a follow-up and may motivate a
future profile version without invalidating this regression evidence.

Raw local-only reports are stored under:

* `$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-human-priority-v1-20260726-formal-f482f3c/`
* `$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-human-priority-v1-20260725-working-tree/`
