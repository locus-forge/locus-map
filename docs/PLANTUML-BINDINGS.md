---
updated: "2026-12-30T23:17:23Z"
source_commit: "21a0fe41024d"
update_event: "created"
context: "changes=L files=28"
---

# Attach Inspector notes to ordinary PlantUML

Keep an existing sequence, C4 diagram or class diagram in PlantUML. A trusted
`<topic>/<topic>.mjs` module points to the file and names the objects that
open documentation. PlantUML needs no Map tags. Readers open a portable
`.locus-map.json` in the same Excalidraw viewer without Java or the converter.

Use this route for **one native page**. Passing a `.puml` directly to
`--source` still selects the [legacy C4 subset](PLANTUML-SOURCE.md).
[Custom JavaScript scenes](DIAGRAM-SOURCE.md#custom-draw-scenes-draw-scene-v1)
also keep their existing behavior. Neither route needs this optional converter.

## Try an order request

Install Map and [configure the local transfer CLI](#get-the-optional-converter)
first. Use a new directory for the example so no existing topic is replaced.

```sh
project=$(mktemp -d)
cd "$project"
mkdir -p .locus-map/orders/source .locus-map/orders/materials
printf '%s\n' '# Order API' 'Accepts an order and returns its receipt.' > .locus-map/orders/materials/api.md
```

Save the diagram as `.locus-map/orders/source/orders.puml`.

```plantuml
@startuml
title Submit an order
autonumber
participant "Storefront" as web
participant "Order API" as api
web -> api : Submit
alt accepted
  api --> web : Receipt
else invalid
  api --> web : Rejection
end
@enduml
```

Save the module as `.locus-map/orders/orders.mjs`.

```js
export default {
  id: 'orders',
  title: 'Submit an order',
  plantuml: new URL('./source/orders.puml', import.meta.url),
  objects: {
    web: { details: 'Collects the order.' },
    api: {
      materials: ['materials/api.md'],
      sources: ['.locus-map/orders/source/orders.puml:5'],
    },
  },
  messages: [{
    id: 'submit', from: 'web', to: 'api', label: 'Submit',
    details: 'The response determines whether the order was accepted.',
    sources: ['.locus-map/orders/source/orders.puml:6'],
  }],
};
```

Build from the project root. Building runs the module with your local
permissions. Only build code, dependencies and converter installations you trust.

```sh
locus-map build --source .locus-map/orders/orders.mjs --source-root . --out-dir build-1
locus-map view .locus-map/orders/orders.locus-map.json
```

- Click **Order API** at either end of its lifeline to read `api.md`.
- Click **Submit**, its number or its arrow to open the same relation note.
- Change the display name to **Orders Service** in PlantUML and rebuild into
  `build-2`. The alias `api` still opens the file. Changing the alias alone
  instead stops the build. Update the module after checking the new identity.

The namesake module is the single catalog source. A sibling `orders.puml`
would compete with it. The reserved `source/` folder keeps that file out of
topic discovery. The build produces a draft document, a PNG and `check.json`
in the requested output directory. A successful render leaves
`claims: "unverified"`. Compare actual callers, intermediaries, replies and
conditions with implementation evidence before relying on the diagram.

## Get the optional converter

Map never downloads the converter or looks for it in the topic. Use a trusted
[Draw PUML transfer package](https://github.com/locus-forge/locus-draw-puml/tree/v0.1.1/transfer)
with a local Java runtime, PlantUML, Chrome or Chromium and Graphviz for
diagrams that need `dot`. The `@locus-forge/locus-draw-puml` skill installer
does not supply this private transfer package.

The following POSIX commands build the package from the public release tag
and install its archive in a separate directory. Use Node.js 22.16 or newer
and review the checkout before running its build. Keep the tools directory
for as long as you need to rebuild. Set the variable in the process that
starts Map, including the workspace viewer if you use **Build** there.

```sh
tools=$(mktemp -d)
git clone --branch v0.1.1 --depth 1 https://github.com/locus-forge/locus-draw-puml.git "$tools/source"
git -C "$tools/source" describe --exact-match --tags HEAD
```

After confirming the tag and reviewing the code, run these commands in the
same shell.

```sh
(
  set -e
  cd "$tools/source/transfer"
  npm ci --ignore-scripts --no-audit --no-fund
  npm run build
  archive="$PWD/$(npm pack --ignore-scripts --silent)"
  npm install --ignore-scripts --prefix "$tools/runtime" --no-audit --no-fund "$archive"
)
export LOCUS_PUML_CLI="$tools/runtime/node_modules/@locus-forge/locus-draw-puml-transfer/dist/bin/locus-draw-puml.js"
node "$LOCUS_PUML_CLI" doctor
```

Check for `plantumlTransfer: true` and the tool locations. The tested combination
uses PlantUML 1.2026.6 and Excalidraw 0.18.1. The `plantumlAvailable` field in
`locus-map doctor --json` describes only the legacy adapter. The new route
runs the selected Node entry with `build --mode transfer --style default`
and a private copy of the admitted inputs. It never runs `setup`.

## Choose stable names

| Target | Module declaration | What opens |
| --- | --- | --- |
| Sequence participant | `objects: { api: { details: 'Accepts orders.' } }` | The headers and lifeline share one participant. |
| C4 container | `objects: { 'shop.api': { kind: 'container', details: 'Handles HTTPS requests.' } }` | The container under boundary `shop`, including the technology and responsibility labels. |
| UML class | `objects: { Order: { kind: 'class', details: 'Groups the order lines.' } }` | Class name, fields and methods share one note. |
| Sequence message | `messages: [{ id: 'submit', from: 'web', to: 'api', label: 'Submit' }]` | One exact directed message and its caption, including a displayed number. |

Use the full name in the transfer's grid report when an entity has a namespace.
For example, `class "Purchase" as Order` and `class Order as "Purchase"`
both declare `Order`. Each selected class or C4 object needs exactly one
explicit declaration. A class created only by a relationship cannot receive
an Inspector note. In `package shop` the selector is `shop.Order`.
Keep each declaration on a separate line and use literal package, namespace
and C4 boundary aliases.
Text inside a note, legend, class body or comment does not declare another
entity. Close each `/' ... '/` block comment in the file that opened it.
Use at most one block comment on a statement line, before or after the
statement. Keep page markers outside comments and avoid backslash continuations.
Prefer distinct C4 aliases throughout the page because the converter can
combine identical names across boundaries.

Keys and message IDs are local to this diagram and must follow the
[model ID rules](MODEL-CONTRACT.md#model-and-ids). The same alias on another
diagram establishes no shared identity. For `objects` the key becomes the node
ID. Every sequence participant has a node. In a class or C4 diagram only
selected entities are bound. Native class associations and C4 links remain
visual, outside the message selector.

Give at least one object or message. Use `details`, `detailsFormat`,
`materials`, `sources` and `status` on either. Objects also accept `kind`,
`links` and `technical`, and messages accept `technology`. Top-level
`question` and [material assignments](DIAGRAM-SOURCE.md#package-reading-files-with-the-diagram)
are optional. Packaged files resolve from the module directory. Original
references and citations resolve from the configured source root.

When the same sender makes the same call twice, supply `within` with all
enclosing group and active branch labels, outermost first. For example,
two calls to `Record` in `group Payment` under `alt accepted` and `else invalid`
can use `within: ['Payment', 'accepted']` and `within: ['Payment', 'invalid']`.
If both calls still match, give the calls distinct labels or group names.
Map refuses to use an occurrence number as an identity.

## Update a topic

The `plantuml` value may also be a plain topic-relative path such as
`'source/orders.puml'`. To reuse an original elsewhere in a repository,
use a file URL such as `new URL('../../docs/orders.puml', import.meta.url)`
from `.locus-map/orders/orders.mjs` and authorize that project root with
`--source-root .` or a local workspace `source_root`. An inferred editor
root alone does not grant this access.

For [change notifications](VIEWER-LAUNCH.md#observe-inputs-for-an-ordinary-map)
add this entry to `.locus-map/locus-map.toml` in the example project.

```toml
[[mapSources]]
document = "orders/orders.locus-map.json"
inputs = [
  ".locus-map/orders/orders.mjs",
  ".locus-map/orders/source/orders.puml",
  ".locus-map/orders/materials/api.md",
]
```

```sh
# From the authorized project root, using a fresh output directory each time
mkdir -p .locus-map/orders/artifacts
locus-map build --source .locus-map/orders/orders.mjs --source-root . \
  --record-for orders/orders.locus-map.json --out-dir .locus-map/orders/artifacts/record-1
```

List local includes, material files, linked originals and helper modules too.
For `--record-for`, use the same directory for `--source-root` and the
registered `source_root`. The viewer and the input record resolve originals
from that directory. To link a file in its `external/` subdirectory, use
`{ sourcePath: 'external/spec.md' }` in the module and `"external/spec.md"`
in `inputs`. A mismatched root stops the recorded build before publication.

A recorded build checks for omitted diagram and material inputs. Add files
read by your own JavaScript explicitly. Map does not trace arbitrary code or
execute the module while browsing. Review citation ranges again after inserting
lines. Use [citation bindings](DIAGRAM-SOURCE.md#optional-local-citation-range-checks)
for optional source checks.

The existing [publication rules](LOCAL-DOCUMENT.md#source-route-updates) protect
manual edits. When the saved file differs from the last generated baseline or
the baseline is missing, `publication: "candidate"` preserves the current file.
Inspect `candidateBundlePath` before choosing a replacement.

## Supported inputs and refusals

- Use a single UTF-8 `@startuml` page. Literal `!include` paths must name
  `.puml` or `.iuml` files below the including directory, without links,
  repeated files or traversal. The limit is 64 files, 32 levels and 4 MiB
  combined. Bundled [C4 includes](https://plantuml.com/stdlib) such as
  `!include <C4/C4_Container>` work. Network includes, external themes and
  dynamic preprocessing are refused.
- Use plain [sequence messages](https://plantuml.com/sequence-diagram) with
  `participant` or a standard vector `actor`, simple aliases, one-line
  captions, optional integer `autonumber`, `hide footbox`, `group`, `alt`,
  `par`, `else`, `opt`, `loop`, `break` and `critical`. A plain-text
  `legend` … `endlegend` block stays on the canvas and in the exported
  image. Use `->`, `-->`, `->>`, `-->>` or their reverse
  forms. Message direction comes from the source. The [model](MODEL-CONTRACT.md#native-plantuml)
  retains branch structure without assigning a total execution order across
  alternatives or concurrent arms.
- Save accepts color changes and moving the whole diagram. Keep participants
  in separate columns and self-calls clear of other lifelines. Reopening
  also checks participant names and symbols, legend lines, message endpoints,
  stroke and tip meaning, captions, row order, frames, separators and guards.
  Change those facts in the source. Keep class and C4 fields, dividers and
  outlines inside their named object and unrelated labels outside it.
  Existing documents without this contract keep their original edit rules.
- To attach the result to another diagram, build the topic first and attach
  its saved `.locus-map.json`. Only top-level module exports select this route.
- `PLANTUML_TRANSFER_UNAVAILABLE` means the local CLI entry is missing.
  `PLANTUML_TRANSFER_FAILED` means the converter failed. Run its doctor and
  check the source with the installed tools. `PLANTUML_MISSING` and
  `PLANTUML_AMBIGUOUS` require correcting a selector. For an unsupported page,
  message or structure, simplify the source or author a custom Draw scene.
  Embedded images such as a rasterized C4 person icon require vector shapes
  or a separate material. Check transfer warnings for simplified typography.
