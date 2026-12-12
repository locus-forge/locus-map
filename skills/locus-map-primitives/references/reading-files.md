# What the reader opens

Keep the canvas label short enough to identify the node or the action on an arrow. A note can explain one local detail. A full protocol or report belongs in a reading file.

| Input | Canvas label | Short note | Supporting evidence |
| --- | --- | --- | --- |
| PlantUML source | Node name argument in `Component`; relation label in `Rel` or `LM_Rel` | `LM_Details(elementID, text)` on the node or relation | `LM_Sources(elementID, …)` |
| JavaScript emitting schema-v1 JSON source | `nodes[].label` or `relations[].label` | Optional `details`. A node without it falls back to its canvas `body`. | Element `sources` |
| Researched JavaScript author module | Admitted `map.node({label, …})`; `map.edge({label, …})` uses the accepted action | Accepted node `body`, optional edge `body` | Admitted `evidence` IDs |

Follow the source example in [PlantUML](../assets/batch/intake.puml) or [JavaScript](../assets/batch/sources.mjs). Both give the validator a note about missing dates. The arrow explains which rows reach storage. The incoming arrow has only its action label. The researched module must preserve the accepted projection. Its `--author` build refuses `--details-files`.

## Attach the document that answers the question

In native `<topic>/<topic>.mjs` modules, declare `materials` inline on nodes, relations, or the root object (paths resolve relative to `<topic>/`, and `sourcePath` is computed automatically relative to `source_root`). For `.puml` or `.map.json` sources, pass `--details-files FILE` (as in the [example index](../assets/batch/materials.json)). A string embeds a file relative to the topic or index directory; `{ original: 'materials/full.html' }` or `{ sourcePath: 'reports/full.html' }` links a repository original without embedding it. Launch the viewer with `source_root` pointing at that repository to open bound originals in Zed or via the dedicated second-port HTML server (self-contained single-file HTML only).

Choose an existing document the reader can read from beginning to end. If the reader needs detail and no suitable document exists, create a Markdown file under a subject folder. Put the file that answers this card's question first and keep corroborating references in Sources. When cards share a long document, point each at its own heading, for example `{ sourcePath: 'docs/guide.md#release-checks' }` and `{ sourcePath: 'docs/guide.md#approval' }`. For a portable copy, use `'materials/guide.md#release-checks'`. Follow the heading and provenance rules in `docs/DIAGRAM-SOURCE.md`. An original-only `{"sourcePath":"reports/full.html"}` records a path without embedding the document. **Open full original HTML** opens the bound original when the viewer can reach it.

Select the node or arrow in View mode. Read any short author's note, followed immediately by the first assigned document. Review the final meaningful section in the Inspector. Check the opening heading on each card and switch tabs to verify the other targets. Under the `productRoot` reported by `locus-map doctor --json`, see “Inspector reading order” in `docs/VIEWER.md`.

Markdown renders headings, lists, code and tables. The raw Markdown disclosure includes the leading YAML. Embedded HTML shows static text, headings, tables and figures within the import limits. You can also attach up to 16 canvas diagrams (`.locus-map.json`, `.excalidraw`, `.puml`, `.map.json`, or `.mjs` at depth 1), which render inline in the Inspector with full-screen pop-out editing and retain `sourcePaths` provenance when supplied. For a long or interactive report, state what the static reader can show and provide the original path. See “Package reading files with the diagram” in `docs/DIAGRAM-SOURCE.md` for limits, canvas source compilation rules, and supported image paths, and `docs/VIEWER.md` for inline preview and pop-out navigation behavior.
