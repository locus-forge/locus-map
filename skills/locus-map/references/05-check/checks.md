# Reading `check.json`

A build that reaches rendering writes `check.json`: `status` (`draft` or `failed`), `claims` (always `unverified` for a source build),
`render`, `fit` (overview zoom at 1600×1000 and minimum rendered text per measured card role) and `checks`.
Each check has a `code`, `severity`, `passed`, the offending `ids`, its `value` and `limit`.
`render: "passed"` and `diagnostics: []` are NOT sufficient for readiness: inspect every row in `checks[]` with `passed: false`, including warnings.
A failed error check means no document was published; the diagnostic PNG beside it, when the render got that
far, shows what went wrong. Invalid source fails earlier: no directory is created and stderr names the field.

For `build --source` the default is an interactive map (the legacy `--multi-screen` switch selects the same mode).
Interactive builds keep `fit` summary statistics (`fit.zoom` and smallest rendered text at 1600×1000) in `check.json`
without emitting `FIT_ZOOM_MIN`, `FIT_ZOOM_WARNING` or `RENDERED_TEXT_MIN` rows in `checks[]`.
For visible text, `TEXT_AT_100_PERCENT_MIN` (`severity: "error"`) applies at 100% reading scale (minimum **9 px** for
custom `draw-scene-v1` scenes). Expand a crowded canvas before shrinking type, and visually trace every region at
100% reading scale, including the end of the flow or series.

