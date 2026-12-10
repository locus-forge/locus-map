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

Go straight to the canonical route without an exploratory template pass when the request fits a proven form:

| Default track | Where to start | Delivered format in Locus Map |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | Sections 1–6 of `skills/locus-map/SKILL.md` via [selection](selection.md) (`c4-reference-v1`) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Step-by-step code workflow or branching pipeline with real handoffs | Sections 1–6 via [selection](selection.md) (`editorial-v4` / `editorial-v5`, neutral base) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Local project task tracking | [Author a project task map](task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |
| Explicit single chart/visual type (`bar`, `line`, `heatmap`, `waterfall`, `radar`, `sankey`, timeline) | Author with installed Draw (below) | `<topic>.excalidraw` in `.locus-map/TOPIC/` |

### Track 2: Custom, open, or analytical tracks (two-phase contract)

For experiment summaries, catalogs, comparison matrices, research overviews, multi-stream inventories,
or any topic where the best visual form is not obvious, use the mandatory **two-phase contract**:

1. **Phase 1 — Lightweight descriptive templates (`skills/locus-map-draft/SKILL.md`, no deep repo scan):**
   - Do **not** read hundreds of source files up front.
   - Build 1–4 genuinely distinct visual forms through **Locus Draw** (`.mjs` → `.excalidraw` + `.png`,
     using Draw's full repertoire: `horizontalTree` `open-leaf`, `wbsTree`, `windowFrame` + `indentedTree`
     + `calloutRail`, minimalist analytical cards with `insetPanel`/`keyValueRow`/`segmentBar`, matrices,
     or charts — plus a `.locus-map.json` candidate only when interactive Inspector/links are being compared).
   - Keep Phase 1 at descriptive slot level: *where the title sits, which slots/metrics appear, how status is
     marked cleanly (dot/pill on neutral base), and connections only where a real dependency exists*.
   - Lock the chosen form and slot contract in `chosen-direction.md`.
2. **Phase 2 — Grounded population without losing important data:**
   - Only after the user approves the visual template, perform full repository/source reading and populate
     the chosen form with verified/real data.
   - **No-data-loss contract:** moving from a clean Phase 1 template to the final map MUST NOT drop
     important facts, metrics, comparators, formulas, constraints, technical identifiers (`M5/H1/D1`,
     `Ridge`, `CatBoost`, `Kronos`, `SMA`), or source links. Keep concise high-signal values on the canvas
     and place complete tables, protocols, proofs, and links in Inspector `materials`/`sources` (or in a
     sibling `.locus-map.json` companion when the primary visual is a Draw `.excalidraw` board).

## Visual archetypes (choose form by reader question, not boxes-and-arrows)

Pick the visual lens from the reader's question rather than defaulting to boxes and arrows:

| Reader's question | Archetype and first screen | Primary tooling |
| --- | --- | --- |
| What families, branches, or tracks exist and what is their status? | **Hierarchy / catalog board**: `open-leaf` horizontal tree, `wbsTree` columns with status dots, or `windowFrame` + `indentedTree` + `calloutRail` | Draw JS (`layout.horizontalTree`, `wbsTree`, `windowFrame`, `calloutRail`) → `.excalidraw` |
| How do multiple directions compare across consistent metrics (e.g. Forecast vs Account)? | **Minimalist analytical cards**: calm white cards, thin neutral borders, corner status chip, structured `insetPanel` + `keyValueRow` / `segmentBar`, 1–2 semantic accents max, arrows only for real causal links | Draw JS (`Scene`, `insetPanel`, `keyValueRow`, `segmentBar`, `connectRouted`) → `.excalidraw` (or sibling `.locus-map.json` for Inspector deep-dives) |
| What do we know so far and which hypotheses compete? | **Exploration board**: freeform text, excerpts, framed columns ("Observations", "Hypotheses", "Next check") | Draw JS (`Scene`, `textBox`, panels) → `.excalidraw`, or neutral `editorial-v4`/`editorial-v5` `.locus-map.json` when Inspector cards are needed |
| How large is the difference and where does it occur? | **Measurement canvas**: shared-axis charts (`bar`, `line`, `scatter`, `heatmap`, `waterfall`, `radar`) + exact summary table | Installed Draw catalog (`Measurements and comparisons`) → `.excalidraw` |
| What is the conclusion and what supports it? | **Conclusion & evidence breakdown**: thesis, main finding, and caveat on canvas; protocols, LaTeX, PNG figures, and HTML reports on click | Neutral `editorial-v4`/`editorial-v5` `<topic>.mjs` + inline `materials` (or hybrid Draw `.excalidraw` + sibling `.locus-map.json`) |
| How does the system, workflow, or decision work? | **Mechanism & architecture**: components, responsibilities, guards, stores, boundaries | Existing `locus-map` `source` or `locus-map-research` R0–R7 → `.locus-map.json` |
| Where should each audience start and drill down? | **Topic navigator**: nested namesake topic folders, foldable `readingTree`, docked `readingTable`, or optional `locus-map.toml` | `.locus-map.json` (`readingTree` / `readingTable` / `locus-map.toml`) + optional sibling topic `.excalidraw` |

**Current hybrid pattern (bridging rich Draw visuals and Inspector materials):** one topic folder
(for example, an ML research overview) may pair a rich Draw `.excalidraw` overview board alongside a
sibling `.locus-map.json` index/details map (linked via `locus-map.toml` `[[links]].to` with
`view = "sketch"`, or attached as a depth-1 `.excalidraw` canvas in Inspector `materials`). Keep both
formats neutral-first and consistent in naming.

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
