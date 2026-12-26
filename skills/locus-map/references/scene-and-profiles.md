# Scene contract, profiles, and dedicated routes

The `nodeCard` + `connectRouted` pattern in `SKILL.md` covers standard maps.
When you need other Draw helpers, convert `drawSkillPath` from `doctor --json` (`file://` URL → path via `fileURLToPath`) and navigate **by section heading** instead of reading entire guides:
- `references/diagrams-js/authoring.md` → `## Choose the API by meaning` and `## Measured cards and text`.
- `references/diagrams-js/layout.md` → `### Containers and sections`, `### Composable annotation and hierarchy primitives`, `### Connections and routing`.
- Add a specific `references/diagrams-js/type-*.md` recipe or `references/composition-types/view-conventions.md` (`## C4 composition and ownership`) when the diagram uses that form.

## Profiles and dedicated routes

| Need | Profile / target | Route |
| --- | --- | --- |
| Workflows, matrices, role-zoned C4 | `<topic>/<topic>.mjs` (`draw-scene-v1`) | `build --source` (Step 3). Full `Scene`, Inspector, `[[links]]`, Save protection. |
| Foldable mind map / hierarchy (`horizontal` or `vertical`) | `<topic>/<topic>.mjs` (`{ mindMap }` → `draw-scene-v1`) | `build --source`. Ready-made pills, port stems, smooth curves, and `readingTree` without manual styling (see below). |
| Declarative C4 cards | `<topic>/<topic>.mjs` (`c4-reference-v1`) | `build --source`. Low-chroma roles, cylinders, reading-area boundaries. Rejects `iconId`, `shape`, `badge`, `tone`, `accent` (`PROFILE_KIND`). |
| Opt-in styled cards / foldable tree | `.mjs` (`c4-modern-v2`, `editorial-v5`, or `readingTree`) | Explicit request only. `readingTree: { rootId, edgeIds }` requires a single-parent `LR` or `TB` tree and omits `page.notes` (use `page.footer`). |
| Single-column local task list | `.tasks/map.mjs` (`task-card-v1`, `assets/task-map.mjs`) | Dedicated `--tasks-dir` route below, then Step 4 Viewer check. |
| Explicit visual-only sketch (no Inspector) | `<topic>/<topic>.excalidraw` | Dedicated `sketch` route and verification below (does not enter Steps 3–4). |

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
Sketches have no semantic Inspector, `publication: "published"`, or `claims`. Show any requested PNG before removing `"$tmp"`, and preserve `"$tmp/review"` while a candidate awaits owner choice.

## `draw-scene-v1`, C4, and text/color guards

- **Root keys:** `schemaVersion` (`1`), `profile` (`"draw-scene-v1"`), `id`, `title`, `question`, `scene`, `nodes`, `relations`, `bindings`, `readingTree`, and inline `materials`.
  Put `detailsFormat: "commonmark-v1"` on items, never root (`UNKNOWN_FIELD`).
- **Measured cards & type:** draw a heading matching `title`. Size cards from measured text (`nodeCard`, `layout.node`, `fitCard`, or `textBox` with `metrics: "helvetica"` for `family: 2`).
  Use `{ cardText }` (`title: 21`, `body: 18`, `metadata: 14`, `caption: 16`), `labelSize: cardText.caption` on `connectRouted`, and `>= 9 px` at 100% (`TEXT_AT_100_PERCENT_MIN`). Skip uniform row heights and decorative phase boxes.
- **Bindings & flows:** bind nodes via `block`, `elements`, `elementIds` + `anchorId`, or `block.withSemanticId({ kind: "node", id })`; bind transfers via `connectRouted(..., { bindings: true })` and `elements: [arrow, label]`.
  Run sequential flows top-down with spine decisions and labeled exits; never draw synthetic arrows across catalogs or matrices.
- **C4 role zoning:** put initiators above the boundary, external providers on one side, consumers on the other, stores below, and in-process libraries inside (see `assets/examples/c4-role-zoned/c4-role-zoned.mjs`).
  Keep C4 lines strict: Type (`«component»`), searchable Name (`label`), verified runtime/store `technology` (no module lists), and operation+data `body`.
- **Text, color & flags:** no `<...>` tokens or leading `- ` / `* ` / `+ ` / `1. ` in canvas text (`INVALID_TEXT` — use `• ` on canvas, `- ` in `details`/`.md`).
  Keep cards neutral (`#ffffff` / `#cbd5e1`), reserving `tone`/`accent` for 1–2 live blockers (`TONE_SATURATION_WARNING`; closed outcomes stay neutral), one status slot (`technology`, avoiding `CARD_SLOT_OVERLOAD_WARNING`), exact terms (`TITLE_WRAP_WARNING`), and `page.legend.items` once (Viewer `ⓘ`).
  `--source`, `--tasks-dir`, and `--author`/`--research` are exclusive; invalid `--chromium` fails without fallback; `--single-screen` is only for explicit fixed 1600×1000 Fit requests.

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

