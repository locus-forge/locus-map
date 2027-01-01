---
updated: "2027-01-01T22:22:22Z"
source_commit: "8424896b80e2"
update_event: "user_request"
context: "changes=L files=19 task=T-58"
---

# Draw sources as Locus Map documents

To reuse a native PlantUML sequence, C4 diagram or class diagram, export
`plantuml` and named bindings from the topic module. See
[Attach Inspector notes to ordinary PlantUML](PLANTUML-BINDINGS.md) for
the optional converter, an example and the sequence edit checks.

Author native `<topic>/<topic>.mjs` modules (supporting both custom `@locus-forge/locus-draw` `Scene` compositions via `draw-scene-v1` and schema-v1 card profiles, preferred for topics with inline materials or helper code under `source/`), `.puml` when [PlantUML support](PLANTUML-SOURCE.md) is available, or schema-v1 `.map.json`. Map compiles the canonical model/chain and produces a draft document. Use `drawSkillPath` for JavaScript and `plantumlSkillPath` for legacy syntax and examples. See [locating the source owner](PLANTUML-SOURCE.md). The separate accepted research packet and `--author` route are unchanged.

A source build prints both producing package versions in a separate strip below the drawing.
The reopened document displays the same caption from `manifest.provenance.tools` outside the drawing.
The running viewer can be newer. Documents with no recorded versions stay unlabelled.

## Retired source profiles

For new Map sources the only Editorial version is `editorial-v5`. Use it when the request names Editorial.
Map rejects `editorial-v1` through `editorial-v4` in new builds and conversions with `PROFILE_RETIRED`.
Draw retains its own examples. Its catalog includes styles outside Map's authoring contract.

Open an existing portable document directly. View, presentation edits, Save and reopen preserve its original
profile. A correction to bound text needs the source. If that source uses a retired profile, keep the saved
document, choose a new composition on a copy and verify the result before replacing anything. Opening a file
never converts its profile.

## Choosing a source layout

