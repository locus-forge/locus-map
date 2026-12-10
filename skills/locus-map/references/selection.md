# Select a form that preserves the question

Use this before authoring a new Map explanation or when a selected form cannot keep the request.
`locus-map` owns this choice. Research checks its applicability and preserves R0–R7; it does not create a second selector.
Paths here and in `docs/capabilities.json` start at the explicitly selected Map product root containing `docs/`,
`src/` and `tests/`, not at the installed skill directory or the caller's current directory.

## From reader need to an admitted entry

1. Keep the verbatim question, audience, delivery surface and `Must show` from the existing handoff.
   Preserve requested stages, roles, branches, human participation, stores and distinctions on their agreed surface,
   including spatial requirements recorded in `Must show`; defaults below apply only to open choices.
   On research, retain the same content in the existing R0 frame and reader tasks; do not add another requirements schema.
2. Read the registry's `families`, `routes` (including `entry`), `sharedLimits`, `unsupported` alternatives and
   `evidenceMeaning`. It describes existing capabilities; runtime admission remains with the linked owners.
   Read the selected family/route docs, plus shared-limit docs relevant to the requested meaning.
3. Select for the reader's needed inference, not a keyword. Use `component` for real physical ownership/nesting,
   `sequence` for an actual common ordered message/reply list across participant lifelines, and `decision` for
   choices, guards and outcomes. `semantic` explains structure, step-by-step workflows, branching pipelines,
   qualitative data flow and independent parallel steps. Keep **Sequence vs Workflow** explicit: a step-by-step
   processing pipeline with branching decisions and stage areas is a workflow graph (`semantic` on `--source`
   with an editorial profile), not a UML sequence diagram. "Boundaries" need not mean physical containment;
   "step by step" need not mean a total message order. Do not invent order between independent branches. A
   barrier can be explained in text and conditions, but this gives no typed concurrency or checked full-barrier
   guarantee, in any family.
4. Check family and route in both directions in the registry, then check the source subset and profile separately.
   Ordinary `.puml`/schema-v1 `.map.json` use `source` and produce `semantic` only (`sequence` is admitted on
   the `research` route via `--single-diagram`, not `--source`; never silently substitute one for the other —
   clarify the tradeoff during the component checkpoint, or use standalone Draw `.excalidraw` if an unverified
   sequence sketch is explicitly agreed, noting that `.excalidraw` files can be `[[links]].to` targets
   (`view = "sketch"`, without `node`), but cannot be `[[links]].from` triggers, cannot be pinned in `[models]`,
   and carry no semantic Inspector `details`, `materials`, or `sources`). C4 Component vocabulary and reading areas are not canonical `contains`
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

Built-in card profiles are **recommendations for common, agreed scenarios — not restrictions or a ceiling**.
When a custom visual composition answers the reader's question better than boxed cards, author a Draw `Scene`
(`profile: "draw-scene-v1"`) in `<topic>/<topic>.mjs` and attach semantic metadata (`details`, `materials`, `sources`,
`readingTable`, `[[links]]`) directly to its bound elements — see `docs/DIAGRAM-SOURCE.md`.

Run `locus-map doctor --json`. Resolve `references/presentation-profiles.md` relative to
`drawSkillPath` to compare the installed Draw specimens before selecting the profile and node
overrides. See [locating the Draw skill](draw-skill.md) and `skills/locus-map-primitives/references/card-presentation.md`.

- **Custom Draw `Scene` compositions (`draw-scene-v1`):** use `@locus-forge/locus-draw` `Scene` primitives (`wbsTree`,
  `horizontalTree`, `windowFrame`, `indentedTree`, `calloutRail`, `segmentBar`, custom columns/strips) directly in
  `<topic>.mjs` with `withSemanticId(...)` / `block` / `elements` bindings to produce a full clickable `.locus-map.json`
  with Inspector, materials, sources, `readingTable`, `[[links]]`, and View/Edit/Save protection.
- **Standard C4 architecture overviews (recommended default):** use canonical **`c4-reference-v1`** for Context, Container and
  Component diagrams. Keep its standard C4 roles and built-in low-chroma palette (blue family for owned
  systems/containers/components, cylinder for data stores, muted grey for external systems, dashed system boundaries)
  with no ad-hoc pastel color overrides, decorative badges or extra icons.
- **Workflows, pipelines and grouped overviews (recommended default):** choose **`editorial-v5`** or **`editorial-v4`** (or another Map-admitted editorial
  profile listed in `docs/capabilities.json` and Draw's `references/presentation-profiles.md`). Keep the canvas and cards **neutral by default**:
  reserve `accent` or `tone` for **1–2 genuine highlights** (active pivot, open blocker) rather than coloring most of the board red/amber.
  Closed research branches (`no_candidate`, `closed`) stay neutral; never invent synthetic arrows for catalogs or matrices without a real flow.
  For code-backed workflow steps, follow the 3-slot workflow card pattern (action title, code anchor, `• ` plain-text bullets) with a card-anatomy reading guide
  on non-trivial flows; for grouped task boards, keep `T-xxx · Title` and a single status slot in `technology`.
- **Colored modern C4 cards (opt-in only):** use **`c4-modern-v2`** only when the user explicitly selects modern
  colored presentation cards over canonical `c4-reference-v1`.
- **Canonical local task lists:** use **`task-card-v1`** on `locus-map build --tasks-dir` (see [task maps](task-maps.md)).

On profiles that admit node appearance overrides (`editorial-v2`–`editorial-v5`, `c4-modern-v1`–`c4-modern-v2`;
`c4-reference-v1` rejects node `iconId`, `shape`, `badge`, `tone` and root `source.accent` with `PROFILE_KIND` and
ignores PlantUML style overrides with `PLANTUML_STYLE_IGNORED`), set `iconId` only when it literally disambiguates
sibling nodes of the same role, using only as many icons as clarify the requested distinctions. Leave `iconId` unset to use the profile's default
glyph otherwise. Follow `skills/locus-map-primitives/references/card-presentation.md` for neutral-base color discipline, clear engineering naming, minimalist 3-slot card
anatomy, code-backed workflow card slots (`• ` plain-text bullets), and card-anatomy reading guides.
