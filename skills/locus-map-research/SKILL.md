---
name: locus-map-research
description: "Researches sources and prepares an independently reviewed packet for Locus Map authoring. Use for verified claims, component/sequence/decision families or the ArchiMate application subset; ordinary source drafts stay with locus-map."
---

# locus-map-research

Preserve the question and obtain independent review before placement. Map owns intake and delivery.
Outside Pi, use `skills/locus-map/references/01-context/revise.md` for revisions, `locus-map-primitives` for files and links,
and “Project drawing preferences” in `skills/locus-map/references/04-author/pi-handoff.md` for Pi preparation.
Inside Pi use only assigned methods. See `docs/PI-WORKFLOW.md` for setup, runs and reader acceptance.
Set `MAP_ROOT` to `productRoot` from `locus-map doctor --json`. Resolve Map resources there.

Before R0, check `View choice` against `docs/capabilities.json` and its owner docs for family, research entry, profile and limits.
Return missing or incompatible choices to `skills/locus-map/references/02-choice/selection.md` with the original question and content.
The canonical-model API cannot bypass R7. For new or revised explanations use the [local method](references/explanation-design.md).

## Contract and packet

Read the complete [stage contract](references/stages.json) once, using the assigned `contractPath` when supplied.
It defines stage IDs, versions, limits, families and owners. Admission enforces it.

Keep `request.verbatim` and question texts in full; only the 1000000-character packet limit applies to them.
Each `StageResult` contains `schemaVersion`, `contractVersion`, `stageId`, `attempt`, `inputs`, `status`, `payload`, `gaps`.
Get `inputs` from `researchStageInputs(packet, stageId)`: subject input values, not IDs or a hash.
Preserve stable IDs of sources, entities, questions, facts, relations, claims, views, and tasks.
Build, Reading, and Assessment follow these phases (`skills/locus-map/references/authoring-order.md`).
Phase results share one packet in handoff.md, without per-phase reports.

Keep only necessary detail. Retain required fields, sources, conditions, gaps, distinctions, the full R6 projection and draft/unverified.
Before `finish`, correct only contract or meaning errors. Use unique context for an exact `edit` or a full `write`.
Admission rejects tag-shaped map text even in fences, including relation bodies at R5. Use `DIAGRAM_ID` or `OUT_DIR`
instead of angle-bracket placeholders, including in copied paths. Record a gap for such text in verbatim input. Never rename it.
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

[Trace owners and calls](references/explanation-design.md#establish-the-mechanism-from-actual-owners-and-calls) in the actual sources.
For service overviews and audits, identify in-scope inputs and effects before choosing components.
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
in the explanation method. Record the requested notation, reference profile, role shapes, card field order, and
project-specific geometry (such as rounded boundaries/bends) via `visualContract` where applicable. Standard C4
uses `c4-reference-v1`; `compact-b-structure-v1` is retired (`PROFILE_RETIRED`). Keep the requested distinctions;
if the chosen Draw profile is source-only, report the route/profile conflict instead of substituting a different
profile. Label any `--source` mockup as an unverified preview outside verified research output.
Begin the view's `placementIntent` with the choice and its reason.

Before producing R6 or reviewing it at R7, read [projection coverage and review](references/explanation-design.md#projection-coverage-and-independent-review).
Return one view with empty links; the packet also permits multiple views for explicit integrations.

## R7 — independent decision

An independent reviewer follows [R7 review](references/explanation-design.md#r7-review) to check the sources, original request and projection.
Verify the rendered/reopened visual contract (actor, store, boundary, card anatomy, requested corner/connector style)
and separate overview-image answers from answers requiring zoom or Inspector.
Required open findings block acceptance; significant input changes require a current independent decision.

The `.mjs` author receives only the admitted `packet.projection`. The builder repeats the semantic checks before geometry.
Keep `evidence.sourceReview`, `evidence.reader`, `evidence.assessment` absent until obtained; their shape proves no reading.
`docs/PI-WORKFLOW.md` owns Pi acceptance/reading/assessment and its `incomplete` reader limit.
Report the Pi source check, deterministic tests, actual model run and reader check separately.

For a deterministic family build, read the [constructed examples](assets/examples/README.md); their prepared R7 is not actual source review.
