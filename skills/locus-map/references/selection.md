# Select a form that preserves the question

Use this before authoring a new Map explanation or when a selected form cannot keep the request.
`locus-map` owns this choice. Research checks its applicability and preserves R0–R7; it does not create a second selector.
Paths here and in `docs/capabilities.json` start at the explicitly selected Map product root containing `docs/`,
`src/` and `tests/`, not at the installed skill directory or the caller's current directory.

## From reader need to an admitted entry

1. Keep the verbatim question, audience, delivery surface and `Must show` from the existing handoff.
   Preserve requested stages, roles, branches, human participation, stores and distinctions on their agreed surface.
   On research, retain the same content in the existing R0 frame and reader tasks; do not add another requirements schema.
2. Read the registry's `families`, `routes` (including `entry`), `sharedLimits`, `unsupported` alternatives and
   `evidenceMeaning`. It describes existing capabilities; runtime admission remains with the linked owners.
   Read the selected family/route docs, plus shared-limit docs relevant to the requested meaning.
3. Select for the reader's needed inference, not a keyword. Use `component` for real physical ownership/nesting,
   `sequence` for an actual common ordered message list, and `decision` for choices, guards and outcomes.
   `semantic` can explain structure, processes, qualitative data flow and independent parallel steps.
   "Boundaries" need not mean physical containment; "step by step" need not mean a total message order.
   Do not invent order between independent branches. A barrier can be explained in text and conditions,
   but this gives no typed concurrency or checked full-barrier guarantee, in any family.
4. Check family and route in both directions in the registry, then check the source subset and profile separately.
   Ordinary `.puml`/schema-v1 `.map.json` use `source` and produce `semantic` only. C4 Component vocabulary and
   reading areas are not canonical `contains` ownership. Source profiles belong to Draw; resolve them through
   `docs/PLANTUML-SOURCE.md` and the installed Draw skill. `docs/DIAGRAM-SOURCE.md` owns Map source admission.
   Other families and verified claims use `research`; the ArchiMate application subset also keeps that workflow.
   Check `docs/DSL-AUTHORING.md`, `docs/MODEL-CONTRACT.md` and `docs/LANGUAGE-COMPATIBILITY.md` for the actual
   combination. A scenario profile admits semantic/decision; the ArchiMate subset admits semantic only.
   Registry `canonical-model` is a low-level API for caller-supplied models, not another ordinary CLI or a way
   around research/R7. An explicit integration request belongs to its API docs and engineering scope.
5. When several admitted forms or compositions could answer, use "Choose the form by comparison" in
   `skills/locus-map-research/references/explanation-design.md`. Consider only useful real alternatives:
   what the reader sees, what moves to an available card, and what is hidden or lost. No quota or render is required.
   An obvious choice needs one sentence. Fit, card budgets or the response method cannot remove required meaning.
6. Record family, route/entry, source/profile when applicable, rationale and any rejected real candidate in the
   existing `View choice`. On research, retain the decision in the existing Narrative Decision and R6 view fields
   (`family`, profile and `placementIntent`), not a parallel packet. Research confirms availability before R0 and R6.
   If no candidate preserves the question, return the concrete conflict and options to the user before authoring.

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

## Choose a card presentation

Run `locus-map doctor --json`. Resolve `references/presentation-profiles.md` relative to
`drawSkillPath` to compare the installed Draw specimens before selecting the profile and node
overrides. See [locating the Draw skill](draw-skill.md).

Choose `c4-modern-v2` to explain architecture responsibilities and `editorial-v4` to show what each action does.
Set `iconId` only when it literally disambiguates sibling nodes of the same role, up to 3–5 explicit icons per view.
Leave `iconId` unset to use the profile's default glyph otherwise.
