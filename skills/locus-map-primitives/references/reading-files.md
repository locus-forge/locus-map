# What the reader opens

Keep the label short. Use the note for the detail a reader needs when selecting this node or arrow. A full protocol or report belongs in a reading file.
The table describes the available fields. A schema default can repeat the visible text, so check what the reader actually learns.

| Input | Canvas label | Short note | Supporting evidence |
| --- | --- | --- | --- |
| PlantUML source | Node name argument in `Component`; relation label in `Rel` or `LM_Rel` | `LM_Details(elementID, text)` on the node or relation | `LM_Sources(elementID, …)` |
| JavaScript emitting schema-v1 JSON source | `nodes[].label` or `relations[].label` | Optional `details`. A node without it falls back to its canvas `body`. | Element `sources` |
| Researched JavaScript author module | Admitted `map.node({label, …})`; `map.edge({label, …})` uses the accepted action | Accepted node `body`, optional edge `body` | Admitted `evidence` IDs |

Compare the [PlantUML](../assets/batch/intake.puml) and [JavaScript](../assets/batch/sources.mjs) examples.
The incoming arrow explains why duplicate rows reach validation. The outgoing arrow explains which rows reach storage.
Research authors must preserve the accepted projection. The `--author` build refuses `--details-files`.

## Match the source to the claim

- **Rule.** Cite the lines that implement the decision. Check that the range includes the relevant test, branch or return value.
- **Observed result.** Attach the example input or report that shows the value. A formula alone cannot establish a measured position.
  In the batch example, the [filter](../assets/batch/accept-batch.mjs) explains the rule and the [comparison](../assets/batch/results.html) shows which B row survives.
- **Reader check.** Name a field, command or output available to the reader at that step. After a successful fallback, point to the reported renderer and warnings.
  A caught exception may no longer be available. Say when the evidence cannot distinguish two causes.

## Attach the document that answers the question

In native `<topic>/<topic>.mjs` modules, declare `materials` inline on nodes, relations, or the root object (paths resolve relative to `<topic>/`, and `sourcePath` is computed automatically relative to `source_root`). For `.puml` or `.map.json` sources, pass `--details-files FILE` (as in the [example index](../assets/batch/materials.json)). A string embeds a file relative to the topic or index directory; `{ original: 'materials/full.html' }` or `{ sourcePath: 'reports/full.html' }` links a repository original without embedding it. The viewer can use the parent of a registered, non-symlinked `<project>/.locus-map` directory for originals. Set `source_root` explicitly for other library locations. See `docs/VIEWER-LAUNCH.md` for exclusions.

Attach an existing repository document (`{ sourcePath: '...' }`, or `#heading-id` for a shared guide) only when it passes the four-point relevance gate in `skills/locus-map/references/04-author/inspector-descriptions.md` (specifically explains this element, matches its question, lands directly on the relevant section, and adds detail beyond the canvas label). Otherwise create a focused topic-local `.md` file under `<topic>/<markdown_dir>/`. The default is `materials/`. Use `markdown_dir = "."` for notes across several topic subfolders. Packaging requires `.md`. Reading a linked original requires a source root.

Keep roles separated. `materials[0]` holds the primary summary (opening first on selection), optional `materials[1..n]` attach full local Markdown docs openable via the header path picker (up to `readingLimits.perItem = 12`), and `sources` holds exact `path:line-range` citations and corroborating files. For a portable copy of a shared guide, use `'materials/guide.md#release-checks'`. Follow the heading and provenance rules in `docs/DIAGRAM-SOURCE.md`. An original-only `{"sourcePath":"reports/full.html"}` records a path without embedding the document. **Preview HTML** and **Open in browser ↗** open the bound original when the viewer can reach it.

Select the node or arrow in View mode. Read any short author's note, followed immediately by the first assigned document. Review the final meaningful section in the Inspector. Check the opening heading on each card. Choose each remaining file from the Inspector header to verify its target. Under the `productRoot` reported by `locus-map doctor --json`, see “Inspector reading order” in `docs/VIEWER.md`.

The Inspector renders Markdown headings, lists, code and tables. Keep information readers need in the body because the reader hides leading YAML metadata. Embedded HTML shows static text, headings, tables and figures within the import limits. You can also attach up to 16 canvas diagrams (`.locus-map.json`, `.excalidraw`, `.puml`, `.map.json`, or `.mjs` at depth 1), which open on a floating canvas and retain `sourcePaths` provenance when supplied. Use Inspect to open the full diagram for editing. For a long or interactive report, state what the static reader can show and provide the original path. See “Package reading files with the diagram” in `docs/DIAGRAM-SOURCE.md` for limits, canvas source compilation rules, and supported image paths, and `docs/VIEWER.md` for floating previews and full-document navigation.
