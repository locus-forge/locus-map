# Choose the visual structure for Locus Map

Locus Map (`locus-map view`) has **no artificial split** between visual craft in `@locus-forge/locus-draw`
and clickable semantic exploration in `.locus-map.json`. Any custom Draw `Scene` (`wbsTree`, `horizontalTree`
with `open-leaf`, `windowFrame`, `indentedTree`, `calloutRail`, `divider`, `insetPanel`, `keyValueRow`,
`segmentBar`, custom columns/strips, or any of the 53 genres in `@locus-forge/locus-draw`) can be authored in
`<topic>/<topic>.mjs` with semantic metadata (`draw-scene-v1`) and compiled directly into a standard clickable
`<topic>.locus-map.json` with Inspector `details`, inline `materials`, `sources`, `[[links]]`,
and View/Edit/Save protection.

For a requested notation or style use [named styles](named-styles.md).
Use a standalone `.excalidraw` board only for an agreed visual-only drawing without semantic Inspector content.

For viewer launch, `~/.locus-map/projects.toml`, and `:8181` reuse, see `docs/VIEWER-LAUNCH.md`.
For namesake topic folders, `drafts/`, excluded folders, and optional `locus-map.toml`, see
`docs/LOCAL-DOCUMENT.md`.
For the `draw-scene-v1` `.mjs` contract and binding rules, see `docs/DIAGRAM-SOURCE.md`.

For one long sequential chain with layout left open (for example ten events), compare a
top-down path with a clearly ordered wrapped/snake layout when the delivery benefits from compactness.
Keep each transition unambiguous at reading scale. This is a chain-specific choice, not a column,
width or pagination rule for other diagrams; an explicit user layout takes precedence.

## Match the layout to the question

Read the installed Draw `references/diagram-types.md` and the applicable type pages before choosing a route.
A task data source does not prescribe a shape. For each output record the question, the visible unit and the meaning of position.

- **What belongs to each group?** Read Draw's `references/tree-authoring.md`. Compare `indentedTaskTree` for dense lists, `wbsTree` for short parallel groups and `horizontalTree` with `open-leaf` for branching. Start with one readable line per leaf and details on selection. Count readable leaves against the total in the delivery viewport. Preserve required titles and distinguish similar names.
- **What changes next?** Pair each outcome with a test. Use horizons only when supported. Independent directions imply no sequence.
- **What blocks this?** Show actual prerequisites. Neither shared stages nor adjacent rows establish dependencies.
- **What can progress together?** With supported dependency stages and priorities, label the axis “Dependency stages, no elapsed time”. Use priority lanes, compact equal-width bars and decision markers as in the Locus Product Owner board. Distinguish unknown priority and progress from real values. Show known progress as a separate fill.
- **Only priority is known?** Rank items or group rows by priority. Do not infer stages, blockers, progress or immediate starts.
- **When and for how long?** Use supported intervals on a common time scale. Keep undated work unscheduled. Check two different lengths, overlap and a milestone when present. Map has no validated calendar or quantitative scale. Disclose this limit. Use a manually checked visual only by agreement. Keep dates, priority, stage and progress grounded in bound text and sources independently of position or length.
- **What moves between steps?** Follow actual handoffs. Use cards when a distinct action or responsibility needs the space. An Inspector or a source link also works on an unboxed Draw scene.

