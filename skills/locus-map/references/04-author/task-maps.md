# Author a project task map

Read the selected registry entry and its task directory. Resolve `path` from the entry's `sourceRoot` or `root`, then resolve `map` from that directory. A directory-only entry selects `map.mjs`. Keep the editable module there.

1. Inspect the facts with `locus-map tasks export`, matching the directory and archive policy. The JSON contains `tasks` with stable IDs, optional descriptions, status, archive membership and repository-relative `locator` paths. Its `relations` carry `type`, `from` and `to`. A prerequisite points toward the dependent and a parent toward its child.
2. Open the existing project module. For a new map, [the editable example](../../assets/task-map.mjs) shows how to build cards and curved relationships. Create the project module and choose its title, scope, layout and labels for this reader. On later runs edit the existing module or rerun it unchanged; preserve the operator's edits. Read relationships from the export on every build.
3. Export a default function accepting `({tasks, relations}, primitives)` and returning regular schema-v1 Map source. To open an original, name the node `task:<id>` and include its `locator` in `sources`. Bind at least one task. For bound task-card nodes set `technology` with `primitives.taskCardStatus(task.status, task.archived)` to keep long or unusual source values readable in the metadata tier. Use dependency arrows for prerequisites and flow arrows for hierarchy. The build checks these directions against the exported facts. Use the normal profiles, nodes, relations, layout and page. Optional `primitives.measureCards(source)` returns native card dimensions by node ID. `primitives.checkGeometry(source)` checks explicit placements through Draw.
4. Run the standard build from the repository root. It checks the authored view against current task facts, renders it in Chromium and restores the saved scene before publishing `map.locus-map.json` beside `map.mjs`. Refresh **Tasks** in the project viewer or open the same file directly. The live original task documents are available in **Tasks**.

```sh
locus-map tasks export --dir .tasks --include-archived
locus-map build --tasks-dir .tasks --map map.mjs --include-archived
locus-map view .tasks/map.locus-map.json
```

Check `publication` in the build result. When it reports `candidate`, inspect `candidateBundlePath` alongside the current edited map and get the owner's choice before replacing it. Inspect the rendered canvas, a directed relationship and its original. When changing an existing view, verify that the authored edit appears after the build. The registry, viewer launch and candidate adoption instructions live in `docs/VIEWER-LAUNCH.md` under the product root reported by `locus-map doctor --json`.

## Select the task view

For a task hierarchy, roadmap or schedule use [the layout comparison](../02-choice/visual-composition.md#match-the-layout-to-the-question).
Read the task facts first. Use a native `draw-scene-v1` topic for a custom composition with semantic targets,
preserving original task links. Only the dedicated task-list route below prescribes a card profile.
For a custom scene verify every required task ID, parent, status and locator against current task facts.
The dedicated `--tasks-dir` checks do not transfer automatically. If those guarantees are required, retain that route or resolve the conflict first.
Use Draw's `references/diagrams-js/type-file-tree.md` for the indentation pattern and `references/diagrams-js/tree-authoring.md` for task layouts.

## Task card discipline (single-column vs grouped overview)

- **Canonical single-column task map (`locus-map build --tasks-dir`, `task-card-v1`)**: use one vertical column; place the task ID in `tag`, normalized status via `primitives.taskCardStatus(task.status, task.archived)` in `technology`, the full canonical title in `label`, a concise summary in `body`, and an optional expected result in `outcome`. Never repeat status in `tag` or `body`.
- **Grouped task overview where cards were explicitly chosen**: put the task ID directly in `label` (for example, `T-264 · Markdown grounding corpus` or `T-257/258 · Markdown-first import`), state status/priority/progress in **one** metadata slot only (`technology`), and keep `tag` empty unless needed for a single orthogonal axis. Never duplicate status across `badge`, `technology`, and `tag`, and avoid `badge` pills on mixed-length grid titles where row-1 vs row-2 wrapping breaks visual alignment.
