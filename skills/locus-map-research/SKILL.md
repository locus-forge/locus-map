---
name: locus-map-research
description: "Opt-in formal source research and independent R0–R7 review packet for Locus Map. Use for verified claims, component/sequence/decision families, ArchiMate subset, or Pi R0–R7; ordinary maps stay with locus-map."
---

# locus-map-research

You run the opt-in formal research and R0–R7 review route for Locus Map. Preserve the verbatim question, keep sources
and the product read-only, and obtain independent R7 acceptance before any build or layout. Ordinary diagrams and
`--source` drafts stay outside this route.

Outside Pi, follow [formal build, traceability, and cold reading](references/build-and-reading.md) for `S4–S9`,
revisions, and persistent storage in a private research workspace outside `.locus-map/` (retain packets, inputs,
`--author` `.mjs`, journals, builds, and `S9` records there; never create `handoff.md`, `README.md`, `artifacts/work/`,
or `--author` sources inside `.locus-map/`). Inside Pi, keep Pi's own machine contracts, run directories, assigned
methods, and assigned commands; `docs/PI-WORKFLOW.md` owns preparation (`project-drawing-preferences` in
`methodFiles`), native runs, and reader limits. Set `MAP_ROOT` to `productRoot` from `locus-map doctor --json`.

Before R0, confirm an admitted family in [stages.json](references/stages.json) and a research profile (`explained-v4`,
`c4-reference-v1`, `compact-b-scenario-candidate-v1`, or `archimate-application-v1`; see `docs/MODEL-CONTRACT.md` and
`docs/DSL-AUTHORING.md`). Report source-only Draw profiles or unsupported formal notations as conflicts with their lost
guarantee; return route or scope choices to the user or coordinator without narrowing the question. The canonical-model
API cannot bypass R7. Use the [local method](references/explanation-design.md) for explanations.

## Contract and packet

Read [stages.json](references/stages.json) once (or the assigned `contractPath`). It owns stage inputs, outputs, and limits.

Keep `request.verbatim` and question texts in full within the 1000000-character packet ceiling. Populate
`StageResult.inputs` from `researchStageInputs(packet, stageId)` (subject values, never IDs or hashes) and keep stable
IDs across revisions. `S4–S9` build (`--single-diagram --author`, never `--source`), cold reading, and assessment follow R7
([build-and-reading.md](references/build-and-reading.md), `docs/DSL-AUTHORING.md`). Outside Pi, retain those
records in the private research workspace and publish only the verified named `.locus-map.json` into the library
without overwriting prior or user-edited files; inside Pi, keep Pi's own contracts and directories.

Retain required fields, sources, conditions, gaps, distinctions, the full R6 projection, and draft/unverified status
without filler. Before `finish`, fix only contract or meaning errors via exact `edit` or full `write`. Admission rejects
tag-shaped text even inside fences and R5 bodies: write `DIAGRAM_ID` or `OUT_DIR` instead of angle-bracket placeholders,
and record a gap if verbatim input contains tag-shaped text rather than renaming it.

For a concrete admission question, consult only the relevant definitions in `src/research/admission-body.js`:
`researchStageInputs`, R0 `validateR0Payload`, R1 `validateR1Payload`, R2 `validateR2Payload`, R3 `validateR3Payload`,
R4 `validateR4Payload`/`validateFactsPayload`, R5 `validateRelationsPayload`, R6 `validateR6Payload`/`validateCoverage`/
`validateDispositions`, R7 `validateR7Payload`/`validateFindings`/`projectionSourceIds`. The contract suffices for shape checks;
do not read the whole implementation without a specific unresolved question. Read these definitions with `read` by offset:
in the Pi workflow the next stage refuses a handoff that used search or listing commands such as `rg`, `grep`, `find` or `ls`.

```sh
node "$MAP_ROOT/src/research/cli.mjs" --init PACKET.json
node "$MAP_ROOT/src/research/cli.mjs" --packet PACKET.json --result STAGE-RESULT.json --out NEXT-PACKET.json
node "$MAP_ROOT/src/research/cli.mjs" --validate NEXT-PACKET.json
```

Exit 0 means structural admission, 1 a subject rejection with an owner, and 2 an invocation error. Every write targets a
new file, and rejections block the next stage. Create a revision with
`--packet PACKET.json --restart R6 --out REVISED.json`: restarting at R6 withdraws projection/R7; R4 keeps accumulated
facts and withdraws later conclusions; R3 or earlier withdraws the entire R4 catalog (facts, added sources, gaps, unit results).

## R0 — frame the request

Preserve `request.verbatim` and the coordinator's `delivery`, `sourceScope`, `scopeIn`, and `scopeOut`. Viewport
dimensions bound the canvas only when delivery is explicitly fixed-size. Keep spatial requirements (continuity, axes,
grouping, adjacency) in the frame, reader tasks, and later `placementIntent`. `scopeOut` lists explicit exclusions only,
and `scopeIn` rows are not required canvas labels: coverage is evaluated per reader task, where each `trace` is a
connected directed edge path.

## R1–R5 — research the mechanism

[Trace owners and calls](references/explanation-design.md#establish-the-mechanism-from-actual-owners-and-calls) in
actual sources; for service overviews, account for in-scope entry points and effects before fixing components. Cite
repositories by HTTPS identity, full commit, portable path, and lines. Freeze external documents with the Pi preparer's
`--snapshot-documents`; edits to the accepted snapshot block the build.

At R3, [investigate message order and outcome conditions](references/explanation-design.md#investigate-message-order-and-outcome-conditions)
when needed, deriving assignments from R0 tasks and R2 components. Keep the R5 answer key sealed. Express transferred
data in `action`, alternatives as separate conditioned relations, and write ownership in component descriptions (`data`,
`alternative`, and `owner` relation fields are unsupported). Add `relation.body` at R5 only when a short `action` is
insufficient, following "Concrete explanation of a transfer" in
[explanation-design.md](references/explanation-design.md#concrete-explanation-of-a-transfer).

## R6 — confirm the form and project one view

Read [projection coverage and review](references/explanation-design.md#projection-coverage-and-independent-review) and
apply "Choose the form by comparison". Open `placementIntent` with the chosen layout and reason, and record applicable
notation, role shapes, card slots, and geometry in `visualContract`. Standard C4 uses `c4-reference-v1`; reject
`compact-b-structure-v1` with `PROFILE_RETIRED`, report source-only profiles as conflicts, and label any `--source`
mockup as an unverified preview. Return one view with empty links unless multi-view integration was explicitly requested.

## R7 — independent decision

A separate reviewer (never an author) follows [R7 review](references/explanation-design.md#r7-review) to verify cited
sources, the verbatim request, coverage, and `placementIntent` before any rendering. Open required findings block
acceptance, and changed material inputs invalidate an earlier R7.

`S4–S8` compile `.mjs` from `packet.projection` only, repeat semantic checks before geometry, and verify the rendered
visual contract; `S9` separates whole-overview answers from zoom or Inspector answers. Keep `evidence.sourceReview`,
`evidence.reader`, and `evidence.assessment` absent until earned. Report the static Pi source check, deterministic
tests, live model execution, cold-reader trial, and human comprehension or owner acceptance separately: a model reader
proves only that model's reading, and user/owner decisions stay with them.

For deterministic family builds, see [constructed examples](assets/examples/README.md); their prepared R7 is not actual source review.
