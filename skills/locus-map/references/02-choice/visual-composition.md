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

## Sequential chains and decision branches

Start with the relationships. One complete diagram may extend beyond the window. Seven cards down a
scrollable canvas are fine. Use Fit to orient the reader, then inspect the paths at reading scale.
Honor an explicitly requested fixed size and test at that size.

Before writing or revising a `.mjs` custom `draw-scene-v1` workflow or pipeline, read this section
and the installed Draw skill’s `references/diagrams-js/authoring.md` sections **Measured cards and text**
(`#measured-cards-and-text`) and **Separate data, rendering, and HTML chrome**
(`#separate-data-rendering-and-html-chrome`). An old single-screen grid is a local example.
Choose the layout from the current relationships and any explicit constraints.

- **One unbranched chain.** Start top-down. Consider wrapping rows in a snake only for a single
  ordered path with no forks, merges or cycles. Choose by readability, without a step-count threshold.
  A snake describes the order of rows. A zigzag on one arrow is a separate routing problem.
- **Successive decisions.** Start with a vertical path. Continue downward and send each early exit
  diagonally left or right from its own check. Use either side or both as space and meaning suggest.
  Put real decision points on the main axis and label each exit. Two equal outcomes can fan out
  at the same depth. Preserve additional
  alternatives, priorities, merges and returns. Use an ordinary title and description for a step.
  Reserve C4 types for architecture.
- **Measured cards and open canvas.** Size each card strictly to its own measured content (using
  Draw’s measured primitives such as `nodeCard`, `fitCard`, `textBox`, or `measureText`), never
  stretching shorter cards to a uniform row or canvas maximum height. Group phases on an open canvas
  with headings and whitespace. Omit heavy enclosing frames.