For interactive `--source` builds with an explicit `--out-dir`, pass `--reading-png` to also render
`<id>.reading.png` at 100% reading scale with the producing Map and Draw versions alongside the regular
1600×1000 `<id>.png` overview.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.mjs --out-dir .locus-map/intake/artifacts/builds/1 --reading-png
```

`--reading-png` records `outputs.readingPng` in `check.json` and `readingPngPath` in the CLI JSON output.
It is valid only for interactive `--source` builds with an explicit `--out-dir` (not with `--single-screen`,
research builds or `--tasks-dir`). On `RASTER_LIMIT`, omit the extra PNG, rebuild in a fresh directory
and inspect every region at 100% in the viewer. Keep the full diagram and readable type.

For an explicitly requested fixed preview, pass `--single-screen`. Fixed mode keeps the legacy Fit checks
(`FIT_ZOOM_MIN`, `FIT_ZOOM_WARNING`, `RENDERED_TEXT_MIN`) and checks the whole delivered image at its actual size.
`--single-screen` and `--multi-screen` are mutually exclusive; neither switch applies to research or standalone Draw.
See “Checks and Inspector warnings” in `docs/DIAGRAM-SOURCE.md` for thresholds and profile coverage.
For custom `draw-scene-v1` scenes the 9 px minimum covers text as a whole. These scenes omit per-role and card layout checks.
Check labels, arrowheads and boundary crossings yourself.

## Verify each requested output

Record technical checks, standalone image and interactive use separately. Use untested for missing evidence and N/A for an unrequested surface.
Technical failures remain failures. A passing render or a warning-free custom scene does not establish readability.

- Inspect the actual image at its reading surface: for an interactive map, require `TEXT_AT_100_PERCENT_MIN` (9 px minimum on `draw-scene-v1`) and visually trace every region at 100%, including the end (using `<id>.reading.png` from `--reading-png` and/or the viewer at 100%). For a fixed `--single-screen` deliverable, inspect the whole image at delivery size; a failed `RENDERED_TEXT_MIN` there disqualifies that image. Where the route omits role measurements, inspect all required labels manually.
- **Leaf visibility.** For a fixed overview or a request to see all leaves at once, list the in-scope leaf IDs before layout.
  Count each once if the label, parent and requested status are clear without zoom or scrolling.
  Keep hidden, merged and clipped items in the denominator. Report the fraction visible and check the agreed landmarks.
  Require N/N only for an all-leaves view. On a pannable map, follow the links and arrows across regions at reading scale.
- Keep the expected first answer and a critical relation or distinction private. For an authorized independent trial, show only the image. Record the first interpretation before asking about labels or axes. Compare with the key. A false critical inference or lost requirement fails that use. Mark absent trials untested. Keep research reader checks intact.
- **Visible path.** With Inspector closed, trace a success and each applicable early failure from the caller. Branch before effects that require success.
  Trace from each optional input too. If a file appears to bypass a required call, show who supplies it at that call. A fallback for a failed launch must leave before successful rendering.
- **Selection.** For interactive explanations, compare the expected nodes and arrows separately with their visible labels, notes and sources.
  Check orientation at Fit with Contents open. At reading scale, select a node and a consequential arrow. Click both the line and its caption. Check that both open the same relation and the highlight leaves it legible.
  On a custom sequence, check a dot and a span against their intended Inspector targets.
  Inspect a call and a return after restore. Keep tips clear of captions and unrelated steps separate.
  Expand **Note** and **Sources** when collapsed. Distinguish a missing label, an unhelpful note, a weak citation and a failed click. Report actual clicks separately from data checks.
- **Editing.** Test Save and reopen on a disposable copy.
- If position or length conveys facts, move or resize a mark on that copy. Verify the visual against the bound facts after reopening. A conflicting lane or duration fails visual acceptance even if saving succeeds. Restore and recheck the intended geometry.
- If no layout fits, explain the loss before changing the requested surface.

### Verify space and hierarchy in Contents

1. Open the intended library and select **Refresh library**. Check for diagnostics, missing pages and unexpected **UNBUILT** rows.
2. Check the indentation, order and nested titles in **Contents** (child rows should not repeat their parent's system prefix). Select a parent title to open it. Open a child, then fold the parent with its left arrow.
   The child stays open and the folded branch marks its location. Expand it again.
3. When `parent` is set, open the child directly and check that **Return to** opens that page’s declared parent. Follow a card's ↘ link and check the return to the originating card.
   Verify existing links and bookmarks still reach the same pages after regrouping.

## Check geometry and titles

Before accepting geometry, compare the actual composition with the verbatim request and sketch.
Verify continuity or requested page boundaries, axes, grouping, chronology, adjacency, shared conclusions
and click destinations. A green report with a missing spatial requirement is not ready.
Check every reading region, including the last column and the end of long series.
For [architecture maps](../04-author/connected-diagram.md#technical-architecture-maps), check that the title in **Contents**
matches the canvas subject and that nested child rows do not repeat their parent's system prefix. Trace one boundary crossing and check the arrow against the caller or data owner and the cited source.

For C4 cards, compare the authored fields with `skills/locus-map-primitives/references/card-presentation.md`.
In a compiled reference card, check `technical.tag`, `label`, `technical.technology` and `technical.responsibility`.
For a custom `draw-scene-v1` card, inspect the actual text elements bound to its node. They can share a
generic `part` role. A correct node label alone cannot catch a duplicated type line or a list of modules.
Compare the fields with the PNG and reopened scene at reading scale.
Check for a repeated function in the type and title, code lists in the technology line, clipped names and
overlapping rows. Open the component in Inspector and follow the source to its implementation.

Read the longest short titles at 100% before settling on a profile. A wide
`c4-reference-v1` card is 320 scene units (`c4-modern-v2` wide is 360).
Use supported width settings from the selected guide. Keep the intended font size and all required qualifiers visible.
Move only supporting detail to `technology` (or
`badge` on profiles that admit node appearance overrides; on canonical
`c4-reference-v1`, shorten the title, use `technology` for a technology
qualifier, or move detail to Inspector `details`), and inspect
`TITLE_WRAP_WARNING` in `check.json`. On a research
history, state in the legend when an arrow means chronological order. Label
branching or causal relations with the observation or condition that explains
the next step. Put supporting evidence in the relationship Inspector.

For a research history, name the study in the page title. For a hypothesis-led account of completed work, use a declarative hypothesis as the neutral starting card. Name each experiment after what changed. Put the comparator, observed result and resulting decision where the reader can follow them. Label each arrow with the test, input, inference or chronological order it represents. For that argument, trace the supported paths from hypothesis through experiments to results and decisions. Keep independent series in their requested groups; use a separate view for an unrelated result only when the delivery permits it. A gallery of status examples is suitable for testing the renderer.

Open the delivered project in Locus Map. Follow the route from the contents to an experiment and its sources, then read the full canvas at the intended zoom. Lead a research-map demonstration with a verified read-only link on the viewer host and keep its process running.

State the comparator and result on the card. Keep cards neutral by default: reserve `tone: "negative"` or `tone: "caution"` for 1–2 live blockers or critical exceptions rather than flooding the canvas with red/amber fills. Completed negative research outcomes (`no_candidate`, `closed`, `stopped`), unstable gains, unchanged results, uncertain economics, and future work stay neutral and are stated clearly in words or a compact status pill/dot. A research summary with no winning candidates can have zero red cards. Declare representative samples in the exported legend. Check both themes and reopen the saved scene. Follow `skills/locus-map-primitives/references/card-presentation.md` for clear engineering naming — never compress titles into ambiguous stubs or raw internal ticket codes just to clear a wrap warning.

Organize [pages in a space](../01-context/folder.md#spaces-pages-and-hierarchy) with nested folders or a declared `parent`.
Keep cross-canvas drilldowns in `[[links]]` (including optional `node` targets on `.locus-map.json` views or `view = "sketch"` targets on `.excalidraw` sketches) and attach the protocol and report to each node. If two results fed the experiment, draw and source both labeled relations to the same card in an ordinary view. Reserve foldable reading trees for single-parent canvases. See the topic contents guidance in `docs/LOCAL-DOCUMENT.md`.
For requested soft lines, keep rounded or curved routing while adjusting
spacing, side ports and lanes. Inspect crossings and detours on the final scene.
For long notes and reports with figures, see “Package reading files with the
diagram” in `docs/DIAGRAM-SOURCE.md` at the selected Map product root.

At each [fork](../02-choice/visual-composition.md#sequential-chains-and-decision-branches), inspect the actual
output at Fit and reading zoom, or at the required fixed size. Follow each condition from the decision to its
outcome and any return. Leave visible line on both sides of the label and room for the tip. Zero crossings can
still hide an ambiguous zigzag. Reposition a confusing exit and recheck the whole fork. In the reopened map
select the line and the label separately. Both should identify the same transition.

## Errors

| Code | Means | Fix |
|---|---|---|
| `TEXT_AT_100_PERCENT_MIN` (interactive) | Text is too small at the declared 100% reading scale (minimum 9 px on custom `draw-scene-v1` scenes) | Use a readable type size and visually trace every 100% region, including the end (in `<id>.reading.png` or the viewer) |
| `FIT_ZOOM_MIN` (single-screen) | The whole page is too large to read at 1600×1000 (zoom below 0.55) | For an interactive map use the default reading mode. For a fixed-size deliverable, check the requested reading scale and preserve the required content |
| `RENDERED_TEXT_MIN` (single-screen) | Text falls below its minimum at Fit (including the 9 px custom scene minimum) | Recompose for the fixed size. Switching to interactive mode requires a change to the requested output |
| `CARD_TEXT_OVERFLOW` | Text does not fit its card | Shorten `body` or `technology` without losing requested content; in C4, `size: "wide"`. Move detail to `details` only when the agreed surface permits Inspector-only text; keep requested canvas content on the canvas. If it still cannot fit, return the surface/split choice to the user |
| `CARD_OVERLAP` | Two cards overlap | Check explicit positions; in grid this means a bug, report it |
| `LABEL_NO_SLOT` | A label found no free place | Widen the gap, shorten the label, or set `labelPosition` |
| `LABEL_CARD_COLLISION`, `LABEL_LABEL_COLLISION`, `LABEL_EDGE_COLLISION` | A label touches a card, a label or a line | Move cells apart or move the label along its line |
| `EDGE_CARD_CROSSING`, `EDGE_TEXT_CROSSING` | A line runs through a card or its text | Reorder cells so the line has a free corridor |
| `EDGE_CROSSING_LIMIT` | More than 4 crossing pairs, or more than 20% of the relation pairs that share no endpoint | Reorder cells and free routing corridors. Drop a line only if it carries no requested relation, order, hand-off or guard and preserves the agreed canvas/card surface; placement alone does not replace a required relation. Otherwise repair geometry or return the split/priority choice to the user |
| `PAGE_GRAPH_COLLISION` | Page text (title, notes, legend) touches the graph | Move notes into empty cells; shorten notes |
| `AREA_MEMBER_OUTSIDE` | A declared area member sits outside its area | Put members in neighbouring cells |
| `BUILD_FAILURE` | The build stopped on a product check; `ids` names the product code; a PNG exists only if rendering got that far | Read `diagnostics[].message` and name the concrete limit and affected requirement before proposing another route or an agreed split: route refusals include repairs in both source formats. For `DECLARED_ROUTE_OBSTRUCTED`, `CURVE_UNREADABLE`, `LAYOUT_RESOURCE_LIMIT`, `PAGE_PART_HIDDEN` and related geometry repairs, use the checks reference in the [installed Draw skill](../02-choice/draw-skill.md). `EDGE_LABEL_ASSOCIATION_CHANGED`: a label sits too far from its own line or nearer another line; give the pair facing ports, move the label with `labelPosition`, or move cells. Other codes: report the message with the source |
| `SEMANTIC_ADMISSION`, `BUNDLE_READBACK`, `OFFICIAL_RESTORE`, `OFFICIAL_RENDER`, `FONT_MEASUREMENT`, `MEASUREMENT_COMPLETE` | The product could not certify the scene | Not a drawing problem: report the message with the source |

## Warnings

| Code | Means | What to do |
|---|---|---|
| `FIT_ZOOM_WARNING` (single-screen) | Overview zoom below 0.70 on a fixed `--single-screen` build | Inspect the fixed overview and the intended reading region |
| `TITLE_WRAP_WARNING` | A title wraps awkwardly; `details[]` reports the reason, width deficit and suggested size | Follow the title-width and engineering naming guidance above; preserve technical specifics and clarity rather than compressing titles into cryptic stubs |
| `TONE_SATURATION_WARNING` | Editorial canvas is flooded with colored tones (`negative`/`caution` on `>= 50%` of cards or `>= 60%` colored cards across `>= 4` cards) | Return cards to neutral by default, reserve color for 1–2 genuine highlights (active pivot or live blocker), and keep closed/negative research outcomes neutral with text or a compact status pill |
| `CARD_SLOT_OVERLOAD_WARNING` | One or more cards stack `tag`/`badge` + `technology` + dense `body` together or use an overlong ALL-CAPS `tag` | Revisit the visible fields with the installed Draw skill. Keep requested content and put supporting evidence in Inspector `details` |
| `DETAILS_MISSING`, `SOURCES_MISSING` | Inspector text or citations are missing | Check [Inspector coverage](../04-author/connected-diagram.md#decide-what-belongs-in-inspector) even on unflagged elements. Resolve gaps in scope and record any unavailable evidence. |
| `CONDITION_NOT_VISIBLE` | A reminder for every relation with a `condition`: the field shows only in the Inspector | Check that the label words or a note show the guard; then the warning may stay |
| `LEGEND_STYLE_MISSING` | A declared legend leaves out a style that is used | Add the item, or accept it for card kinds the tags already explain |
| `EDGE_ROUTE_DETOUR`, `ADJACENT_EDGE_DETOUR` | A relation path exceeds 4× the direct card-to-card distance, or an unobstructed neighbour pair detours >2.5× its gap or leaves facing sides | Inspect the rendered route even when `render: "passed"` (failing detour checks are also surfaced in `diagnostics` and stderr) — an outer-perimeter or header-jog detour signals a corridor or area-header obstacle to fix via ports, layout, or Draw routing fixes |
| `AREA_ROUTE_OUTSIDE`, `AREA_LABEL_BOUNDARY`, `EDGE_CROSSING_WARNING`, `COLLINEAR_SHARED_RUN` | The layout reads worse than it could | Use the layout reference in the [installed Draw skill](../02-choice/draw-skill.md) |
| `AREA_NONMEMBER_INSIDE` | A card sits inside an area it does not belong to | Move it out, or add it to the area if it really belongs |

Source errors occur before rendering. PlantUML errors name a source path, line and column; JSON errors name a
JSON Pointer. The installed Draw skill owns the full grammar, schema and diagnostic rules. `docs/DIAGRAM-SOURCE.md`
owns the Map output, admission and reader-check policy.

## Arrowheads on a directed graph

For a top-down step, aim the arrowhead at the middle of the next card's top edge.
For an unobstructed link between neighbours on the same row, use facing
ports. If the target is on the right, the source exits at its `right` port
and the target receives it at its `left` port. Remove stale port overrides
before adding bends.
Inspect the final segment at reading zoom: automatic ports choose a facing side from the
boxes' geometry and can land on a side edge when a branch moves across columns.
For one incoming edge, `LM_Ports("entry-result", "bottom 0.5", "top 0.5")` declares
the two attachment points. For two incoming edges, give them distinct places on the
same top edge near its centre, matching the left-to-right positions of their source cards. For left-to-right reading use the
corresponding right exit and left entry. Preserve other directions for feedback and
side dependencies when they convey the actual relation.

For offset exits in a researched decision, use `layout.directBranch(edgeId)` where the segment is clear
(see “Direct decision branches” in `docs/DSL-AUTHORING.md`). On card sources use `curved` for soft lines.
For a serial task chain with requested soft lines, give even a short step a gentle bend and move its label
clear of the arrowhead. Compare a direct diagonal or soft bends (`rounded`) where supported.

## Build caption

Read both producing package versions on the exported PNG (including `<id>.reading.png` when `--reading-png` is passed) and in the reopened Map document.
Check the versions against `manifest.provenance.tools` and confirm the caption clears all labels.
Record a missing or stale caption as a delivery issue. A filename, sidecar or running app badge
alone cannot identify the build.

## Default routing and fallback

New Map diagram sources (`.map.json` and PlantUML) use native editable curves by default. A pair of collinear endpoints can still look straight. For a visibly soft connector, supply separated ports and a gentle, non-collinear path, then inspect the resulting arrow at reading zoom. Space outgoing branch ports so adjacent curves can be followed individually.

Map reports a refused curve or reader check. Repair the ports, clearance, labels or waypoints and rebuild with curves. Draw diagnostics may also suggest orthogonal routing; choose it only when the author requests angular links. Use angular routing only when the source author explicitly selects it for that diagram or relation. Raw Draw CLI retry behavior is separate from the Map build. Saved scenes retain their published geometry.

Browser discovery requires installed Chrome, Chromium or Edge on macOS/Linux; it never downloads one.
`BROWSER_REQUIRED` lists searched locations and the `--chromium PATH` / `CHROMIUM_PATH` overrides.
Invalid overrides are refused without fallback. A launch failure identifies the selected browser and source.
If stderr shows an environment denial (`listen EPERM`, `MachPortRendezvousServer`, `sandbox_parameters_mac`),
stop and report it as [build environment](build-environment.md) says: another browser does not help. Otherwise
repair the installation or explicitly select another executable. `check.json.browser`
records portable source/product/version/location evidence without a user path. The research Pi workflow
still requires explicit `chromiumPath`.

## Main reading path warnings

Choose direction using “Main reading path warnings” in `docs/DIAGRAM-SOURCE.md`. For an ordinary directed flow with orientation open, place its entry at the top and the next level below.
Use `LAYOUT_TOP_DOWN()` for automatic placement; with explicit coordinates, place the levels
at increasing y. Keep peer branches side by side. Preserve an explicit reader preference
or a view’s own convention, such as an editorial story strip read left-to-right or message order down sequence lifelines. When horizontal reading would keep an important fork
or sequence visible together, compare the relevant region at reading zoom. Record the chosen
orientation with the main path and roles in `facts.md` and `handoff.md`.
For an ordered chain of wide cards, read “2. Accept a Narrative Decision before graph generation” in
`docs/DIAGRAM-COMMUNICATION.md` for guidance on reading with the Inspector open. For a task canvas, trace any declared parent and prerequisite links top-to-bottom, then locate the last selected task on the same canvas. Working and archive index entries must preserve this reading path.

| Author check | Pass condition |
| --- | --- |
| Flow before placement | Write the directed dependencies first. Start a top-down flow with one obvious entry and let later stages continue below the viewport. Use the reader's direction if specified. |
| Supporting objects | Place each input, helper or record near the stage that reads, calls or creates it. Align peers where that alignment explains a relationship. |
| Main-path order | Follow one continuous reading direction from entry to result. Check that each link points toward the next stage at reading zoom. |
| Authorship record | Both `facts.md` and `handoff.md` name the ordered path and roles: entry, steps, result, helpers, records |
| Crossing repair | Crossings are never removed at the cost of folding the direction |

Open the workflow without its parent or Inspector. Trace the arrows from the
initiator to each relevant outcome. Compare the actual direction and endpoints
with `Main path and roles` and any `LM_MainPath` or `mainPath` declaration.
A middle segment can pass every geometry check while omitting both the trigger
and the returned files. Check each branch for an accidental shortcut, including
the paths with and without an [optional input](../04-author/connected-diagram.md).

Apply the straight-path checks below only when a single straight flow answers the question.
A structural C4 view can have several callers and no common path. Never invent one to clear a warning.

Declare `LM_MainPath("entry process result")` in PlantUML (or root `mainPath` in
JSON) with the actual start, each connected step and the final reader-visible
outcome. Check the direction of the drawn arrows. Start with automatic placement
and add placement hints when they clarify a specific relationship. For a straight main path, readiness requires
the four path rows listed below in `check.json`, each with `passed: true`. Missing or failed rows block a straight-path delivery.
For a cycle, follow one observable event through the repeat condition. Keep
independent starts separate. Neither case requires artificial start or end symbols.
For a structural graph without one flow, independent series or an intentional non-straight order
(such as a requested path or a wrapped/snake layout chosen for an unbranched open-layout chain), omit `LM_MainPath`.
Record `Main path and roles: none — <reason>; reading order: <ordered IDs or groups>` in `handoff.md`.
If reported, `MAIN_PATH_MISSING` remains a warning. Trace each relationship and check boundaries,
grouping and outcomes at reading zoom. All applicable geometry, readability and semantic checks still apply.
Use grid or explicit placement when it clarifies the intended reading order.

Draw validates at least
two distinct, known node IDs. In automatic layout the declaration places the
graph: Draw lowers it to one `{mainPath}` hint, first in the view's `layout.hints`,
makes `LR` the default direction, puts the path on one row (or one column with
`LAYOUT_TOP_DOWN()`) and keeps every other card between the path ends beside the
path cards it joins. The hint is part of the view's layout: the chain and
`.locus-map.json` carry it, Save and Open admit it, and an invalid hint is refused
there like any other layout hint. Nodes, relations and claims do not change. Grid
and explicit layouts carry no hint; the path only checks them. The declaration is
also passed separately from the parsed source to build checks, and
`source.map.json` retains it.

When declared, `check.json` adds four warning rows (never build errors):

| Code | Value and offending IDs |
| --- | --- |
| `MAIN_PATH_TURNS` | Number of changes in consecutive step classes; IDs of the turn nodes |
| `MAIN_PATH_ENTRY_NOT_FIRST` | Number and IDs of cards before the entry along the reading axis |
| `MAIN_PATH_RESULT_NOT_LAST` | Number and IDs of cards after the result along the reading axis |
| `MAIN_PATH_GAP` | Number of unlinked adjacent path pairs; IDs of their endpoints (either relation direction counts as linked) |

The reading axis is LR when the absolute entry-to-result horizontal displacement
is at least the vertical displacement, otherwise TB. Card centers in the final
scene are used for grid, explicit and auto layout. Endpoint order and axial step
signs use a tolerance of 8 scene units. Backward LR/TB movement keeps its negative
sign. Across the axis, a step is zero when the cards' closed 10–90% bands overlap;
otherwise it keeps the sign of the center displacement. Consecutive pairs of
signs define turns. This generalizes Draw's horizontal grid-neighbour straight
candidate rule: it is a diagnostic policy, not a promise about every routed arrow.
Top-aligned cards of unequal height can therefore stay straight. A V with
separated bands turns once; a V with overlapping bands has no turn. All limits
are zero. Without a declaration, none of these four rows is emitted.

`MAIN_PATH_MISSING` is an Editorial warning for a card graph with relationships but no path.
C4 omits that row. Check the four rows above if a card path is declared. No declaration is needed for a structure without one flow.
