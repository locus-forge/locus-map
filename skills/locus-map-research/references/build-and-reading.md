# Formal build, traceability, and cold reading

[Phases and revisions](#five-phases-local-artifacts-and-revisions) · [Build and restore](#steps-s4s8-semantic-build-placement-and-restore) ·
[Cold reading](#step-s9-cold-reading-assessment-and-human-boundary) · [Formats](#traceability-file-formats)

This reference localizes post-R7 authoring (`S4–S8`), cold reading (`S9`), persistent workspace storage, library
publication, and revisions for the opt-in formal `locus-map-research` route outside Pi. Keep subject sources and the
Map product read-only. Outside Pi, run commands from the target project (never `cd` into the product) using
`MAP_BIN=locus-map` (or `"$MAP_ROOT/scripts/locus-map.mjs"`), `MAP_ROOT` set to `productRoot` from
`"$MAP_BIN" doctor --json`, and product docs/scripts under `"$MAP_ROOT"`. `docs/DSL-AUTHORING.md` owns the `.mjs`
declaration API and browser build boundary; `docs/PI-WORKFLOW.md` owns opt-in Pi machine contracts, run directories,
preparation, execution, and post-run verification (leave Pi's contracts and directories unchanged).

## Five phases, local artifacts, and revisions

One formal run builds one portable map from one canonical model: pass `--single-diagram` when enforcing one view with empty links, or omit `--single-diagram` for an accepted acyclic reachable `overview → child` view chain. Phase codes match admission logs and return targets.

| Phase | Result | Return target |
| --- | --- | --- |
| 1. Question — `R0` | Verbatim request, scope, audience, delivery surface, and reader tasks | Clarify material unknowns before research |
| 2. Mechanism — `R1–R5` | Verified source catalog, components, dossiers, relations, claims, and answer key | Owning `R1–R5` stage for missing or conflicting facts |
| 3. Design — `R6–R7` | Single-view or `overview → child` `projection`, tasks, thresholds, and independent `R7` acceptance | Earlier `R` stage named by `R7` findings |
| 4. Build — `S4–S8` (`authorBuild`) | `.mjs`, scenes, PNGs, bundle v3, metrics, and cold disk restore | `R2–R7` for meaning/budget; `S4–S5` `.mjs` for code/geometry |
| 5. Comprehension — `S9` (`reader`, `assessor`) | Immutable cold answers, separate key assessment, and owner gate | `R2–R7` for facts; `R6` for scope/text; `S5` for obscured paths |

Outside Pi, keep all formal research materials in an existing persistent private research workspace directory **outside**
`.locus-map/` (for example `REPO_ROOT/.local/locus-map-research/DIAGRAM_ID/` or a user-specified private workspace; in a
linked worktree, write to the permanent checkout's private workspace so records survive worktree removal). Retain these
persistent records rather than discarding them as temporary copies, and never create `handoff.md`, topic `README.md`,
`artifacts/work/`, or intermediate/failed build directories inside `.locus-map/`. Never place the formal `--author` `.mjs`
module at `.locus-map/DIAGRAM_ID/DIAGRAM_ID.mjs` or pass it off as an ordinary `--source` module (`--source` and
`--author` are exclusive in `scripts/build-map.mjs`).

- `RESEARCH_DIR/inputs/`: accepted `ResearchPacket` revisions (`packet.json` and prior revisions), `source-bindings.json`,
  frozen external document snapshots, and the formal `--author` `.mjs` module.
- `RESEARCH_DIR/builds/RUN_ID/`: each new `--out-dir` produced by `--author ... --research ... --source-bindings ... --out-dir ...` (adding `--single-diagram` for single-view projections),
  preserving required journals (`handoff.jsonl`), locked `reader-tasks.json` and `thresholds.json`, optional
  `placements.json`, `build.json`, `model.json`, `chain.json`, `metrics.json`, `layout-diagnostics.json`,
  `saved-vs-built.json`, `scenes/`, `restored-scenes/`, `images/`, `private/`, and the built `.locus-map.json`
  (plus comparison output when `--previous-document` is supplied).
- `RESEARCH_DIR/qa/`: immutable cold-reading answers (`reader-check.md`), separate key assessment, and owner acceptance
  status.
- **Library publication.** After independent `R7` acceptance, `S7–S8` verification, and `S9` cold-reading assessment,
  publish only the verified named portable document (`DIAGRAM_ID.locus-map.json`) into the target library topic folder
  (such as `LIBRARY_DIR/DIAGRAM_ID/DIAGRAM_ID.locus-map.json`) without overwriting prior revisions or manual/user edits.
  If `DIAGRAM_ID.locus-map.json` already exists, pass `--previous-document` during the `--author` build, keep the
  existing library document intact, retain the verified candidate bundle in `RESEARCH_DIR/builds/RUN_ID/`, and wait for
  the owner's decision before replacing or publishing under a new name. Building does not open the viewer; observe
  opening separately (`"$MAP_BIN" view`, i.e. `locus-map view` or `node "$MAP_ROOT/scripts/locus-map.mjs" view`).

- **Revisions.** When `git diff` or sibling `DIAGRAM_ID.feedback.md` remarks change claims, scope, or view membership,
  reopen the owning stage via `node "$MAP_ROOT/src/research/cli.mjs" --restart` in `RESEARCH_DIR` and obtain a fresh independent `R7`
  decision before building a new revision into a new `RESEARCH_DIR/builds/RUN_ID/`. When `packet.projection` is unchanged
  and only placement changes, update the formal `--author` `.mjs` composition in `RESEARCH_DIR`, rebuild against the
  accepted `R7` packet into a new `--out-dir`, and recheck readability (plus `S9` if reading scale or path tracing
  changed).
- **Finished-diagram check.** Checking an existing saved bundle runs `S7–S8` only; label it a finished-diagram check, never an `R0–R7` or `S9` pass.

## Steps S4–S8: semantic build, placement, and restore

- **S4 (author semantics).** Author one formal `--author` `.mjs` module in `RESEARCH_DIR` matching `packet.projection`
  (for example via `map.fromPacket({diagram, arrange, layout, views})`; see `docs/DSL-AUTHORING.md`) and build it outside
  Pi via `"$MAP_BIN" build --author ... --research ... --source-bindings ... --out-dir ...` (adding `--single-diagram` when
  enforcing a single view; or `node "$MAP_ROOT/scripts/build-map.mjs" ...`; inside Pi use the assigned build command; never
  `--source`). The semantic worker compiles `model.json` and `chain.json` without calling `arrange`, rejecting multi-view
  projections when `--single-diagram` is passed and verifying that every `trace` is a connected directed path. Never patch
  generated JSON.
- **S5 (placement).** For a single-flow view, map `R6` reading roles (`placementIntent` and `readingOrder`) to regions:
  `entry` first in reading direction, `core` centered, `path` in story order, `result` ending the main path, and `record`
  beside the step it supports. Preserve independent series or requested axes without inventing a shared spine.
  `semantic` and `decision` use synchronous `arrange` (`layout.row`, `layout.column`, `layout.group`, `layout.area`, and
  `layout.directBranch(edgeId)` for guarded side exits; see `docs/DSL-AUTHORING.md#direct-decision-branches`).
  `component` and `sequence` omit `arrange` (`contains` or `edge.order` owns semantics; `view.layout` `direction` and
  `nodeHints` lane/order select packing). Use optional `placements.json` when no model hint encodes an outer-edge check.
- **S6 (locked thresholds).** Before layout, `scripts/build-map.mjs` runs `scripts/measure-traceability.mjs --begin-build`
  with `--journal handoff.jsonl` inside the private build `--out-dir`, locking `reader-tasks.json` and `thresholds.json`.
  Changing either file after the first build records an `order-violation` and fails. Never relax failed thresholds or add
  hand coordinates or corridors.
- **S7–S8 (measure, save, and cold restore).** Official Chromium builds scenes, PNGs (`staticDelivery` guide snapshot for
  `static-images`), `metrics.json`, and `layout-diagnostics.json`, writes bundle v3, and cold-restores from disk
  (`restored-scenes/`, `saved-vs-built.json`, `build.json` v3, `verifyMapOutput`).
  For [C4 and sequences](explanation-design.md#review-c4-and-sequence-views), trace one critical exchange from the
  accepted projection to the PNG. Check sender, intermediary, condition and result. Standalone images need their own title and key.
  - **In Pi**, `authorBuild` checks only its successful build's assigned PNGs and reports (`build.json`, `metrics.json`,
    `layout-diagnostics.json`, `saved-vs-built.json`). Never open the Viewer or read the bundle or scene files in that role.
    The separate reader uses only assigned public surfaces via `reader-start`. Record unavailable checks as unverified.
  - **Outside Pi**, for interactive delivery, reopen the map at Fit and reading zoom. Select both fork line and caption.
    Compare the Inspector text with the cited code and the related view when available. A valid binding can still show
    the wrong outcome.

Return contradictions to the owning research stage for fresh R7. Correct placement alone at S5.

## Step S9: cold reading, assessment, and human boundary

Outside Pi, record `RESEARCH_DIR/qa/reader-check.md` (outside `.locus-map/`) and retain it alongside the accepted build. Give an
independent cold reader only the delivered public map and reader tasks at the delivered scale, without the author's tour,
bundle JSON, research packet, or `R5` answer key. Capture immutable first answers once (separating whole-overview
inferences from zoom/Inspector answers) with actual viewport and zoom. A separate assessor compares them against the
sealed `R5` answer key and counts false extra claims as failures routed via the table above. Two failed reader rounds cap
one approach before returning to the owner. A model reader proves only that model's result; human comprehension and owner
acceptance remain separate observations and decisions.

## Traceability file formats

`scripts/measure-traceability.mjs` consumes these closed JSON schemas; run
`node "$MAP_ROOT/scripts/measure-traceability.mjs" --help` for metric names (invoke via `"$MAP_ROOT"` without changing
`cwd` to the Map product).

### Reader tasks format

```json
{
  "schemaVersion": 1,
  "tasks": [
    {
      "id": "input-to-store",
      "kind": "trace",
      "question": "How does input reach the store?",
      "views": ["request-sequence"],
      "edges": ["message-api", "message-store"]
    },
    {
      "id": "storage-role",
      "kind": "distinction",
      "question": "How does request intake differ from storage?"
    }
  ]
}
```

### Thresholds format

```json
{
  "schemaVersion": 1,
  "views": {
    "request-sequence": { "crossingPairs": 2, "forks": 0, "trace.input-to-store.crossings": 2 },
    "support-map": { "reversals": 0 }
  },
  "exceptions": [
    {
      "view": "support-map",
      "edge": "message-store",
      "metric": "reversals",
      "limit": 1,
      "reason": "An admitted backward segment; the path is checked separately."
    }
  ]
}
```

### Placements format

```json
{
  "schemaVersion": 1,
  "placements": [
    { "view": "request-sequence", "node": "actor", "place": "left" }
  ]
}
```
