---
updated: "2026-12-30T21:41:43Z"
source_commit: "e8f75c0f3686"
update_event: "user_request"
context: "changes=L files=27"
---

# Locus Map model contract, versions 1 and 2

The executable boundary is `src/contract/index.js`. It is dependency-free ESM,
works in Node and the browser, and knows nothing about React, Excalidraw,
filesystem contents, network access, or source-research agents.

A successful validation establishes structure, identity, supported values and
internal references. It **does not establish that an architectural claim is
true**, that an evidence URL is reachable, or that source/image bytes exist.
The bundle layer must verify actual image bytes, MIME, dimensions, sizes and
hashes. Source freshness checks belong to an explicit research/checking step.
Bundle-v3 admission validates the model embedded in that file but does not prove
that it matches a repository or independently reviewed original. A contract-valid
embedded change with recomputed manifest hashes is a different semantic document.
The cross-format version, refusal, migration and digest rules are collected in
[language compatibility](LANGUAGE-COMPATIBILITY.md).

## Diagram card appearance

Model schema v2 admits `editorial-v3`, `editorial-v4`, `editorial-v5`, `c4-modern-v1` and `c4-modern-v2` with `technical.presentation: "diagram-card-v1"`.
A decision in any of these profiles has `kind: "decision"` and omits `technical.type`.
Those profiles and `editorial-v2` accept sparse entries at `layout.presentation.nodeAppearance[nodeId]`.
Each entry refers to a member of the model or projected view and supplies one or more of `iconId`,
`shape`, and `badge`. Icons use canonical Draw IDs. A badge contains 1–24 trimmed single-line
characters. Use `card` for any role, `cylinder` for a Data Store, `document` for an Artifact, and
`hexagon` for a component or decision. Each view owns its catalog.

On `editorial-v4`, `editorial-v5`, `c4-modern-v2` and `task-card-v1`, the optional
`layout.presentation.nodeWidths` maps IDs in the current view to finite widths
from 240 to 640 scene units. Each entry overrides `layout.presentation.cardWidthPolicy`.
The policy accepts `mode` set to `tier` or `fit-title`. Only `fit-title` accepts
the optional `maxWidth` and `hexagonMaxWidth` limits, each from 320 to 640.
The source compiler sets these values. Saving a drawing preserves them.


## API

```js
import {
  parseAndValidate, validateModel, indexModel, ModelValidationError,
} from './src/contract/index.js';

const model = parseAndValidate(jsonTextOrObject);
const result = validateModel(candidateObject); // { valid, diagnostics }
const indexes = indexModel(model);
```

- `parseAndValidate(string | object)` returns a detached, deeply frozen model.
  It does not mutate or freeze the caller's input. It fills absent `assets` and
  `evidence` catalogs with `{}`; it does not invent any semantic or layout facts.
  Invalid input throws `ModelValidationError`, whose `code` is
  `MODEL_VALIDATION_FAILED` and whose `diagnostics` array is machine-readable.
- `validateModel(object)` never fetches sources, reads assets or changes input.
  It returns `{ valid: boolean, diagnostics: [{ code, path, message }] }`.
  Pass JSON text to `parseAndValidate`, not to this object validator.
- `indexModel(model)` revalidates and returns fresh Maps: `nodesById`, `edgesById`,
  `assetsById`, `evidenceById`, `incomingByNodeId`, `outgoingByNodeId`.
  Incoming/outgoing values are frozen arrays of edges in input order, including
  empty arrays for isolated nodes. Edge order in an array does not imply execution
  order. Map values are detached and frozen; callers may change their own Maps
  without affecting the model or another caller's indexes.
- `LIMITS`, `STATUSES`, `LAYOUT_FAMILIES`, `EDGE_KINDS`, `FRESHNESS_STATUSES`,
  `C4_TYPES`, `PRESENTATION_VERSION`, `isSafeUrl`, `isPortablePath` and
  `isReservedKey` are also exported for boundary
  reuse. `isPortablePath(path, { asset: true })` additionally requires `assets/`.

