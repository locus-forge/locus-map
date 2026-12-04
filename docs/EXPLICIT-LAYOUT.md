# Explicit JSON layout

Owner: Locus Map maintainers. Normative validation: `src/contract/validation.js`.
The semantic model stays the one source of labels, identities, relationships and
evidence. Its existing `layout` object is the presentation recipe used when
creating a scene. A person or an external LLM may edit that object; this feature
makes no model calls and requires no key, account or network service.

## Authoring template

Start with an existing validated semantic/decision model. Preserve every field
outside `layout`. Copy its real node and edge IDs into a layout like this:

```json
{
  "family": "semantic",
  "direction": "LR",
  "positions": {
    "source": { "x": 80, "y": 120 },
    "target": { "x": 680, "y": 620 }
  },
  "routes": {
    "source-to-target": {
      "sourceSide": "bottom",
      "targetSide": "left",
      "waypoints": [{ "x": 235, "y": 720 }]
    }
  }
}
```

This snippet is a template, not a complete model. Replace IDs with the existing
semantic IDs; do not add or delete relationships to make a picture easier.
`tests/fixtures/explicit-layout/minimal.json` contains three cards and three routes for checking explicit geometry. The "before" case changes only the position of one card and creates an intersection; the "after" case keeps the facts and removes the intersection. This is technical data without subject-matter claims. The former external overview has been removed; it is not the current acceptance.

## Contract

- `hints` is the automatic C4 recipe described in
  [the view-chain contract](VIEW-CHAIN.md) and
  [automatic C4 layout](C4-AUTO-LAYOUT.md). Precedence is default C4 roles,
  then hints, then explicit `positions`, then per-edge explicit `routes`.
  A complete `positions` catalog disables Graphviz placement. A partial catalog
  is applied afterward as exact pins and never silently shifts another card;
  overlaps remain diagnostics.
  Hints are checked after these pins. `PLACEMENT_HINT_UNMET` is a warning with
  partial or complete positions, and an error with fully automatic placement.
  This includes side-column hints (`place: left|right`), top/bottom bands,
  rows and relative placement. Complete positions also suppress the automatic
  `LAYOUT_DIRECTION_IGNORED` and `NODE_HINTS_IGNORED` warnings.
  For side columns, full positions give `PLACEMENT_FIT_UNVERIFIED` rather than a
  successful comparison: removing hints leaves the same pinned geometry. Partial
  pins remain in both compared layouts. See the automatic-layout guide for
  `fitComparison` statuses and the scene adapter's `onLayoutDiagnostics` callback.

- `positions` is an optional node-ID catalog of `{x, y}`. Coordinates are absolute
  top-left positions in Excalidraw scene units, not screen pixels. Width/height
  remain owned by the existing text/presentation sizing. Partial catalogs are
  allowed: omitted nodes keep their deterministic preset positions. Explicit
  coordinates take precedence over `nodeHints`; the rest of the preset is not
  recomputed around them. Overlap is possible and must be reviewed.
- `routes` is an optional edge-ID catalog. Each route requires `sourceSide` and
  `targetSide`, one of `top`, `right`, `bottom`, `left`. These select midpoints of
  the final node boxes. Optional `waypoints` supplies 1–16 interior `{x,y}` world
  coordinates in travel order. Omit `waypoints` for a direct side-to-side route.
  The adapter generates a native straight polyline (`roundness: null`). Endpoints
  are still officially bound to the model's source and target; they are never
  authored as arbitrary node IDs or coordinates. Explicit routes replace default
  reciprocal offsets. A same-side self-relation needs interior waypoints; a
  zero-extent route is rejected rather than generating an invisible arrow. Omitted routes keep the existing preset.
- Every coordinate is finite and in `[-100000, 100000]`. Unknown keys, malformed
  values, duplicate JSON keys and dangling IDs fail validation. Catalog limits
  are the existing 500 nodes / 2,000 edges.
- Explicit geometry is supported for `semantic` and `decision` only. It is
  rejected for `component` and `sequence`, whose containment and execution-order
  invariants require their existing presets. No fields are silently ignored.
- This is an additive schemaVersion 1 extension. Existing models need no migration.
  Older application versions reject the new
  fields rather than ignoring the layout.

