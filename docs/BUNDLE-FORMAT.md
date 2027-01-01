---
updated: "2026-12-22T19:59:24Z"
source_commit: "3294f40aa735"
update_event: "user_request"
context: "changes=L files=12"
---

# Chain bundle formats 3 and 4

The application reads and writes one portable UTF-8 JSON chain file. Both versions keep one canonical model, its admitted view chain (v1/v2/v3), one official
Excalidraw version-2 scene keyed by every view ID, the semantic-mapping version,
and every model asset in one closed envelope.

The current Pi research build uses bundle v3 through `buildMap` and `loadChainBundle`;
native output verification and handoff read that same format. Bundle v1 remains a
library-only compatibility surface for existing one-model/one-scene callers,
traceability input and regression tests. Bundle v1, the
unimplemented v2, and unknown formats or versions are not readable or written by
the application.

## Feature-based version selection

A document writes v4 with manifest `semanticMappingVersion: 2` when the model or any view uses
`editorial-v3`, `editorial-v4`, `editorial-v5`, `c4-modern-v1`, `c4-modern-v2`, `draw-scene-v1` or a nonempty `layout.presentation.nodeAppearance`. This includes
a single badge or shape. Other documents write v3 with mapping v1. In a mixed v4 chain, each view
retains its own mapping and manual geometry. Every mapped part in an extended view uses v2.
A legacy view uses v1. Downgrading the envelope or mixing part versions within one view fails admission.

A catalog icon occupies the node's mapped `icon-image` slot with its canonical group, part ID,
geometry, and a catalog `fileId`. Untinted IDs use `draw-icon:v1:<iconId>`. A tinted architecture
icon uses `draw-icon:v1:<iconId>:<rrggbb>`, with six lowercase hex digits for the role ink. Every persisted scene has empty `files`.
After the entire chain passes admission, the viewer loads the referenced artwork from installed
Draw and shares one file per distinct ID in a scene. Save and dirty comparison discard the
verified editor copies. Standalone Excalidraw, SVG, and PNG exports carry the artwork.

## Closed envelope

```json
{
  "manifest": {
    "format": "locus-map",
    "version": 3,
    "semanticMappingVersion": 1,
    "model": { "path": "model.json", "sha256": "sha256:<64 lowercase hex>" },
    "chain": { "path": "chain.json", "sha256": "sha256:<64 lowercase hex>" },
    "scenes": [
      {
        "viewId": "overview",
        "path": "scenes/overview.excalidraw",
        "sha256": "sha256:<64 lowercase hex>"
      }
    ],
    "assets": []
  },
  "model": { "schemaVersion": 1 },
  "chain": { "schemaVersion": 2 },
  "scenes": {
    "overview": {
      "type": "excalidraw",
      "version": 2,
      "source": "locus-map",
      "elements": [],
      "appState": {},
      "files": {}
    }
  },
  "assets": []
}
```

Abbreviated values show only the shape. Chain v1 contains 1–4 views,
chain v2/v3 contains 1–32 views; a single-view chain has empty `links`.
`manifest.scenes` and `scenes` contain exactly these IDs in chain order.
An old reader with a minimum of two views explicitly rejects a new single-view file;
the result handoff states the first supporting reader commit. Manifest model, chain and scene digests cover canonical JSON.
Asset digests cover exact compressed raster bytes. They detect file corruption;
they do not prove authorship, evidence freshness, or semantic truth. There is no
digest of current layout or presentation code.

The loader proves internal consistency only: every saved scene must agree with
the model and chain embedded in the same file. It does not compare the embedded
model with the repository or an independently reviewed original. A contract-valid
model change with recomputed manifest hashes is a different semantic document and
can open when its saved scenes still agree with it.

`semanticMappingVersion` versions the stable element-to-model mapping rules:
the five-field `customData.locusMap` record, canonical node/edge occurrences,
the role roster and primitive type for each family, canonical native owner
groups, semantic text roles, directed bindings, and ordinary-versus-data
arrowheads. It is not a version or hash of
coordinates, sizes, routes, wrapping, guide anatomy, typography, theme,
roughness, or other presentation choices.

