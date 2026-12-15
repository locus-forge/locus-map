# Constructed research-route examples

Read when learning a family or reproducing the prepared research build. These are deterministic prepared R0–R7
packets, not a live investigation, actual independent R7 review or a reader-comprehension trial. The generated source
is derived from the same [case declarations](cases.mjs). It supplies a local snapshot for runtime admission, not
independent factual evidence. The [preparer](prepare.mjs) uses the existing Map admission and snapshot APIs.

| Case | Family | What should remain visible |
| --- | --- | --- |
| `component` | component | Reader outside; library physically contains catalog and loans. `contains` is parent → child. |
| `sequence` | sequence | Three participants; messages ordered 1, 2, 3. Participant placement never defines message order. |
| `decision` | decision | Book request, check, issue/refuse; both decision relations retain their explicit Russian condition. |
| `archimate` | semantic | Application Process → Application Component flow; write Access from component to Data Object with that component as owner. |

Run from the selected Map product root after installing its pinned dependencies. Read `skills/locus-map/references/05-check/build-environment.md` from that product root and run its
preflight first: Node, installed Chromium and loopback access are required. The commands install nothing. Create
`.local/` first if absent. Both named directories must be new; a retry uses another directory.

```sh
node skills/locus-map-research/assets/examples/prepare.mjs component .local/library-component-input
node scripts/build-map.mjs --single-diagram --author .local/library-component-input/author.mjs --research .local/library-component-input/packet.json --source-bindings .local/library-component-input/bindings.json --out-dir .local/library-component-build
```

Replace `component` in the case argument and directory names with `sequence`, `decision` or `archimate`.
The preparer creates `story.txt`, its frozen `snapshots/` copy, `author.mjs`, `packet.json` and `bindings.json`.
The builder receives that packet through `map.fromPacket`; semantic/decision use deferred composition (decision outcomes share a row), while
component/sequence omit `arrange` and retain family geometry. Do not reuse the prepared bindings after moving the inputs;
rerun preparation in a new directory. This example helper relies on the Map product layout, not a standalone copied SKILL.md.

Inspect `build.json`, its `outputs.images` PNG and `outputs.bundle` editable document, `metrics.json` and
`saved-vs-built.json`. Expect one view, no links, declared nodes/relations, Russian title/question and official Excalidraw
render/restore. Unconfigured metrics are not passed thresholds; browser verification is not acceptance of source truth.
No viewer move/Save/reopen or independent diagram understanding is claimed by these commands.

`archimate-application-v1` is a closed application subset with explicit notation and semantic layout only. It is not
full ArchiMate, an exchange format or certification. Source PlantUML does not admit this route. For C4 source vocabulary,
use the ordinary Map example, which remains semantic; physical component ownership belongs to the first case here.

For installed Map, resolve the preparer against `productRoot` from `locus-map doctor --json`, invoke it by that absolute
product path, then use `locus-map build` with the same build flags from the target project. Example sources stay with Map;
package source language and preview assets stay with Draw. A fresh reproduction must retain command results separately.