The official converter may adjust endpoint gaps and label bounds. Scene-unit
coordinates are an authoring recipe, not a pixel-identity guarantee. Inspect the
converted result. This feature does not implement a text DSL parser or an in-app
JSON editor. Automatic geometry is generated only for a fresh scene. Saved
bundle-v3 scenes open without Graphviz or `libavoid-js` and retain their own
geometry.

## Validate and exercise

1. Keep a copy of the source model. Edit only `layout` in your JSON editor.
2. Run `node src/contract/cli.mjs path/to/model.json`.
3. Exercise `createSceneSkeleton(model)` in Node for deterministic structure and
   browser `await createScene(model)` for official conversion.
4. Inspect the actual canvas and requested exports through a focused browser
   harness. Semantic direction, IDs, labels and evidence remain guarded.

The root application currently exposes no model import, rebuild or persistence
controls. Changing external JSON never updates an existing scene, and manual
geometry is not written back into `positions`/`routes`.

## Read-only layout diagnostics

```js
import { inspectLayout } from './src/adapter/index.js';
const result = inspectLayout(scene); // actual converted or saved scene
```

`result.counts` reports unique element-pair counts:

- `edgeNodeIntersections`: an arrow segment enters an unrelated node's open bounds
- `edgeTextIntersections`: an arrow enters text bounds, excluding its own bound label
- `edgeCrossings`: proper path crossings between arrows without a shared semantic endpoint
- `nodeOverlaps` and `textOverlaps`: positive-area intersections of respective bounds
- `textNodeOverlaps`: an edge label overlaps a node card

`result.readerCounts.sharedEndpointCrossings` counts arrow pairs with a shared
semantic endpoint whose paths cross away from their common attachment. It uses
the same proper-crossing and measured-path confirmation as `edgeCrossings`;
fan-out, shared ports, tangencies and collinear runs do not count as crossings.
Pass `edgeEndpoints` to identify semantic endpoints. `EDGE_CROSSING_WARNING`
includes both counts; `EDGE_CROSSING_LIMIT` uses only `edgeCrossings`, with a
denominator that also excludes pairs sharing a semantic endpoint. This reader
diagnostic does not change route selection or its comparison budget.

The report does not mutate, route or block saving. It is separate from semantic
drift. Card/text bounds are conservative for ellipses and diamonds. Crossing counts
are invariant under splitting straight path segments. At a bend, a path crosses
only when its incident branches pass to opposite sides of the other path;
returning to the same side is a touch. End contacts, shared ports, tangencies
and collinear overlaps are excluded; shared runs remain `sharedEdgeRuns`.
Counts therefore do not measure every visually confusing contact. Stroke width,
arrowhead extents, glyph silhouettes and font rasterization are not measured.

Diagnostics require finite, unrotated actual elements. Curved multipoint arrows,
elbow arrows, malformed geometry and routes over 18 points are listed in
`unsupported`. Deleted elements are ignored. At most 100 pair details are kept,
with `omittedDiagnostics` for the rest. A 250,000-comparison budget reports
`limited: true`; `complete` is false on either unsupported geometry or that limit.
An incomplete report is never an all-clear. Even a complete zero-count report
requires visual review; it is not a global zero-crossing guarantee.

For reviewed `layout.edgeCues`, call `inspectCueLayout(admittedModel, scene)`
instead. The exact object returned by `await admitCueModel(input)` is required;
`inspectLayout(scene)` carries no admission or cue-coherence claim and cannot
certify cue-mode save/export/reopen. The guarded result includes `valid`,
`complete`, association boxes/distances, clearance and structured diagnostics.

Cue labels must stay active, unrotated, fully opaque and reciprocally bound to
their canonical arrow. The supported arrows are unrotated, nonrounded, nonelbow
finite polylines with 2–18 points. The painted label box uses absolute arrow
points, not stored text `x/y`: an odd count centers on the middle point; an even
count centers on the middle segment's midpoint. Subtract half the actual stored
text width/height. Own-path distance must be at most `max(16, .75 * fontSize)`;
foreign-arrow distance must exceed own distance by more than two scene units.
Unsupported/ambiguous geometry or incomplete/failed critical clearance blocks
cue-mode persistence. Native arrow reshape/reflow is supported inside this domain;
moving a label to another relation or hiding it fails coherence.

## Verification

The checks for this document and their limits are listed in `tests/README.md`
(source checkout only).