All record boundaries are closed. Unknown fields, missing entries, repeated JSON
keys, duplicate IDs, noncanonical payloads, unsafe navigation and unsupported
scene objects fail closed. When a document has attached canvases, the envelope
also includes deterministic `canvases` payloads and `manifest.canvases` digests
in ascending `canvasId` order (up to 16 entries, paths
`canvases/<id>.locus-map.json` or `canvases/<id>.excalidraw`, depth 1 only so an
attached map cannot embed further canvases and fails with
`NESTED_CANVAS_UNSUPPORTED`, and native drawings stripped to canonical settings).
Documents without canvas attachments omit both `canvases` keys completely to
keep their existing wire format. Built documents may also carry an optional
closed `manifest.provenance` record (see [build provenance](#build-provenance));
older documents without it omit the key and preserve their wire format. Writer
creation (`createChainBundle`) applies the same aggregate JSON depth,
value-count, key-uniqueness, and UTF-8 size budgets enforced on load.

## Admission order

`loadChainBundle` returns nothing installable until all of these steps pass:

1. Parse bounded UTF-8 JSON, reject repeated keys, identify the envelope format
   and version, then validate the closed v3 or v4 manifest.
2. Verify model, chain, every scene and every asset payload against the manifest.
3. Admit and canonicalize the saved model, including reviewed cue admission.
   An embedded `explained-v3` model is retired and fails here with
   `INVALID_MODEL` plus the `RETIRED_PRESENTATION` re-author-as-v4 diagnostic.
4. Admit the saved chain against that exact model and verify the scene-key set.
5. Validate asset bytes, MIME, paths, dimensions and catalog metadata.
6. Require the supported semantic-mapping version.
7. For every view, sanitize its persisted scene and check its mappings directly
   against the saved model projection. This step does not call
   `createSceneSkeleton` or current layout code.

Per-view semantic admission requires exactly one active canonical shape for each
declared node and one active arrow for each declared edge. Canonical node and
edge text must still equal the model; conditions and sequence numbers stay in
the canonical relation label. Mapping version 1 fixes the allowed/required role
cardinality and Excalidraw primitive type for each node and view family; native
parts retain their canonical node group and text tiers remain inside that
owner. Unknown, cross-view and duplicate mappings fail.
Arrow bindings must run from the model source to target with one target
arrowhead of the model-defined ordinary/data kind and reciprocal endpoint
bindings. Component children remain inside
their declared owners, and sequence arrows retain model order. Scene metadata
cannot add evidence; cards always read the canonical model evidence catalog.

Coordinates, sizes, routes, line wrapping, decorative elements, guide layout,
colors, theme and roughness are presentation-only. They can differ from what the
current generator would create while semantic-mapping version 1 remains valid.
Recognized `lm:guide:*` elements must remain unbound from the semantic graph.
Reader annotations are limited to unbound text, line and free-draw elements;
unmapped shapes, arrows and bound labels are refused instead of being allowed
to impersonate model relations or evidence.

### Native arrow bindings

An attached arrow end in a new custom Draw scene uses `elementId`, a relative
`fixedPoint` pair and a `mode` of `inside`, `orbit` or `skip`. Draw normalizes
midpoint ratios to `0.5001`. Both coordinates must be finite and within
`[-10, 10]`. The shape references the arrow once in `boundElements`.

Existing documents may use `elementId`, `focus` and `gap`, including an optional
`fixedPoint` for elbow arrows. Map reads either format per end and preserves
legacy bindings on ordinary round trips. Mixing `mode` with `focus` or `gap`
in one binding is invalid. Older readers that require `focus` and `gap` cannot
read new fixed-point bindings.

The bundled Excalidraw 0.18.1 editor uses a temporary copy with distance and
focus values for ordinary arrows. When a card is dragged, Map keeps the
`inside` ports of ordinary unrotated arrows at the same positions relative to
their cards. Native elbows use the editor's fixed points. Map keeps the declared
mode on save and updates a manually moved endpoint on its original shape.
The conversion never restores a lost link or changes the identity of a target.
The same direction and reciprocal-link checks apply after editing.

## Core and browser APIs

Core APIs are exported from `src/bundle/index.js`:

- `createChainBundle({ model, chain, scenes, assets, baselineScenes?, provenance? })`
- `saveChainBundle({ model, chain, scenes, assets, baselineScenes?, provenance? })`
- `loadChainBundle(string | Blob | File | Uint8Array)` (returns `provenance` when `manifest.provenance` is present)
- `loadChainBundleForRebuild(input)`, restricted to an otherwise valid file
  whose semantic-mapping version is unsupported

Application chain-file browser helpers are exported from
`src/bundle/chainBrowser.js`:

- `prepareChainBundle(input)` performs full core admission and browser-decodes
  every asset before returning an object-URL lease.
- `exportChainBundleBlob(input)` creates JSON bytes without choosing a
  filename or causing a download.

The bundle-v1 `createBundle`, `saveBundle`, `loadBundle`, `prepareBundle`, and
`exportBundleBlob` functions are library-only until the Pi workflow migrates
off them. Root application open/save imports the chain bundle API.
Native scene and SVG/PNG export admit a coherent current `{model, scene, assets}`
directly and do not create or read a bundle-v1 envelope. The builder's static
export snapshot (`export-scenes/`, see [DSL authoring](DSL-AUTHORING.md#ordered-build-boundary))
is build evidence, not a bundle scene: the bundle stores only the built scene.

The application owns downloading a copy and atomic installation. For a [linked local document](LOCAL-DOCUMENT.md), the file owner additionally checks the snapshot and writes to the assigned file. Saving reads the current scene of each view; an unvisited view keeps its installed scene. Opening admits the whole file and assets before replacing the interface. A rejection keeps the current views, edits, and cameras; a successful replacement releases the previous asset URLs.

The path, write permission, revision, and confirmation state are not part of the bundle. Writing does not change model/chain or the embedded assets. A late confirmation refers to the sent snapshot; subsequent edits are not lost. A manual import is detached from the previous file address. Details of concurrency guarantees and the undetermined outcome belong to the local document contract.

For later editor changes, the chain viewer also retains the admitted scene as a
non-persisted baseline. Live checks preserve that file's own text-tier order and
glyph topology relative to the baseline rather than comparing with a skeleton
generated by current presentation code. The baseline is not a manifest member
or another source of semantic facts. The viewer supplies it again when saving,
so a live drift refusal cannot be saved and reopened as a new baseline. The
same check protects the admitted reading-guide roster, groups, text, symbols and
sample associations while still permitting their accepted whole-item movement.

## Refusal and explicit rebuild

An unsupported envelope reports the detected format and version and states that
the application opens chain bundles v3 and v4. No v1/v2 migration runs.

A version-3 chain envelope does not make a retired presentation model current.
If its embedded model uses `explained-v3`, open fails with the plain-English v4
re-authoring message. **Rebuild from model** is not offered because the embedded
semantic model itself is not admitted.

An unsupported `semanticMappingVersion` is different: manifest integrity,
model, chain and assets are still admitted, but the saved scenes are not
interpreted with unknown mapping rules. When only the outer document uses an
unsupported mapping version, the UI offers **Rebuild from model** (warning
readers that manual layout edits will be lost), carries the admitted embedded
`canvases` forward, regenerates every outer view with current adapter code,
re-admits the resulting file, and installs it. If an embedded canvas itself
uses an unsupported `semanticMappingVersion`, admission fails with
`UNSUPPORTED_MAPPING_VERSION` and `rebuildAvailable: false` because child
canvases cannot be rebuilt through the parent document. Rebuild never runs silently.

## Persistence limits and privacy

Version 3 retains the existing bundle limits: 24 MiB UTF-8 JSON, 100 local
PNG/JPEG/WebP assets, 10 MiB per asset, 16 MiB compressed total, bounded image
dimensions/pixels, at most 12,000 scene elements, finite geometry and bounded
point lists. Scene links, frames, embeds, on-canvas image files and active
navigation are unsupported.

Persisted app state is limited to background and grid presentation. Selection,
cards, highlights, tools, dialogs, collaborators, viewport/camera state and
arbitrary runtime metadata do not enter the file. Image and native scene exports
remain separate presentation artifacts and cannot replace a chain file.

Run `node --test tests/bundle/*.test.js tests/chain/*.test.*` for deterministic format coverage.
`tests/app/chain-file-browser.html` is the real-browser harness for official
editor edits, save/reopen, card availability, atomic rollback, readable errors,
console cleanliness, asset-URL lease replacement, and cleanup of an unfinished
open when the viewer unmounts.

### Build provenance

`manifest.provenance` is an optional closed record (`schemaVersion: 1`) that
records the producing tool versions separately from format versions
(`manifest.version`, `manifest.semanticMappingVersion`, `model.schemaVersion`,
`chain.schemaVersion`), semantic facts, and canonical model/chain digests:

```json
{
  "schemaVersion": 1,
  "route": "source",
  "tools": {
    "locusMap": "0.7.42",
    "locusDraw": "0.13.0"
  },
  "views": [
    {
      "viewId": "overview",
      "presentationProfile": "c4-reference-v1",
      "diagramType": "c4-component",
      "style": "handwritten",
      "handwrittenCardFill": "hachure"
    }
  ]
}
```

- `route` is `source` or `research`.
- `tools.locusMap` and `tools.locusDraw` are exact semver package versions
  (at most 64 characters, without range prefixes or leading `v`).
- `views` lists every declared chain view once in chain order; each entry
  includes `presentationProfile` if and only if the matching chain view
  declares one, with the exact same value.
- Each `views[]` entry also accepts optional closed metadata keys:
  - `requestedProfile`: 1–64 character plain text recorded only when an
    authored source profile resolved to a different compiled
    `presentationProfile`.
  - `diagramType`: optional 1–64 character ASCII identifier (starting with an
    alphanumeric character; letters, digits, `.`, `_`, `:`, `/`, `-`, and
    spaces; excluding reserved keys) describing the chosen diagram form (for
    example `c4-component`, `sequence`, `dataflow`, or `decision-tree`).
  - `style`: `'default'` or `'handwritten'`, recorded when an explicit build
    style option is supplied.
  - `handwrittenCardFill`: `'solid'` or `'hachure'`, admitted and recorded
    only when `style` is `'handwritten'`.
- `src/contract/provenance.js` exports
  `createBuildProvenance(route, tools, chain, options?)`,
  `isValidDiagramType(value)`, `isValidRequestedProfile(value)`, and
  `buildCaption(tools)` (formatting `Locus Map <locusMap> · Locus Draw <locusDraw>`).
- Build receipts record the same `provenance` object in `check.json` (on both
  passing `draft` and post-compile `failed` `--source` builds) and `build.json`
  (on research builds, verified for parity against `manifest.provenance` by
  `verifyMapOutput`).
- In the Viewer, `Viewer settings` (`Document build versions`) displays `Locus Map`
  and `Locus Draw`, plus `Diagram type`, distinct `Profile`, and `Style` rows
  only when present on the active view's provenance entry.
- Older bundles without `manifest.provenance` load, display, and save without
  synthesizing provenance. Existing outer and embedded-canvas provenance is
  preserved across Viewer layout saves and nested canvas repackaging. An
  explicit outer rebuild omits stale outer provenance instead of substituting
  current viewer versions, while carrying untouched embedded child provenance
  forward.
- Readers predating this field enforce a closed manifest and reject new
  captioned files with `INVALID_SHAPE`. Use a viewer that supports build
  provenance to open those files. The exported PNG works independently.

### Application-subset compatibility

The application-subset profile uses the existing bundle, assets and official scene conversion;
there is no second serializer. The model's explicit notation participates in canonical model
hashing, research review and authored semantic comparison. Save/cold reopen preserves mappings
and native scene parts; semantic scene drift is refused. See [the model contract](MODEL-CONTRACT.md#archimate-application-subset-v1)
for the v2 model / v3 chain boundary. Older readers reject the new vocabulary, not silently render
it as C4. Freshness still compares source identities and bytes; changing notation proves neither
source freshness nor semantic truth.
