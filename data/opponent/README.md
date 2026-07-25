# Opponent Difficulty Profiles

`difficulty-v1.json` is the shared source of truth for browser play levels and
native difficulty measurement. The app owns labels and which play level is
selected; the engine owns candidate analysis, deterministic rank-weighted move
selection, and legality.

`play_profiles` are the only profiles allowed for CPU opponents. The separate
`analysis_profiles.coach` profile intentionally retains search headroom and is
not a playable level.

Profile changes require adjacent-level paired Arena measurement. Generated
reports and opening suites remain local-only. The default ladder uses one
bounded play search across all levels and gradually interpolates three choices:
search-best probability rises with level, while corner promotion and immediate
flip-count preference fall with level. Level 1 always promotes an available
corner and always uses flip count to order a non-best draw. Level 10 applies no
such preference and always selects the bounded search's best move.
