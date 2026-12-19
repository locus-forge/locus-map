# Choose the visual structure for Locus Map

Start with [the installed Draw skill](draw-skill.md). Keep the question, format and composition
when adding Map bindings. Preserve actual state, roles and relationships across views.
Use `<topic>/<topic>.mjs` to carry a custom Draw `Scene` into a `draw-scene-v1` map with
Inspector `details`, inline `materials`, `sources`, links and protected edits.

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

Use Draw’s question and form guidance for general composition. For task maps check the data behind each visual cue.
A task data source does not prescribe a shape. For each output record the question, the visible unit and the meaning of position.

- **What belongs to each group?** Read Draw's `references/diagrams-js/tree-authoring.md`. Compare `indentedTaskTree` for dense lists, `wbsTree` for short parallel groups and `horizontalTree` with `open-leaf` for branching. Start with one readable line per leaf and details on selection. Count readable leaves against the total in the delivery viewport. Preserve required titles and distinguish similar names.
- **What changes next?** Pair each outcome with a test. Use horizons only when supported. Independent directions imply no sequence.
- **What blocks this?** Show actual prerequisites. Neither shared stages nor adjacent rows establish dependencies.
- **What can progress together?** With supported dependency stages and priorities, label the axis “Dependency stages, no elapsed time”. Use priority lanes, compact equal-width bars and decision markers as in the Locus Product Owner board. Distinguish unknown priority and progress from real values. Show known progress as a separate fill.
- **Only priority is known?** Rank items or group rows by priority. Do not infer stages, blockers, progress or immediate starts.
- **When and for how long?** Use supported intervals on a common time scale. Keep undated work unscheduled. Check two different lengths, overlap and a milestone when present. Map has no validated calendar or quantitative scale. Disclose this limit. Use a manually checked visual only by agreement. Keep dates, priority, stage and progress grounded in bound text and sources independently of position or length.
- **What moves between steps?** Follow actual handoffs. Use cards when a distinct action or responsibility needs the space. An Inspector or a source link also works on an unboxed Draw scene.

Test the densest group and longest distinguishing label at the target size. Use representative lengths in a preliminary sketch and retest real data.
Apply [the output checks](../05-check/checks.md#verify-each-requested-output). Obtain agreement before changing scope or replacing a full image with an overview.

## Decide whether to explore alternatives

Use the working prompt to choose between an established form and exploratory templates. Check [selection](selection.md) before committing to a route.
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
| Standard C4 architecture (Context, Container, Component) | Use [selection](selection.md) and [diagram plan](../04-author/diagram-plan.md) (role-based spatial zoning, zoomable ~5-wide density, `draw-scene-v1` `.mjs` or `c4-reference-v1` — no forced grids) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Step-by-step code workflow or branching pipeline with real handoffs | Use [selection](selection.md) (choose by handoff and reading direction) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Agreed custom visual composition **with** clickable Inspector `details`, `materials`, `sources`, or `[[links]]` | Author `<topic>/<topic>.mjs` (`draw-scene-v1`, `Scene` + metadata) → `locus-map build --source` | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Explicit single-column task list | [Author a project task map](../04-author/task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |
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

## Check the interactive surface

Apply Draw’s visual checks to the requested image first. Then check what survives in the actual Map document.

For example, *How Source, Model and Drawing Govern Changes in Locus Map* needs a source, a build,
and a portable document containing a model and a drawing linked by identity. Show the viewer reading both.
A move changes only the drawing. A mapped rename conflicts with the model. Trace the proposed edit through
the [human handoff and rebuild](../01-context/folder.md#updates), including the condition that protects a saved layout.
A reader should be able to explain this without button names. *Sending a Proposed Rename to Your Agent*
instead needs the actual controls, the file to share and a way to check the result.

- A picture of a message exchange in a custom source scene is an unverified semantic draft.
  If checked message order is required, use the [research route](selection.md).
- For a catalog or comparison, keep the distinguishing values visible. Check the relevant Inspector
  or material on each clickable finding. Do not turn grouping or alignment into causal links.
- For a navigator, check the target map, view and node. A `readingTree` or library link supports
  navigation without asserting a dependency.
- A slide deck, a dimensioned illustration or a wireframe describes what the reader sees.
  Disclose file, scale and interaction limits before promising a presentation file, CAD drawing or live UI.

## Deliver a custom Draw `Scene` into `.locus-map.json` (`draw-scene-v1`)

1. Persist and review `<topic>/artifacts/plan.md` first using [diagram plan and review](../04-author/diagram-plan.md) (inventory with exact technical names, role-based spatial zoning, ASCII sketch, zoomable ~5-wide scale intent, and Inspector assignments).
2. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md). Read its
   `SKILL.md`, `references/composition-types/index.md`, `references/diagrams-js/authoring.md`, and
   `references/diagrams-js/layout.md`.
3. Author `<topic>/<topic>.mjs` (with `// Plan: artifacts/plan.md (...)` header) using `@locus-forge/locus-draw` (`Scene`, `layout.*`, `segmentBar`,
   `calloutRail`, etc.). Let topology and readability choose canvas dimensions on a zoomable canvas (orienting card density around ~5 cards across at reading zoom, without artificial width caps); treat any helper coordinate grid strictly as an optional fine alignment aid, never a rigid N×M slot matrix dictating role placement. Bind every clickable region/block with `block.withSemanticId(id)`,
   `customData: { locusSemanticId: id }`, top-level `bindings`, or inline `block`/`elements`/`elementIds`
   on `nodes` and `relations`. Wrap multi-element visual units in `scene.group([...])` so clicking any
   child element opens the same Inspector card. For a real transfer, declare the directed relation,
   bind its arrow to the matching endpoints and give it the relevant explanation. A visual arrow alone
   does not create a model edge. Keep decorative leaders out of the model.
4. Attach `details` (CommonMark/LaTeX), inline `materials`, and `sources` in
   the same `<topic>.mjs` export (`{ profile: "draw-scene-v1", id, title, question, scene, nodes, relations }`).
5. Build via [the source command](../../SKILL.md#5-build-and-check-the-result) to retain the preview and checks. Interactive source builds are zoomable by default (`--single-screen` is only for fixed 1600×1000 static deliverables). This runs
   the official Chromium `restore()` + PNG check pipeline and publishes `<topic>/<topic>.locus-map.json`
   with Edit/Save protection and `[[links]]` support (`from` + `node`) when safe to publish.
   Check [the publication result](../01-context/folder.md#updates). On a copy, inspect both a node and a real edge.
   Move a bound unit, save and reopen it. Check that a mapped rename and a reversed relation are rejected.

## Deliver a visual-only board

1. Outside Pi duties, check [component checkpoint](../03-preview/component-checkpoint.md) before full authoring
   when its triggers apply (keeping its existing skip conditions).
2. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md).
3. Keep the authored script (`<topic>.mjs` or `<topic>.puml`) and build directories inside
   `artifacts/builds/<n>/` (following [the diagram folder](../01-context/folder.md)) so normal library scans skip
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
