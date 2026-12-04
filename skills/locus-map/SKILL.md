---
name: locus-map
description: "Creates or revises a connected editable diagram from project sources, records diagram feedback and reuses the project’s drawing preferences."
---

# locus-map

Answer the reader's question with one diagram. Draw owns its language and geometry.
Canvas operations: `skills/locus-map-primitives/SKILL.md`. In Pi use only assigned methods.
Use installed `MAP_BIN` or `<checkout>/scripts/locus-map.mjs`. Resolve Map paths from `productRoot` in `"$MAP_BIN" doctor --json`.
Prebuilt npm viewer: [setup](references/build-environment.md), `docs/VIEWER-LAUNCH.md`.

## Create or revise

Outside Pi duties, read the project's optional `.locus-map/preferences.md`. To revise a map, open its sibling
`<name>.feedback.md` and follow [Revise a diagram from feedback](references/revise.md).
In Pi, Build reads preferences only if assigned. The current request takes precedence.

## 1. Frame one diagram

For a new map, save the request verbatim with `reader-question`, `audience` and `outputLanguage` in `handoff.md`
([template](assets/artifact-handoff.md)); preserve it on revision. Use the requested language or the request’s language, keeping code identifiers.
Read `docs/DIAGRAM-COMMUNICATION.md` for the shared reader contract.
Ask only about unknowns that change the result, such as which workflow to show.
A repository without a narrow question means a working overview:
who starts, the main path, the result, important guards and stored state. Keep one diagram, not an automatic view tree.

Record as `Must show` what the request names for the reader to see: stages, actors, order or parallel work,
hand-offs, decisions, stores. A request that names nothing specific needs no list. Keep every item and an explicitly
requested diagram type. Dropping an item, merging requested steps or replacing the subject is a narrowing: return it
to the user with the options. A brief that delegates the diagram passes this frame unchanged.

For a standalone source draft, trace the caller and its handoffs using [one connected diagram](references/connected-diagram.md). Read its destination rules before adding ↘.
Use the [diagram folder and source checkout](references/folder.md).

## 2. Choose the family and route from the registry

For local Tasks, [author the project's editable .mjs](references/task-maps.md) and preserve existing edits.
Use one vertical canvas for all selected statuses with soft curves. Check bends, arrowheads and branch clearance
as described in `docs/DIAGRAM-COMMUNICATION.md`.

First read [direction-first rules](references/checks.md#main-reading-path-warnings), before any layout or build.
Read `docs/capabilities.json` from the selected Map product root and follow [selection](references/selection.md):
choose a family, an admitted route/entry and a compatible profile; read their owner docs and record `View choice`.
For an open choice, compare what each candidate shows, hides or loses.
An unsupported notation needs an explicit limit, a bounded alternative and agreement before semantic substitution.

- **Source draft (default when sufficient):** `source` admits only `semantic`, including `.puml` C4 Component
  vocabulary and reading areas. Read sources/callers; keep each planned node/relation, `path:line` evidence and
  unresolved claims in `facts.md`. Imports, citations and rendering do not establish truth. Continue with sections 3–6.
- **Research route:** verified claims, component/sequence/decision families, the ArchiMate application subset,
  or the full author/reviewer/reader flow, subject to registry and profile admission.
  Use `skills/locus-map-research/SKILL.md` and the [research authoring order](references/authoring-order.md):
  question → mechanism → independent source review → build/open → reader understanding. For an authorized Pi run,
  read [the Pi handoff](references/pi-handoff.md); for reuse after a stopped run, follow `docs/PI-WORKFLOW.md`.

The route sets evidence requirements, not the subject: it can depict research or Pi without executing it.
An instruction not to run Pi limits the method only.
Do not combine research flags with `--source` or silently promote a source draft to a verified result.

## 3. Author the selected source view through Draw

Read [installed Draw authoring](references/draw-skill.md) to resolve `@locus-forge/locus-draw/skill` as a file URL.
Read that `SKILL.md` and required references before authoring; Draw owns PlantUML/schema contracts.

Keep the selected family, route and `Must show` on the agreed surface; Draw refines composition, not the Map family.
Budgets cannot remove required content. A semantic conflict returns to selection and its source owner.

For a source draft choose direction before placement using the main reading path guidance in `docs/DIAGRAM-SOURCE.md`.
Keep the authored `.puml` with its preview stub, or retain the schema-v1 input and generator for JSON-only features such as a foldable tree.
Before building, reconcile each shown responsibility, relation, guard and boundary with the actual sources.
A semantic correction returns to the source/facts and, on the research route, its required review. A geometry-only
repair stays in the authoring/build loop. Moving a card in the viewer cannot establish a new semantic claim.

## 4. Build the Map document and inspect it

```sh
"$MAP_BIN" build --source DIR/<diagram>.puml --out-dir DIR/artifacts/builds/<n>
```

See [build environment](references/build-environment.md) for browser/outputs/preflight. Run preflight before building; include it in build briefs.

Inspect the build's PNG and check report. Compare the starting action, real handoffs and final outcome with the verbatim request and `Must show`.
Keep inputs near their consumers. Use `--multi-screen` when the flow needs more space at reading zoom. Whole-map Fit gives orientation.
Repair the authored source and build into the next directory. Follow [checks and repairs](references/checks.md) and [deliverable updates](references/folder.md#updates).

## 5. Open, edit and reopen

Checkout: `npm run build` once; npm: use the included viewer:

```sh
"$MAP_BIN" view /ABSOLUTE/DIR/<diagram>.locus-map.json
```

Reopen by absolute path. Never save the printed address (`#write=` grants Save).
Open the printed address in the selected browser. `docs/LOCAL-DOCUMENT.md` owns Open, Save and regeneration.
On a copy outside the folder root, check that it opens, a complete card moves, Save succeeds and reopening keeps it.
Presentation edits may be retained; changes to labels, identity or relation direction are refused by design.
A build proves no viewer opening, saved change or reader understanding; record those separately.

## 6. Check understanding and hand off

After a correction, the coordinator records the checked outcome in the same feedback entry.

For research-map demos, lead with the verified read-only viewer URL. Keep it running on the reader’s machine. Include the document and PNG.

For the research route, follow `docs/DIAGRAM-COMMUNICATION.md`: retain unchanged first answers from a fresh reader
who receives the public map and never the key, prior answers or private research history, then a separate assessment
against the sealed key. This skill grants no agent-launch authority or substitution of JSON for the assigned surface.
For drafts without that trial, report comprehension as untested.

Return the folder (`.puml`, document, `README.md` with the verified reopen command), the selected build's
inspected PNG and check report; show the PNG itself where the reply can display images. State the source revision, claims
state, remaining warnings, checks actually performed and any `Must show` item not shown, with who decided it.
A source build is `claims: "unverified"` even when it renders and saves correctly. Human acceptance remains separate.
For a neutral source reproduction, read the [library examples](assets/examples/README.md); research-family examples stay with the research skill.
