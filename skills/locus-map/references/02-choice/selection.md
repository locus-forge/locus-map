# Select a form that preserves the question

Use this before authoring a new Map explanation or when a selected form cannot keep the request.
Draw chooses the visual composition. Map selects an admitted route and checks whether it preserves the requested answer. Research retains its R0–R7 checks.
Resolve product paths in `docs/capabilities.json` and backticked Map paths from the selected `productRoot`. Follow Markdown links relative to this file.

## From reader need to an admitted entry

1. Keep the verbatim question, audience, delivery surface and `Must show` from the existing handoff.
   Preserve requested stages, roles, branches, human participation, stores and distinctions on their agreed surface,
   including spatial requirements recorded in `Must show`; defaults below apply only to open choices.
   On research, retain the same content in the existing R0 frame and reader tasks; do not add another requirements schema.
   At the first choice, use [installed Draw guidance](draw-skill.md) and check [the delivery surface](visual-composition.md#match-the-layout-to-the-question)
   and [sequential chains and decision branches](visual-composition.md#sequential-chains-and-decision-branches).
   Choose the layout within the family. One complete view may extend beyond the viewport.
   For each view, finish “The reader can now explain …” in the existing `View choice`.
   A first tour might follow one request back to its caller. A second view might compare
   output options. A sequence can serve the first even when a branching workflow serves
   the second. Treat a style reference as a visual preference unless it specifies a notation.
   Record what position, grouping, length and links mean. A fixed notation still needs a readable layout.
2. Read the registry's `families`, `routes` (including `entry`), `sharedLimits`, `unsupported` alternatives and
   `evidenceMeaning`. It describes existing capabilities; runtime admission remains with the linked owners.
   Read the selected family/route docs, plus shared-limit docs relevant to the requested meaning.
3. Select for the reader's needed inference, not a keyword. Use `component` for real physical ownership/nesting,
   `sequence` for an actual common ordered message/reply list across participant lifelines, and `decision` for
   choices, guards and outcomes. `semantic` explains structure, step-by-step workflows, branching pipelines,
   qualitative data flow and independent parallel steps. Keep **Sequence vs Workflow** explicit: a step-by-step
   processing pipeline or a chain of sequential decision points with guards, priority, multiple alternatives, or
   returns is a workflow (`semantic` on `--source`) or `decision` graph with the agreed composition, not a UML
   sequence diagram. Preserve real conditions, priority, any number of alternatives, and returns without forcing
   a binary tree onto arbitrary graphs. "Boundaries" need not mean physical containment;
   "step by step" need not mean a total message order. Do not invent order between independent branches. A
   barrier can be explained in text and conditions, but this gives no typed concurrency or checked full-barrier
   guarantee, in any family.
4. Check family and route in both directions in the registry, then check the source subset and profile separately.
   A broad system question needs structure and a trace of change. It does not by itself require verified claims.
   The `source` route produces a `semantic` draft from a namesake `.mjs`, `.puml` or admitted schema-v1 `.map.json`.
   Use cards for a supported simple graph or a custom `draw-scene-v1` module for a composite. A custom scene
   can depict an interaction with Inspector bindings. For a new custom sequence, read
   “Sequence messages in custom scenes” in `docs/DIAGRAM-SOURCE.md`.
   Use filled dots for isolated events, solid strokes for known spans and short open tips.
   The visual order has no canonical message-order checks.
   For canonical `sequence` use `research` via `--single-diagram`. For an agreed visual-only sketch,
   [standalone Draw](visual-composition.md#current-viewer-boundaries) has no semantic Inspector or outgoing map links.
   Explain any loss and obtain agreement before switching. C4 Component vocabulary and reading areas are not canonical `contains`
   ownership. Source profiles belong to Draw; resolve them through `docs/PLANTUML-SOURCE.md` and the installed
   Draw skill. `docs/DIAGRAM-SOURCE.md` owns Map source admission. Other families and verified claims use
   `research`; the ArchiMate application subset also keeps that workflow.
   Check `docs/DSL-AUTHORING.md`, `docs/MODEL-CONTRACT.md` and `docs/LANGUAGE-COMPATIBILITY.md` for the actual
   combination. A scenario profile admits semantic/decision; the ArchiMate subset admits semantic only.
   Registry `canonical-model` is a low-level API for caller-supplied models, not another ordinary CLI or a way
   around research/R7. An explicit integration request belongs to its API docs and engineering scope.
5. When several admitted forms or compositions could answer, use "Choose the form by comparison" in
   `skills/locus-map-research/references/explanation-design.md`. Consider only useful real alternatives:
   what the reader sees, what moves to an available card, and what is hidden or lost. No quota or render is required.
   An obvious choice needs one sentence. Fit, a grid, a single screen, minimal whitespace, card budgets,
   or the response method cannot remove required meaning; honor an explicitly requested fixed size and
   inspect at that size.
   Compare candidates on the same facts, viewport and allowed actions. Reject lost requirements first.
   For simultaneous task lookup, maximize readable items with the right parent and status. For an overview, rank by recovery of the intended answer.
   Report visible leaves in both cases. Break ties by fewer errors, then fewer actions.
   Reuse the layout for a minor correction if its source is still admitted. Fix mapped text in the source.
   For a retired source, keep the saved document and agree on a new layout before rebuilding a copy.
   Revisit the choice when the question, data shape, output or reading result changes.
6. Keep the purpose, format and visual forms alongside the family, route, profile, rationale and any rejected candidate in the
   existing `View choice`. On research, retain the decision in the existing Narrative Decision and R6 view fields
   (`family`, profile and `placementIntent`), not a parallel packet. Research confirms availability before R0 and R6.
   If no candidate preserves the question, return the concrete conflict and options to the user before authoring.

## Choose what to check

For message order or branching outcomes, use “Investigate message order and outcome conditions” in
`skills/locus-map-research/references/explanation-design.md` from the Map product root. Choose by what the
reader must recover. A question can need both checks even on a single canvas.

In the existing [View choice](../../assets/artifact-handoff.md), give the proposed form, the question to
investigate, what evidence would settle it and what would change the choice. Leave the answer open until
the [source check](../04-author/grounding.md) or R3–R5 supplies it. Keep this brief when the choice is clear.
An illustration of calls or branches can remain a semantic draft. Keep the research route for verified
claims or a canonical sequence or decision view.

## Unsupported formal requests and limited explanations

For a requested formal notation or quantitative encoding in `unsupported`, state that it is unsupported.
Use that entry's `alternative` to explain the nearest bounded option and its specific lost guarantee.
Keep required content: BPMN absence does not prohibit an ordinary process map with steps, actors and conditions.
Conversely, a generic graph is not BPMN, UML activity, a formal DFD or a quantitative chart.
Do not promise that values in labels satisfy numeric axes or proportional encoding.
If the lost guarantee matters to the request, obtain agreement before substituting the explanation;
if no alternative answers the question, leave it unmet and state the needed different tool or owner decision.
If a requested notation is absent from the registry, do not infer support; verify against its linked contract owners.

## Preserve the evidence boundary

A source result stays draft/unverified. A researched result still needs actual source review and R7 before build.
Structural admission, successful build/PNG, native model/Pi execution and reader understanding are distinct evidence.
Use the registry's `evidenceMeaning`; available tests or empty evidence lists are not receipts for observed runs.
Selection neither launches Pi/models nor grants permission to do so. A changed claim returns to its source owner;
changed research meaning requires renewed independent acceptance. Geometry alone cannot accept it.

## Preserve the chosen composition

For a requested notation or style consult [named styles](named-styles.md). For a custom visual composition, author a Draw `Scene`
(`profile: "draw-scene-v1"`) in `<topic>/<topic>.mjs` and attach semantic metadata (`details`, `materials`, `sources`,
`[[links]]`) directly to its bound elements — see `docs/DIAGRAM-SOURCE.md`.

For selected cards only, check the specific Draw guide via [the installed skill](draw-skill.md)
and `skills/locus-map-primitives/references/card-presentation.md`. Draw examples alone do not establish Map support.

- **Custom Draw `Scene` compositions (`draw-scene-v1`):** use `@locus-forge/locus-draw` `Scene` primitives (`wbsTree`,
  `horizontalTree`, `windowFrame`, `indentedTree`, `calloutRail`, `segmentBar`, custom columns/strips) directly in
  `<topic>.mjs` with `withSemanticId(...)` / `block` / `elements` bindings to produce a full clickable `.locus-map.json`
  with Inspector, materials, sources, `[[links]]`, and View/Edit/Save protection.
- **Requested C4:** preserve roles, palette, store cylinders, muted external systems and dashed boundaries. Avoid ad-hoc pastel color overrides.
  Choose [placement by relationship](../04-author/connected-diagram.md#technical-architecture-maps) independently of the card profile.
- **Workflows and grouped overviews:** follow [the layout choice](visual-composition.md#match-the-layout-to-the-question) first.
  Keep the canvas neutral. Reserve `accent` or `tone` for one or two genuine highlights.
  Closed research branches (`no_candidate`, `closed`) stay neutral; never invent synthetic arrows for catalogs or matrices without a real flow.
  Carry the agreed layout into the document. Apply Draw's **Ordinary workflow cards** only to steps already drawn as cards.
  For card-based task boards, keep `T-xxx · Title` and a single status slot in `technology`.
- **Canonical local task lists:** use **`task-card-v1`** on `locus-map build --tasks-dir` (see [task maps](../04-author/task-maps.md)).

Check the selected profile guide before using node overrides.

`c4-reference-v1` rejects node `iconId`, `shape`, `badge`, `tone` and root `source.accent` with `PROFILE_KIND` and
ignores PlantUML style overrides with `PLANTUML_STYLE_IGNORED`. Set `iconId` only when it literally disambiguates
sibling nodes of the same role, using only as many icons as clarify the requested distinctions. Leave `iconId` unset to use the profile's default
glyph otherwise. Follow `skills/locus-map-primitives/references/card-presentation.md` for profile constraints, text validation, task cards and optional reading guides.
