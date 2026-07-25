# Human-Priority Opponent Calibration, 2026-07-25

## Scope

This note records working-tree calibration and independent validation for the
`human-priority-v1` ten-level opponent policy. The policy interpolates from a
corner-first, immediate-capture-oriented beginner to a level 10 opponent that
always selects the bounded search's best move. This is a play-ladder regression
check, not an Elo estimate or a human win-rate claim.

## Measured Identity

| Input | Identity |
| --- | --- |
| Base revision | `46f1df3a0d8cdc9101e4eb007edf555eeee9db29` plus the recorded dirty patch |
| Profile set | `human-priority-v1` |
| Profile SHA-256 | `22b76edfc3d613676bb1d989d4aafa77c314c8a0cb8b139d334c307b1e5bdfaa` |
| Arena executable SHA-256 | `a9122e0dd949be62bc768b8a311da9c84abdd8e6f58468a289e94ae1d0fda737` |
| Artifact | `pattern-v2-egaroucid-lv17-full-value-v1` |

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

## Method

Each adjacent comparison used 32 eight-ply opening pairs, two games per
opening with colors swapped, and two independent selection seeds. Each boundary
therefore contains 128 games and each nine-boundary matrix contains 1,152
games. The paired 95% interval clusters repeated seeds by opening identity.

The calibration matrix reused the previously generated independent opening
suite with corpus SHA-256
`b16eaf91a77b22c7f6ac56c51a9d59cb7f3113ce44da64469558219d2a5e0f12`
and selection seeds `20260725` and `20260726`.

The validation matrix used a newly generated 32-opening suite with generation
seed `20260728`, checksum `fnv1a64:348910081d39f0b0`, corpus SHA-256
`0cb61fed25c6e56dad180385c90eeba01788071545e68f90dae7d9e4a79f6495`,
and selection seeds `20260729` and `20260730`.

## Adjacent Results

| Boundary | Calibration score | Validation score |
| --- | ---: | ---: |
| 1 -> 2 | 68.36% | 68.36% |
| 2 -> 3 | 74.22% | 72.66% |
| 3 -> 4 | 72.66% | 69.53% |
| 4 -> 5 | 64.84% | 72.66% |
| 5 -> 6 | 68.36% | 67.97% |
| 6 -> 7 | 73.05% | 71.09% |
| 7 -> 8 | 67.19% | 64.06% |
| 8 -> 9 | 68.75% | 71.09% |
| 9 -> 10 | 60.16% | 59.38% |

Every boundary was ordered, every point estimate was inside the configured
50%-75% adjacent band, every paired interval stayed inside the 40%-85% guard
band, and all 2,304 games were valid. The matrix-level formal flag remained
false only because the repository was dirty during implementation measurement.

| Report | Matrix SHA-256 | Pair bundle SHA-256 |
| --- | --- | --- |
| Calibration adjacent | `7399545abbb5c12ef213f26abb9dea95222c630021725c3b47b3e380bbadfa4a` | `16d90dae94b48e014d5b6735836fd29402281a5683f07d12bc2ce75b3291b43b` |
| Validation adjacent | `73b5af37248fdbfc0d4d0a15d96b39cb803a7d42caa1fea930fab3ebd31aaa9c` | `06bf12ea7200dd2ad9909de29d69d817b59bec98f53084ec173a6b0ef2631761` |

## All-Pairs Check

The final supplementary matrix measured all 45 stronger/weaker combinations
on the first eight independent validation openings with colors swapped and
selection seed `20260731`, for 720 games. Every stronger level won at least
62.5%, no pair reversed, and all games were valid. The matrix SHA-256 is
`d2404a0afdc3962018cda5f03bfcfb18a172fd45e23c19e4d9a477a9f16f3d6f`;
the pair bundle SHA-256 is
`585ccea0422071873bd7a9f3a310d93316d42029066a16a4f82304ba97fff32f`.

## Decision

Keep `human-priority-v1` and its measured probabilities. The two independent
adjacent matrices support a gradual ordered ladder, while the full-pair check
found no strength inversion. A clean-revision rerun is still required before
calling this a formal accepted gate rather than working-tree evidence.

Raw local-only reports are stored under:

`$VIBE_OTHELLO_MEASUREMENTS/opponent-difficulty-human-priority-v1-20260725-working-tree/`
