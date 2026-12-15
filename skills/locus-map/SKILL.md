---
name: locus-map
description: "Creates or revises Draw visual boards, connected semantic maps, or researched architecture views in Locus Map, records feedback and reuses preferences."
---

# locus-map

Draft options: `skills/locus-map-draft/SKILL.md`. Primitives: `skills/locus-map-primitives/SKILL.md`. Pi: assigned methods only.
Use `locus-map` (`MAP_BIN`), `npx @locus-forge/locus-map`, or `node scripts/locus-map.mjs` in the Map checkout. Resolve Map paths via `productRoot` in `"$MAP_BIN" doctor --json`.
Viewer setup: [setup](references/build-environment.md), `docs/VIEWER-LAUNCH.md`.

## Choose the composition before the profile

Start with [installed Draw](references/draw-skill.md). From its skill directory, read `./references/explanations/index.md` for the reader’s question, output format and visual forms.
Check Draw’s `./references/composition-types/index.md` and type limits. Compare [compositions](references/visual-composition.md) on the same facts and target.
Only for a requested notation or named style, consult [named styles](references/named-styles.md). Check the actual Map route before promising a result.

## Create or revise

Outside Pi:
- **Established form** — After selection, skip exploratory sketches for a proven choice. Use sections 1–6 or [task maps](references/task-maps.md).
- **Custom / analytical tracks** (summaries, catalogs, matrices): Phase 1 Draw templates (`locus-map-draft`, no deep scan) → Phase 2 full grounding directly into `draw-scene-v1` `.locus-map.json`
  (or `.excalidraw` if visual-only) without data loss or rewriting into card boxes.
Read `.locus-map/preferences.md`; revise via `<name>.feedback.md` and [Revise](references/revise.md). In Pi, Build reads preferences only if assigned; current request wins.
For a selected card layout see `skills/locus-map-primitives/references/card-presentation.md` for neutral color, slot limits and naming.

## 1. Frame one diagram

Save the verbatim request, `reader-question`, `audience` and `outputLanguage` in [handoff.md](assets/artifact-handoff.md).
Preserve them on revision. Keep code identifiers literal. Follow `docs/DIAGRAM-COMMUNICATION.md`. Ask only about gaps that change the result.
For “How does it work?”, show ownership, state and a change from initiator to result, including guards.
On interactive explanations, give every node and arrow a useful Inspector note and supporting sources by default.

Use Draw’s **Ordinary workflow cards** only for steps chosen as cards. Show real handoffs. Preserve requested notation.

Record `Must show` from the request/sketch: stages, actors, order or parallel work, hand-offs, decisions, stores, canvas continuity, reading direction, grouping, chronology, adjacency, visible
conclusions and click destinations. Repeated sketch units are a pattern, not a cap. Keep every item and requested diagram type; narrowing returns options to the user. Delegate this frame unchanged.
For a source draft, follow [connected-diagram and ↘ rules](references/connected-diagram.md) and [diagram folder](references/folder.md).

## 2. Choose the family and route from the registry

For [local tasks](references/task-maps.md), preserve edits and the requested composition.
Check bends, arrowheads and branch clearance per `docs/DIAGRAM-COMMUNICATION.md`.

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

Follow [Draw authoring and version guidance](references/draw-skill.md) for the selected source.
Keep the family, route and every `Must show` item. Choose direction before placement per `docs/DIAGRAM-SOURCE.md`.
Put the first answer on the canvas. Target supporting material with `file.md#section`.
Keep `.mjs` (`draw-scene-v1` `Scene` or schema-v1), `.puml` and preview stub, or `.map.json` for JSON-only features (such as a foldable tree).
Reconcile every shown responsibility, relation, guard and boundary with actual sources before building. Semantic corrections return to sources; geometry repairs stay in the build loop.

## 4. Build the Map document and inspect it

Run [preflight](references/build-environment.md) first and include it in briefs. Choose one trusted source from the target project.
Create the topic’s `artifacts/builds/` folder and use a fresh number.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.mjs --out-dir .locus-map/intake/artifacts/builds/1
```

For a PlantUML source use the alternative below.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.puml --out-dir .locus-map/intake/artifacts/builds/1
```

Inspect the PNG and `check.json` against the request and `Must show`. Check [publication](references/folder.md#updates) before replacing a file.
Keep inputs near consumers. Use `--multi-screen` for a panning canvas. Check Fit and each region at 100%. Record separate verdicts for rendering, the requested image and interaction.
See [checks](references/checks.md) for scope and limits. Repair source into the next build dir via [checks and repairs](references/checks.md) and [deliverable updates](references/folder.md#updates).

## 5. Open, edit and reopen

Checkout: `npm run build` once; npm includes the viewer. Standard launch (port `8181`, `~/.locus-map/projects.toml`):

```sh
"$MAP_BIN" view
```

Reuse `8181` in the project. Open the private URL for tabs and Zed. Never share or store it.
For one topic use `"$MAP_BIN" view <diagram>`. See `docs/VIEWER-LAUNCH.md` and `docs/LOCAL-DOCUMENT.md`.
On a copy outside the folder root, check open, move a bound unit, Save and reopen. Preserve presentation edits and check semantic protection.

## 6. Check understanding and hand off

Check grouping, chronology and continuity against the request. Pass requirements and agreed deviations to the reviewer.
For the research route, follow `docs/DIAGRAM-COMMUNICATION.md`: keep unchanged first answers from a fresh reader who receives only the public map, then assess against the sealed key.
This skill grants no agent-launch authority. For drafts without that trial, report comprehension as untested.

Return the folder (`.mjs`/`.puml`, document, `README.md` with verified reopen command), inspected PNG and check report; show PNG inline where supported. State source revision, claims state,
remaining warnings, checks performed and any omitted `Must show` item with who decided it. Source builds stay `claims: "unverified"`. Human acceptance is separate.
Neutral examples: [library examples](assets/examples/README.md); research examples stay with research.