- **Run instances and status.** When rendering a specific instance over a shared workflow, highlight
  the taken path while keeping alternative or untaken branches legible in a muted style. Keep statuses in the instance data and render them in visible text alongside color
  cues. A join, retry or skipped step can break a linear order. Never infer or require completion
  of the previous row. See
  [shared workflow spec, renderer and nested instances](visual-composition.md#shared-workflow-spec-renderer-and-nested-instances).
- **Connections.** Prefer clear direct diagonals or supported smooth curves for offset exits.
  Allow bends for obstacles, returns or an explicit notation. Never force a branching flow into
  wrapped rows or a grid to fill empty space or fit a single screen.

For example, check eligibility, then availability. An expired membership exits to the left, a missing
copy to the right. For an available copy both pickup methods can branch out below the final check.

## Match the layout to the question

Use Draw’s question and form guidance for general composition. For task maps check the data behind each visual cue.
A task data source does not prescribe a shape. For each output record the question, the visible unit and the meaning of position.

- **What depends on this system?** Start with [architecture roles and relationships](../04-author/connected-diagram.md#technical-architecture-maps). Choose alignment after tracing the calls and data transfers.
- **What belongs to each group?** Read Draw's `references/diagrams-js/tree-authoring.md`. Compare `indentedTaskTree` for dense lists, `wbsTree` for short parallel groups and `horizontalTree` with `open-leaf` for branching. Start with one readable line per leaf and details on selection. Count readable leaves against the total in the delivery viewport. Preserve required titles and distinguish similar names.
- **What changes next?** Pair each outcome with a test. Use horizons only when supported. Independent directions imply no sequence.
- **What blocks this?** Show actual prerequisites. Neither shared stages nor adjacent rows establish dependencies.
- **What can progress together?** With supported dependency stages and priorities, label the axis “Dependency stages, no elapsed time”. Use priority lanes, compact equal-width bars and decision markers as in the Locus Product Owner board. Distinguish unknown priority and progress from real values. Show known progress as a separate fill.
- **Only priority is known?** Rank items or group rows by priority. Do not infer stages, blockers, progress or immediate starts.
- **When and for how long?** Use supported intervals on a common time scale. Keep undated work unscheduled. Check two different lengths, overlap and a milestone when present. Map has no validated calendar or quantitative scale. Disclose this limit. Use a manually checked visual only by agreement. Keep dates, priority, stage and progress grounded in bound text and sources independently of position or length.
- **What moves between steps?** Follow actual handoffs. Use cards when a distinct action or responsibility needs the space. An Inspector or a source link also works on an unboxed Draw scene.

Test the densest group and longest distinguishing label at the target size. Test real text in the content pass. Use empty field roles in the design sketch.
Apply [the output checks](../05-check/checks.md#verify-each-requested-output). Obtain agreement before changing scope or replacing a full image with an overview.

## Decide whether to explore alternatives

Use the working prompt to choose between an established form and exploratory templates. Check [selection](selection.md) before committing to a route.
Never force a catalog, experiment summary, comparison matrix, or taxonomy into a boxed flow with
invented arrows.

Preserve explicit spatial requirements before choosing an archetype: choosing a family or profile
does not replace the composition decision. A continuous canvas may grow in width and height and be
read by panning. A slide, fixed-size image or independent pages is a different delivery contract.
Preserve the selected field columns and reading direction. A row of sample cards sets no item count.
Use nested pages when requested or when they serve an open navigation choice without losing required
adjacency. At a real conflict, name the route, diagnostic/limit and affected requirement, then offer
options with their losses before changing the agreed surface.

### Track 1: Default tracks (go direct when visual form is already standard)

Skip exploratory templates only after the layout fits the question, evidence and target. Keep required approvals and research checks.

| Default track | Where to start | Delivered format in Locus Map |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | Use [selection](selection.md). For cards, default to `c4-reference-v1`. | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Step-by-step code workflow or branching pipeline with real handoffs | Use [selection](selection.md) (choose by handoff and reading direction) | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Agreed custom visual composition **with** clickable Inspector `details`, `materials`, `sources`, or `[[links]]` | Author `<topic>/<topic>.mjs` (`draw-scene-v1`, `Scene` + metadata) → `locus-map build --source` | `<topic>.locus-map.json` (`source`, `claims: "unverified"`) |
| Verified claims, physical `component` containment, ordered `sequence`, guarded `decision`, or ArchiMate subset | `skills/locus-map-research/SKILL.md` | `<topic>.locus-map.json` (R0–R7 accepted build) |
| Explicit single-column task list | [Author a project task map](../04-author/task-maps.md) | `<map>.locus-map.json` (`--tasks-dir`) |
| Purely visual-only chart/board (`bar`, `line`, `heatmap`, `waterfall`, `radar`, `sankey`, timeline — no Inspector) | Author with installed Draw (below) | `<topic>.excalidraw` in `.locus-map/TOPIC/` |

### Track 2: Custom, open, or analytical tracks (two-phase contract)

For experiment summaries, catalogs, comparison matrices, research overviews, multi-stream inventories,
or any topic where the best visual form is not obvious, use the mandatory **two-phase contract**:

1. **Phase 1 — choose the form.** Use the sketch brief in `skills/locus-map-draft/SKILL.md`.
   You may inspect sources to choose forms. Render only field roles and repeat markers in the reader's
   language. Record the selected visual choices in `chosen-direction.md`.
2. **Phase 2 — no-data-loss contract.** Show the [full breakdown](../04-author/grounding.md#show-the-full-breakdown).
   Build from that list and the selected route. On a custom Draw board, keep the approved visual language
   and attach `details`, `materials`, `sources` and links to the real items. Repeat and rearrange units freely
   within explicit constraints. Preserve the requested metrics, comparators, formulas, identifiers and sources.
   Extend the canvas for more items. Compare the selected sketch with the populated map. Keep the
   grouping, field order and relationships. Show a changed form for agreement before replacing the original.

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

1. Resolve `@locus-forge/locus-draw/skill` using [installed Draw authoring](draw-skill.md). Read its
   `SKILL.md`, `references/composition-types/index.md`, `references/diagrams-js/authoring.md`
   (including **Measured cards and text** and **Separate data, rendering, and HTML chrome**), and
   `references/diagrams-js/layout.md`. For workflows and pipelines, read
   [sequential chains and decision branches](visual-composition.md#sequential-chains-and-decision-branches) first.
2. Author `<topic>/<topic>.mjs` using `@locus-forge/locus-draw` (`Scene`, `nodeCard`, `fitCard`,
   `textBox`, `layout.*`, `segmentBar`, `calloutRail`, etc.). Bind every clickable region/block with `block.withSemanticId(id)`,
   `customData: { locusSemanticId: id }`, top-level `bindings`, or inline `block`/`elements`/`elementIds`
   on `nodes` and `relations`. Wrap multi-element visual units in `scene.group([...])` so clicking any
   child element opens the same Inspector card. For a real transfer, declare the directed relation,
   bind its arrow to the matching endpoints and give it the relevant explanation. A visual arrow alone
   does not create a model edge. Keep decorative leaders out of the model.
3. Attach `details` (CommonMark/LaTeX), inline `materials`, and `sources` in
   the same `<topic>.mjs` export (`{ profile: "draw-scene-v1", id, title, question, scene, nodes, relations }`).
4. Build via [the source command](../../SKILL.md#5-build-and-check-the-result) to retain the preview and checks. This runs
   the official Chromium `restore()` + PNG check pipeline and publishes `<topic>/<topic>.locus-map.json`
   with Edit/Save protection and `[[links]]` support (`from` + `node`) when safe to publish.
   Check [the publication result](../01-context/folder.md#updates). On a copy, inspect both a node and a real edge.
   Move a bound unit, save and reopen it. Check that a mapped rename and a reversed relation are rejected.

### Shared workflow spec, renderer and nested instances

When one workflow or pipeline serves both a canonical overview and individual runs or instances,
share one renderer and keep run data separate.

```text
.locus-map/
  helpers/
    <workflow>-spec.mjs        # shared steps, real decision points, branch labels and metadata
    <workflow>-renderer.mjs    # shared draw-scene-v1 Scene renderer (measured per-card heights)
  <topic>/
    <topic>.mjs                # thin entrypoint rendering the canonical workflow from helpers
    <instance>/
      <instance>.mjs           # thin entrypoint reading data/state.json and calling the shared renderer
      data/
        state.json             # recorded path and step/branch statuses (data only)
```

Keep coordinates in the renderer. Use stable step and exit IDs to apply the recorded state.
When only the state changes, rebuild the affected instance. A shared spec or renderer change
requires rebuilding all consumers. Page discovery skips `helpers/` and `data/`. For a working
pair of entry modules and how to declare inputs, see
`docs/LOCAL-DOCUMENT.md#shared-workflows-and-run-data` under the Map product root.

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
