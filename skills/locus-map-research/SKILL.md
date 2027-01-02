---
name: locus-map-research
description: "Use only for explicitly requested verified Locus Map claims, R0–R7 review, canonical component/sequence/decision families or the ArchiMate subset. Ordinary C4 and sequence diagrams stay with locus-map."
---

# locus-map-research

You run formal source research for Locus Map. Keep the subject and product read-only. Obtain independent R7 acceptance
before any layout or build. A canonical model cannot bypass R7.

## Instructions

### Contract and packet

1. **Confirm the request and route.** Return ordinary diagrams, audits and `--source` drafts to `locus-map` unless formal verification is requested.
   In Pi use only assigned stages, commands and allowed read paths. Leave unassigned links closed.
   When applicable, the coordinator adds `project-drawing-preferences` to `methodFiles` for `authorBuild` only.
   Outside Pi set `MAP_ROOT` to `productRoot` from `locus-map doctor --json`.
   - **Read** Before R0 → [stage contract](references/stages.json) → Check family, inputs, outputs and limits once, using the assigned `contractPath` in Pi.
   - **Read** Outside Pi → [private workspace](references/build-and-reading.md) → Keep inputs, journals, builds and S9 records outside `.locus-map/`.

   Check active profiles in `docs/MODEL-CONTRACT.md` (e.g. `presentationProfile: "c4-2b"` pairs with
   `technical.presentation: "explained-v4"`).

   Keep the full question and `request.verbatim` within the 1000000-character packet limit. Preserve stable IDs,
   required fields, sources, conditions, gaps, distinctions, the full R6 projection and draft/unverified status.
   Use `researchStageInputs(packet, stageId)` for `StageResult.inputs` (subject values, never IDs or hashes).
   Before `finish`, correct only contract or meaning errors via exact `edit` or full `write`.
   Admission rejects tag-shaped text even in fences and R5 bodies. Use `DIAGRAM_ID` or `OUT_DIR` in authored text.
   Record a gap if verbatim input contains such text. Never rewrite it.

   For a concrete admission question, read only relevant definitions in `src/research/admission-body.js`.
   Use `researchStageInputs`, R0 `validateR0Payload`, R1 `validateR1Payload`, R2 `validateR2Payload`, R3 `validateR3Payload`,
   R4 `validateR4Payload`/`validateFactsPayload`, R5 `validateRelationsPayload`, R6 `validateR6Payload`/`validateCoverage`/
   `validateDispositions`, R7 `validateR7Payload`/`validateFindings`/`projectionSourceIds`. Use the contract for shape checks.
   Read definitions with `read` by offset. Pi refuses a handoff that used search or listing commands such as `rg`, `grep`, `find` or `ls`.

   Outside Pi, initialize once, apply each stage result to a fresh output path, and validate after R7:

   ```sh
   node "$MAP_ROOT/src/research/cli.mjs" --init PACKET.json
   # Apply each stage result to a fresh output path:
   node "$MAP_ROOT/src/research/cli.mjs" --packet PACKET.json --result STAGE-RESULT.json --out NEXT-PACKET.json
   # Validate the accepted R7 packet:
   node "$MAP_ROOT/src/research/cli.mjs" --validate NEXT-PACKET.json
   ```

   Exit 0 means structural success, 1 subject rejection with an owner, 2 invocation error. Rejection blocks advancement.
   To revise, run `--packet PACKET.json --restart R6 --out REVISED.json`. R6 withdraws projection and review;
   R4 keeps accumulated facts; R3 or earlier withdraws the R4 catalog (added sources, facts, gaps, unit results).
   - **Result** Admitted route and working location, or a conflict identifying the lost guarantee.
   - **Next** Return unsupported notation, source-only profiles or scope conflicts to the coordinator or user. Otherwise start R0 or resume the assigned stage.

### R0 — frame the request

