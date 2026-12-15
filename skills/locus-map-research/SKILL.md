---
name: locus-map-research
description: "Researches sources and prepares an independently reviewed packet for Locus Map authoring. Use for verified claims, component/sequence/decision families or the ArchiMate application subset; ordinary source drafts stay with locus-map."
---

# locus-map-research

Preserve the question; obtain an independently reviewed projection before placement.
Outside native duties, revise via `skills/locus-map/references/01-context/revise.md`; Map owns intake and delivery;
for Pi preparation see “Project drawing preferences” in `skills/locus-map/references/04-author/pi-handoff.md`.
Outside Pi, `locus-map-primitives` explains canvases, files and links. In Pi, use only the methods declared for your duty.
Use the `productRoot` from `locus-map doctor --json` as `MAP_ROOT` for docs and resources. The CLI prepares, builds and opens maps.
`docs/PI-WORKFLOW.md` owns complete Pi setup, model-backed runs and independent reader acceptance.

Before R0, check `View choice` against `docs/capabilities.json` at the selected Map product root: family,
`research` entry, shared limits and profile must apply. Read their owner docs; the stage contract owns admission.
Return a missing/incompatible choice to `skills/locus-map/references/02-choice/selection.md`, preserving question/content.
The canonical-model API is not an R7 bypass.
For a new explanation or a comprehension fix, apply the [local explanation method](references/explanation-design.md).

## Contract and packet

Read the [executable phase contract](references/stages.json) in full, or use the fully read assigned `contractPath`
when the workflow supplies that contract; do not reread the same rules from both files. Its versions, limits, families and owners
define the research phases; admission decides, this text explains. The codes are its `stageId` values:
R0 Request framing, R1 Repository overview, R2 Components and boundaries, R3 Questions and depth,
R4 Source dossiers, R5 Relations and scenarios, R6 Views, R7 Independent acceptance.

Keep `request.verbatim` and question texts in full; only the 1000000-character packet limit applies to them.
Each `StageResult` contains `schemaVersion`, `contractVersion`, `stageId`, `attempt`, `inputs`, `status`, `payload`, `gaps`.
Get `inputs` from `researchStageInputs(packet, stageId)`: subject input values, not IDs or a hash.
Preserve stable IDs of sources, entities, questions, facts, relations, claims, views, and tasks.
Build, Reading, and Assessment follow these phases (`skills/locus-map/references/authoring-order.md`).
Phase results share one packet in handoff.md, without per-phase reports.

Use the smallest sufficient catalog and explanations. Limits are ceilings, not targets: keep all required fields,
sources, material conditions, gaps and requested distinctions, including the full R6 projection and draft/unverified.
Preserve the request and questions verbatim. Before `finish`, correct contract violations or material meaning errors,
not sufficient wording. Admission refuses tag-shaped text in map text (model, relations, views, pages, areas) as HTML,
even inside a fenced block, and a relation body with it already at R5. Never introduce a placeholder such as `<id>`,
`<diagram>` or `<out-dir>`, also in a path copied from documentation; write `DIAGRAM_ID` or `OUT_DIR` instead.
Keep verbatim input unchanged; if it contains tag-shaped text, record a gap instead of renaming it. Use unique surrounding context for an exact `edit`, or a full `write`.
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

Code 0 means structural admission; 1 — a subject rejection with an owner; 2 — a call or read error.
Output is written only to a new file. A rejection does not permit the next phase.
For a fix, create a new revision via `--packet PACKET.json --restart R6 --out REVISED.json`.
A return to R6 keeps the facts and withdraws the projection/R7 admission; a return to R4 keeps the accumulated facts
and withdraws dependent conclusions; a return to R3 or earlier withdraws the whole R4 catalog, including the sources
and gaps R4 added.

## R0 — frame the request

R0 preserves the verbatim request and the coordinator's `delivery`, `sourceScope`, `scopeIn` and `scopeOut`.
`delivery` declares surfaces, cards/transitions, viewport and assistance. A viewport is not a canvas-size
limit unless the requested delivery is fixed-size. Preserve spatial requirements in the existing frame,
reader tasks and later `placementIntent`, including continuity, axes, grouping and adjacency. `scopeIn` is included subject/source scope;
`scopeOut` lists explicit exclusions, not unmentioned topics. Scope rows are not required canvas labels.
Choose reader tasks from the request within that frame; together they test its required visible dimensions.
Coverage is task-based, not a check of `scopeIn` rows. A `trace` is a connected directed path.

## R1–R5 — research the mechanism

Read the real sources and calling code. A folder, README, import, or valid JSON does not prove execution.
A repository is identified by its HTTPS identity, full revision, portable path, and lines.
An external document is first copied into a new inputs directory via the Pi preparer's explicit `--snapshot-documents`.
Research uses that copy. A change to the original is reflected separately; a change to the accepted copy blocks the build.

At R3, [investigate message order and outcome conditions](references/explanation-design.md#investigate-message-order-and-outcome-conditions)
when the reader needs either. Derive the assignment from R0 reader tasks and R2 components, even without the coordinator's handoff.
Use the existing questions and depth decisions. Keep the R5 answer key sealed.
Direction, condition, and order are required where they carry meaning. Data is expressed in `action`, an alternative
as a separate conditional relation, write responsibility in the entity description. The relation fields `data`,
`alternative`, `owner` are not supported. When a short `relation.action` is not enough, R5 adds a `relation.body`:
first read "Concrete explanation of a transfer" in the explanation method.

## R6 — confirm the form and project one view

R6 checks the selected family's applicability and chooses its composition using "Choose the form by comparison"
in the explanation method. Keep the requested distinctions; return an incompatible family/route to `locus-map`.
Begin the view's `placementIntent` with the choice and its reason.

Before producing R6 or reviewing it at R7, read [projection coverage and review](references/explanation-design.md#projection-coverage-and-independent-review).
Return one view with empty links; the packet also permits multiple views for explicit integrations.

## R7 — independent decision

A reviewer independent of the authors reopens the same sources and checks truth, the verbatim frame and the projection.
Required open findings block acceptance; significant input changes require a current independent decision.

The `.mjs` author receives only the admitted `packet.projection`. The builder repeats the semantic checks before geometry.
Keep `evidence.sourceReview`, `evidence.reader`, `evidence.assessment` absent until obtained; their shape proves no reading.
`docs/PI-WORKFLOW.md` owns Pi acceptance/reading/assessment and its `incomplete` reader limit.
Report the Pi source check, deterministic tests, actual model run and reader check separately.

For a deterministic family build, read the [constructed examples](assets/examples/README.md); their prepared R7 is not actual source review.