Start with the reader's question and the target size. Interactive maps allow zoom and pan.
For C4, [place elements by responsibility](C4-AUTO-LAYOUT.md#role-based-spatial-zoning-for-c4) before aligning them. Check the installed Draw type descriptions, examples
and limits. When exploring alternatives, compare [draft variants](../skills/locus-map/references/draft-variants.md)
on the same facts. Keep the chosen Draw scene, bind its selectable elements and build it as
`draw-scene-v1`. A request for steps or a task hierarchy does not prescribe a card style.
For an explicit notation or style, see [scene and profiles](../skills/locus-map/references/scene-and-profiles.md)
and [ADR-008](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md).

Source C4 Component notation selects card vocabulary and appearance. By default,
`src/authoring/diagramSource.js` compiles source input into one `semantic` view
with `diagram-card-v1` nodes where `areas` represent reading boundaries rather
than canonical `contains` relations. For physical component nesting and checked
containment ownership on `--source` (`c4-reference-v1`, `c4-modern-v2`, or
`editorial-v5`), declare `nodes[].parent` naming an enclosing container node ID
(or `relations` with `kind: "contains"` and optional `layout.family: "component"`):
Map compiles a canonical `family: "component"` view with `contains` edges, routes
cross-component relations with labels, and enforces `CONTAINMENT_CHANGED` across
Save and Reopen. The multi-view canonical model / `--author` route also remains
available; see [family authoring](DSL-AUTHORING.md#author-module).

```sh
# From the project root: build a namesake .mjs topic and keep PNG/check.json in a private temp dir
out="$(mktemp -d)"
locus-map build --source .locus-map/billing/billing.mjs --out-dir "$out/build"
```

Omitting `--out-dir` still publishes `.locus-map/billing/billing.locus-map.json` while discarding
the PNG and `check.json`. If the build reports `publication: "candidate"` because the existing
document differs from its known generated copy, keep `candidateBundlePath` until the user chooses
whether to replace the current document (do not remove `"$out"` first; without `--out-dir`, the
candidate is written under `<topic>/artifacts/`). When recording declared inputs with
`--record-for`, pass a separate persistent `--out-dir` inside `<topic>/artifacts` instead of a
temporary directory; see [observe inputs](VIEWER-LAUNCH.md#observe-inputs-for-an-ordinary-map).

Compatibility `.puml` and `.map.json` inputs always require a fresh `--out-dir` and do not replace
an existing saved topic document:

```sh
# From the project root: compatibility build for .puml or .map.json
out="$(mktemp -d)"
locus-map build --source .locus-map/billing/billing.puml --out-dir "$out/build"
```

The build discovers installed Chrome, Chromium or Edge on macOS/Linux. Optional `--chromium PATH`
(API: `chromiumPath`) overrides `CHROMIUM_PATH`, which overrides discovery. Relative paths start at the
current working directory; use an executable file, not an `.app` directory. Invalid overrides fail without
fallback. No browser is downloaded. See [discovery order and diagnostics](../CONTRIBUTING.md#browser-discovery-and-overrides).
The separate research Pi workflow still requires `chromiumPath`.

Choose `c4-reference-v1` as the default for standard C4 architecture overviews (low-chroma C4 palette, cylinder stores, dashed boundaries, no decorative badges or extra icons).
For an explicit Editorial request, select `editorial-v5`. An ordinary component action shows its name and
any authored technology, with an optional responsibility below, while keeping neutral base cards unless explicit emphasis is warranted.
Use `c4-modern-v2` when the user explicitly opts into colored modern C4 presentation cards with bracketed role and technology. The title-first editorial and modern C4 profiles accept decision nodes,
as does `c4-modern-v1`. These profiles accept per-node
`iconId`, `shape` and `badge` overrides. Find examples in `assets/examples/presentation-profiles/` relative to `plantumlSkillPath`.
Find the icon guide at `references/setup/icon-catalog.md` relative to the
[installed Draw skill](PLANTUML-SOURCE.md#locate-the-installed-language-contract).

In `editorial-v5`, omit `accent` for a neutral page. Keep cards neutral by default and reserve `tone` (`negative`, `caution`, `positive`) or `accent` for 1–2 genuine highlights (such as an active pivot or open blocker) rather than coloring most of the canvas; completed negative outcomes (`no_candidate`, `closed`) stay neutral and explain their result in text. One card can carry either a tone or the existing author accent. Declare each map-specific notation meaning once in `page.legend.items` (or PlantUML `LM_LegendItem`) referencing a real node, relation, or area in the current view; the interactive viewer renders authored entries vertically in order from the `ⓘ` control beside the minimap (without painting a duplicate legend on the canvas) and falls back to profile or bound task conventions when no authored list is supplied. Coverage (`LEGEND_STYLE_MISSING`), collision (`LEGEND_SAMPLE_COLLISION`), tone saturation (`TONE_SATURATION_WARNING`), and stacked card slot (`CARD_SLOT_OVERLOAD_WARNING`) diagnostics remain active.

### Fit a card to its text

For `editorial-v5`, `c4-modern-v2` and `task-card-v1`, set
`layout.cardWidthPolicy` to `{ "mode": "fit-title", "maxWidth": 512 }` to let
Draw size cards from their titles. A node's `width` overrides this choice.
Use `"mode": "tier"` or omit the policy to keep the profile's size tiers.
These settings belong to schema-v1 JSON or the equivalent object returned by
a module. PlantUML cannot represent the overrides. See the
[model limits](MODEL-CONTRACT.md#diagram-card-appearance).

In a custom Draw scene, match the measurement to the displayed font.
For example, use `textBox(scene, x, y, bullets.join("\n"), { width: 466, size: 10.5, family: 2, metrics: "helvetica" })`
for a Helvetica list. The default character-count estimate can wrap a line
that fits. Keep breaks between items and let Draw wrap longer lines within
the available width. Map preserves the line breaks supplied by the scene.

## Custom Draw scenes (`draw-scene-v1`)

A `<topic>/<topic>.mjs` module may build any visual composition with `@locus-forge/locus-draw` (`Scene`, `layout.wbsTree`, `layout.horizontalTree`, `layout.windowFrame`, `layout.indentedTree`, `layout.calloutRail`, `divider`, `insetPanel`, `keyValueRow`, `segmentBar`, custom columns, etc.) and export a Draw Scene document (`profile: 'draw-scene-v1'`, or inferred automatically when `scene` is supplied):

```js
import { Scene } from '@locus-forge/locus-draw';

const scene = new Scene({ style: 'default', seed: 7 });
const card = scene.rect(40, 40, 260, 120, { strokeColor: '#2563eb' });
const title = scene.text(60, 62, 'Family 1 · Baseline', { width: 220, size: 16, family: 2 });
scene.group([card, title]);

export default {
  profile: 'draw-scene-v1',
  diagramType: 'comparison-cards', // optional 1-64 ASCII diagram type recorded in provenance
  id: 'experiment-families',
  title: 'Experiment Families',
  question: 'Which experiment family wins out-of-sample?',
  detailsFormat: 'commonmark-v1',
  scene, // live Scene instance, or scene.toSnapshot() / scene.toObject()
  nodes: [
    {
      id: 'family-1',
      label: 'Family 1 · Baseline',
      elements: [card, title], // or block: placedBlock / elementIds: [...] / withSemanticId(...)
      details: '## Verdict\n\nOutperforms baseline by **+4.2%**.',
      materials: ['materials/family-1.md'],
      sources: ['src/train.py:40-92'],
    },
  ],
  relations: [],
};
```

Both ESM (`import ... from '@locus-forge/locus-draw'`) and CommonJS (`createRequire(import.meta.url)('@locus-forge/locus-draw')`) resolve automatically to the builder's pinned `@locus-forge/locus-draw` package even when `<topic>.mjs` lives outside the Map checkout.

### Processes and repeated runs

Before writing or revising a custom workflow or pipeline module, check
[branching flow layout](DIAGRAM-COMMUNICATION.md#2-accept-a-narrative-decision-before-graph-generation)
and [scene and profiles](../skills/locus-map/references/scene-and-profiles.md).
Open the Draw skill identified by `locus-map doctor --json` (`drawSkillPath`). In its
`references/diagrams-js/authoring.md`, read **Measured cards and text** and
**Separate data, rendering, and HTML chrome**. Check the relationships before borrowing a layout from an older map.

For successive decisions, start down the page. Put each decision on the path and draw each
labelled exit from its own decision. Keep the canvas open. Group stages with headings and space
instead of enclosing every zone in a heavy frame. Measure each card with its actual title,
status and wrapped body. For example, advance by the height returned by Draw's `nodeCard` plus
the gap to the next step. Equalizing heights across a row can bury a short decision in empty space.

For a [template and its runs](LOCAL-DOCUMENT.md#shared-workflows-and-run-data), keep the steps,
decisions and outcomes in one specification. A step can carry `id`, `title`, `role`, `bullets`
and `artifacts`. Resolve status and selected exits by stable ID from the run data.
Use one renderer for the neutral template and the populated run. Show the recorded status in words,
accent the taken branch and keep the other labels legible. A missing result can be unknown.
A retry or a join need not follow the preceding row. These are module conventions, not extra Map fields.

### Editable connections and type

For a custom card, group its frame and text. Use the frame as the node's
`anchorId`. Supply the arrow and its single caption as the relation's
`elements`. Map binds the arrow to the two declared shape anchors and the
existing caption to the arrow. Leave room for the caption at the midpoint.
A caption may abbreviate the semantic label. Avoid a separate mask or copy of
the text. A line, a decoration outside the relation, or multiple text parts
do not identify a unique native arrow caption.

For two Draw `nodeCard` results, ask Draw to bind the route to their frames.
Declare the same source and target in the Map relation.

```js
const { arrow } = layout.connectRouted(scene, input.block, review.block, {
  from: 'right', to: 'left', bindings: true,
});
const relation = { id: 'send', from: 'input', to: 'review', label: 'Send request', elements: [arrow] };
```

Map keeps the ports supplied by Draw. For a manually routed arrow without bindings,
Map derives each missing port from the drawn endpoint and its declared shape.
Dragging a card in **Edit** moves the connected end. Save and reopen the map to
check the route and caption. A changed target or detached end still fails the
[document checks](BUNDLE-FORMAT.md#native-arrow-bindings).

A module function receives `{ cardText }` with sizes for `title` (21), `body`
(18), `metadata` (14) and `caption` (16) in scene units. Pass the corresponding
value as Draw's `size`. Measure before placing the next row. For a wide process,
check that about five neighboring cards remain legible together at desktop
reading zoom. Explicit sizes in existing scenes are preserved.

### Sequence messages in custom scenes

Use a filled dot (9 units across) for an isolated event. When several contacts
belong to one known step, draw a single 6-unit solid stroke on the lifeline
from the first contact to the last. Leave a small overhang at each end.
Keep unrelated events separate, even on the same lifeline. Use a solid call
and a dashed return. Read down the page for message order. The distance
between rows carries no timing information.

Use short open tips by default. For a straight horizontal message, place one
point up to 32 units in from each end. Excalidraw 0.18.1 limits the open tip to half
the last segment. The matching point keeps a bound label centered. This example
connects distinct coordinates `fromX` and `toX` at row `y` in a Draw `scene`.

```js
const dx = toX - fromX;
const inset = Math.sign(dx) * Math.min(32, Math.abs(dx) / 3);
const points = [[fromX, y], [fromX + inset, y], [toX - inset, y], [toX, y]];
const arrow = scene.arrow(points, { endArrowhead: 'arrow', roundness: null });
```

Keep existing bends and the central caption anchor on custom routes.
Bind each mark to the step or participant it explains. Keep the message and
its caption on the relation. Check that a click on each opens the expected
Inspector entry. This is an authoring default for new scenes. Map preserves
saved geometry and never infers a call and return from adjacent rows.

## Declarative sequence diagrams (`sequence-v1`)

For request flows with calls, returns, asynchronous sends, self-calls, shallow decision
frames (`alt` / `else`, `opt`, `break`, `maxDepth <= 2`) and side notes, export a closed
`profile: 'sequence-v1'` object from `<topic>/<topic>.mjs` or a `.json` source instead of
hand-coding pixel coordinates:

```js
export default {
  schemaVersion: 1,
  profile: 'sequence-v1',
  id: 'order-decision-flow',
  title: 'Order decision flow',
  question: 'When does a signal submit an order versus exit early?',
  participants: [
    { id: 'feed', label: 'Market Feed', technology: 'WebSocket', sources: ['src/feed.py:12-40'] },
    { id: 'engine', label: 'Signal Engine', technology: 'Python', sources: ['src/engine.py:20-88'] },
    { id: 'broker', label: 'Broker Gateway', technology: 'REST', sources: ['src/broker.py:10-65'] },
  ],
  messages: [
    {
      id: 'm1', from: 'feed', to: 'engine', label: 'Push bar snapshot', kind: 'async',
      details: 'Delivers the closed 1m bar to the signal evaluator.',
      sources: ['src/feed.py:28-36'],
    },
    {
      id: 'm2', from: 'engine', to: 'engine', label: 'Validate warmup window', kind: 'call',
      details: 'Checks bar continuity before running the model.',
      sources: ['src/engine.py:32-44'],
    },
    {
      id: 'm3', from: 'engine', to: 'broker', label: 'Submit limit order', kind: 'call',
      condition: 'signal == READY',
      details: 'Places a bounded limit order with client idempotency key.',
      sources: ['src/engine.py:60-72'],
    },
    {
      id: 'm4', from: 'broker', to: 'engine', label: 'Order accepted', kind: 'return',
      details: 'Returns broker order ID and working status.',
      sources: ['src/broker.py:42-55'],
    },
    {
      id: 'm5', from: 'engine', to: 'feed', label: 'Emit early-exit metric', kind: 'return',
      condition: 'warmup or gap',
      details: 'Records GAP/WARMUP reason without contacting the broker.',
      sources: ['src/engine.py:76-86'],
    },
  ],
  frames: [
    {
      id: 'f-decision',
      kind: 'alt',
      branches: [
        { guard: 'valid signal', messages: ['m3', 'm4'] },
        {
          guard: 'warmup or gap',
          messages: ['m5'],
          frames: [{ id: 'f-exit', kind: 'break', guard: 'abort submission', messages: ['m5'] }],
        },
      ],
    },
  ],
  notes: [
    { id: 'n-order', message: 'm3', side: 'right', text: 'Idempotency key prevents duplicate fills on retry.' },
  ],
};
```

- **Bounds and ordering:** `2–12` `participants`, `1–48` `messages` (`kind`: `'call'`, `'return'`, `'async'`; optional strictly increasing positive `order`), `0–16` top-level `frames` (`alt` with `1–6` contiguous `branches`, single-branch `opt` and `break`, `maxDepth <= 2`), and `0–16` `notes` (`side`: `'left'` or `'right'`). Inline `materials` are supported at root, per participant, and per message.
- **Automatic layout and checks:** Compiles onto `@locus-forge/locus-draw` `Scene` and `draw-scene-v1` (`diagramType` defaults to `'sequence'`, `requestedProfile` records `'sequence-v1'`) with T-38 notation (`9px` contact dots, `6px` activity spans, dashed `return` arrows, compact `<= 32px` open arrowheads), opaque `#ffffff` masks behind message labels that cross intermediate lifelines, outer-margin notes clear of all lifelines, and clickable per-message Inspector `details`, `materials`, and `sources`.
- **Canonical `family: "sequence"` views:** Research and chain `family: "sequence"` edges (`kind: "sequence"`) also accept optional `messageKind` (`"call"`, `"return"`, or `"async"`, defaulting to `"call"`) across `R5`/`R6` and canonical models, support `compact-b-scenario-candidate-v1` alongside `c4-reference-v1` and `c4-2b`, and render the same T-38 contact dots, activity spans, dashed returns, and compact open arrowheads through `restore()`, `Edit`/`Save`/`Reopen`, and static PNG export.

### Semantic binding options and container boundaries

Attach clickable scene elements to semantic `nodes`, `relations`, and container `areas` using any combination of:

1. **Inline on `nodes` / `relations` / `areas`** (highest precedence per target): `block` (a `PlacedBlock` or array of `PlacedBlock`s), `elements` (element object/ID or array), `elementIds`, and optional `anchorId`.
2. **Top-level `bindings`**: an array of `{ target: { kind, id }, elementIds, anchorId? }` records (`kind`: `"node"`, `"edge"`, or `"area"`).
3. **Draw `PlacedBlock.withSemanticId({ kind, id })` / `scene.getBindings()`**: bindings emitted by `PlacedBlock.withSemanticId(...)` or Draw layout helpers are captured automatically.
4. **Element metadata**: `customData: { locusSemanticId: id }` for a node, `customData: { locusSemanticId: { kind: "edge", id, anchor: true } }` for an arrow, or `customData: { locusSemanticId: { kind: "area", id, anchor: true } }` for an area boundary shape.

Express verifiable container hierarchy in `draw-scene-v1` in either of two ways (instead of unmapped decorative boundary rectangles):

- **Container nodes (`nodes[].parent` → `contains`):** when `node.parent` names another declared `node.id` (or `relations` declares `kind: "contains"` without needing a drawn arrow), Map emits a canonical `contains` edge, exempts the ancestor-descendant pair from `CARD_OVERLAP`, checks enclosure during build (`AREA_MEMBER_OUTSIDE`, `AREA_NONMEMBER_INSIDE`), and refuses Save/Reopen edits that move a child outside its parent container (`CONTAINMENT_CHANGED`).
- **Boundary `areas`:** declare top-level `areas: [{ id, title, nodes: [...], parent?, subtitle?, style?, elements: [boundaryRect] }]` (or reference an `area.id` from `nodes[].parent`). Each area binds to a container shape (`rectangle`, `diamond`, or `ellipse`), populates `layout.areas`, and enforces member and nested-area enclosure across build (`AREA_MEMBER_OUTSIDE` error, `AREA_NONMEMBER_INSIDE` warning) and Save/Reopen (`CONTAINMENT_CHANGED`).

Wrap multi-element visual units (rectangles, overlaid text, badges, icons) in `scene.group([...])` or include all their element IDs in the binding so clicking any child or overlaid text opens that node's Inspector. Unbound decorative elements remain freely editable on the canvas without hijacking clicks.

### Check the meaning of position and length

The editor allows moving and resizing elements. A valid save can still leave a progress bar out of sync with
its label. Keep the underlying facts in bound text and sources. Recheck marks against those facts after edits.
Map does not validate calendar intervals, scheduling or quantitative scales. For a visual approximation,
explain the limit before agreeing on the output. Where only priority is known, use ranked rows without an
implied time axis.

### Build, Inspector, and Edit/Save behavior

- Run `locus-map build --source .locus-map/billing/billing.mjs` (or add a private temporary `--out-dir`; same command as card profiles). Map compiles the scene into a standard bundle (`schemaVersion: 4`, `semanticMappingVersion: 2`, `presentationProfile: 'draw-scene-v1'`), runs official Chromium `restore()` and PNG export, validates semantic admission and cold reopen, and publishes `<topic>/<topic>.locus-map.json` while keeping any protected `candidate` until the user chooses.
- In the Viewer, `draw-scene-v1` maps support the Inspector (`details` CommonMark/LaTeX, inline `materials`, `sources` with editor and **Copy path** actions), incoming and outgoing `[[links]]` from `locus-map.toml` (`from` + `node`), and **View / Edit / Save**. They have no [legend button](VIEWER.md#single-vertical-legend). Draw any required key in the scene.
- Semantic admission permits cosmetic Edit/Save changes (moving, resizing, restyling elements, adding or removing decorative elements) while rejecting semantic drift: deleting or duplicating mapped parts, altering mapped text, reversing or altering mapped relation arrowheads, reassigning bindings, or introducing disallowed frames, images, or hyperlinks. Because custom Draw scenes cannot be auto-regenerated from card templates, `rebuildAvailable` is `false`.

## Package reading files with the diagram

Put the file that best answers the question on **this card** first. The
[Inspector](VIEWER.md#inspector-reading-order) opens that material by default
and lists the files in assignment order. For example, a review card can open
the checks and offer a general overview as the second file. A decision card
can start at a different heading in the same file.

When a Markdown file or section already answers the question, open it directly.
For a task card, put the task's actual `task.md` path in `materials[0]` as
`{ sourcePath: taskPath }`, relative to the source root. Omit `details`.
A citation in `sources` alone leaves the statement behind **Sources**.
Use a standalone note for an explanation specific to the diagram when there
is no suitable document. Start with the explanation and skip a repeated title.

In a native `<topic>/<topic>.mjs` topic module, declare `materials` **inline** on individual nodes or relations, on the root diagram object, or via `export const materials = ...` — no separate `details-files.json` file is needed. File paths resolve relative to `<topic>/` (for example `materials/note.md` or `direction/experiment/note.md`), and portable `sourcePath` values are computed automatically relative to `--source-root` (or the enclosing repository above `.locus-map/`) so sandboxed HTML viewing, the editor action, and **Copy path** work automatically. Native namesake `<topic>/<topic>.mjs` builds publish `<topic>/<topic>.locus-map.json` beside `<topic>.mjs` without overwriting manual Viewer Save edits: a rebuild preserves the existing document and returns a separate `candidate` (`candidateBundlePath` in `--out-dir`, or under `artifacts/` when `--out-dir` is omitted) to keep until the user chooses.

When a `.mjs` source lives inside a library and exports a default function, `locus-map build` passes a deeply frozen read-only `project` catalog snapshot alongside `sourcePrimitives` (`export default ({ project, measureCards, checkGeometry }) => ...`). The snapshot is produced by the same `discoverLibrary` scanner as `Contents` (excluding `main/`, `drafts/`, and ignored folders; sorted by `locus-map.toml#order`) and exposes portable topic records (`slug`, `title`, `question`, `mapPath`, `rootViewId`, `kind`, `status`, `children`) without host absolute paths. Run `locus-map init main` to scaffold the default editable `<folder>/main/main.mjs` overview template (`skills/locus-map/assets/main-page.mjs`); cards on `main` whose `sources` point unambiguously to one library `.locus-map.json` or `.excalidraw` document automatically gain [canvas links](VIEWER.md#links-on-cards-2026-12-26) in the viewer without mutating `locus-map.toml`.

```js
export default {
  schemaVersion: 1,
  id: 'release-review',
  title: 'Release review',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    { id: 'review', label: 'Review', kind: 'component',
      materials: [{ sourcePath: 'docs/guide.md#release-checks' }, 'materials/overview.md#scope'] },
    { id: 'decision', label: 'Decision', kind: 'component',
      materials: [{ sourcePath: 'docs/guide.md#approval' }] },
  ],
  relations: [],
};
```

For `.puml` or `.map.json` sources, `--details-files` remains available to attach Markdown, static HTML, or canvas diagrams (`.locus-map.json`, `.excalidraw`, `.puml`, `.map.json`, or `.mjs`) to nodes or relationships. Native `.mjs` sources reject `--details-files` in favor of inline `materials`. Keep the title and visible relationship label in the diagram source.

Append `#heading-id` to the assigned Markdown reference. Use `'guide.md#release-checks'`
or `{ file: 'guide.md#release-checks', sourcePath: 'docs/guide.md' }` to embed the
file. To link an original, use `{ sourcePath: 'docs/guide.md#release-checks' }`
or, in a native topic, `{ original: 'materials/guide.md#release-checks' }`.
Keep provenance overrides and both sides of `sourcePaths` free of fragments.
Assign each file only once per element.

For `## Release checks`, use `#release-checks`. Use the visible heading text in
lowercase, remove punctuation except hyphens and connector punctuation such as
underscores, and replace whitespace runs with a hyphen. Use `section` for an empty
result. Repeated IDs take the first unused suffix starting at `-1`. Unicode and
UTF-8 percent escapes are accepted. The [model contract](MODEL-CONTRACT.md#reading-targets)
defines the limits. A malformed fragment fails the build. If a heading changes,
the Inspector reports the missing section and keeps the document available.
Check each card and its assigned files after editing headings.

A string embeds that file in the portable document (and auto-computes `sourcePath` for native `.mjs` topics). `{ original: 'materials/full-report.html' }` (native `.mjs`) or `{ sourcePath: 'research/full-report.html' }` stores a path-only reference to the repository original without packaging its content. A local viewer on `127.0.0.1` with an explicit or inferred source root (including read-only `/?tab=...` and `/?cwd=...` workspace links) reads assigned path-only Markdown in the [Inspector](VIEWER.md#inspector-reading-order). For HTML originals (including interactive single-file reports with inline JS such as Plotly or filterable tables, up to 24 MiB), choose **Preview HTML** (floating sandboxed preview) or **Open in browser ↗**; served HTML originals must be self-contained single-file HTML with inline CSS/JS, `data:`/`blob:` images, and `data:` fonts, without external network requests or relative sibling assets. Packaging a large (> 4 MiB) or script-only HTML file as a string fails with an actionable hint to reference it via `{ original }` or `{ sourcePath }` instead. Without the original, the reader can still copy its path and read any packaged explanation. Each reference counts toward the same per-element and document material limits.

When staging files in another directory, add an optional `sourcePaths` object
to the index. Each key is an assigned material's packaged name, and the value
is its original path relative to the repository root, for example
`"sourcePaths": {"review.md": "docs/reviews/review.md"}`. Map stores this
author-supplied provenance as display text and offers **Copy path**. Older files
without recorded provenance show only the packaged file name.

Packaged file paths resolve from the index directory. Image paths resolve from their
own Markdown or HTML file and must stay within that directory tree. Use local
PNG, JPEG or WebP files. HTML can also contain embedded base64 raster images.
Missing files, out-of-tree references and unavailable local images fail the build.
Use up to 12 files per element, 128 files in total, 16 distinct canvas attachments
(at depth 1—an attached canvas cannot itself carry canvas attachments), and
512,000 characters of reading text across the document.
Packaged Markdown files above 16,384 characters share a 32,000-token parsing budget
(blocks and inline tokens). The build reports a limit error if the complete file cannot fit.

Pre-built `.locus-map.json` bundles and native `.excalidraw` drawings are
admitted directly (with transient drawing state stripped). Canvas authoring
sources (`.puml`, `.map.json`, and `.mjs`) are compiled and validated alongside
parent preflight checks, then laid out using the same resolved browser executable
inside the parent's `check.json` failure-reporting boundary (each child and parent
build runs its own browser session). Build-time `.mjs` canvas
sources run once from the admitted local bytes as trusted authoring code in a
Node subprocess with the builder's permissions. Record the original source file in
`sourcePaths` when readers should see **Copy path** and the editor action.

Open the card to read Markdown and its charts. The primary HTML report opens inline with its static text, headings, tables and figures.
If a large report answers the card’s question, assign its original path first and use **Preview HTML** or **Open in browser ↗** in a bound viewer. Report styles,
scripts and interactive widgets are omitted. Export a static figure for a chart
that otherwise depends on JavaScript. Build again after editing an input file.
A successful bundle carries its own reading content and image bytes. Recipients
can open and save it independently of the original paths.

The research `--author` route admits a reviewed research packet. It rejects
`--details-files` so copying a file cannot silently augment reviewed content.

## Output and failure behavior

The output directory must not exist and is never overwritten. A successful
build contains `<id>.locus-map.json`, `<id>.png` and `check.json`; PlantUML input
also writes the admitted `source.map.json`. For interactive builds, `<id>.png` follows the restored
drawing at one pixel per scene unit. It includes 16 units of padding on each side. The version strip
can widen a narrow image. A tall scene stays tall and a wide scene stays wide. If the raster including
the strip exceeds Draw's limits, only the preview scales down. The document keeps all scene coordinates.
Read `check.json` for the actual `png.width`, `png.height` and `png.scale`. These are separate from
the browser's reference `viewport` and its `fit` statistics.

To require a one-to-one PNG with a separate reading filename, use the optional flag below.
Run from the project root and choose a new output directory with an existing parent.

```sh
# From the project root
out="$(mktemp -d)"
locus-map build --source .locus-map/review/review.mjs --out-dir "$out/build" --reading-png
```

`--reading-png` (API `readingPng: true`) also saves the same full-size image as `<id>.reading.png`.
Both files include the Map and Draw versions. Existing scripts can keep using that filename.
`check.json.outputs.readingPng` names the extra file. The CLI returns `readingPngPath` relative
to the working directory. Without the flag both fields are absent. An explicit `--out-dir` retains
the file even for a namesake module. The flag accepts `--multi-screen` and `--overview` and excludes
`--single-screen`, `--tasks-dir` and `--author`.

With the flag, if the full image exceeds Draw's raster limits, the build fails with `RASTER_LIMIT` and publishes no document or
reading PNG. Rebuild without the flag in a fresh directory and inspect each region in the viewer at 100%.

The bundle uses the [feature-selected version](BUNDLE-FORMAT.md) and is reopened through a separate official restore
before publication. Besides the new output directory, a build writes only its own
temporary directories (browser profile, Vite dependency cache and prepared public
assets) and removes them, so builds share no cache. The build page loads fonts and
layout assets from its local server only; its Content-Security-Policy refuses every
other host, so a missing local asset fails the build instead of reaching a CDN.

`check.json.browser` records the selected source, product, version and portable location without a user path.
`check.json.provenance` records the build's closed provenance (`route`, `tools`, and per-view `presentationProfile`, optional `diagramType`, distinct `requestedProfile`, and explicit `style` / `handwrittenCardFill`) on both passing `draft` and post-compile `failed` builds, matching `manifest.provenance` in the saved bundle. Optional root `diagramType` (1–64 ASCII characters) is accepted on `draw-scene-v1`, schema-v1, and PlantUML companion sources, and surfaces quietly under `Viewer settings` (`Document build versions`) alongside any explicit `style`.
Missing browsers yield `BROWSER_REQUIRED` with searched places; launch failures name the selection and override.

Source output is always `status: "draft"` and `claims: "unverified"`.
Rendering, drift checks and source citations do not verify claims. Invalid
source writes diagnostics to stderr and creates no output. A rendering or
reader-check failure exits 2 and publishes `check.json` plus a diagnostic PNG
when available, but no bundle. Import diagnostics retain source line/column;
Map downstream diagnostics use the imported source-location catalog.

When placing labels, Draw counts work performed while trying candidate
positions. A resource-limit diagnostic under `/layout/labels/` names the
relationship being processed when the budget ran out and gives the number of
visible labels and relationships in the whole diagram. Inspect the reported
relationship and nearby routes. A membership or chronology arrow may use a
legend if a visible label would only repeat its meaning.

## Evidence and canonical meaning

Map keeps the source-to-model/chain translation and its admission rules.
Node `details` becomes the semantic body; absent details fall back to canvas
body text. Source `detailsFormat: "commonmark-v1"` becomes model `bodyFormat`
with the same value and survives the semantic document. Unmarked bodies remain
legacy, including the separate research-packet/fromPacket route. Changing only
the format changes meaning and requires semantic admission. CommonMark renders
in the Inspector, not on the canvas; standalone Draw `.excalidraw` is visual-only.
Retain the authored source and `source.map.json` to preserve details outside Map. Relation `details` and `condition` remain Inspector text; conditions
are never automatically appended to the visible label. The Inspector lists
citations under [Sources](VIEWER.md#inspector-reading-order). Adding a path to
`sources` does not verify the claim. Hidden labels keep their semantic text.

### Optional local citation range checks

`buildDiagram({ sourcePath, outputDir, citationBindings, ... })` accepts an
optional object keyed by exact `sources` strings (`path`, `path:line`, or
`path:start-end`). The CLI accepts its JSON file only with `--source`:

```sh
node scripts/build-map.mjs --source diagram.puml \
  --citation-bindings citations.json --out-dir new-output
```

```json
{
  "src/example.js:1-4": {
    "type": "repository",
    "identity": "https://example.org/team/repository",
    "revision": "0123456789012345678901234567890123456789",
    "root": "/absolute/local/worktree",
    "path": "src"
  }
}
```

Use a real full lowercase locally available commit ID. `root` is an explicit
caller-trusted association with the HTTPS repository identity; Map never guesses
from the current directory, a remote URL or a matching path. `path` is the allowed
prefix; the empty string permits the whole repository. The citation key selects
the file and inclusive lines at that commit, regardless of worktree edits.
One exact citation string has one binding; it cannot simultaneously select two
repositories with the same relative file path and line range.

For `type: "document"`, `identity` equals the citation path without its range;
`root` and `path` select the accepted local copy. `revision` is its existing
`sha256:<64 lowercase hex>` snapshot identity, checked by `readLocalSource`.
This reuses the frozen external-document boundary, without adding artifact pins.

The API result, CLI stdout and `check.json` contain `citationChecks`, one row per
distinct citation: `citation`, bound `identity`/`revision` when supplied,
`rangeStatus`, `reasonCode`, `reason`, and `meaning: "unverified"`.

| `rangeStatus` | Observation |
| --- | --- |
| `valid` | The complete inclusive range exists, or the whole text file is available when no lines were cited. |
| `invalid` | The text was available but the line range does not exist. |
| `unavailable` | Source, commit or snapshot is unavailable, scope is exceeded, or text/read limits prevent checking. |
| `unbound` | No explicit binding exists for the exact citation; range checking was refused. |

A citation without lines invents no range; an empty supported file is available,
but line 1 of that file is invalid. LF and CRLF count equally, and a final newline
does not add a line. Reads use `readSourceObservation`: at most 8 MiB per source,
200 lines and 16 KiB of serialized UTF-8 per response, with every continuation
consumed before success. Unsupported UTF-8/control bytes and oversized individual
lines are unavailable. No URL is contacted or Git object fetched; partial clones
are refused. See [local source boundaries](FRESHNESS.md).

Malformed binding data rejects with `INVALID_CITATION_BINDINGS` before cited-source
reads or browser work. So does a well-formed key that no `sources` entry of the
diagram cites, such as a typo or a stale file. Missing or partial bindings keep the old draft behavior
with explicit `unbound`. Range observations also survive in a failed build's
`check.json`; they never replace syntax/render refusals or reject a draft by
themselves. Even a valid range attached to a false claim stays unverified.
Model, scene, portable format and the direct route's empty `evidence` are unchanged.
The research API `buildMap({ bindingsPath, ... })` and
`--author --research --source-bindings` keep their separate binding format and
refusals; they now check full source ranges before materializing evidence.

A changed source claim is a new semantic proposal even when the source is
structurally valid. Reconcile it with the actual sources and the review required
by the chosen route; a save receipt cannot establish its truth. The research
route retains the independent source reviewer, one diagram, a fresh reader's
unchanged first answers and a separate comprehension assessment. See
[reader communication](DIAGRAM-COMMUNICATION.md) and
[the research skill](../skills/locus-map-research/SKILL.md).

## Document edits and protected presentation

The whole card is one canonical Excalidraw group. Shape, optional tag outline,
tag, name, technology, optional body, status, glyph, and C4 store cylinder parts
move together and are checked on save/open. Text edits, removed parts, and
reassigned parts fail semantic admission.

Every profile relation uses one filled target triangle regardless of semantic
kind. A visible label and its mask form one canonical group with the arrow;
hidden relations have only the arrow. Label text changes fail semantic
admission. Arrow and label movement is portable through save/open.

A node's direct area membership remains semantic, not inferred from enclosure.
A fresh build fails when a member escapes; interactive editing retains the
declaration and shows a warning. Moving a complete area is portable, while
changed, hidden, occluded, rebound or regrouped area copy is refused on save/load.

A below-node note is reanchored at its declared 12-unit gap only after the
complete owner card moves with unchanged copy. Translating the complete page or
area preserves group-relative placement. A note cannot move or change copy
independently. These edit/persistence rules belong to Map, not the source parser.

Grid coordinates are resolved after card measurement and are not persisted as
a second position source. Saved admission checks the painted scene without
running Graphviz.

Page text and any retained legend samples use disjoint stable scene IDs and canonical groups.
Fresh Map scenes keep `page.legend` in the model while omitting painted `legend-*` elements from the interactive canvas; retained saved scenes with painted legend parts still enforce the full protected contract on open and save while suppressing only those legend parts in viewer display. Page and graph collisions,
hidden copy, opaque covers, text changes, sample changes, bindings, and foreign
group membership fail. Moving the complete page group remains portable.
Removing a protected mapping, squeezing protected `lineHeight`, or covering a
protected part with either an opaque fill or a sufficiently thick opaque stroke
also fails. A relation or node referenced by a legend sample cannot be restyled on its
own; it must retain the canonical painted treatment represented by that sample.
Saved chain files carry a closed internal cache of protected group-relative
page/area geometry. It is not a source field and contains no automatic node
positions. Cold admission derives role sizes and relative placement from the
model and canonical templates, then requires the cache and scene metadata to
match those independently checked values; editing all three cannot authorize a
forged individual-part move. After an admitted whole-group gesture, save records
the note's group-relative placement as `groupOffset` in the projected page
model rather than turning catalog data into movement authority; this internal
field stores translation only and is not part of the authoring source schema.
The profile card width and wrapped note copy independently determine its size;
a retained offset that collides with graph content or protected page text is
refused.

## Checks and Inspector warnings

Choose a reading mode for `build --source`. Both the `1600×1000` reference slide camera (`fit`) and the realistic
`1280×800` desktop Viewer with the `284 px` `Contents` rail open (`996×718` canvas, `viewerFit`) are measured on every
build without constraining scene layout. The mode selects which readability thresholds gate acceptance; it does not
set the viewer's opening zoom.

| Output | Invocation | Required reading size |
| --- | --- | --- |
| Interactive detail / process map | Default for non-overview maps, `--multi-screen`, or `overview: false` in source | Inspect regions at 100% ([ADR-008](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md)). `readingMode` is `interactive` and `readingZoom` is 1. |
| Interactive overview map | `--overview`, `overview: true` in source, or library overview pages (`main/main.mjs` and `locus-map.toml` `entry` / `parent` targets) | Keeps the 1:1 interactive document and scene PNG while requiring Fit readability in a `1280×800` desktop Viewer with `Contents` open (`996×718` canvas) plus `100%` text minimums. `readingMode` is `overview`. |
| Fixed preview | `--single-screen` | The PNG uses the `1600×1000` reference frame. Everything must be readable at `1600×1000` Fit. `readingMode` is `single-screen`. Inspect the actual slide or print size separately. |

`--overview`, `--single-screen` and `--multi-screen` are mutually exclusive in a single invocation and apply only to `--source`.
In the JavaScript API, `overview: true` selects `overview`, `singleScreen: true` (or legacy `multiScreen: false`) selects `single-screen`,
and `multiScreen: true` (or `overview: false`) selects `interactive`. Source modules and JSON inputs (`draw-scene-v1`, `schema-v1`,
`sequence-v1`, `{ mindMap }`, and PlantUML companions) also accept optional boolean `overview: true | false`; explicit CLI/API flags
override source and library-manifest defaults.

In `interactive` mode, `TEXT_AT_100_PERCENT_MIN` checks the reading size at `100%`. The report keeps `fit` (`1600×1000`) and
`viewerFit` (`996×718`) for orientation and omits Fit failure rows so authors never compress a branching process or multi-step
sequence onto one screen. Inspect every region at `100%`, including exits and the final step, using the viewer or the
[reading PNG](#output-and-failure-behavior).

In `overview` mode, the build enforces `TEXT_AT_100_PERCENT_MIN` alongside three `Contents`-open desktop Viewer checks against
`DIAGRAM_READABILITY.desktopViewer` (`1280×800` window, `996×718` canvas): `VIEWER_FIT_ZOOM_WARNING` warns below `0.70`,
`VIEWER_FIT_ZOOM_MIN` fails below `0.55`, and `VIEWER_RENDERED_TEXT_MIN` fails when any present card role or custom scene text
renders below its pixel minimum at `996×718` Fit zoom. When an overview fails these checks, decompose dense detail into a compact
overview plus linked child views or topics (`locus-map.toml` `[[links]]` / `parent`, or multi-view `chain.links`), or pass
`--multi-screen` (or `overview: false` in the source) only when the page is intentionally a scrollable `100%`-scale index or detail
board. Never compensate for an unreadable oversized overview by generating multi-tab HTML reports or CSS-zoomed cropped wrappers
around one giant image.

Only `--single-screen` frames a `1600×1000` slide PNG and applies the `1600×1000` slide thresholds (`FIT_ZOOM_WARNING` below `0.70`,
`FIT_ZOOM_MIN` below `0.55`, and `RENDERED_TEXT_MIN`).

For cards, names require 13 px, body, technology and visible relation labels 10 px, tags, notes, legend and footer 9 px, and page titles 22 px.
Empty tiers and hidden labels are excluded. Custom `draw-scene-v1` scenes have no card slots.
The smallest nonblank, non-deleted text in the scene must reach 9 px at the chosen reading scale.
This text check uses scene font sizes without assigning card roles, while `evaluateDiagramChecks` also populates `layout` and checks `CARD_OVERLAP`, `LABEL_CARD_COLLISION`, `LABEL_LABEL_COLLISION`, `LABEL_EDGE_COLLISION`, `EDGE_CARD_CROSSING`, `AREA_MEMBER_OUTSIDE` (`error`), and `AREA_NONMEMBER_INSIDE` (`warning`) across straight and curved polylines, declared container nodes, bound `areas`, and thin sequence lifelines.

Pass `--style handwritten` for Excalifont. To add diagonal card fills, also pass `--handwritten-card-fill hachure`. The default handwritten card face retains its profile fill. With hatching, ordinary white editorial cards use a pale gray hatch, while the accent keeps its own color. Card text and relation lines retain their independent paint. ArchiMate retains the prescribed notation fills.

For card profiles the build also checks actual browser text overflow, card/label/page collisions,
glyph/text overlap, area member escape, unrelated edge crossings, unsupported geometry, semantic
admission, bundle readback, and official restore. `TITLE_WRAP_WARNING` warns when a card title
wraps awkwardly without an explicit author line break: three or more lines (`many-lines`), a
two-line wrap on a standard rectangular card that would fit on one line at the profile's wider
card size (`wider-size-fits`), or a trailing short or unbalanced single-word orphan line (`orphan-wrap`),
reporting each flagged node's `extraWidthPx` deficit and `suggestedSize` when available.
`DETAILS_MISSING` warns for internal nodes and
visible labelled relations without Inspector details (packaged `markdown`, `report`, `canvas`, or path-only linked `.md`/`.markdown` originals satisfy the check; path-only `.html` originals and empty elements still warn). `SOURCES_MISSING` warns
for nodes and relations without cited sources. These warnings do not verify or
reject the diagram; they identify missing explanatory evidence.

When building from CLI sources, Locus Map reads optional `[inspector]` rules
(`mode = "either" | "note" | "document" | "dedicated"` and `markdown_dir`, with
deprecated alias support for legacy `allow_note` and `markdown`) from
`~/.locus-map/settings.toml` and `<library>/settings.toml`. These checks cover
internal semantic nodes and exclude relations, external nodes and task cards.
Viewer builds of unbuilt topics skip these settings.

- `INSPECTOR_MIXED_DESCRIPTION` flags a node in `mode = "either"` that authors explicit inline `details` alongside a Markdown material (non-Markdown `canvas` and HTML attachments remain allowed with `details`).
- `INSPECTOR_MARKDOWN_DISALLOWED` flags a node that attaches a Markdown material when `mode = "note"`.
- `INSPECTOR_NOTE_DISALLOWED` flags an explicit inline note when `mode = "document"` or `mode = "dedicated"`.
- `INSPECTOR_MARKDOWN_MISSING` checks that `materials[0]` is a qualifying Markdown file when `mode = "document"` or `mode = "dedicated"`.
- `INSPECTOR_MARKDOWN_LOCATION` checks the location of `materials[0]` in `mode = "dedicated"`. Both embedded and linked files qualify inside the topic's `markdown_dir` (default `"materials"`). Set it to `"."` for the topic root and its subfolders, or choose a folder such as `"direction/notes"`. Hidden and reserved lifecycle folders are excluded at every depth.

For `--source` builds, Map also checks linked originals when a source root is available.
The builder can infer the parent of `.locus-map/` unless it is the home directory or filesystem root.
Use `--source-root` for an explicit binding. `ORIGINAL_MATERIAL_MISSING` flags missing or
unreadable files. `ORIGINAL_MATERIAL_HEADING_MISSING` flags a linked Markdown
`#heading-id` with no matching heading. These checks report non-blocking warnings in
stderr, returned diagnostics and `check.json`. The recorded `inspectorPolicy` contains no host paths.

`CONDITION_NOT_VISIBLE` warns when a nonblank semantic `condition` does not occur
in the relation's visible `label`. Matching uses the complete condition, Unicode
NFC normalization, lowercase text and collapsed whitespace (including line breaks),
with word boundaries to avoid matching `ready` inside `already` or `ready_state`.
Punctuation and operators remain significant. For example, `Send ONLY\nAFTER approval`
with condition `only after approval` passes; `Send` with that condition warns.
A label hidden by `displayLabel: false`, Inspector details or technology text
alone cannot satisfy the check. A shorter paraphrase still warns: repeat the
complete guard in the visible label for a deterministic match. The check does
not infer semantic equivalence or change the label or structured condition;
keep `condition` for the Inspector's dedicated “Only when” section.

Area checks also warn when a relation between two members leaves their painted
area (`AREA_ROUTE_OUTSIDE`), when a route is more than 4× its direct orthogonal
endpoint distance (`EDGE_ROUTE_DETOUR`), when an unobstructed adjacent pair
detours more than 2.5× its gap or abandons its facing sides
(`ADJACENT_EDGE_DETOUR`), and when a relation label or its mask
comes within four scene units of an area boundary stroke
(`AREA_LABEL_BOUNDARY`). Failing `EDGE_ROUTE_DETOUR` and `ADJACENT_EDGE_DETOUR`
checks are also emitted in build `diagnostics` and printed to stderr without
failing the build by themselves. Legitimate arrow traversal remains allowed.
`AREA_NOTE_BOUNDARY` is a build error when any area contour crosses the measured
text box of a page note or an area note. It checks every area regardless of the
note's declared membership or placement (`below` or `cell`), using the visible
text width and alignment rather than empty allocated space. Its diagnostics name
the note and area: declare the note's area membership or place the note entirely
outside the contour. Membership is never inferred. This read-only build check
does not change layout or routes and is disabled for interactive inspection,
Open and Save, including older saved documents.
Automatic relation-label slots avoid area boundary strokes when another slot
exists; an authored `labelPosition` remains authoritative and is reported when
it violates the same clearance. A route on a foreign card border, or within
four scene units of it, fails `EDGE_CARD_CROSSING`.

Legacy saved documents keep their original unmapped area contract and are not
upgraded to diagram-profile page/area style or geometry rules on load.

Independent claim bindings/review are not part of source schema version 1. Use
the existing research route when accepted source-backed claims are required.

Open, Save and regeneration are documented in [local documents](LOCAL-DOCUMENT.md).


## Component ADRs and architectural coverage

Nodes in `schema-v1`, `draw-scene-v1`, and PlantUML companion `objects` accept
optional `coverage` (a plain-text summary up to 1,024 characters or 1–12 scope
items up to 256 characters each) and optional `adrs` (1–16 unique-by-`id`
records with required `id`, `title`, and `status` of `proposed`, `accepted`,
`superseded`, or `deprecated`, plus optional `supersededBy`, `summary`,
`covers`, and a portable `.md` `sourcePath` with optional `#heading-id`).

```js
nodes: [
  {
    id: 'billing_api',
    label: 'Billing API',
    coverage: ['Idempotent charge intake', 'Webhook signature verification'],
    adrs: [
      {
        id: 'ADR-014',
        title: 'Store idempotency keys in PostgreSQL',
        status: 'accepted',
        summary: 'Reject conflicting retries within 24 hours without external cache state.',
        covers: 'Charge submission and retry deduplication',
        sourcePath: 'docs/adr/ADR-014.md#decision',
      },
    ],
  },
];
```

To bind one ADR across multiple components or maps without repeating metadata,
declare `[[adrs]]` in `.locus-map/locus-map.toml` (up to 128 entries, each with
1–64 `targets` tables `{ node, topic?, map?, covers? }`):

```toml
[[adrs]]
id = "ADR-014"
title = "Store idempotency keys in PostgreSQL"
status = "accepted"
summary = "Keep retry keys inside the transactional billing database."
sourcePath = "docs/adr/ADR-014.md#decision"

[[adrs.targets]]
node = "billing_api"
topic = "billing"
covers = ["POST /charges idempotency", "24h key retention"]
```

During `locus-map build`, matched library `[[adrs]]` merge onto target nodes
(an inline node ADR with the same `id` overrides the library entry). Referenced
`.md` files are read from `--source-root` (or the inferred repository root, with
topic-local fallback) and packaged into `model.reading.files` so built
`.locus-map.json` documents render ADR Markdown offline without mixing ADRs into
generic `materials` or triggering `settings.toml` `INSPECTOR_*` warnings.

## Fold an authored tree

For a ready-made foldable hierarchy or mind map without manual styling, export
`mindMap({ id, title, question, direction, root })` from a `.mjs` source (using
the injected `{ mindMap }` helper or `@locus-forge/locus-map/mind-map`, with
`direction: "horizontal"` by default or `"vertical"` for a top-down tree). It
measures single-line pills, routes shared 18-unit port stems and smooth curves,
and emits `draw-scene-v1` with `readingTree` automatically.

In a custom schema-v1 JSON source or `draw-scene-v1` module (such as a two-sided
`layout.roadmapTree` scene), set `readingTree.rootId` to the root node ID and
`readingTree.edgeIds` to the existing relation IDs in sibling reading order.
The declaration covers a single rooted tree in a semantic view. A node with two parents, a cycle
or an additional cross-link requires an ordinary diagram. Existing sources
open with their authored layout. Authors can generate the declaration from
nested JavaScript data without computing coordinates. For `draw-scene-v1` trees,
folding keeps the authored styling, side split and smooth branch curves while
showing a hidden-item count pill on collapsed branches.

In a source checkout, run `node examples/compact-tree/map.mjs > garden.map.json`,
then `node scripts/locus-map.mjs build --source garden.map.json --out-dir garden-build`.
Open the resulting document and use the small round controls beside branch
cards at reading zoom (50% or above). At overview zoom, use Inspector to
fold a branch. The reading view retains authored card widths and wraps a
title only when it exceeds the space available for its own line.
Tab focuses a visible control and Enter or Space toggles it. Clicking the
card itself opens Inspector. The viewer retains nested folds while a parent
is closed. Edit opens the complete drawing, and Save writes its current
full scene. A drawing with positional annotations that cannot be moved as
part of a card retains its original view.

## Default connector shape

New JSON and PlantUML diagrams built with Map inherit Draw's native curved routing. An unreadable default curve fails the build with its diagnostics. Repair the ports, waypoints or card spacing. To request angular links explicitly, use `layout.routing: "orthogonal"` or `skinparam linetype ortho`. Per-relation shape declarations still take precedence. Saved scenes keep their geometry on open and save.

## Work-item cards

The installed Draw source profile `task-card-v1` keeps a complete canonical
node label as its heading, an identifier and source-status text in the header,
a concise description, and an optional `LM_Outcome(node, text)` expected-result
row. Use `LM_Tag` for the identifier, the Component technology argument for the
source status, the label argument for the full title, and the description
argument for the summary. Draw owns measurement, wrapping and the outcome rule;
Map retains the outcome in semantic metadata and protects both its text and
its grouped scene parts during Save/Open. It is separate from claim status.
Existing C4/editorial documents retain their original card anatomy. The normal
source build and viewer commands above apply without a second rendering path.

## Main reading path warnings

Choose orientation by the [reader's task](DIAGRAM-COMMUNICATION.md#2-accept-a-narrative-decision-before-graph-generation). The compact folding projection lays out a tree left-to-right (or top-to-bottom when `layout.direction` is `"TB"`). For automatic placement set `LAYOUT_TOP_DOWN()` in PlantUML or `layout.direction: "TB"` in diagram-source JSON. For grid or explicit placement, express reading order in cell rows or y coordinates. Left-to-right can suit an editorial strip or a whole-sequence overview in a wide window.

In an ordinary automatic LR view, hard row-placement hints can override that direction and emit `LAYOUT_DIRECTION_IGNORED`. See [placement hints](VIEW-CHAIN.md#placement-hints).

For a single straight reading path, declare `LM_MainPath("entry process result")` in PlantUML (or root `mainPath` in
JSON). Draw validates at least two distinct, known node IDs. In automatic layout the declaration places the
graph: Draw lowers it to one `{mainPath}` hint, first in the view's `layout.hints`,
makes `LR` the default direction, puts the path on one row (or one column with
`LAYOUT_TOP_DOWN()`) and keeps every other card between the path ends beside the
path cards it joins. The hint is part of the view's layout: the chain and
`.locus-map.json` carry it, Save and Open admit it, and an invalid hint is refused
there like any other layout hint. Nodes, relations and claims do not change. Grid
and explicit layouts carry no hint; the path only checks them. The declaration is
also passed separately from the parsed source to build checks, and
`source.map.json` retains it.

When declared, `check.json` adds four warning rows (never build errors):

| Code | Value and offending IDs |
| --- | --- |
| `MAIN_PATH_TURNS` | Number of changes in consecutive step classes; IDs of the turn nodes |
| `MAIN_PATH_ENTRY_NOT_FIRST` | Number and IDs of cards before the entry along the reading axis |
| `MAIN_PATH_RESULT_NOT_LAST` | Number and IDs of cards after the result along the reading axis |
| `MAIN_PATH_GAP` | Number of unlinked adjacent path pairs; IDs of their endpoints (either relation direction counts as linked) |

The reading axis is LR when the absolute entry-to-result horizontal displacement
is at least the vertical displacement, otherwise TB. Card centers in the final
scene are used for grid, explicit and auto layout. Endpoint order and axial step
signs use a tolerance of 8 scene units. Backward LR/TB movement keeps its negative
sign. Across the axis, a step is zero when the cards' closed 10–90% bands overlap;
otherwise it keeps the sign of the center displacement. Consecutive pairs of
signs define turns. This generalizes Draw's horizontal grid-neighbour straight
candidate rule: it is a diagnostic policy, not a promise about every routed arrow.
Top-aligned cards of unequal height can therefore stay straight. A V with
separated bands turns once; a V with overlapping bands has no turn. All limits
are zero. Without a declaration, none of these four rows is emitted.

Editorial cards with relationships or a declared path add `MAIN_PATH_MISSING`. It passes with a declaration and warns without one.
An edge-free catalog without a path omits this row. C4 profiles omit this row as well, even when the author elects to declare a path.
The four checks above still apply to any declared card path. For structural C4 with independent callers,
[place elements by responsibility and trace real dependencies](C4-AUTO-LAYOUT.md#role-based-spatial-zoning-for-c4) instead of inventing a common order.
