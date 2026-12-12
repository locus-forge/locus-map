---
name: locus-map
description: "Creates or revises Draw visual boards, connected semantic maps, or researched architecture views in Locus Map, records feedback and reuses preferences."
---

# locus-map

Answer the reader's question with the fitting visual structure in Locus Map. Draw owns genres and geometry.
Draft options: `skills/locus-map-draft/SKILL.md`. Primitives: `skills/locus-map-primitives/SKILL.md`. Pi: assigned methods only.
Use `locus-map` (`MAP_BIN`), `npx @locus-forge/locus-map`, or `scripts/locus-map.mjs`. Resolve paths via `productRoot` in `"$MAP_BIN" doctor --json`.
Viewer setup: [setup](references/build-environment.md), `docs/VIEWER-LAUNCH.md`.

## Recommended profiles (guidance, not restrictions)

Built-in profiles guide common scenarios; they are **recommendations, not ceilings**. Any custom `@locus-forge/locus-draw` `Scene` with semantic metadata (`draw-scene-v1`) builds from `<topic>.mjs`
into a clickable `.locus-map.json` (Inspector `details`, `materials`, `sources`, `[[links]]`, View/Edit/Save):
- **C4 architecture:** `c4-reference-v1` (opt-in colored: `c4-modern-v2`).
- **Workflows, pipelines, grouped overviews:** `editorial-v5` or `editorial-v4` (neutral base).
- **Local project tasks:** `task-card-v1` (`--tasks-dir`).
- **Custom compositions (WBS, trees, rails, boards):** `draw-scene-v1` (`Scene` + metadata in `.mjs`) → `.locus-map.json` with clickable Inspector.

## Create or revise

Outside Pi, route by task shape via [visual composition](references/visual-composition.md):
- **Default tracks** (C4 `c4-reference-v1`, workflows, tasks): go direct via sections 1–6 or [task maps](references/task-maps.md).
- **Custom / analytical tracks** (summaries, catalogs, matrices): Phase 1 Draw templates (`locus-map-draft`, no deep scan) → Phase 2 full grounding directly into `draw-scene-v1` `.locus-map.json`
  (or `.excalidraw` if visual-only) without data loss or rewriting into card boxes.
Read `.locus-map/preferences.md`; revise via `<name>.feedback.md` and [Revise](references/revise.md). In Pi, Build reads preferences only if assigned; current request wins.
Follow `skills/locus-map-primitives/references/card-presentation.md` for neutral color, slot limits and naming.

## 1. Frame one diagram

Save verbatim request, `reader-question`, `audience` and `outputLanguage` in [handoff.md](assets/artifact-handoff.md). Preserve them on revision. Use the requested language, keeping code
identifiers. Read `docs/DIAGRAM-COMMUNICATION.md` for the shared reader contract. Ask only about unknowns that change the result (e.g. which workflow to show). Without a narrow question, show
initiator, main path, result, guards and state.

Record `Must show` from the request/sketch: stages, actors, order or parallel work, hand-offs, decisions, stores, canvas continuity, reading direction, grouping, chronology, adjacency, visible
conclusions and click destinations. Repeated sketch units are a pattern, not a cap. Keep every item and requested diagram type; narrowing returns options to the user. A delegated brief passes
this frame unchanged. For a source draft, follow [connected-diagram and ↘ rules](references/connected-diagram.md) and [diagram folder](references/folder.md).

## 2. Choose the family and route from the registry

