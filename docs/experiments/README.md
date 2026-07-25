# Experiment Archive

This directory is the single index for historical measurements, baselines, and
superseded experimental routes. These notes are evidence records, not current
architecture or workflow documentation. Read them only when the specific
historical context is needed.

Current behavior and operational instructions belong in the relevant
architecture, benchmark, tool, or data-policy document. Raw reports, logs,
corpora, and machine-specific outputs remain outside the repository under the
local measurement directories described in the root `README.md`.

## Catalog

| Date or period | Area | Doc | Status | Revision / evidence identity |
| --- | --- | --- | --- | --- |
| 2026-07-25 | Opponent difficulty | `opponent-human-priority-2026-07-25.md` | Selected `human-priority-v1`; two 1,152-game adjacent matrices and a 720-game all-pairs matrix were ordered with zero invalid games. | Base Vibe `46f1df3` plus recorded dirty patch; profile, executable, matrix, and bundle SHA-256 values recorded in the note. |
| 2026-07-25 | Opponent difficulty | `opponent-obvious-corner-2026-07-25.md` | Working-tree verification for `obvious-corner-v1`; every adjacent and sampled all-pairs comparison remained ordered. | Base Vibe `ae45811` plus recorded dirty patch; matrix SHA-256 values recorded in the note. |
| 2026-07-25 | Opponent difficulty | `opponent-difficulty-2026-07-25.md` | Accepted `family-growth-v1` ten-level play ladder; not an Elo claim. | Vibe `2c4e034`; formal and all-pairs matrix SHA-256 recorded in the note. |
| 2026-07-25 | External strength | `external-ntest-2026-07-25.md` | Book-off NTest baseline plus latest-main optimization A/B; not an Elo claim. | Vibe `9430dd4` baseline and `a23576a` A/B; raw report SHA-256 values recorded in the note. |
| 2026-07-25 | Evaluation / line-complete patterns | `pattern-v3-line-complete-2026-07-25.md` | Promising research candidate; default promotion deferred. | Base `a23576a`; fixed-time report `fnv1a64:803b4a243a725afa`. |
| 2026-06-15 | Search / endgame | `endgame-high-empty-20.md` | Historical exploratory record; not a benchmark baseline. | Initial result at `98dbad8`; later revisions are identified per section. |
| Multiple campaigns | Evaluation / learning | `pattern-learning-history.md` | Consolidated adoption history. | Multiple revisions and artifacts; decisive evidence is retained in the timeline. |

## Adding or Updating a Record

Use one immutable note per dated baseline or bounded campaign. Name it
`<area>-<subject>-YYYY-MM-DD.md`. Use a `*-history.md` file only when the purpose
is to consolidate a multi-stage route and remove superseded per-run journals.

Every new record must include:

* purpose, scope, and non-claims;
* measurement date and exact Vibe revision, including dirty state;
* tool, executable, artifact, corpus, opening, and opponent identities needed
  to distinguish the run, using content checksums where practical;
* limits, seeds, pairing, hardware-sensitive settings, and failure handling;
* compact results, interpretation, limitations, and the resulting decision;
* the generic local evidence location without a user name or host-specific
  absolute path.

Do not silently replace numbers in a historical record. Label corrections and
follow-ups explicitly, or add a new dated record when conditions or revisions
change. Add every retained note to the catalog and link only this archive from
the top-level documentation index.

Delete scratch notes, duplicated PR narratives, raw output, and superseded
per-run journals after their durable evidence and decision have been folded
into a cataloged record.
