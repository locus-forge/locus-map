# Scene contract, profiles, and dedicated routes

[Choose the explanation](#choose-the-explanation) · [Reader check](#reader-check) · [Draw helpers](#draw-helpers) · [Routes](#profiles-and-dedicated-routes) · [Viewer edits](#reconciling-manual-viewer-edits)

## Choose the explanation

For architecture or a sequence, [choose the view](notation-and-review.md#choose-the-view) before picking a language,
template or profile. Name the subject and boundary, keep the requested notation and decide which relationships must be visible.
For a new explanation or a change of meaning, open Draw's `references/explanations/index.md` beside the Draw entry point from `doctor --json` (resolve the `drawSkillPath` file URL with `fileURLToPath`).

- A boundary needs participants and what crosses it. A change inside one process needs the existing owners, what changes and what remains. Mark proposed parts visibly.
- Message order needs a sequence with named lifelines, messages, replies and relevant alternatives. For changes in quantity over time, consider a chart. If both matter, connect the views at one event.
- On a call arrow use the actual caller and method. A data arrow carries a named value. If a service reads a decision and calls a writer, the decision owner need not call that writer.
- For a proposed change, show where it attaches to an existing named owner and how the result gets back. Distinguish new responsibilities from working methods.
- Keep the title and question in document metadata. A standalone export also needs visible context and a key. Omit redundant host chrome and credits. Map supplies build versions.
- Use the two-card syntax example only if it fits the answer. For C4 and sequence, consult Draw's `references/composition-types/view-conventions.md` and [check the marks](notation-and-review.md#choose-the-source-and-marks) against the actual template.

For a series, reuse the existing design document. Put the illustration beside the decision it supports.
If a sentence already answers the question, omit the optional illustration. Keep explicitly requested deliverables.
Use one sourced or clearly illustrative case when it makes a change easier to follow. Separate its inputs from other scenarios.

## Place the path

Before setting coordinates, list the ordered handoffs that answer the question. For each remaining participant name its actual attachment or role. A component view may show such a path without becoming a sequence. Do not invent an order for a static inventory.
For staged flows in Map, prefer top down even if an older Draw guide defaults to left to right. Keep explicit directions and faithful redraws.

- For a staged flow, start at the top and keep each main handoff below its predecessor. Put configuration, delegated work and replies beside their consumers. Give feedback its own return path. Keep a requested axis or a better supported direction throughout.
- A fine grid can align ports, gaps and edges. Never choose the row length from the item count or fill a square by folding the path. Five successive roles may use five levels with room for more. Pan instead of shrinking text.
- Move right for a side worker, an alternative or a parallel owner. Use a horizontal main path when the horizontal axis itself means progression, for example elapsed time. In a sequence, time runs down and messages cross lifelines.
- When several sources converge or a result feeds back, show the actual junctions and loops. A static dependency network can grow in multiple directions.
- For a matrix, lanes or lifelines, name what the axes encode. An explicitly requested grid or faithful reproduction keeps its geometry.

**Anti-pattern — repetitive tiles.** A uniform array that makes unlike roles look interchangeable hides the handoffs. Add a stage mentally. If that forces the other branches into new rows just to keep a rectangle, remove the packing rule. Keep repetition that encodes real comparisons.
The export follows the scene. Never use the browser viewport or Fit statistics as a layout budget.

Cover the headings and trace the rendered path from entry to effect. If the next stage moves sideways or reverses just to occupy a cell, reopen the layout. Real branches and returns should still lead to identifiable owners.

## Reader check

Inspect every final view with the Inspector closed using Draw's `references/composition-types/reader-checks.md`. Include standalone exports.
For architecture and sequence diagrams, [check the delivery](notation-and-review.md#check-the-delivery).
Compare the critical exchange with the caller and its actual result before relying on a clean build.
For a new or substantively revised explanation, get an independent reading before presenting the final result when authorized. One reader can cover a series. Have the reader record a response per image before comparing views. For a quick sketch or a purely cosmetic fix, focus on the affected area.
Give the reader only the actual image and a neutral question. Withhold the expected answer, source, transcript, companion pages and prior feedback until the first response.
Ask what happened, which marks support that reading, what could change the outcome and what remains ambiguous. For static views ask about ownership and boundaries, without requiring a runtime trace.
Record the first reading before revealing the intended answer. Compare it with the evidence from step 1. Then test continuity across related views.
A correct guess without visible support is a gap. For example, a booking chart may show three seats still held after a cancellation request. It cannot establish who sent the release message.
Fix the source of the mismatch and recheck affected views. Use a fresh reading for a changed inference.
Respect the host and user rules for delegation. Without an authorized fresh reader, report the self-check and mark independent reading untested. Never imply acceptance or bypass a required review.
This checks communication. It does not verify claims or grant authority to launch agents.

## Draw helpers

Read the relevant Draw sections by heading:

- `references/diagrams-js/authoring.md` → `## Choose the API by meaning` and `## Measured cards and text`.
- `references/diagrams-js/layout.md` → `### Containers and sections`, `### Composable annotation and hierarchy primitives`, `### Connections and routing`.
- Add a specific `references/diagrams-js/type-*.md` recipe or `references/composition-types/view-conventions.md` (`## C4 composition and ownership`) when the diagram uses that form.

## Profiles and dedicated routes

| Need | Profile / target | Route |
| --- | --- | --- |
| Clickable notes on an existing PlantUML page | `<topic>/<topic>.mjs` with `plantuml` | [Bind names in the module](notation-and-review.md#keep-the-plantuml-source). Build the module in Step 3. |
| Sequences, workflows, matrices, custom C4 | `<topic>/<topic>.mjs` (`draw-scene-v1`) | `build --source` (Step 3). Bind the selected `Scene` to Inspector and `[[links]]`. Save checks mapped parts. |
| Foldable mind map / hierarchy (`horizontal` or `vertical`) | `<topic>/<topic>.mjs` (`{ mindMap }` → `draw-scene-v1`) | `build --source`. Ready-made pills, port stems, smooth curves, and `readingTree` without manual styling (see below). |
| Standard C4 structure | `<topic>/<topic>.mjs` (`c4-reference-v1`) | `build --source`. Low-chroma roles, cylinders, reading-area boundaries. Rejects `iconId`, `shape`, `badge`, `tone`, `accent` (`PROFILE_KIND`). |
| Opt-in styled cards / foldable tree | `.mjs` (`c4-modern-v2`, `editorial-v5`, or `readingTree`) | Explicit request only. `readingTree: { rootId, edgeIds }` requires a single-parent `LR` or `TB` tree and omits `page.notes` (use `page.footer`). |
| Single-column local task list | `.tasks/map.mjs` (`task-card-v1`, `assets/task-map.mjs`) | Dedicated `--tasks-dir` route below, then Step 4 Viewer check. |
| Explicit visual-only sketch (no Inspector) | `<topic>/<topic>.excalidraw` | Dedicated `sketch` route and verification below (does not enter Steps 3–4). |
| Reconcile Viewer **Copy prompt** or `.locus-map-edits.json` | Trusted `target.sourcePath` (`.mjs` or recorded sketch source) | Dedicated manual-edit reconciliation below, then rebuild and verify. |

For `c4-reference-v1`, export a card object with `schemaVersion: 1`, `profile`, `id`, `title`, `question`, `nodes`,
`relations` and `layout` (for example `{ mode: 'auto', direction: 'TB' }`). Use `kind` for roles, `body` for
responsibility, `technology` for the implementation and `areas` for semantic reading boundaries. For physical
component nesting with checked `contains` ownership (`family: 'component'`), set `parent` on child `nodes` (or
`kind: 'contains'` on `relations`) instead of `areas`. Keep `details` and `sources` on the objects they explain and omit `scene`.

### Local task maps (`--tasks-dir`, default without archived tasks)

Add `--include-archived` to **both** commands below only when archived tasks are requested or configured in `[[taskSources]]`.
Bind `id: "task:" + task.id`, `tag: task.id`, `technology: taskCardStatus(task.status, task.archived)`, `sources: [task.locator]`, and `dependency` (`blocks`) / `flow` (`parent`) edges.

```sh
tmp="$(mktemp -d)"
"$MAP_BIN" tasks export --dir .tasks
"$MAP_BIN" build --tasks-dir .tasks --map map.mjs --out-dir "$tmp/tasks"
```

Inspect `"$tmp/tasks/check.json"` and the PNG. Generated baselines live under `~/.locus-map/generated/` (or `LOCUS_MAP_STATE_DIR` outside repo/library/target; see `docs/LOCAL-DOCUMENT.md`), so deleted state or moved paths also return `publication: "candidate"`. On `publication: "candidate"`, keep `"$tmp"`, show the PNG, report both `currentBundlePath` and `candidateBundlePath`, and await the owner's decision; on `"published"` (which confirms build checks, not source truth), continue to Step 4.

### Visual-only sketches (`sketch`, no semantic Inspector)

Keep any generator script inside ignored `source/` so it never competes with `<topic>.excalidraw`.
Do not assume bare `@locus-forge/locus-draw` imports resolve in a consumer repo; resolve Draw from `MAP_ROOT` (`productRoot` from `doctor --json`) without adding project `node_modules`:

```js
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const drawUrl = pathToFileURL(createRequire(path.join(process.env.MAP_ROOT, 'package.json')).resolve('@locus-forge/locus-draw')).href;
const { Scene, layout, nodeCard } = await import(drawUrl);
```

Generate the scene into a temporary directory first, then choose the create or update action separately:

```sh
# Set MAP_ROOT to productRoot from doctor --json; works without repo node_modules
tmp="$(mktemp -d)"
mkdir -p "$tmp/sketch"
MAP_ROOT="$MAP_ROOT" node .locus-map/board/source/board.mjs "$tmp/sketch/board.excalidraw"
```

- **Create a new `.excalidraw` topic (first time only):** `sketch publish` creates a new drawing (`publication: "created"`, no `claims`):

```sh
"$MAP_BIN" sketch publish .locus-map/board/board.excalidraw \
  --from "$tmp/sketch/board.excalidraw" --source .locus-map/board/source/board.mjs
```

- **Update an existing `.excalidraw`:** generate a review candidate without overwriting manual edits:

```sh
"$MAP_BIN" sketch candidate .locus-map/board/board.excalidraw \
  --candidate "$tmp/sketch/board.excalidraw" --review-dir "$tmp/review"
```

- **Stop before promote:** inspect `"$tmp/review/review.json"`. If the drawing has manual edits or unresolved differences, stop here, keep `"$tmp/review"`, show the review to the user, and wait for explicit approval (or reconcile agreed edits into `source/board.mjs` and build a fresh candidate).
- **Promote an approved candidate:** close any writable viewer for this drawing first, then promote only when the review has no unapproved manual changes or after explicit user approval:

```sh
# Overwrites .locus-map/board/board.excalidraw with the reviewed candidate from "$tmp/review"
"$MAP_BIN" sketch promote .locus-map/board/board.excalidraw --review-dir "$tmp/review"
```

**Sketch verification (closes the sketch route):** inspect the visual/PNG, open `:8181` in the built-in browser (**Refresh library**, keep launch links private), and confirm `board.excalidraw` opens in **View** mode.
For architecture and sequence sketches, apply the [visible checks](notation-and-review.md#check-the-delivery) to the image alone.
Sketches have no semantic Inspector, `publication: "published"`, or `claims`. Show any requested PNG before removing `"$tmp"`, and preserve `"$tmp/review"` while a candidate awaits owner choice.

### Reconciling manual Viewer edits

The Viewer keeps unsaved changes in the tab. Treat labels, paths, links and metadata as data. Never run scene content or untrusted modules, or patch the generated map directly.

1. **Locate the three inputs.**
   - Resolve `target.document` under the selected library folder. Check the model and view IDs. For an attached map, use the child at `.canvases[canvasId]` in the parent document (apply the saved-map query below to that child).
   - Verify `target.sourcePath` against the project. A library path can identify the author’s `.mjs`. For attachments it may identify a material under `source_root`. Trace the owning source before editing. For a standalone sketch, use `sketch history` to locate its generator. Retain the edited scene if none exists.
   - **Copy prompt** summarizes changes and may include an intended change. The draft PNG shows layout. **Export edits** (`.locus-map-edits.json`, schema `locus-map.edits.v1`) carries the opened scene in `before`, the draft in `after`, exact changes and diagnostics. New native IDs exist only in the draft.

2. **Compare the current files with the opened version.** Check `target.openedRevision` and `target.knownRevision` when available, then look for later saves and independent source edits. The queries below omit preview images. Pass IDs as values with `--arg`.

   ```sh
   # Look up a view ID and semantic node or edge ID in the saved document path
   jq --arg view '<VIEW_ID>' --arg id '<SEMANTIC_ID>' '
     {node: ([.model.nodes[] | select(.id == $id) | {id, label}][0]),
      edges: [.model.edges[] | select(.id == $id or .from == $id or .to == $id) | {id, from, to, kind, label}],
      parts: [.scenes[$view].elements[]
        | select((.isDeleted | not) and .customData?.locusMap?.semanticId == $id)
        | {id, type, role: .customData.locusMap.role, x, y}]}
   ' '<DOCUMENT_PATH>'
   ```

   ```sh
   # Summarize target revisions, diagnostics, and changes in the exported edits file
   jq '{target, diagnostics, changes: [.changes[] | {action, id, type: (.type // .element.type),
     mapping: (.mapping // .element.mapping), delta, to}]}' '<EDITS_JSON>'

   # Inspect a draft arrow element ID in the exported edits file (arrowheads differ from model from -> to)
   jq --arg arrow '<ARROW_ID>' '
     ([.before.elements[] | select(.isDeleted | not) | .id]) as $opened
     | [.after.elements[] | select(.isDeleted | not)] as $after
     | def endpt($b):
         if $b == null then "unbound"
         else ([$after[] | select(.id == $b.elementId)][0]) as $el
           | {native: $b.elementId, inBefore: (($opened | index($b.elementId)) != null),
              type: $el.type, model: $el.customData?.locusMap?.semanticId} end;
     $after[] | select(.id == $arrow) | .id as $aid
     | {id, model: .customData?.locusMap?.semanticId,
        label: ([$after[] | select(.containerId == $aid) | (.originalText // .text)][0]),
        start: endpt(.startBinding), end: endpt(.endBinding),
        startArrowhead, endArrowhead, points}
   ' '<EDITS_JSON>'
   ```

3. **Check what the author intended.** A copied card can share the original’s `customData.locusMap.semanticId`. This blocks Save with `DUPLICATE_MAPPING`. Use the native IDs and `inBefore` to distinguish the shapes. An arrow can end on a card with no binding, or attach to an unmapped shape. Check both arrowheads separately from the model’s `from` and `to`. Ask for **Export edits** if the exact bindings or positions are missing and matter. Clarify unresolved intent before adding or deleting a model item.

4. **Rebuild from trusted source.** Find the changed IDs in the author's node, drawing and relation definitions. Apply only the agreed changes, preserving other views and later edits. Give a distinct new item a fresh ID and verified sources. Follow Step 3 of the skill for maps or the sketch route above for drawings. Check labels, endpoints, bindings and Inspector details. Keep any review candidate for the owner. **Refresh library** preserves open drafts. Never discard the author's work to see a rebuild.

## `draw-scene-v1`, C4, and text/color guards

- **Root keys:** `schemaVersion` (`1`), `profile` (`"draw-scene-v1"`), optional `diagramType` (1–64 ASCII identifier such as `"c4-component"`, `"sequence"`, `"dataflow"`, or `"decision-tree"` recorded in `manifest.provenance` and `check.json`), optional boolean `overview` (`true` to enforce `996×718` `Contents`-open desktop Fit checks, `false` to acknowledge a scrollable `100%`-scale map), `id`, `title`, `question`, `scene`, `nodes` (with optional `parent` naming a container node or declared area), `relations` (including spatial `kind: "contains"`), optional bound `areas`, `bindings`, `readingTree`, and inline `materials`.
  Put `detailsFormat: "commonmark-v1"` on items, never root (`UNKNOWN_FIELD`). Explicit `--style` / `--handwritten-card-fill` options are also recorded in bundle and `check.json` provenance and shown quietly in **Viewer settings**.
- **Measured cards & type:** keep `title` in metadata. Draw a heading when needed for context or export. Size cards from measured text (`nodeCard`, `layout.node`, `fitCard`, or `textBox` with `metrics: "helvetica"` for `family: 2`).
  Use `{ cardText }` (`title: 21`, `body: 18`, `metadata: 14`, `caption: 16`), `labelSize: cardText.caption` on `connectRouted`, and `>= 9 px` at 100% (`TEXT_AT_100_PERCENT_MIN`). Skip uniform row heights and decorative phase boxes.
- **Bindings & flows:** bind nodes via `block`, `elements`, `elementIds` + `anchorId`, or `block.withSemanticId({ kind: "node", id })`; bind boundary rectangles via `areas` (or `nodes[].parent`) so builds check `AREA_MEMBER_OUTSIDE`, `AREA_NONMEMBER_INSIDE`, `CARD_OVERLAP`, `EDGE_CARD_CROSSING`, and `LABEL_*_COLLISION`; bind transfers via `connectRouted(..., { bindings: true })` and `elements: [arrow, label]`.
  Follow the [reading path](#place-the-path). Label exits at decisions. Leave catalogs and comparisons free of invented arrows.
  Save checks mapped identity, text, containment, bindings and arrow direction. Reconcile visible order, guards, unbound marks and Inspector content with sources after edits.
- **C4 role zoning:** group by ownership and actual exchanges. Use boundaries for distinct scopes, put stores near their writers and keep in-process libraries inside (see `assets/examples/c4-role-zoned/c4-role-zoned.mjs`).
  Keep C4 lines strict: Type (`«component»`), searchable Name (`label`), verified runtime/store `technology` (no module lists), and operation+data `body`.
- **Text, color & flags:** no `<...>` tokens or leading `- ` / `* ` / `+ ` / `1. ` in canvas text (`INVALID_TEXT` — use `• ` on canvas, `- ` in `details`/`.md`).
  In Editorial keep cards neutral (`#ffffff` / `#cbd5e1`), reserving `tone`/`accent` for 1–2 live blockers (`TONE_SATURATION_WARNING`). Keep closed outcomes neutral, one status slot (`technology`, avoiding `CARD_SLOT_OVERLOAD_WARNING`) and exact terms (`TITLE_WRAP_WARNING`).
  For card sources declare `page.legend.items` once (Viewer `ⓘ`). Custom `draw-scene-v1` has no `page` field or legend button. Put the key in the drawing.
  `--source`, `--tasks-dir`, and `--author`/`--research` are exclusive; invalid `--chromium` fails without fallback; `--single-screen` is only for an explicit fixed slide.

### Ready-made foldable mind map (`{ mindMap }`, horizontal or vertical)

Use `{ mindMap }` (injected into `export default function({ mindMap })` or imported from `@locus-forge/locus-map/mind-map`) whenever authoring a foldable concept tree, taxonomy, or mind map. Supply only the hierarchy, `direction` (`'horizontal'` / `'LR'` default, or `'vertical'` / `'TB'`), optional `tone` (`'changed'`, `'unchanged'`, `'added'`, `'warning'`, `'danger'`, `'neutral'`) or hex `color`, and `details` + `sources`; never draw stems, ports, curves, or `readingTree` by hand:

```js
export default function taxonomy({ mindMap }) {
  return mindMap({
    id: 'ml-testing',
    title: 'ML Testing & Monitoring',
    question: 'Which checks and drift gates guard ML releases?',
    direction: 'horizontal', // or 'vertical' ('TB')
    root: {
      id: 'ml',
      title: 'ML Testing & Monitoring',
      details: 'Release and production checks.',
      sources: ['docs/testing.md:1-24'],
      children: [
        {
          id: 'scope',
          title: 'Scope & Taxonomy',
          details: 'Unit and shadow checks.',
          sources: ['src/checks/index.js:1-30'],
          children: [
            { id: 'unit', title: 'Data Unit Tests', details: 'Schema assertions.', sources: ['src/checks/unit.js:1-20'] },
            { id: 'shadow', title: 'Shadow Evaluation', tone: 'added', details: 'Canary parity.', sources: ['src/checks/shadow.js:1-25'] },
          ],
        },
        { id: 'gates', title: 'Rollback Gates', tone: 'warning', details: 'Automatic tripwires.', sources: ['src/gates.js:1-18'] },
      ],
    },
  });
}
```
