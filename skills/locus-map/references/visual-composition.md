# Choose the visual structure for Locus Map

Locus Map (`locus-map view`) opens both connected semantic `.locus-map.json` maps and Draw-authored
`.excalidraw` visuals (charts, matrices, freeform analytical boards, timelines, and any of the 53
genres in `@locus-forge/locus-draw`). Architecture diagrams are one entry route, not a mandatory
lens for non-architectural topics such as ML experiments, incident reviews, or research comparisons.

For viewer launch, `~/.locus-map/projects.toml`, and `:8181` reuse, see `docs/VIEWER-LAUNCH.md`.
For namesake topic folders, `drafts/`, excluded folders, and optional `locus-map.toml`, see
`docs/LOCAL-DOCUMENT.md`.

For one long sequential chain with layout left open (for example ten events), compare a
top-down path with a clearly ordered wrapped/snake layout when the delivery benefits from compactness.
Keep each transition unambiguous at reading scale. This is a chain-specific choice, not a column,
width or pagination rule for other diagrams; an explicit user layout takes precedence.

## Step 0: route by reader need before `selection.md`

Preserve explicit spatial requirements before choosing an archetype: a continuous canvas may grow in
width and height and be read by panning. A slide, fixed-size image or independent pages is a different
delivery contract. Examples, profile defaults and sample column counts fill open choices only; they do
not authorize pagination, a new root/main path, or moving requested canvas content into Inspector.
Use nested pages when requested or when they serve an open navigation choice without losing required
adjacency. At a real conflict, name the route, diagnostic/limit and affected requirement, then offer
options with their losses before changing the agreed surface.

Choose the structure and deliverable before entering [selection](selection.md) or
`skills/locus-map-research/SKILL.md`:

| What the reader needs | Where to start | Delivered format in Locus Map |
| --- | --- | --- |
| Open-ended topic, competing layouts, or early feedback before full work | `skills/locus-map-draft/SKILL.md` | 1–3 interactive dummy templates in `<topic>/drafts/<variant>/<variant>.locus-map.json` → `chosen-direction.md` → route below |
| Quantitative charts, matrices, timelines, or freeform visual-only board (no Inspector cards) | Author with installed Draw (below) | `<topic>.excalidraw` in `.locus-map/TOPIC/` |
| Connected map with clickable Inspector cards, inline `materials` Markdown/LaTeX/HTML, `readingTree` / `readingTable`, or `locus-map.toml` `↘` links | Continue sections 1–6 of `skills/locus-map/SKILL.md` via [selection](selection.md) | `<topic>.locus-map.json` (`source` route, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Local project task tracking | [Author a project task map](task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |

## Five visual archetypes

Pick the visual lens from the reader's question rather than defaulting to boxes and arrows:

| Reader's question | Archetype and first screen | Primary tooling |
| --- | --- | --- |
| What do we know so far and which hypotheses compete? | **Exploration board**: freeform text, excerpts, framed columns ("Observations", "Hypotheses", "Next check") | Draw JS (`Scene`, `textBox`, panels) → `.excalidraw`, or `editorial-v4` `.locus-map.json` when Inspector cards are needed |
| How large is the difference and where does it occur? | **Measurement canvas**: shared-axis charts (`bar`, `line`, `scatter`, `heatmap`, `waterfall`, `radar`) + exact summary table | Installed Draw catalog (`Measurements and comparisons`) → `.excalidraw` |
| What is the conclusion and what supports it? | **Conclusion & evidence breakdown**: thesis, main finding, and caveat on canvas; protocols, LaTeX, PNG figures, and HTML reports on click | `editorial-v4` `<topic>.mjs` + inline `materials` (or Draw `.excalidraw` when visual-only) |
| How does the system, workflow, or decision work? | **Mechanism & architecture**: components, responsibilities, guards, stores, boundaries | Existing `locus-map` `source` or `locus-map-research` R0–R7 → `.locus-map.json` |
| Where should each audience start and drill down? | **Topic navigator**: nested namesake topic folders, foldable `readingTree`, docked `readingTable`, or optional `locus-map.toml` | `.locus-map.json` (`readingTree` / `readingTable` / `locus-map.toml`) + optional sibling topic `.excalidraw` |

One group folder (for example, an ML experiment) may combine both formats as sibling namesake topics: a semantic
`experiment/experiment.locus-map.json` for methodology and Inspector reports alongside a `metrics/metrics.excalidraw`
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
5. Export and inspect the PNG and `diagnostics.json`. Use `locus-map sketch publish` to create
   a new library drawing from the generated scene and record the author file. On later runs, generate
   into a fresh build directory and use `locus-map sketch candidate`. Read any exported edits and
   compare both the user's scene and the new build against their generated base. Reconcile the author
   source, check the next candidate and promote the agreed result. The Native Draw sketches section
   of `docs/LOCAL-DOCUMENT.md` in the installed Map product lists the commands and recovery steps.
6. View the delivered board in **Contents** using the standard launch workflow in `docs/VIEWER-LAUNCH.md`
   (`http://127.0.0.1:8181/?cwd=<target-project>` + **Refresh library**, or `locus-map view --local`
   for an unregistered checkout).

## Current viewer boundaries

- Saved `.excalidraw` boards open in **View** mode by default with a **View / Edit** toggle and
  save natively in workspace and `--local` launches. They can be `[[links]].to` targets in
  `locus-map.toml` (`view = "sketch"`, without `node`), but cannot be `[[links]].from` triggers,
  cannot be pinned in `[models]`, and do not expose the semantic Inspector panel, inline `materials`,
  or `sources`.
- Never claim a Draw board or a `--source` draft map has R7-verified source claims.