2. **Preserve the question.** Keep the coordinator's `delivery`, `sourceScope`, `scopeIn` and explicit `scopeOut`.
   Only fixed-size delivery bounds the canvas by viewport. Carry axes, continuity, grouping and adjacency into tasks and `placementIntent`.
   - **Read** For framing → [reader tasks](references/explanation-design.md#preserve-the-question-before-choosing-a-story) → Test each requested distinction on its delivery surface.
   - **Result** Verbatim request and tasks. Test coverage per task. `scopeIn` need not appear verbatim. Each `trace` is a connected directed path.
   - **Next** Resolve missing access or material choices before R1.

### R1–R5 — research the mechanism

3. **Trace the implementation.** Cite repository HTTPS identity, full commit, portable path and lines.
   The coordinator freezes documents with `--snapshot-documents`. A changed snapshot blocks the build.
   - **Read** At R1–R5 → [actual owners](references/explanation-design.md#establish-the-mechanism-from-actual-owners-and-calls) → Trace in-scope entry points and effects.
   - **Read** For R3 exchanges → [order and outcomes](references/explanation-design.md#investigate-message-order-and-outcome-conditions) → Derive questions from R0 tasks and R2 owners.
   - **Read** When an R5 action needs detail → [transfer body](references/explanation-design.md#concrete-explanation-of-a-transfer) → Add a sourced `relation.body`.

   Put transferred data in `action`, alternatives in separate conditioned relations and ownership in component descriptions.
   Relation fields `data`, `alternative` and `owner` are unsupported.
   - **Result** Sourced facts, gaps, relations, claims and sealed R5 answer key.
   - **Next** Return contradictions to their owner before R6.

### R6 — confirm the form and project one view

4. **Choose the form by comparison.** Begin `placementIntent` with layout and reason. Record notation, role shapes, card slots and applicable geometry in `visualContract`.
   - **Read** For C4 or sequences → [notation](references/explanation-design.md#review-c4-and-sequence-views) → Choose scope, participant identities and marks.
   - **Read** Before projection → [coverage](references/explanation-design.md#projection-coverage-and-independent-review) → Preserve each required distinction.

   Standard C4 uses `c4-reference-v1`. Reject `compact-b-structure-v1` with `PROFILE_RETIRED`. Label any `--source` mockup an unverified preview.
   - **Result** One readable view (`links: []`) by default, or an acyclic reachable `overview → child` chain (1–32 views) when density exceeds overview readability and delivery permits navigation or static-images.
   - **Next** Resolve route conflicts before sending the complete projection to R7.

### R7 — independent decision

5. **Check the evidence before rendering.** The reviewer must be independent of the authors.
   - **Read** At R7 → [independent review](references/explanation-design.md#r7-review) → Reopen sources and check the verbatim request, coverage and `placementIntent`.
   - **Read** For C4 or sequences → [notation](references/explanation-design.md#review-c4-and-sequence-views) → Reconcile a critical exchange with code and related views.
   - **Gate** Open required findings block acceptance. Changed material inputs invalidate prior R7.
   - **Result** Independent decision on the current revision.
   - **Next** Return defects to the owning stage within contract limits. Only after acceptance proceed to S4–S9.

### S4–S9 — build and assess

6. **Build the accepted projection.** Compile only `packet.projection` via `--author` (`map.fromPacket({diagram, arrange, layout, views})`). Pass `--single-diagram` for one view; omit it for a multi-view chain. Check semantics before geometry.
   - **Read** Outside Pi or for `authorBuild` → [build and reading](references/build-and-reading.md) → In Pi inspect assigned reports and PNGs only. Leave opening to the reader.
   - **Gate** Keep `evidence.sourceReview`, `evidence.reader` and `evidence.assessment` absent until earned.
   - **Result** Separate static checks, [fixtures outside Pi](assets/examples/README.md), live runs, cold reading and human acceptance.
   - **Next** Follow the publication and owner gates. Never overwrite earlier or user-edited files.
