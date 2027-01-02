---
updated: "2026-12-20T01:12:58Z"
description: "Author a researched map and check the installed Draw dependency"
---

# Code authoring for Locus Map

Locus Map supports one trusted local `.mjs` author source for a new researched map. The author declares canonical nodes, relations, claims and linked views. General graphs use deferred composition; component and sequence views use their existing family layout. This guide uses the installed Locus Draw package and its `/layout` authoring API. Map pins the published Draw version. See [source setup](../CONTRIBUTING.md#source-setup). The builder writes `model.json`, `chain.json`, official scenes, PNGs and the portable bundle v3 file.

This route does not add a textual language, a second renderer, or an application feature that executes arbitrary code. The root application only opens persisted product formats. The command-line builder executes a trusted local author module in bounded child processes.

## Choose the authoring level

| Level | Authored input | Computed result and environment |
| --- | --- | --- |
| Researched map builder | Trusted `.mjs`, accepted R0–R7 packet, explicit source bindings | Node child processes compile model/chain; Chromium creates official scenes, PNG and bundle with traceability checks |
| Existing model composition | A canonical Map model and a `composeDslChain` view tree in JS | Node validates and composes; the existing browser adapter renders the result. No R7 claim is implied |
| Library integration | Measured cards and selected geometry requests | Browser-safe `/card` and `/graph-layout`; Map retains semantic admission, profiles and persistence |

Before authoring, read the current API in `src/authoring/mapAuthoring.js` and `src/authoring/excalidrawDsl.js`, and then the accepted research packet. There are no subject-matter demos to copy. The small schemas below explain the contract; the final check uses the project's real sources.

The builder loads `.mjs`, not `.ts` directly. TypeScript authors must emit a
trusted `.mjs` module first; there is no implicit TypeScript loader.

## Required inputs

Use `--single-diagram` (API `singleDiagram: true`) when the build must enforce a single view with empty `links` before
author/geometry execution. Omit `--single-diagram` when building an accepted multi-level `overview → child` view chain
(`1–32` views, `0–64` acyclic reachable transitions over one canonical model), including `locus-map-compact` runs prepared
with `instructions.schemaVersion: 5`; earlier files remain readable.


Inside the `locus-map-compact` workflow, authoring and building are one physical call. The author receives the immutable projection,
the assigned `authorPath`, and the `buildCommand` from `prepare`; the command admits the actual Independent acceptance and source reading before geometry.
Freely substituting `accepted` or bypassing this command yields no native evidence. Authoring remains an exact translation of
the projection; correcting meaning requires returning to research and a new Independent acceptance. Attempt results are stored separately.


Before authoring, `locus-map-research` admits a complete `ResearchPacket` through the research phases, from Request framing to Independent acceptance.
Research and `packet.projection` are separate: the model contains only the projection's selected entities, relations, and claims.
Every researched object gets a reason for inclusion, disclosure, or exclusion. Required facts and conditions
have answer surfaces available under the coordinator's `request.delivery`. The author preserves the projection's exact meaning;
structural admission by Independent acceptance does not prove actual source reading or final reader acceptance.

Repositories are read at the specified full revision; a modified working file is not passed off as HEAD content.
Before research, the preparer copies a document into a new directory (`--snapshot-documents`). The builder checks
`source.revision`, `binding.revision`, and the actual bytes of this copy. The only new use of SHA-256 is the exact
identity of a deliberately frozen external document. In `build.json`, the `documentOrigins` field separately reports
`unchanged`, `changed`, or `unavailable` relative to the original; this observation does not change the accepted copy and does not prove the truth of facts.
The public observation contains `sourceId` and revisions; the original's absolute path stays in the local source binding.

```sh
npm run build:map -- \
  --single-diagram \
  --author /absolute/author/map.mjs \
  --research /absolute/accepted-research.json \
  --source-bindings /absolute/source-bindings.json \
  --out-dir /absolute/new-output-directory
```

The browser page hands the finished result to the local server at a one-time address with a 64 MiB limit.
One bounded child process owns launching Vite and Chromium, waiting for the page, and closing the server;
this entire cycle falls within the `timeoutMs` deadline (90 seconds by default). The outer owner terminates its process
group on completion, error, or timeout, then allows up to 3 seconds to delete only its own profile.
Requests and responses of the inner process have a closed shape. Deleting the profile requires the operation owner's temporary
identifier to match the record created together with the new directory; a name match alone is not enough.
A cleanup error forbids success and preserves the original cause. The CLI build supports macOS/Linux;
Windows is rejected before launch, because the process-tree owner has not yet been verified for it.
Viewing saved maps in the browser remains available. A DOM dump on early Chromium exit does not mean readiness.

`request.delivery.viewport` sets the actual CSS size of the Chromium window and the size for Fit/C4 measurements.
Regular Chrome applies fullscreen asynchronously, so the page waits at most 10 s for the window to reach that size.
It then returns the observed `innerWidth`/`innerHeight`; a mismatch forbids publication and names both sizes and the wait.
`build.json` stores `delivery` and `viewport`, and the verifier checks them against the packet and the measurement reports.
The separate `measure-traceability --viewport WIDTHxHEIGHT` command uses these sizes for both surfaces.
Without the flag, the previous mode remains: application 1898×909, browser 1898×843. The window size does not prove the reader's understanding of the map.

The output directory must not exist. The builder discovers Chrome, Chromium or Edge on macOS/Linux; it never downloads a browser or disables its sandbox.

Source bindings use exact identities:

```json
{
  "repositories": {
    "https://github.com/example/project": { "root": "/absolute/checkout" }
  },
  "documents": {
    "docs/source.md": {
      "root": "/absolute/snapshots", "path": "source.md",
      "revision": "sha256:<64 lowercase hex from snapshot preparation>",
      "origin": { "root": "/absolute/originals", "path": "source.md" }
    }
  }
}
```

## Author module

The builder also supplies the accepted packet privately to `map.fromPacket({diagram, arrange, layout, views})`.
`diagram` contains only `id`, `title` and optional `description`; the root view, nodes, relation bodies and guards,
claims, view membership, links and evidence IDs come from `packet.projection` in its admitted order. For a single view,
pass top-level `arrange` (`semantic`/`decision`) or optional `layout` (`component`/`sequence`, omitting `arrange`). For an
`overview → child` view chain (including mixed families such as a `semantic` overview linked to `component` or `sequence`
child drill-down views), pass `views: { [viewId]: { arrange?, layout? } }` keyed by accepted `projection.views` IDs (do
not combine `views` with top-level `arrange` or `layout`).
Do not mix packet projection with manual declarations or override semantic fields. Declaration APIs close
when collection ends, and semantic mutation during placement fails the snapshot check.

The default export receives the Map declaration API. It is synchronous and returns nothing. No import from the researched repository is required. The following is a declaration excerpt; a full build declares all accepted views and transitions; one view with empty links is enough.

```js
export default function author(map) {
  map.diagram({ id: 'request-path', title: 'Request path', rootViewId: 'overview' });
  map.node({
    id: 'client', label: 'Client', body: 'Starts the request.', kind: 'actor', status: 'current',
    evidence: ['entry-source'],
    technical: { presentation: 'explained-v4', type: 'Person', responsibility: 'Starts the request.' },
  });
  map.node({
    id: 'api', label: 'API', body: 'Validates and dispatches the request.', kind: 'service', status: 'current',
    evidence: ['entry-source'],
    technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Validates and dispatches the request.' },
  });
  map.edge({
    id: 'client-calls-api', from: 'client', to: 'api', label: 'submits request', kind: 'call',
    condition: 'when credentials are present', status: 'current', evidence: ['entry-source'],
  });
  map.claim({
    id: 'claim-dispatch', subjectId: 'api', predicate: 'responsibility',
    statement: 'The API validates before dispatch.', status: 'current', sourceIds: ['entry-source'],
  });
  map.view({
    id: 'overview', title: 'Request overview', question: 'How does the request enter the system?', family: 'semantic',
    nodeIds: ['client', 'api'], edgeIds: ['client-calls-api'], claimIds: ['claim-dispatch'],
    readerTaskIds: ['request-trace'], maxNodes: 2,
    arrange: ({ nodes, layout }) => layout.row({ client: nodes.client, api: nodes.api }, { gap: 280 }),
  });
}
```

Every semantic declaration must exactly match the accepted `packet.projection`. Missing evidence, changed guards, narrowed claims, foreign IDs, unsupported families, and incomplete view coverage fail before layout. All four families are supported with distinct placement contracts:

| Family | `arrange` | Authored placement |
| --- | --- | --- |
| `semantic`, `decision` | Required synchronous callback | `row`, `column`, `group`, `area`; the callback places each supplied node exactly once |
| `component` | Omit it (`undefined`); any other value is `DSL_ARRANGE_UNSUPPORTED` | `contains` edges define ownership; optional `layout.direction` and `nodeHints` lane/order select packing |
| `sequence` | Omit it (`undefined`) | `nodeHints` lane/order position participants; each message's separate `edge.order` determines execution order |

`view.layout` is author-only presentation data: it is excluded from the exact
R6 view comparison, admitted through the closed chain/projected-model schema,
and included in the semantic/layout phase snapshot. It cannot override the
view's family or introduce semantic fields, unknown IDs, component/sequence
positions/routes, or arbitrary engine options. Accepted R6 view IDs, families,
coverage, claims, transitions and budgets still match exactly. Declarations must
contain finite JSON data: function/undefined values and accessors inside layout
are refused as `NON_JSON_DECLARATION` with their exact declaration path, before
copying can drop a field or execute a getter. `arrange` is the sole
function-valued declaration field and still follows its family contract.

New authoring refuses `nodeHints.<id>.rank` with `NODE_RANK_IGNORED`, and explicit
sequence `direction: 'LR'` or `'TB'` with `SEQUENCE_DIRECTION_IGNORED`. The `.mjs`
builder reports paths such as `/views/0/layout/nodeHints/api/rank` and
`/views/0/layout/direction`; direct `composeDslModel` uses `/layout/...`, while
`composeDslChain` prefixes `/views/<viewId>`. Existing persisted model/chain
validators still accept these formerly valid fields. Rendering reports
`severity: 'warning'` through `onLayoutDiagnostics`, without changing or saving
the diagnostics. This is compatibility behavior, not new rank/direction support.

The current persisted Map edge has no separate `data`, `alternative`, or write `owner` fields. R5 must include transferred data in `action`, model every alternative as its own conditioned relation, and keep write ownership in component responsibility. R5 admission returns `UNSUPPORTED_RELATION_SEMANTICS` while a correction attempt is still available; the compiler repeats that defense and never drops those values into a successful bundle. R6 links use only the existing chain fields `fromViewId`, `trigger`, and `toViewId`; the target view's accepted question explains the detail opened by the transition.

`row`, `column`, and `group` are the installed package's real `PlacedBlock` operations. `layout.area({id,title}, block)` adds a reading boundary without inventing a semantic node or `contains` relation. Every supplied node appears exactly once in its view, retains its Draw-measured dimensions, and may only move. Callbacks are synchronous and cannot add arbitrary shapes, labels, arrows, or icons.

### Direct decision branches

In an explained or compact scenario `decision` view, call `layout.directBranch(edgeId)` inside the ordinary
`arrange` callback for a guarded side exit. The edge must already belong to the view and have kind `decision`.
Offset the exit below its decision to make the connector diagonal. In the
[prepared library case](../skills/locus-map-research/assets/examples/README.md) the availability check
continues downward and the missing-copy exit goes down and right. Both final pickup methods leave
their check diagonally at the same depth. The author calls `layout.directBranch('missing')` for the
first exit and uses the same operation for each other side branch.

After placement, the helper uses the facing left and right side midpoints of the final boxes via
[explicit routes](EXPLICIT-LAYOUT.md). It rejects an existing route on the same edge, overlapping horizontal
extents or a segment through another card. Move the exit to clear the path. Check the rendered label, tips,
other connectors and selection after reopening. This is a placement instruction for a named edge, with no
change to the accepted condition or the automatic routing of unmarked branches. Fresh-seed selection
does not accept explicit routes.

## Optional fresh-seed comparison

Normal `arrange` callbacks keep their existing behavior. For a fresh build only, an author may wrap the same native composition callback:

```js
import { automaticLayout } from '../src/authoring/automaticLayout.js';
// In the diagram declaration:
arrange: automaticLayout({
  seed: ({ nodes, layout }) => layout.row(nodes, { gap: 240 }),
  movableIds: ['output'],
})
```

The callback creates the initial composition; `movableIds` explicitly identifies which generated nodes may move. This is not an imported-scene optimization API. Inherited positions and explicit routes, including partial pins, are refused. Other nodes, semantics, relation endpoints, guards and declared constraints stay unchanged. Semantic collection does not invoke the seed. The worker snapshots the mode and movable IDs; the callback itself has the same trusted-code identity limitation as an ordinary `arrange` callback.

Locus Draw proposes at most eight attempts: the unchanged seed, then nearest occupied-column center alignments to the left/right of each declared movable node, retaining its vertical position. It does not invent routes, extra bends or a new placement language. Every candidate is built once by the production Draw scene builder, with its layout and elements measured together through `scripts/traceability`, and checked against native label reservations, original constraints and the exact accepted reader-task thresholds. No candidate may worsen reference Fit or graph area relative to the seed. Among feasible candidates, Pareto comparison uses reference Fit, graph area, detour, path length and crossing pairs; ties prefer fewer crossings, larger Fit, shorter detour/path, then the stable candidate order. This is bounded local comparison, not a universal optimality or zero-crossing guarantee.

The comparison uses the effective route that the `.mjs` build will construct, including declared shape overrides. This retained authoring contract defaults to orthogonal routing when `layout.presentation.routing` is absent. New `.map.json` and PlantUML builds use native curves by default and report a failed curve so the author can repair it. The final official browser measurement and saved-scene equality checks remain mandatory.

Successful builds add `layout-selection.json`, referenced by `build.json`, with the view ID, candidate order, selection reason, movements, measurements, rejected limits and warning evidence. Exhaustion retains the candidate report in the author-process error instead of weakening thresholds or silently widening the search. Reference Fit uses a fixed measurement viewport; actual delivered-scale browser and independent-reader acceptance remain required. An engine warning is not evidence that its Fit budget passed.

## Ordered build boundary

The builder runs the module twice in separate bounded processes and compares the semantic declarations:

1. The semantic phase collects declarations without invoking `arrange`, repeats R7 and coverage admission, materializes source identities, and writes pre-layout model/chain projections.
2. `measure-traceability --begin-build` checks reader tasks and the closed thresholds file and records the first build.
3. Only then does the layout phase invoke general-graph `arrange` callbacks and write positions/areas through `composeDslModel`; component/sequence retain declarative layout for the family geometry owner.
4. The official browser builds each view once and performs the first `restore`. One normalized snapshot is the basis for the PNG, the original scenes, and the numeric metrics; diagnostics come from the same `createScene` call. When static delivery is declared (`delivery.surfaces` includes `static-images`), the PNG is exported instead from the static export snapshot P, the built scene plus the native reading guide (see [the scene adapter](SCENE-ADAPTER.md#reading-guide-and-exports)); the original scenes and graph metrics still come from the built scene.
5. Semantic/decision/component metrics measure the actual bound text and points. Sequence explicitly gets `not-applicable` for C4/graph metrics, keeping the required meaning and full-scene checks. A numeric threshold on an inapplicable metric is rejected. Reader tasks and thresholds remain those accepted at R6/R7.
6. The bundle is written, read back from disk, and goes through a separate official restore without layout. All permitted persisted fields, model/chain/assets, and applicable metrics/trace are compared with the original snapshots taken before writing. Missing, extra, or repeated views are rejected.

For a measured view without selected numeric checks, the threshold state is `not-configured` and their `passed` is `null`; metrics and the full scene comparison are mandatory. `not-applicable` means a genuinely inapplicable family, not the absence of configured checks.

The result directory contains `reader-tasks.json`, `thresholds.json`, `model.json`, `chain.json`, `metrics.json`, `saved-vs-built.json`, `layout-diagnostics.json`, `built-assets.json`, `handoff.jsonl`, `scenes/`, `restored-scenes/`, `images/`, `private/research-packet.json`, `private/answer-key.json`, `build.json`, and `<model-id>.locus-map.json`, plus `export-scenes/` for static delivery. The full packet and answer key remain sealed; they are not part of the cold reader's materials.

New builds display the producing Locus Map and Locus Draw package versions in a strip below
the exported drawing. Map stores these versions in `manifest.provenance.tools` for display on reopen.
The strip belongs to the PNG frame. It adds no graph element, guide node, editable label or semantic fact.
For static delivery, the final image dimensions and whole-image fit include the strip. The measurement
records its height and font size under `staticDelivery.caption`. Older exports keep their original geometry.

For static delivery, `export-scenes/<viewId>.excalidraw` keeps P as build evidence. `metrics.json` adds a per-view `staticDelivery` section measured on P and the actual PNG: image size, export scale and padding, the declared window, the whole-image fit scale, and CSS-pixel sizes of the title, question, legend, node names, and edge labels. Its values are informational: `staticDelivery` metrics do not accept numeric thresholds yet, so the section never reports a pass. Text sizes are computed from P and the PNG scale, not measured on raster glyphs. The section does not change the meaning of the graph metrics or `c4.fit`. `build.json` adds a `staticDelivery` section, required for a static build and rejected otherwise, that names the export scenes and images.

`build.json` version 3 states `measurementBasis: "built-official-scene"` and the exact paths. The `verified` status refers to automatic build checks: every view has an official scene/PNG and a repeated file restore. It does not accept readability or research truth. Any injected browser, restore, or author-module handler receives only `test-double`, even if it claims official origin itself. `verified` is available only to the built-in owners.

`verifyMapOutput` rereads the separate original scenes/diagnostics, the actual bundle, and the restored scenes, and for static delivery also P and the PNG: P's graph must equal the built scene, an added guide must be complete and visible, and the PNG dimensions must match P's export geometry including the applicable delivery strip (dimensions do not prove raster content; the PNG is not re-rendered). It checks reader tasks/thresholds against the accepted projection, recomputes the shared metrics and the full scene comparison, then compares the reports. A boolean field is not proof. `verifyMapOutput` accepts only the current confirmation format (`schemaVersion: 3`) and rejects other versions explicitly.

After complete proof, the builder exclusively creates the new result directory. If another owner has already created this path, the build fails and leaves it in place. Files are moved into the directory owned by the build, and `build.json` appears last; the presence of the directory alone does not yet mean completion. On failure, the temporary directory and the build's own incomplete publication are deleted. The protocol does not isolate against a process that replaces parent paths or interferes with a directory already owned by the build. Before an attempt, the coordinator assigns local stdout/stderr files; the CLI returns the stage, view, metric, its value, and the threshold, or the differing fields. There is no automatic rebuild for the sake of collecting evidence.

### Conditional browser dependency

A full build requires an existing Chromium for two bounded operations: a fresh scene and a restore of the file actually read. `runBrowserBuild({ model, chain?, projectRoot, chromiumPath?, browser? })` returns `mode: "build"`, scenes/PNGs, checks, and `layoutDiagnostics`; for a single model the key is `model.id`, and no second view or bundle is invented. `runBrowserRestore({ bundle, projectRoot, chromiumPath?, browser? })` returns only the restored scenes and checks with `mode: "restore"`, without `createScene` or layout. Both use the existing worker/timeout/cleanup owner. The optional internal `browser` descriptor is the already resolved `{ path, source, product, version, location }`; when supplied it takes precedence over `chromiumPath` and avoids another lookup.

`--chromium` on `build-map` (API: optional `chromiumPath`) takes precedence over nonempty `CHROMIUM_PATH`, then
[automatic discovery](../CONTRIBUTING.md#browser-discovery-and-overrides). Relative overrides resolve from the current
working directory; invalid overrides fail without fallback. A selected browser is shared by build and restore.
`build.json.browser` records its source, product, version and portable location without a user path; schemaVersion stays 3.
`buildMap` and `buildDiagram` also return this portable `browser` description; `build-map` includes it in stdout JSON.
Result file paths in CLI stdout (`outputDir`, `bundlePath`, `pngPath`, `checkPath` and similar) are relative to the invocation's current working directory; API file paths remain absolute. `open-map --document` and `--previous-document` need an absolute path, for example `"$PWD/<bundlePath>"`. PlantUML import diagnostics may still carry the absolute source path.
The separate research Pi workflow still requires explicit `chromiumPath`. The browser is not installed, and a missing executable is not replaced with an estimate. The separate diagnostic `measure-traceability --compare-fresh` keeps the strict fresh-generation check: a fresh component requires Chromium, while the semantic/decision CLIs use the Node skeleton. Its failure does not mean a loss when writing the built scene and does not change an already saved document.

Browser-enabled test files may run in parallel. Builds through
`runBrowserBuild`/`runBrowserRestore`, including the synthetic-browser tests in
`npm test`, keep their Vite dependency cache and public assets in their own
temporary directory. Every other Vite server that loads the root config owns its
`node_modules/.vite/server-<uuid>` and prebundles a fixed dependency list, so
concurrent servers do not replace each other's optimized imports. Public asset
preparation is safe to run concurrently. A
browser test skipped by `npm test` is not browser evidence. Nonzero overlap
measurements remain visible; fresh/saved agreement does not prove readability.

## Existing lower-level APIs

`composeDslModel(model, arrange)` and `composeDslChain(model, definition)` remain supported for existing callers and saved JSON workflows. For component/sequence, omit `arrange`; for semantic/decision supply the synchronous callback. They compose a model already supplied by the caller; they are not the full one-source build route. For model v1, `composeDslChain` creates chain v2; for model v2 with an explicitly selected profile, chain v3. Both allow 1–32 views, up to 64 transitions, and `maxNodes` 1–500. By default the budget equals the number of selected `nodeIds`; an explicitly smaller budget is rejected before composition. Existing chains and bundles are read without migration.

`composeDslModel` receives a validated canonical model and exposes its existing nodes as `PlacedBlock` values. For a semantic/decision model, the callback must place every supplied node exactly once:

```js
import { composeDslModel } from '../src/authoring/excalidrawDsl.js';

const arranged = composeDslModel(model, ({ nodes, layout }) =>
  layout.row({
    input: layout.area({ id: 'input', title: 'Input' },
      layout.column({ reader: nodes.reader, raw: nodes.raw }, { gap: 180 })),
    preparation: layout.area({ id: 'prepare', title: 'Preparation' },
      layout.row({ clean: nodes.clean, features: nodes.features }, { gap: 280 })),
  }, { x: 80, y: 180, gap: 320 })
);
```

The result retains complete `layout.positions` and a `layout.areas` record for each reading boundary: `{ id, title, nodeIds, parentId? }`. Areas may nest, but each node has one immediate owner; unknown members, duplicate ownership, cycles, empty areas, and dropped areas are refused. Area scene parts use stable IDs `lm:area:<modelId>:<areaId>:shape|title`. Saved area geometry is checked and preserved instead of regenerated. An area is presentation structure, not a semantic node or a `contains` relation.

If a saved card moves outside its declared area, `AREA_MEMBER_OUTSIDE` remains a visible warning rather than blocking the inspector, save, or export path. The root `@locus-forge/locus-draw` entry includes Node scene/file operations and must stay out of React browser bundles. The pure `/source`, `/scene`, `/geometry`, `/card` and `/graph-layout` subpaths are valid browser integrations; Map uses the shared scene builder and explicit `/scene/browser` conversion. `/layout` still imports the Node scene/assets layer and belongs to Node authoring. `/graph-layout/prepare-assets` is Node-only, while `/graph-layout/engines` selects its Node or browser implementation through package exports.

`composeDslChain` turns a small view tree into the shared chain contract while using the same model and composition rules:

```js
import { composeDslChain } from '../src/authoring/viewTree.js';

const chain = composeDslChain(model, {
  question: 'How does input become output?',
  root: {
    id: 'overview', title: 'Overview', question: 'Which stages handle the request?',
    nodeIds: ['receive', 'prepare', 'save'], maxNodes: 3,
    arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 300 }),
    children: [{
      trigger: 'prepare',
      view: {
        id: 'prepare-detail', title: 'Preparation', question: 'What happens during preparation?',
        nodeIds: ['raw', 'clean', 'features'], maxNodes: 3,
        arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 300 }),
      },
    }],
  },
});
```

The compiler selects relations whose endpoints are present unless `edgeIds` supplies an explicit subset. Every model node and relation must appear in at least one view reachable from the root. A child may point to an existing `viewId`; the common chain validator rejects cycles, unknown triggers, and ambiguous `(fromViewId, trigger)` transitions. Chain v1 keeps 1–4 views and 32 transitions; v2/v3 allow 1–32 views, 64 transitions, areas, and full model coverage. Each view's explicit budget is limited to 500 nodes, the model to 500 nodes and 2000 relations. The scenario profile keeps roles and conditions in semantic/decision; the absence of a second scene does not require a fictitious transition.

### Scenario authoring and the shared model profile

The `compact-b-scenario-candidate-v1` profile and the `scenario-candidate-v1` marker
keep roles and conditions in ordinary R0–R7/`.mjs` authoring. One view is allowed;
the shared technical maximum is 500 nodes/2000 relations, 32 views/64 transitions.
Every smaller declared `maxNodes` is preserved. There is no quota of 8 and no root-only18.

The compiler creates one canonical model in the first view's profile. Therefore R6
checks all published nodes against this profile, including nodes present only in
details, then checks each projection. Separate scenario/C4 views do not make
a mixed model admissible. Standard C4 views use `c4-reference-v1` (with `diagram-card-v1`
node metadata and optional `routing` / `boundaryCorners`). `compact-b-structure-v1` is
retired for new authoring and research (`PROFILE_RETIRED`); saved bundles continue to
open and save layout edits. An unrepresentable combination is rejected before placement.

See [the research contract](../skills/locus-map-research/references/stages.json), [the model contract](MODEL-CONTRACT.md), [view chains](VIEW-CHAIN.md), and [bundle v3](BUNDLE-FORMAT.md).

## Expanded relation explanation

In `map.edge(...)`, pass the optional `body` exactly from the accepted R5/R6 relation.
The research `action` field still becomes `label`; body stays only in the card.
Ordinary paragraphs, `## `, `- `, and `text`/`sh` blocks are described in MODEL-CONTRACT.md.
The author does not compose new text at the layout stage: losing, adding, or changing body relative to
the accepted projection is rejected as `EDGE_PACKET_DRIFT`. A relation without body does not get one automatically.

### Authoring the application subset

Use the [model contract](MODEL-CONTRACT.md#archimate-application-subset-v1) for exact notation
fields. Research R2/R4 record source-supported entity descriptions and facts; R5 records relations with explicit Flow, bounded directed Association or Access owner/mode, preserving IDs, endpoints and guards. R6 projects explicit process/component/object types and checks relation endpoints against those types. R6 chooses the explicit
application profile and semantic family; R7 independently reviews the interpretations, not only
schema validity. Presentation notation belongs to the R6 projection; R6 and final packet
admission require complete profile consistency. Reopen those stages when migrating an existing
map rather than editing generated JSON.

Use the existing explicit `diagram/node/edge/link/claim/view` declarations to preserve the accepted projection, including notation.
Deferred arrange remains geometry-only. No separate author, renderer or ArchiMate skill is used.
Changed notation invalidates the R7 snapshot and author semantic comparison like other facts.

Keep the diagram ID stable when changing only presentation. IDs identify the document and its
semantic links, not the chosen notation or palette. Use distinct output directories for variants;
do not append a style name to the model ID. Deliberately fork an ID only for a distinct document,
and state how existing links/history are affected. A saved scene still binds to its original model;
never relabel an already generated bundle to repair identity.

Carry the complete source repository URL and pinned revision in the supported canonical
`diagram.description`. For every profile, the projected model description contains only
the view's reader question; the canonical diagram description remains separate. Existing
presentation consumers derive nonpersisted `sourceDescription` from the admitted canonical
model. For `archimate-application-v1`, `presentation.js:nativeGuide` composes that context
with the question once for native guide text and the HTML disclosure, comparing raw strings
before display normalization. Standalone and retained-profile defaults remain unchanged.
Both semantic fields retain their independent limits; no new persisted provenance fields
or metadata framework are introduced. Evidence freshness remains a separate observation,
and matching source bytes do not establish claim truth. These contracts do not assert
actual browser, PNG or reader acceptance.

## Runtime provenance

`build.json.runtimeIdentity` records the actually resolved `@locus-forge/locus-draw` package name/version,
required entry points and a fresh bounded capability probe. `library.installation` names the claim level
as **resolved package metadata** for the exact npm dependency. Map checks the
package name, installed version, built output and required entry points.
See [source setup](../CONTRIBUTING.md#source-setup) to restore the pinned installation.

For checkouts that declare a Git revision, Map compares the installed record in
`node_modules/.package-lock.json` with that revision. The `LOCUS_MAP_LOCAL_DRAW=1`
override allows a local `file:` entry for that route during
[joint development](../CONTRIBUTING.md#joint-development-with-draw).
`npm run validate` disables the override.

The receipt explicitly leaves `installedSourceCorrespondence` and source/build correspondence
`unverified`. These observations do not hash source trees or generated files, attest exact byte
reproducibility, or substitute a revision/capability match for scene, source or reader acceptance.
