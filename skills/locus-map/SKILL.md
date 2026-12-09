---
name: locus-map
description: "Creates or revises Draw visual boards, connected semantic maps, or researched architecture views in Locus Map, records feedback and reuses preferences."
---

# locus-map

Answer the reader's question with the fitting visual structure in Locus Map. Draw owns genres and geometry.
Draft options: `skills/locus-map-draft/SKILL.md`. Primitives: `skills/locus-map-primitives/SKILL.md`. Pi: assigned methods only.
Use `locus-map` (`MAP_BIN`), `npx @locus-forge/locus-map`, or `scripts/locus-map.mjs`. Resolve paths via `productRoot` in `"$MAP_BIN" doctor --json`.
Viewer setup: [setup](references/build-environment.md), `docs/VIEWER-LAUNCH.md`.

## Create or revise

Outside Pi, pick structure first via [visual composition](references/visual-composition.md):
draft useful options (`locus-map-draft`), build a Draw `.excalidraw` board, or follow sections 1–6 for `.locus-map.json`.
Read `.locus-map/preferences.md`; to revise, use `<name>.feedback.md` and [Revise a diagram from feedback](references/revise.md).
In Pi, Build reads preferences only if assigned. The current request takes precedence.

## 1. Frame one diagram

Save the verbatim request, `reader-question`, `audience` and `outputLanguage` in [handoff.md](assets/artifact-handoff.md).
Preserve them on revision. Use the requested language, keeping code identifiers.
Read `docs/DIAGRAM-COMMUNICATION.md` for the shared reader contract.
Ask only about unknowns that change the result, such as which workflow to show.
Without a narrow question, show who starts, the main path, result, guards and state in one working overview.

Record as `Must show` what the request names for the reader to see: stages, actors, order or parallel work,
hand-offs, decisions, stores, and spatial requirements from text or a sketch: canvas continuity,
reading direction, grouping, chronology, adjacency, visible conclusions and click destinations.
Treat repeated units in a sketch as a pattern, not a maximum count. A request that names nothing specific needs no list. Keep every item and an explicitly
requested diagram type. Dropping an item, merging requested steps or replacing the subject is a narrowing: return it
to the user with the options. A brief that delegates the diagram passes this frame unchanged.

For a source draft, follow [connected-diagram and ↘ rules](references/connected-diagram.md) and [diagram folder](references/folder.md).

## 2. Choose the family and route from the registry

For local Tasks, [author the project's editable .mjs](references/task-maps.md) and preserve existing edits.
By default, use one vertical canvas for all selected statuses with soft curves; preserve an explicitly requested order or composition. Check bends, arrowheads and branch clearance
as described in `docs/DIAGRAM-COMMUNICATION.md`.

First read [direction-first rules](references/checks.md#main-reading-path-warnings), before any layout or build.
Read `docs/capabilities.json` from the selected Map product root and follow [selection](references/selection.md):
choose a family, an admitted route/entry and a compatible profile; read their owner docs and record `View choice`.
For an open choice, compare what each candidate shows, hides or loses.
An unsupported notation needs an explicit limit, a bounded alternative and agreement before semantic substitution.

- **Source draft (default when sufficient):** `source` admits only `semantic`, including `.puml` C4 Component
  vocabulary and reading areas. Read sources/callers; keep each planned node/relation, `path:line` evidence and
  unresolved claims in `facts.md`. Imports, citations and rendering do not establish truth. Continue with sections 3–6.
- **Research route:** verified claims, component/sequence/decision, ArchiMate subset,
  or author/reviewer/reader flow, per registry admission.
  Use `skills/locus-map-research/SKILL.md` and [research authoring order](references/authoring-order.md):
  question → mechanism → source review → build/open → reader trial. Authorized Pi runs:
  [Pi handoff](references/pi-handoff.md); stopped-run reuse: `docs/PI-WORKFLOW.md`.

Route sets evidence rules, not subject: it can depict research/Pi without running it.
Never mix research flags with `--source` or promote a draft to verified.
Outside Pi duties, check [component checkpoint](references/component-checkpoint.md) before authoring when its triggers apply.

## 3. Author the selected source view through Draw

Read [installed Draw authoring](references/draw-skill.md) to resolve `@locus-forge/locus-draw/skill` as a file URL.
Read that `SKILL.md` and required references before authoring; Draw owns PlantUML/schema contracts.

Keep the selected family, route and `Must show` on the agreed surface; Draw refines composition, not the Map family.
Budgets cannot remove required content. A semantic conflict returns to selection and its source owner.

Choose source direction before placement per `docs/DIAGRAM-SOURCE.md`.
Keep the `.puml` and preview stub, or keep schema-v1 input and generator for JSON-only features (such as a foldable tree).
Before building, reconcile each shown responsibility, relation, guard and boundary with the actual sources.
Semantic corrections return to sources and required research review; geometry repairs stay in the build loop.
Moving a card cannot establish a claim.

## 4. Build the Map document and inspect it

```sh
"$MAP_BIN" build --source DIR/<diagram>.puml --out-dir DIR/artifacts/builds/<n>
```

Run [build preflight](references/build-environment.md) before building; include it in briefs.

Inspect the build's PNG and check report against the request, real handoffs and `Must show`.
Keep inputs near consumers; on `build --source`, use `--multi-screen` for a continuous canvas read by panning.
Whole-map Fit gives orientation; inspect each region at 100%. Check fixed-size images at the requested size.
See [checks](references/checks.md) for the switch’s scope and preserved limits.
Repair source into the next build directory via [checks and repairs](references/checks.md) and [deliverable updates](references/folder.md#updates).

## 5. Open, edit and reopen

Checkout: `npm run build` once; npm includes the viewer. Standard launch (port `8181`, `~/.locus-map/projects.toml`):

```sh
"$MAP_BIN" view
```

Running `8181`: open `http://127.0.0.1:8181/?cwd=<dir>` or **Refresh library**.
Isolated topic: `"$MAP_BIN" view <diagram>`. Never save `#write=`.
See `docs/VIEWER-LAUNCH.md` and `docs/LOCAL-DOCUMENT.md`.
On a copy outside folder root, check open, whole-card move, Save and reopen.
Presentation edits may be retained; semantic edits are refused. Record opening, saving and comprehension separately from a build.

## 6. Check understanding and hand off

Compare composition with the request/sketch: green geometry cannot accept lost grouping, chronology or canvas continuity.
Pass the requirements and agreed deviations to the reviewer with the output.
After a correction, the coordinator records the checked outcome in the same feedback entry.

For the research route, follow `docs/DIAGRAM-COMMUNICATION.md`: retain unchanged first answers from a fresh reader
who receives the public map and never the key, prior answers or private research history, then a separate assessment
against the sealed key. This skill grants no agent-launch authority or substitution of JSON for the assigned surface.
For drafts without that trial, report comprehension as untested.

Return the folder (`.puml`, document, `README.md` with the verified reopen command), the selected build's
inspected PNG and check report; show the PNG itself where the reply can display images. State the source revision, claims
state, remaining warnings, checks actually performed and any `Must show` item not shown, with who decided it.
Source builds remain `claims: "unverified"`. Human acceptance is separate.
Neutral examples: [library examples](assets/examples/README.md); research examples stay with research.
