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
bounded play search across all levels and varies rank-one selection probability
so adjacent levels do not inherit search-depth cliffs. The `obvious-corner-v1`
policy preserves a corner ranked first by that search at every level, then
applies the configured rank-weighted selection in other positions.
