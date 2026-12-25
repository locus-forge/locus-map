---
updated: "2026-12-25T21:40:45Z"
---

# Automatic C4 layout and quality metrics

Fresh `semantic` and `decision` scenes use one deterministic pipeline. Graphviz
`dot` places the final card boxes; hard hints then establish exact rows and
vertical constraints and exterior side columns; explicit positions replace selected results. Every
automatic relation receives its own facing connection pin and `libavoid-js`
routes between those pins around the final boxes. Explicit routes remain the
last author override. Labels are placed only after routing, in a free slot on
their own route. Computed geometry is scene data only and is never written back
to a model or chain.

## Shared implementation boundary

The complete presentation builder lives in `@locus-forge/locus-draw/scene`.
Map's `drawProjection.js` translates admitted model/view content into a neutral
request with explicit profile, hierarchy/order and prepared visible/authored
relation text. Draw measures cards, compiles geometry hints, selects its one
algorithmic Fit policy, runs placement/routing, composes page/areas/legend and
performs fresh official conversion through `/scene/browser`.

Map rejoins semantic identity and writes its own metadata, translates diagnostics,
and retains evidence, model/chain admission, document persistence and UI policy.
The pure `/geometry` entry inspects and reconciles decoded presentation snapshots;
Map admits the editing gesture before invoking it and applies each combined patch
once. Saved scenes do not load engines or regenerate automatic placement. Existing
component, sequence, legacy, compact, scenario and ArchiMate presentations use the
same owner. Final camera/export/readability thresholds remain Map policy.

Fresh automatic generation explicitly loads the package's engine entry. Vite
prepares `layout-runtime/` in its public directory (the checkout's `public/` for the
UI, a temporary directory for a map build) through the library's Node asset helper,
including both upstream license texts. The browser fetches the same-origin WASM
and the library validates it before loading a temporary Blob snapshot; strict
CSP deployments must allow local/blob fetches and WebAssembly compilation.
Missing or invalid assets fail explicitly and can be retried. A different asset
source after successful initialization requires a fresh page/process.