Diagnostic paths are JSON Pointers (`''` is the whole input). Codes are stable;
message wording is explanatory. Examples: `UNSUPPORTED_VERSION`, `DUPLICATE_ID`,
`DUPLICATE_KEY`, `BROKEN_REFERENCE`, `UNSAFE_PATH`, `UNSAFE_URL`, `INVALID_RANGE`,
`INVALID_FRESHNESS`, `INVALID_SEQUENCE`, `INVALID_CONTAINMENT`. Ordinary model
diagnostics are sorted by path and code. At most 100 errors plus one
`DIAGNOSTIC_LIMIT` notice are returned. Text parsing rejects duplicate JSON keys,
including escaped equivalents, rather than silently overwriting catalog entries.

CLI (JSON output, exit 0 valid / 1 invalid, no source fetching):

```sh
node src/contract/cli.mjs tests/fixtures/contract/component.json
node --test tests/contract/*.test.mjs
```

### File-byte admission

`assertModelByteLength(byteLength)` and `decodeModelBytes(bytes)` form the file
boundary used by the real CLI. Allocation is bounded before a read and the
returned byte count is checked again. Decoding
uses fatal UTF-8: malformed or truncated sequences throw `ModelValidationError`
with `INVALID_UTF8` at `''`; an invalid or over-limit byte count uses
`INPUT_LIMIT` at `''`. Both retain the outward `MODEL_VALIDATION_FAILED` error
code. One leading UTF-8 BOM is consumed by the decoder; another BOM remains input
and therefore fails JSON parsing if it precedes the document. A BOM inside a JSON
string remains text. Object admission performs no byte decoding or file I/O.

## Model and IDs

Required root fields:

