# Choose the visual structure for Locus Map

Locus Map (`locus-map view`) opens both Draw-authored `.excalidraw` visuals (charts, matrices,
freeform analytical boards, timelines, and any of the 53 genres in `@locus-forge/locus-draw`) and
connected semantic `.locus-map.json` maps. Architecture diagrams are one entry route, not a
mandatory lens for non-architectural topics such as ML experiments, incident reviews, or research
comparisons.

## Step 0: route by reader need before `selection.md`

Choose the structure and deliverable before entering [selection](selection.md) or
`skills/locus-map-research/SKILL.md`:

| What the reader needs | Where to start | Delivered format in Locus Map |
| --- | --- | --- |
| Open-ended topic, competing layouts, or early feedback before full work | `skills/locus-map-draft/SKILL.md` | 1–4 quick draft previews (`.mjs`/`.puml`/`.map.json`) → `chosen-direction.md` → route below |
| Quantitative charts, matrices, timelines, freeform notes, or mixed analytical board | Author with installed Draw (below) | `<topic>.excalidraw` in `.locus-map/TOPIC/` |
| Connected map with clickable Inspector cards, `--details-files` Markdown/LaTeX/HTML, `readingTree` / `readingTable`, or `project.json` `↘` links | Continue sections 1–6 of `skills/locus-map/SKILL.md` via [selection](selection.md) | `<topic>.locus-map.json` (`source` route, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Local project task tracking | [Author a project task map](task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |

## Five visual archetypes

Pick the visual lens from the reader's question rather than defaulting to boxes and arrows:

| Reader's question | Archetype and first screen | Primary tooling |
| --- | --- | --- |
| What do we know so far and which hypotheses compete? | **Exploration board**: freeform text, excerpts, framed columns ("Observations", "Hypotheses", "Next check") | Draw JS (`Scene`, `textBox`, panels) → `.excalidraw` |
| How large is the difference and where does it occur? | **Measurement canvas**: shared-axis charts (`bar`, `line`, `scatter`, `heatmap`, `waterfall`, `radar`) + exact summary table | Installed Draw catalog (`Measurements and comparisons`) → `.excalidraw` |
| What is the conclusion and what supports it? | **Conclusion & evidence breakdown**: thesis, main finding, and caveat on canvas; protocols, LaTeX, PNG figures, and HTML reports on click | Draw board `.excalidraw`, or `editorial-v4` `.locus-map.json` + `--details-files` |
| How does the system, workflow, or decision work? | **Mechanism & architecture**: components, responsibilities, guards, stores, boundaries | Existing `locus-map` `source` or `locus-map-research` R0–R7 → `.locus-map.json` |
| Where should each audience start and drill down? | **Topic navigator**: foldable `readingTree`, docked `readingTable`, or `project.json` catalog, optionally paired beside a `.excalidraw` metrics board | `.locus-map.json` (`readingTree` / `readingTable` / `project.json`) + sibling `.excalidraw` |

One topic folder (for example, an ML experiment) may combine both formats side-by-side: a semantic
`experiment.locus-map.json` for methodology and Inspector reports alongside a `metrics.excalidraw`
chart board in **Contents**.

## Deliver a Draw visual into Locus Map

1. Outside Pi duties, check [component checkpoint](component-checkpoint.md) before full authoring
   when its triggers apply (keeping its existing skip conditions).
2. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md). Read
   its `SKILL.md`, `references/diagram-types.md`, `references/javascript-authoring.md`, and
   `references/javascript-layout.md`.
3. Match the authoring path to the chosen row in Draw's `references/diagram-types.md`: some genres
   (`heatmap`, `waterfall`, `radar`, `sankey`, and custom `Scene` + `nodeCard` + `embedSvg` boards)
   use JavaScript; others (`bar`, `line`, `scatter`, `quadrant`, etc.) use PlantUML transfer.
4. Keep the authored script (`<topic>.mjs` or `<topic>.puml`) and build directories inside
   `artifacts/builds/<n>/` (following [the diagram folder](folder.md)) so normal library scans skip
   working builds (`docs/LOCAL-DOCUMENT.md`).
5. Export and visually inspect the PNG and `diagnostics.json`, then publish `<topic>.excalidraw`
   into `<target-project>/.locus-map/TOPIC/` (or the user's named library folder in
   `docs/VIEWER-LAUNCH.md`) using the replacement rule in
   [deliverable updates](folder.md#updates): if an existing `<topic>.excalidraw` differs from the
   last published build (for example, after **Save drawing** edits) or its origin is unknown, keep
   the rebuilt file as a candidate in `artifacts/` until the user chooses which version to keep.
6. View the delivered board in **Contents**: if the target library is already open in a running
   workspace viewer, click **Refresh library** (or open `http://127.0.0.1:8181/?cwd=<target-project>`).
   Otherwise launch `locus-map view` (workspace mode, port `8181`, without `--local`); if
   `<target-project>` is not registered in `~/.locus-map/projects.toml` or port `8181` is already in
   use for a different workspace, launch with a temporary `LOCUS_MAP_PROJECTS_FILE` and `--port 0`
   (`docs/VIEWER-LAUNCH.md`).

## Current viewer boundaries

- Saved `.excalidraw` boards open in **View** mode by default with a **View / Edit** toggle and
  save natively in `locus-map view` workspace mode, but they do not expose the semantic Inspector
  panel, `--details-files`, or `project.json` `↘` targets.
- `locus-map view --local` and `locus-map view FILE.excalidraw` do not currently discover or open
  standalone `.excalidraw` files (`docs/VIEWER-LAUNCH.md`).
- Never claim a Draw board or a `--source` draft map has R7-verified source claims.