Test the densest group and longest distinguishing label at the target size. Use representative lengths in a preliminary sketch and retest real data.
Apply [the output checks](checks.md#verify-each-requested-output). Obtain agreement before changing scope or replacing a full image with an overview.

## Step 0: separate default tracks from custom / analytical tracks

Before entering [selection](selection.md) or `skills/locus-map-research/SKILL.md`, pause and decide
**what the reader actually wants to see** — it does **not** have to be a boxes-and-arrows graph.
Never force a catalog, experiment summary, comparison matrix, or taxonomy into a boxed flow with
invented arrows.

Preserve explicit spatial requirements before choosing an archetype: a continuous canvas may grow in
width and height and be read by panning. A slide, fixed-size image or independent pages is a different
delivery contract. Examples, profile defaults and sample column counts fill open choices only; they do
not authorize pagination, a new root/main path, or moving requested canvas content into Inspector.
Use nested pages when requested or when they serve an open navigation choice without losing required
adjacency. At a real conflict, name the route, diagnostic/limit and affected requirement, then offer
options with their losses before changing the agreed surface.

### Track 1: Default tracks (go direct when visual form is already standard)

Skip exploratory templates only after the layout fits the question, evidence and target. Keep required approvals and research checks.

| Default track | Where to start | Delivered format in Locus Map |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | Sections 1–6 of `skills/locus-map/SKILL.md` via [selection](selection.md) (recommended `c4-reference-v1`) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Step-by-step code workflow or branching pipeline with real handoffs | Sections 1–6 via [selection](selection.md) (choose by handoff and reading direction) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Agreed custom visual composition **with** clickable Inspector `details`, `materials`, `sources`, or `[[links]]` | Author `<topic>/<topic>.mjs` (`draw-scene-v1`, `Scene` + metadata) → `locus-map build --source` | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Explicit single-column task list | [Author a project task map](task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |
| Purely visual-only chart/board (`bar`, `line`, `heatmap`, `waterfall`, `radar`, `sankey`, timeline — no Inspector) | Author with installed Draw (below) | `<topic>.excalidraw` in `.locus-map/TOPIC/` |

### Track 2: Custom, open, or analytical tracks (two-phase contract)

For experiment summaries, catalogs, comparison matrices, research overviews, multi-stream inventories,
or any topic where the best visual form is not obvious, use the mandatory **two-phase contract**:

1. **Phase 1 — Lightweight descriptive templates (`skills/locus-map-draft/SKILL.md`, no deep repo scan):**
   - Do **not** read hundreds of source files up front.
   - Build 1–4 genuinely distinct visual forms through **Locus Draw** `Scene` (`draw-scene-v1` `.mjs` →
     interactive `.locus-map.json` + `.png`, or `.excalidraw` when visual-only, using Draw's full repertoire:
     `horizontalTree` `open-leaf`, `wbsTree`, `windowFrame` + `indentedTree` + `calloutRail`, minimalist
     analytical cards with `insetPanel`/`keyValueRow`/`segmentBar`, matrices, or charts).
   - Keep Phase 1 at descriptive slot level: *where the title sits, which slots/metrics appear, how status is
     marked cleanly (dot/pill on neutral base), and connections only where a real dependency exists*.
   - Lock the chosen form and slot contract in `chosen-direction.md`.
2. **Phase 2 — Grounded population without losing important data:**
   - Only after the user approves the visual template, perform full repository/source reading and populate
     the chosen `locus-draw` `Scene` directly in `<topic>/<topic>.mjs` (`draw-scene-v1`) with real data
     and attached semantic metadata (`details`, `materials`, `sources`, `[[links]]`) —
     without rewriting the approved composition into boxed card profiles.
   - **No-data-loss contract:** moving from a clean Phase 1 template to the final map MUST NOT drop
     important facts, metrics, comparators, formulas, constraints, technical identifiers (`M5/H1/D1`,
     `Ridge`, `CatBoost`, `Kronos`, `SMA`), or source links. Keep concise high-signal values on the canvas
     and place complete tables, protocols, proofs, and links in Inspector `details` / `materials` / `sources`.

## Visual archetypes (choose form by reader question, not boxes-and-arrows)

Pick the visual lens from the reader's question rather than defaulting to boxes and arrows:

| Reader's question | Archetype and first screen | Primary tooling |
| --- | --- | --- |
| What families, branches, or tracks exist and what is their status? | **Hierarchy / catalog board**: `open-leaf` horizontal tree, `wbsTree` columns with status dots, or `windowFrame` + `indentedTree` + `calloutRail` | Draw JS `Scene` (`draw-scene-v1`, `layout.horizontalTree`, `wbsTree`, `windowFrame`, `calloutRail`) → `.locus-map.json` (or `.excalidraw` if visual-only) |
| How do multiple directions compare across consistent metrics (e.g. Forecast vs Account)? | **Minimalist analytical cards**: calm white cards, thin neutral borders, corner status chip, structured `insetPanel` + `keyValueRow` / `segmentBar`, 1–2 semantic accents max, arrows only for real causal links | Draw JS `Scene` (`draw-scene-v1`, `insetPanel`, `keyValueRow`, `segmentBar`, `connectRouted`) → `.locus-map.json` with clickable conclusions & Inspector |
| What do we know so far and which hypotheses compete? | **Exploration board**: freeform text, excerpts, framed columns ("Observations", "Hypotheses", "Next check") | Draw JS `Scene` (`draw-scene-v1`) → `.locus-map.json` (`.excalidraw` only if visual-only) |
| How large is the difference and where does it occur? | **Measurement canvas**: shared-axis charts (`bar`, `line`, `scatter`, `heatmap`, `waterfall`, `radar`) + exact summary table | Draw JS `Scene` (`draw-scene-v1`) → `.locus-map.json` when clickable conclusions/Inspector are wanted, or `.excalidraw` when visual-only |
| What is the conclusion and what supports it? | **Conclusion & evidence breakdown**: thesis, main finding, and caveat on canvas; protocols, LaTeX, PNG figures, and HTML reports on click | Draw JS `Scene` (`draw-scene-v1`) `<topic>.mjs` + inline `materials` → `.locus-map.json` |
| How does the system, workflow, or decision work? | **Mechanism & architecture**: components, responsibilities, guards, stores, boundaries | Requested notation, custom `draw-scene-v1`, or `locus-map-research` R0–R7 → `.locus-map.json` |
| Where should each audience start and drill down? | **Topic navigator**: nested namesake topic folders, foldable `readingTree`, or optional `locus-map.toml` | `.locus-map.json` (`readingTree` / `locus-map.toml`) + optional sibling topic `.excalidraw` |

## Deliver a custom Draw `Scene` into `.locus-map.json` (`draw-scene-v1`)

1. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md). Read its
   `SKILL.md`, `references/diagram-types.md`, `references/javascript-authoring.md`, and
   `references/javascript-layout.md`.
2. Author `<topic>/<topic>.mjs` using `@locus-forge/locus-draw` (`Scene`, `layout.*`, `segmentBar`,
   `calloutRail`, etc.). Bind every clickable region/block with `block.withSemanticId(id)`,
   `customData: { locusSemanticId: id }`, top-level `bindings`, or inline `block`/`elements`/`elementIds`
   on `nodes` and `relations`. Wrap multi-element visual units in `scene.group([...])` so clicking any
   child element opens the same Inspector card.
3. Attach `details` (CommonMark/LaTeX), inline `materials`, and `sources` in
   the same `<topic>.mjs` export (`{ profile: "draw-scene-v1", id, title, question, scene, nodes, relations }`).
4. Build via `locus-map build --source <topic>/<topic>.mjs` (see `docs/DIAGRAM-SOURCE.md`). This runs
   the official Chromium `restore()` + PNG check pipeline and publishes `<topic>/<topic>.locus-map.json`
   with Edit/Save protection and `[[links]]` support (`from` + `node`).

## Deliver a visual-only Draw `.excalidraw` board (when Inspector is not needed)

1. Outside Pi duties, check [component checkpoint](component-checkpoint.md) before full authoring
   when its triggers apply (keeping its existing skip conditions).
2. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md).
3. Keep the authored script (`<topic>.mjs` or `<topic>.puml`) and build directories inside
   `artifacts/builds/<n>/` (following [the diagram folder](folder.md)) so normal library scans skip
   working builds (`docs/LOCAL-DOCUMENT.md`).