- `schemaVersion`: `1 | 2`
- `presentationProfile` (schema `2`): active research profiles are `c4-2b | c4-reference-v1 | compact-b-scenario-candidate-v1 | archimate-application-v1`; [ArchiMate application subset v1](#archimate-application-subset-v1) (semantic layout only). `compact-b-structure-v1` is retired for new research/authoring (`PROFILE_RETIRED`) and retained only for saved bundles; see [retired component cards](compact-component-cards.md). Standard `c4-reference-v1` supports optional `layout.presentation.boundaryCorners: "square" | "rounded"` and `layout.presentation.routing: "orthogonal" | "rounded" | "straight" | "curved"`.
- `id`, `title`: stable diagram identity and display title
- `nodes`: 1–500 nodes
- `edges`: 0–2,000 directed relations
- `layout`: one of the family declarations below

Optional root fields include `description`, `assets`, `evidence`, `reading` and [`plantuml`](#native-plantuml). Unknown fields at all
closed record boundaries are rejected. Presentation coordinates are accepted only
in the explicit `layout` fields below. Optional `reading.items` assigns ordered
reading file IDs to semantic element IDs. A path-only entry has exactly `{kind: "original", sourcePath}`, where the path is repository-relative. It carries no embedded content or assets. An embedded entry contains
a file name and either Markdown with an image-destination-to-asset catalog,
a static report tree of text, table cells and figures, or a canvas attachment
reference (`kind: "canvas"`, `canvasId`, `format: "locus-map" | "excalidraw"`, non-blank plain-text `title`, and optional
`sourceFormat` and `sourcePath`, with its payload stored at depth 1 in
the bundle's top-level `canvases` catalog). Image references use
the ordinary asset catalog. Each projected view retains the reading files,
canvas references and images of its own elements. See [packaging reading files](DIAGRAM-SOURCE.md#package-reading-files-with-the-diagram).

IDs are 1–128 characters, begin with an ASCII letter or digit, and otherwise use
ASCII letters/digits or `. _ : -`. `constructor`, `prototype` and `__proto__` are
reserved. Diagram, node and edge IDs share one unique namespace. Asset and
evidence IDs are separate keyed catalogs. IDs must survive model regeneration;
this validator checks identity integrity but cannot infer a caller's ID policy.

### Native PlantUML

[Named PlantUML bindings](PLANTUML-BINDINGS.md) add `plantuml` only to a
model v2 `draw-scene-v1` semantic view. The optional field stays in the
projected model. Older readers with a closed schema need an update to open
these documents. Existing models without the field keep their edit rules.

- `kind: "entities"` indexes `objects` by bound node ID. Each entry lists
  the displayed `fields`, including the label, and the types of its other
  bound `marks`. An `outline` marks the visible path around a transparent
  binding frame such as a database cylinder. The scene owns all coordinates.
- `kind: "sequence"` stores `footbox` and the source `events`. Optional
  `actors` identifies participants drawn as people. Optional `legend` holds
  up to 128 plain lines explaining the notation. Each message
  has `type: "message"`, `from`, `to`, `arrow`, `label`, an optional displayed
  `number` and an optional author-assigned `edge`. A referenced flow edge
  matches the same endpoints and label exactly once. Unannotated messages
  also participate in admission. Each fragment starts with its type and
  label, has an `else` event per additional arm of `alt` or `par`, and ends
  with `{ "type": "end" }`. Nesting is limited to 32 levels. The stream
  describes source nesting and local order. Parallel arms and alternatives
  carry no total execution order.

Scene slots, coordinates and converter paths are outside this field.
`src/adapter/plantuml.js` checks the saved scene against it even without
a live editing baseline.

### Reading targets

Optional `reading.fragments[elementId][fileId]` gives the initial heading ID for
that assignment. For example, two cards can share the same linked file.

```json
{
  "files": { "guide": { "kind": "original", "sourcePath": "docs/guide.md" } },
  "items": { "review": ["guide"], "decision": ["guide"] },
  "fragments": { "review": { "guide": "release-checks" }, "decision": { "guide": "approval" } }
}
```

Both maps under `fragments` must be nonempty when present. Each pair must occur
in `items` and refer to embedded Markdown or a linked `.md` or `.markdown` file.
Store the decoded ID without `#`. It contains 1–512 UTF-16 code units of Unicode
letters, marks, numbers, connector punctuation or ASCII hyphens. Match the ID
exactly when the document renders. A view retains only its elements' targets.
The active material and scroll position stay in the viewer.

Omit `fragments` when no assignments target headings. Existing maps open as before.
Viewers with the earlier closed reading schema need an update to open maps that
include this field.

### Nodes

Required: `id`, `label`, `body`, `status`, `evidence`.

For diagram presentation profiles the Inspector leads with the attached primary
Markdown, when supplied. Otherwise it starts with `technical.responsibility`.
An optional reading-file `sourcePath` is an author-declared repository-relative
path. Embedded entries also have a packaged `name`. A path-only entry requires a viewer that supports the original kind.
Earlier viewers with a closed reading-file schema require an update to open
documents using `sourcePath`.
An optional node `bodyFormat: "commonmark-v1"` selects CommonMark for its body, which may be empty;
an absent marker keeps the legacy display described below, including its plain-paragraph fallback.
Unknown markers or a marker without body are invalid. The marker is semantic data and
is excluded from the visual scene. Node body retains its 16,384-character model limit.

Optional:

- `kind`: stable semantic role token. The schema field remains an ID token, but
  the required `explained-v4` presentation convention below closes the supported
  kind/type combinations; there is no plugin dispatch
- `category`: human-readable grouping
- `technical`: up to 32 ID-keyed metadata fields; each value is plain text, a
  finite number, boolean, or up to 32 plain-text strings; nested rich objects
  are not supported
- `imageRef`: an existing asset catalog ID
- `links`: up to 20 `{ label, href }` records

`status` is exactly `current | proposed | unknown`. It is the author's semantic
claim, independent of whether source evidence is available or fresh.

The opt-in `task-card-v1` presentation renders `technical.outcome` as a separate
expected-result row and requires 1–240 nonblank characters when it is present.
Other profiles retain their existing open technical-metadata catalog: an
`outcome` key remains opaque metadata, preserved in the model through Save/Open
without adding a scene row. The Draw source field `outcome` is profile-specific
and is rejected for non-task source profiles. See [diagram source](DIAGRAM-SOURCE.md#work-item-cards).

`evidence` is an array of existing evidence catalog IDs (up to 100, no repeated
references). An empty array means no citations were supplied; it does not imply
verification. Prefer an explicit `missing` record with a useful reason when the
gap is known. There is no implicit upgrade from missing evidence to current truth.

`technical.presentation` is required and is uniformly `explained-v4` on every
node. A model with no presentation markers fails once with
`PRESENTATION_REQUIRED` at `/nodes`; the message names the expected
`explained-v4` marker. The retired `explained-v3` marker fails by name with
`RETIRED_PRESENTATION` and tells the author to re-author the model as v4. Any
other or non-string value fails with
`UNSUPPORTED_PRESENTATION` at the exact node pointer. A partial marker roster
fails once with `PRESENTATION_INCOMPLETE` at `/nodes`. These checks are part of
common model admission, before any adapter or browser effect. The adapter owns
the current metadata and scene rules described in
[SCENE-ADAPTER.md](SCENE-ADAPTER.md).

Every v4 node requires an explicit `kind`. A non-decision node also requires
`technical.type` to be exactly one of `Person`, `Software System`, `Container`,
`Component`, `Data Store`, or `Artifact`; another value fails with
`UNSUPPORTED_C4_TYPE` at its exact type pointer and lists the allowed values.
`Artifact` means a file or document, not a database. A `decision` node instead
keeps its diamond and must omit C4 type and icon. `technical.external: true` is
valid only for `Person` and `Software System`; misuse is
`INVALID_C4_EXTERNAL`. `category` is reader grouping and does not select a C4
role, color, shape, or icon.

The kind/type matrix is explicit: `actor` → Person; `external-system` → external
Software System; `system` → Software System; `application` → Container;
`database` → Data Store; `artifact` → Artifact (or Data Store for a real store);
`outcome` → Artifact; and `component`, `module`, `library`, `validator`,
`workflow`, `process`, `action`, `activity`, `service`, and `worker` → Component.
A `service` or `worker` may declare Container only when nonempty
`technical.deployment` records the separate deployment evidence. Other
inconsistent combinations fail with `PRESENTATION_ROLE_CONFLICT`.

### Edges

Required: `id`, `from`, `to`, `label`, `kind`, `status`, `evidence`.
Both endpoints must exist. Optional: `condition`, `order`, `body`, `bodyFormat`.
`bodyFormat` has the same `commonmark-v1` policy and body prerequisite as nodes.

Supported kinds: `data`, `call`, `dependency`, `flow`, `sequence`, `contains`,
`decision`. A condition describes when a relation occurs, independently of its
current/proposed/unknown status.

- `sequence`: requires positive integer `order` (1–2,000), unique among sequence
  messages in the model. Order is a semantic fact; gaps are allowed. Array order,
  visual rank and lane position must not substitute for it. This version supports
  a total ordered message list, not concurrent UML fragments.
- `contains`: parent `from` contains child `to`; each child has at most one parent
  and containment is acyclic. Other relation kinds may freely form cycles or
  self-relations; no unrequested DAG restriction applies to the general graph.
- `decision`: requires a nonempty `condition` recording the guard/outcome. The
  validator does not prove conditions exhaustive, mutually exclusive or true.
- Other kinds cannot carry `order` in version 1.

### Reviewed canvas cues

`layout.edgeCues` is an optional all-or-none catalog for conditioned edges in
`semantic`/`decision` views with `technical.presentation: "explained-v4"` on all
nodes. It reduces canvas text while Inspector continues reading the unchanged
canonical `edge.condition`. Older strict schema-1 readers reject the new field.

The catalog is `{version: 1, mode: "reviewed-condition-cues", modelId, reviewId,
sourcePacketHash, entries}`. `modelId` equals the containing model ID; `reviewId`
is nonempty; `sourcePacketHash` is `sha256:<64 lowercase hex>`. Each entry is keyed
by one conditioned edge ID and contains:

- `cue`: one line, at most 96 UTF-8 bytes, independently reviewed as a faithful
  cue for the full condition. Multiple guard fragments require one reviewed final
  composite; the product never chooses a first/last fragment or parses guard IDs.
- `condition`: the exact canonical condition; `relation`: exact `from`, `to`,
  `label`, `kind`, `status` and `order` when present.
- `evidenceIds`: exact ordered canonical evidence IDs; `evidencePins`: exactly
  those IDs mapped to `{state, source, freshness}` for available evidence.
  Source pins retain type, repository/revision, path, line range and content hash;
  freshness retains the exact observation. Unavailable sources cannot activate
  cue mode. Missing records pin their complete `{state, reason, note?}` and require
  `approvalClass: "reviewed-gap"` on an `unknown` edge. An absent reference fails.

Structural validation rejects incomplete/extra/duplicate catalog entries, wrong
edge/model/presentation, stale relation/condition/source/freshness/gap pins and
unknown fields. `parseAndValidate` establishes structure only. Async admission
is owned by `src/adapter/edgeCues.js`:

```js
import { admitCueModel, cueApprovalHash } from './src/adapter/index.js';
const model = await admitCueModel(candidate);
```

The hash preimage is canonical JSON of exactly `{model, edgeCues}`. `model` is
the normalized semantic content, including optional reading materials,
excluding `layout`. `edgeCues` is the complete catalog excluding only
`sourcePacketHash`. Sorted object keys and preserved array order use the bundle
canonicalizer. Final cue bytes and review identity participate; geometry does
not. Despite its historical API name, `cueApprovalHash(candidate)` computes an
association identity; it does not approve, authenticate, or judge the cue.
Only the returned deeply frozen object receives a private process admission
capability. Synchronous cue-mode skeleton/layout/drift/selection/cue-diagnostic
calls on raw, parsed, cloned or serialized models throw `CUE_ADMISSION_REQUIRED`.
An inconsistent retained digest throws the historical
`CUE_APPROVAL_HASH_MISMATCH` code before render.

Any semantic/pinned-source/cue change requires a new review ID, a recomputed
association digest, and separate author/source-review acceptance. A
self-consistent digest proves only integrity of its named canonical-value domain,
not authentic approval or source truth.
No-cue models retain the existing contract and synchronous behavior.

Cue coherence keeps `originalText` equal to the shared reviewed display exactly.
Visible `text` uses one wrap-equivalence rule owned by `edgeCues.js`: normalize
CRLF/CR to LF, each horizontal whitespace character to one ordinary space, and
horizontal margins beside LF away. In-line horizontal run lengths are preserved.
Against the unwrapped reviewed action/cue, LF may replace a word-separator run
or split a long token. Horizontal word separators must remain; adding/removing
in-line spaces (including inside a token) is corruption, not reflow.
The legacy no-cue whitespace comparison is unchanged.

## Evidence catalog

Nodes and edges cite root `evidence` entries by ID. At most 5,000 entries.

An explicit gap:

```json
{ "state": "missing", "reason": "No implementation evidence is available.", "note": "Optional context." }
```

Available repository evidence:

```json
{
  "state": "available",
  "source": {
    "type": "repository",
    "repository": "https://example.com/team/repository",
    "revision": "1111111111111111111111111111111111111111",
    "path": "src/service.js",
    "lineRange": { "start": 10, "end": 24 },
    "contentHash": "git-sha1:2222222222222222222222222222222222222222"
  },
  "freshness": { "status": "unknown" },
  "url": "https://example.com/team/repository/blob/1111111111111111111111111111111111111111/src/service.js#L10-L24",
  "note": "Synthetic identifiers for illustration only."
}
```

Repository identity must be credential-free HTTPS without query or fragment.
Revision is a full lowercase 40- or 64-hex commit ID, never a mutable branch name.
`path` is a portable repository-relative path. Repository citations require a
one-based inclusive `lineRange` with `end >= start` and each line at most
10,000,000. The hash is the **whole file's Git blob ID**, `git-sha1:<40 hex>` or
`git-sha256:<64 hex>`, not an ordinary hash of a line excerpt.

Available document evidence uses
`source: { type: 'document', path, contentHash: 'sha256:<64 hex>', lineRange? }`.
This identifies the whole supplied document snapshot. A document needs no
repository or revision. Both evidence variants may include an optional HTTPS
`url` and plain-text `note`; a link alone is not a pinned source identity.

### Freshness is separate from semantic truth

Available evidence requires a `freshness` record:

- `unknown`: no successful observation; no target hash/revision
- `unavailable`: observation could not be completed; a `reason` is required,
  and no successful target hash/revision is claimed
- `unchanged`: `checkedContentHash` equals the pinned `source.contentHash`
- `changed`: `checkedContentHash` differs from the pinned hash

Resolved comparisons require the same hash algorithm. Repository observations
also require `checkedRevision`, a full commit ID. A document observation has no
`checkedRevision`. `reason` is optional explanatory text for any status.
The observation refers to the **same repository/document identity and path** as
the source entry; the pinned base source is never silently replaced.

Validation checks only the consistency of the supplied observation record.
It makes no network requests, runs no Git commands, and does not claim that the
observation was actually performed. A new repository commit with identical file
bytes can be `unchanged`. Unchanged bytes and a valid line range still do not
prove the author's interpretation, completeness, relation direction, or truth.

## Assets and safe data

`assets` contains up to 100 ID-keyed records. Required: `path`, `mimeType`, `alt`.
Optional: `caption`, `byteLength`, `width`, `height`, `contentHash`.

- Only `image/png`, `image/jpeg`, `image/webp`, with a matching `.png`,
  `.jpg`/`.jpeg`, `.webp` extension; SVG is not supported
- `path` is portable and relative, under `assets/`; never a URL
- No absolute paths, `.`/`..` segments, backslash, colon, percent encoding,
  query/fragment, empty segment, reserved Windows device name, control character,
  `< > " | *`, or leading/trailing segment whitespace/dot
- Optional `byteLength`: 1–10 MiB; `width` and `height`: 1–8,192 each
- Optional digest: `sha256:<64 lowercase hex>`

Metadata validation does not read/decode an image or enforce the bundle's
aggregate budget. The loader must verify real bytes and declared metadata before
rendering. It must resolve paths relative to the bundle root, not the website or
working directory. A missing asset is an explicit loading error, not permission
to fall back to a remote image. The test fixture root is `tests/fixtures/contract/`.

All links use HTTPS without credentials. `http` (including localhost), `file`,
`data`, `javascript`, protocol-relative and whitespace/backslash-obfuscated URLs
are rejected. The historical suggestion of an optional local HTTP allowlist is
not implemented in version 1. Links are inert data until a user chooses to open
one; the contract never opens URLs automatically.

Display strings are plain text. Tag-like HTML and control characters are rejected;
ordinary comparison text such as `x < 10` is allowed. Consumers must still render
strings as text, never as HTML or executable Markdown. This is not an HTML
sanitizer. Technical metadata follows the same text restrictions.

## Layout families and bounds

`layout` requires `family: semantic | component | sequence | decision`.
Optional `direction: LR | TB` and
`nodeHints: { [existingNodeId]: { rank?, order?, lane? } }` are placement hints.
Each hint must contain at least one supported integer, in 0–499.
Optional `positions` and `routes` are presentation-only fields inside `layout`
for semantic/decision families; see [explicit geometry](EXPLICIT-LAYOUT.md).
Coordinates do not belong in nodes or edges. Dimensions and arbitrary engine
configuration are unsupported.

One model and one adapter support these presets; this does not define four
layout engines. The `sequence` family requires every edge to be a `sequence`
message with explicit total order. Other families accept all supported relation
kinds. Component containment, sequence message order and decision conditions
remain edge facts even when another layout family presents them. Hint `order`
is purely visual and is distinct from sequence edge `order`.

Persisted `rank` values and sequence `direction` remain valid in this schema.
They have no layout effect: rendering emits `NODE_RANK_IGNORED` and
`SEQUENCE_DIRECTION_IGNORED` as warnings through `onLayoutDiagnostics`.
New `.mjs`/composition authoring refuses them with the same codes and exact
paths; that authoring policy does not make an older saved document invalid.
Component and sequence use lane/order for participant or sibling placement.
See [authoring diagnostics and the runnable example](DSL-AUTHORING.md).

The scenario profile uses explicit action/artifact/store/service/decision/outcome roles
and `scenario-candidate-v1` metadata; the C4 fields `type`/`external` are forbidden for it.
The shared technical limits and a smaller explicitly set view budget are checked by
[the chain contract](VIEW-CHAIN.md). There is no special exception for the root scenario;
size admission does not confirm readability.

## Limits and reproducibility

Labels/titles: 256 characters; node body: 16,384; evidence
note: 4,096; reasons/conditions/captions: 2,048; alt: 1,024; links: 2,048;
relative paths: 512. Detailed numeric limits are exported in `LIMITS` where
shared by import boundaries.

The root description has no separate character limit: a view projection stores
the complete question there. The plain-text check and the overall document
budget still apply.

JSON text/object input has a 2,000,000-character budget, maximum nesting depth
32 and 100,000 values. Only finite, ordinary JSON data is accepted. Accessors,
custom object prototypes, symbols, sparse or named-property arrays, cycles,
non-finite numbers and dangerous object keys are rejected. Caller getters are
not invoked. Arbitrary JavaScript Proxies are not a security sandbox; supply
JSON text at trust boundaries.

Fixtures cover each layout family. Repository/document IDs are deliberately
synthetic and are labeled as such; they are not evidence of an actual system.
The tiny PNG is a real, local fixture whose catalog records its actual metadata.
The tests cover deterministic indexes, input hygiene, malformed versions/IDs,
references, source freshness, safe URLs/paths, semantic family invariants and
CLI behavior. Neither fixtures nor tests claim live source verification.

## Explicit presentation geometry

Optional `layout.positions` and `layout.routes` add validated, ID-keyed geometry
for semantic/decision models. See [the explicit layout contract](EXPLICIT-LAYOUT.md)
for coordinate limits, port/waypoint syntax, compatibility and saved-scene precedence.
They never replace semantic nodes, edges or evidence.

## ArchiMate application subset v1

Model schema v2 adds the closed `presentationProfile: "archimate-application-v1"`.
It supports **semantic layout only**, with complete explicit `notation` on every node and edge:

- Node: `{ "type": "application-process" }`, `{ "type": "application-component" }`, or `{ "type": "data-object" }`.
  Process and Component are the active endpoints in this bounded profile.
- Flow edge: `{ "type": "flow" }`, connecting two active application endpoints.
- Read Access: `{ "type": "access", "mode": "read", "owner": "active-id" }`.
  `from` is a Data Object, `to` is the active application endpoint, and `owner === to`.
- Write Access: `{ "type": "access", "mode": "write", "owner": "active-id" }`.
  `from` is the active application endpoint, `to` is a Data Object, and `owner === from`.

- Directed Association: `{ "type": "association" }` only between two Application Components
  with retained `kind: "call"`. It has no owner, mode, or directed flag. The reviewed action label
  supplies call meaning; Association alone does not assert a call or execution order.

These objects admit exactly the listed fields. Unknown types, omitted owners, contradictory
roles, read-write/unspecified modes, and extra fields are rejected. `owner` is the Access
metamodel source; its other endpoint is the metamodel target. The existing `from/to` remain
**data-flow** endpoints for traces. Do not confuse the two direction conventions.

This bounded Component/Association extension supports the separate Overview map without
reclassifying code-owner components as processes; the existing process-based ML map is unchanged.

Notation is a source-reviewed semantic assertion, never inferred from labels, C4 types, kinds,
or layout. Existing `kind`, `technical` (including required explained-v4/C4 type/responsibility),
status, evidence, IDs, labels and conditions remain unchanged and validated. They do not select
ArchiMate symbols. Every projected chain-v3 view must keep this profile and semantic family.
Notation on model v1 or another profile is rejected; cross-profile projection is rejected.
Existing models are not migrated on open. Older readers reject this vocabulary. This additive
closed profile is not an exchange format, full ArchiMate implementation, or certification claim.

## Relation explanation

The optional `edges[].body` stores the accepted relation explanation; the short `label` stays on the arrow.
It is a nonempty string of up to 16384 characters. The following grammar applies to
unmarked legacy bodies; HTML and control characters are forbidden on that path.
Presentation is limited to paragraphs (separated by an empty line), `## ` headings,
`- ` items, and `text` or `sh` blocks closed with triple backticks.
`text` preserves structure/a tree; `sh` shows a command with copying, without execution.
An empty or unclosed block or another block label is rejected. Text between paired backticks is shown as
inline code; other markup is shown literally, and links and other inline Markdown are not interpreted. CRLF/CR are normalized only for display; the model value is kept exactly.

The legacy rules belong to `src/contract/relationshipBody.js` and remain in the
research-packet/fromPacket route. An explicit `bodyFormat: "commonmark-v1"` instead
uses Draw's shared `/markdown` CommonMark parser and visible-text extraction.
Meaningful whitespace, nested lists, links and fenced code are preserved. The
Inspector never executes code or raw HTML and checks link URLs with Map's URL guard.
CommonMark support does not add GFM tables or task-list syntax.
Active links and images use the existing HTTPS URL guard; unsafe destinations
are displayed without an active URL and do not rewrite the saved body. Markdown
images do not automatically become portable bundle assets.
The format survives model/chain/document save and open; an unmarked saved document
is never silently reparsed as CommonMark. A format-only change is semantic.
`relation.body` at R5 is kept unchanged through R6, authoring, projection, and the bundle.
The card's unit of coverage is a whole paragraph, item, or block; body does not cover a claim on the canvas.
All evidence stays in the relation's existing `evidence`. `body` does not change direction, label, guard, order, or the scene.
A body change is a semantic change and is not admitted through an ordinary save of the linked document.

Old documents without body remain admissible without migration or invented text.
A client predating support for this optional field rejects a new document as an unknown field;
a new client reads old documents. The `edgeCues` contract and its existing admission are kept.