Map declares a patch-compatible Draw range (`~X.Y.Z`) in `package.json` and
locks the tested Draw version in `package-lock.json`.
See [source setup](../CONTRIBUTING.md#source-setup) for installation and
[joint development](../CONTRIBUTING.md#joint-development-with-draw) for a sibling checkout.

Vite currently emits an additional unused 492,029-byte libavoid
WASM copy; only the prepared deployment resource is requested.

Hard rows use a separate gap for each adjacent pair. A direct neighbour gap is
large enough for the labels of relations between that pair plus clearance;
multiple labels reserve their combined width. Each vertical rank gap likewise
uses the labels of relations crossing that boundary. This prevents the global
`nodesep` value from deciding whether a particular label fits.

## Role-based spatial zoning for C4

Start from real [ownership and dependencies](DIAGRAM-COMMUNICATION.md#4-explain-the-nodes-and-relations) (see also [scene and profiles](../skills/locus-map/references/scene-and-profiles.md)).
An initiator above the application, dependencies beside their callers and stores below can make a view easier to scan.
The author chooses these positions. The engine applies the supplied hints and does not infer ownership or storage from labels.
For example, an in-process library belongs inside its runtime boundary even if another team maintains it.
Custom `draw-scene-v1` modules place elements directly. A coordinate guide can help align them without imposing a row count.

## Acceptance canvases

`REFERENCE_CANVAS` (`1400 × 650`) is only a deterministic camera/test reference;
it is not called the application canvas. At a `1920 × 1080` viewport with the
inspector closed, the measured real `.excalidraw` canvas is `1898 × 909`. That is
the acceptance canvas for the required `fit >= 0.45`. The view-chain browser
harness at `1440 × 900` has a `1420 × 674.66` canvas and is reported separately,
not judged against the application threshold.

`fit` delegates to the same `fitZoomForBounds` calculation as the camera:
`0.94 × min(canvas width / scene width, canvas height / scene height)`, subject
only to the supported camera limits. It has no additional clamp to `1`. Scene
bounds include cards, every route point and every label box.

## Node-level acceptance metrics

`inspectC4Layout(model, skeleton, { viewport })` measures final deterministic
geometry. Missing, duplicate or non-finite node/edge geometry makes
`complete: false`; an incomplete report is a failure, never a zero-defect result.
Open rectangles do not count tangency as intersection. Collinear label-anchor
points do not count as bends.

- `sharedEndpointPairs`: two ends on one card are closer than 8 scene units and
  lead to different partners. Required: 0. The router itself allocates a distinct
  exclusive pin to every end, including relations with the same partner.
- `edgeForeignCardIntersections`: a segment enters the open bounds of a card
  that is neither endpoint. Required: 0.
- `backExits` / `backEntries`: an end uses the side opposite a card that lies
  wholly beyond the other side. Required: 0.
- `nonFacingEnds`: for every non-self relation end, the dot product of that
  side's outward normal and the vector toward the partner card centre is not
  positive when a facing side exists. Diamond vertices/sides use the matching
  quadrant. Required: 0.
- `detourMax`: maximum route length divided by the shortest obstacle-free
  orthogonal length between the allocated facing ports, treating every other
  final card as an obstacle. The ratio is at least 1. Required: at most 1.6.
  `detourNoCorridor` counts cases where that reference path cannot be found and
  must be 0; therefore no accepted example needs a no-corridor exception.
- `labelCardOverlaps`, `labelLabelOverlaps`, `labelForeignEdgeOverlaps`: positive
  label-box overlap with a card, another label, or another relation. Required: 0.
- `bendsMax` / `edgesOverBendLimit`: direction changes after duplicate and
  collinear points are removed. Required: at most 2 for `semantic`, at most 3
  for `decision`.
- `initiatorsOnTop`: every role-default Person and every incoming-free external
  Software System not overridden by a hard `below`/`bottom` or side-column hint has the same
  final centre-row as the highest card. Unequal card heights therefore do not
  create a false failure. Required: true.
- `fit`: shared camera fit over cards, routes and labels. Required: at least
  0.45 on the `1898 × 909` application canvas.

A label is tried at free positions along its own completed route. If no position
exists, `layoutModel(...).diagnostics` contains `LABEL_NO_SLOT`; the route and
text remain unchanged. An odd route-point count makes the selected point the
official Excalidraw middle point. Collinear padding is capped at 17 points.

## Pi workflow output

A model-producing workflow emits hints only. It must not compute coordinates or
routes. Use [placement hints](VIEW-CHAIN.md#placement-hints) only where alignment carries meaning.
A `row` hint takes 2–6 IDs. Leave unconstrained nodes to `dot`. Example:

```json
{
  "hints": [
    { "row": ["operator", "planner", "specification"] },
    { "row": ["model", "adapter", "renderer"] },
    { "node": "operator", "place": "top" },
    { "node": "model", "below": "planner" }
  ]
}
```

The workflow must use real IDs from the selected view, keep row order
left-to-right, and remain within the fail-closed hint vocabulary. It must
not add engine options, edge hints, groups, inverse forms, coordinates, or
semantic relations.

Use `{ "node": "operator", "place": "left" }` for an entrypoint outside the
main rows and `{ "node": "logging", "place": "bottom" }` for a bottom band.
`place: "right"` is the symmetric exterior column. A side column's cards follow
the median of their partners' vertical centres; ties use node ID order, and
cards are pushed apart to prevent overlaps. A side card is exempt from the
default initiator-on-top rule. Up to four cards per side are supported; side
cards cannot also be constrained by `row`, `below` or `rightOf`.

The pipeline checks every hint after all coordinate overrides. Unmet automatic
hints fail with `PLACEMENT_HINT_UNMET`; explicit pins retain their coordinates
and report the same code as a warning. `LAYOUT_DIRECTION_IGNORED` warns about
`LR` combined with hard hints, and `NODE_HINTS_IGNORED` warns about unused
semantic/decision `nodeHints`. Neither warning is emitted with complete positions.
Read full diagnostics from `layoutModel(...).diagnostics`, or pass
`{ onLayoutDiagnostics }` to `createScene(model, options)` (the third argument of
`createSceneSkeleton(model, engines, options)`). The callback receives a detached
snapshot with paths, numerical Fit values and reference-failure causes. The
chain viewer shows these warnings for the selected freshly generated view.
They are runtime information, separate from scene elements and portable bundles;
opening saved scenes does not reconstruct a fresh-layout comparison. The author
measure's `product.otherDiagnostics` retains codes only. Model admission is unchanged.

For side columns, the pipeline compares whole-graph application Fit with the
same model without side hints, using the author's `1898 × 909` canvas and
card/route bounds without edge text. A relative loss above 20% reports
`PLACEMENT_FIT_DROP` with `baselineFit`, `actualFit` and `drop`. It fails the
acceptance criterion unless the owner accepts the loss. If the reference layout
fails, `PLACEMENT_FIT_UNAVAILABLE` reports its diagnostics; the rendered side
layout remains available, but the Fit criterion is unverified. Complete positions
report `PLACEMENT_FIT_UNVERIFIED`: removing hints preserves the same geometry,
so it cannot establish the cost of side placement. `fitComparison.status` is
`measured`, `unverified` or `unavailable`; only a measured comparison has `passed`.
Partial positions remain pinned in both builds. Only automatic or partially
pinned side layouts pay for the reference build. When a new `LABEL_NO_SLOT`
appears relative to that reference, one placement retry reserves wider horizontal
label corridors and an extra vertical lane. It is used only if the missing-label
set strictly shrinks without losing another label. If Fit still loses more than
20%, one compact candidate reduces exterior clearance and uses single label
corridors except around side-connected or returning flows. It may use the same
single label-space retry. The compact result replaces the initial layout only
when its measured Fit passes, it loses no label relative to either the initial
or reference layout, and no previously met hint becomes unmet. If no candidate
qualifies, the initial layout and numerical warning remain. P1 and explicit pins
stay fixed; none of these repairs runs for a layout without side hints.