4. Export and inspect the PNG and `diagnostics.json`. Use `locus-map sketch publish` to create
   a new library drawing and `locus-map sketch candidate` on later runs to reconcile manual edits.
   The Native Draw sketches section of `docs/LOCAL-DOCUMENT.md` lists the commands and recovery steps.
5. View the delivered board in **Contents** using `docs/VIEWER-LAUNCH.md`
   (`locus-map view` from the target project and **Refresh library**, or `locus-map view --local` for an isolated library).

## Current viewer boundaries

- **`draw-scene-v1` `.locus-map.json` maps** have full Viewer parity: clickable Inspector (`details`,
  inline `materials`, `sources` with **Open in Zed** / **Copy path**), incoming and
  outgoing `[[links]]` (`from` + `node`), and View/Edit/Save with semantic admission protection.
- **Standalone `.excalidraw` boards** open in **View** mode by default with a **View / Edit** toggle and
  save natively, and can be `[[links]].to` targets (`view = "sketch"`, without `node`), but cannot be
  `[[links]].from` triggers, cannot be pinned in `[models]`, and do not expose the semantic Inspector
  panel, inline `materials`, or `sources`.
- Never claim a `draw-scene-v1` map, a Draw `.excalidraw` board, or a `--source` draft map has R7-verified source claims.