For local Tasks, [author the project's editable .mjs](references/task-maps.md) and preserve existing edits. By default, use one vertical canvas with soft curves; preserve any explicit order or
composition. Check bends, arrowheads and branch clearance per `docs/DIAGRAM-COMMUNICATION.md`.

First read [direction-first rules](references/checks.md#main-reading-path-warnings), before layout or build. Read `docs/capabilities.json` from the selected Map product root and follow
[selection](references/selection.md): pick a family, an admitted route/entry and a profile (or `draw-scene-v1`); read their owner docs and record `View choice`.
Compare open candidates by what each shows, hides or loses. Unsupported notations need an explicit limit, bounded alternative and agreement before substitution.

- **Source draft (default when sufficient):** `source` admits `semantic` via `<topic>.mjs` (`draw-scene-v1` custom Draw `Scene` or schema-v1 cards), `.puml` (including C4 Component vocabulary
  and reading areas), or `.map.json`. Read sources/callers; keep planned nodes/relations, `path:line` evidence and unresolved claims in `facts.md`. Continue with sections 3–6.
- **Research route:** verified claims, component/sequence/decision, ArchiMate subset, or author/reviewer/reader flow. Use `skills/locus-map-research/SKILL.md` and
  [research authoring order](references/authoring-order.md): question → mechanism → source review → build/open → reader trial. Authorized Pi runs: [Pi handoff](references/pi-handoff.md);
  stopped-run reuse: `docs/PI-WORKFLOW.md`.

Route sets evidence rules, not subject. Never mix research flags with `--source` or promote a draft to verified.
Outside Pi duties, check [component checkpoint](references/component-checkpoint.md) before authoring when its triggers apply.

## 3. Author the selected source view through Draw

Read [installed Draw authoring](references/draw-skill.md) to resolve `@locus-forge/locus-draw/skill` as a file URL; read its `SKILL.md` and required references before authoring.
Keep the family, route and every `Must show` item. Choose direction before placement per `docs/DIAGRAM-SOURCE.md`.
Put the most relevant material first on each card. Target the answer with `file.md#section`.
Keep `.mjs` (`draw-scene-v1` `Scene` or schema-v1), `.puml` and preview stub, or `.map.json` for JSON-only features (such as a foldable tree).
Reconcile every shown responsibility, relation, guard and boundary with actual sources before building. Semantic corrections return to sources; geometry repairs stay in the build loop.

## 4. Build the Map document and inspect it

```sh
"$MAP_BIN" build --source DIR/<diagram>.puml --out-dir DIR/artifacts/builds/<n>
```

Run [build preflight](references/build-environment.md) before building; include it in briefs. Inspect PNG and `check.json` against the request, real handoffs and `Must show`.
Keep inputs near consumers; use `--multi-screen` for a continuous panning canvas. Inspect Fit for orientation and each region at 100%.
See [checks](references/checks.md) for scope and limits. Repair source into the next build dir via [checks and repairs](references/checks.md) and [deliverable updates](references/folder.md#updates).

## 5. Open, edit and reopen

Checkout: `npm run build` once; npm includes the viewer. Standard launch (port `8181`, `~/.locus-map/projects.toml`):

```sh
"$MAP_BIN" view
```

Running `8181`: open `http://127.0.0.1:8181/?cwd=<dir>` or **Refresh library**.
Isolated topic: `"$MAP_BIN" view <diagram>`. Never save `#write=`. See `docs/VIEWER-LAUNCH.md` and `docs/LOCAL-DOCUMENT.md`.
On a copy outside folder root, check open, whole-card move, Save and reopen. Presentation edits may be retained; semantic edits are refused.

## 6. Check understanding and hand off

Compare composition with the request/sketch: green geometry cannot accept lost grouping, chronology or continuity. Pass requirements and agreed deviations to the reviewer.
For the research route, follow `docs/DIAGRAM-COMMUNICATION.md`: keep unchanged first answers from a fresh reader who receives only the public map, then assess against the sealed key.
This skill grants no agent-launch authority. For drafts without that trial, report comprehension as untested.

Return the folder (`.mjs`/`.puml`, document, `README.md` with verified reopen command), inspected PNG and check report; show PNG inline where supported. State source revision, claims state,
remaining warnings, checks performed and any omitted `Must show` item with who decided it. Source builds stay `claims: "unverified"`. Human acceptance is separate.
Neutral examples: [library examples](assets/examples/README.md); research examples stay with research.
