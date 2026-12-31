---
updated: "2026-12-30T23:14:19Z"
source_commit: "21a0fe41024d"
update_event: "user_request"
context: "changes=L files=28"
---

# Official scene adapter

`src/adapter/index.js` turns one validated canonical model into an official
Excalidraw scene while keeping semantic facts separate from presentation.
`createSceneSkeleton(model)` is deterministic structural output for tests and
diagnostics; only browser `await createScene(model)` runs the official
Excalidraw conversion. A Node skeleton is not a rendered or visually accepted
scene.

## Supported presentation convention

Model admission selects the marker by profile; every node must carry the selected marker:

- Model v1 and v2 `c4-2b`, `archimate-application-v1`, and saved `compact-b-structure-v1`
  use `technical.presentation: "explained-v4"`. A wholly missing roster and partial
  opt-in fail before rendering with distinct contract diagnostics.
- `compact-b-scenario-candidate-v1` uses `scenario-candidate-v1`, explicit scenario
  roles and semantic/decision geometry. C4 `type` and `external` are refused.
- `c4-reference-v1`, `editorial-v1`, `editorial-v2`, `editorial-v3`, `editorial-v4`, `editorial-v5`, `c4-modern-v1`, `c4-modern-v2` and `task-card-v1` use `diagram-card-v1`. These source profiles
  keep their own closed C4 metadata and `layout.presentation` rules; they do not
  inherit E2's required responsibility text. The source compiler emits semantic views.

`src/contract/presentationProfile.js`, `src/contract/diagramPresentation.js` and
`src/contract/validation.js` own these branches. Profile-specific role, notation
and family checks still apply; a marker alone does not admit a model.

In the explained-v4 branch, `explained-v3` is retired and refused by name with a
re-author-as-v4 message; other markers are unsupported. The adapter does not migrate or reinterpret a
saved scene.

For `explained-v4`, every node requires a nonempty `technical.responsibility`
(at most 240). Every non-decision node requires one closed C4 type: `Person`,
`Software System`, `Container`, `Component`, `Data Store`, or `Artifact`.
Decision nodes omit type and icon and keep the diamond. Optional
`technical.technology` is nonempty and at most 120 characters when present.
`technical.language` is omitted (English) or explicitly `en` / `ru`. Russian cards and reading guides use translated display labels while canonical C4 types and statuses retain their closed values. Unknown languages are refused before generation. `technical.external: true` is limited
to Person and Software System. Contradictory kind/type/external claims fail with
their documented contract diagnostics. `category` remains reader grouping and
does not select role or color.

### E2

New rectangular cards use E2: an icon to the left of a prominent name,
the full purpose below the heading across the full width, and a quiet footer text
`Component · JavaScript` in its original case. The canonical `originalText`
keeps the exact spelling and spaces; line breaks respect grapheme boundaries.
The width starts at 430 scene units, the height at 190 and grows with the text;
the inner padding is 20. The name, purpose, and footer text sizes are
36/22/20, with bounded shrinking of long lines. Official Excalidraw
0.18.1 does not support a separate font weight for a text element: the name's emphasis
is set by size, and the native text stays editable.

The surface is light, the stroke neutral, the text dark. Person uses
a grouped avatar of size 44; the other types use their own native icons
of size 36. Component is shown as an outlined teal cube; Software System
and Container keep blue icons, Data Store and Artifact amber ones,
external Person/Software System gray ones. The decision diamond keeps its previous shape
without type and icon. The status stroke stays independent of the type color.

On each node's shape, a new scene stores
`customData.locusMapPresentation: "e2"`. This is a scene styling marker, not a new
field of the canonical model or of the five `customData.locusMap` fields. Old v4 scenes
without this marker are read and saved with their previous geometry, case, and icons;
opening a file does not redraw it in E2. Mixed and unknown markers
are rejected. Rebuilding from the model creates the new styling explicitly.

The four layout families share the same semantic contract:

- `semantic` and `decision` use lazy-loaded Graphviz `dot` placement,
  `libavoid-js` orthogonal routing and route-first label placement. They accept
  version-1 C4 hints and explicit positions/routes; see
  [automatic C4 layout](C4-AUTO-LAYOUT.md).
- `component` turns model `contains` edges into physical nesting and verifies
  that children stay inside their declared owner.
- `sequence` renders explicit ordered messages and rejects visual reordering or
  rotation that makes time ambiguous. In explained-v4 scenes, participant header
  width follows the authored participant name within bounded 260–340 unit cards;
  48-unit participant gaps, 87-unit message rows and 42-character display wraps
  keep the header row compact without changing message text or semantic order.
  Native sequence cards can show catalog icons and short participant names,
  with longer descriptions in notes. Each horizontal message connects the
  centers of its two declared lifelines. Its label includes the message number
  and any condition. The viewer checks the bindings and both arrow endpoints.
- Decision guards and all relation labels remain canonical edge text; they are
  never inferred from layout.

The gallery's **Build and edit sequence** walkthrough uses a custom
[`draw-scene-v1` scene](DIAGRAM-SOURCE.md#custom-draw-scenes-draw-scene-v1)
in a `semantic` view. Its layout illustrates the order of the messages.
The viewer checks mapped labels and connections, but it does not enforce
message order in this view. Moving a participant can make messages overlap.

An explicitly [bound native PlantUML sequence](PLANTUML-BINDINGS.md) carries
its source fragments in the [model](MODEL-CONTRACT.md#native-plantuml).
Admission uses that structure to check message rows, directed arrow contacts,
participant symbols, branches and legend text. It never assigns an execution
order between parallel arms from their positions.

For these native PlantUML maps, a click and the hover cursor use the same
hit order. An unbound text label stops selection from falling through to a
nearby line. Static entities already have a full shape target, so the viewer
uses their actual bounds. A message wins where its stroke crosses a lifeline.
Thin strokes keep a wider click target, with priority for direct hits over
nearby lines. An unannotated call opens no card.

## Identity and drift

Every semantic primitive has a deterministic ID and five-field
`customData.locusMap` mapping. Native text/glyph parts share exactly one
`lm:node-group:<encoded-id>` owner group. Relation labels remain bound to their
arrow; native node tiers remain unbound inside their owner.

`inspectSemanticDrift(model, scene)` rebuilds the expected mapping and checks the
actual scene. It rejects, among other failures:

- removed, duplicated, remapped, relabeled or newly semantic elements;
- changed relation endpoints, direction or data/ordinary arrowhead meaning;
- broken reciprocal bindings, node groups, glyph topology or source/display
  channels;
- component containment drift and sequence order drift;
- changed, removed, rebound or forged generated guide elements.

Movement, proportional whole-group scaling/rotation, supported style edits,
guide movement/reflow, and independent unbound annotations remain presentation
changes. The gate stays fail closed: a drifted scene cannot resolve stale cards
or enter a coherent bundle save.

Chain bundles v3 and v4 use the
`inspectSavedSemanticScene(projectedModel, scene)` boundary. It checks canonical
occurrences, role/type cardinality for the view’s mapping version, native ownership, mapped text,
directed bindings, relation symbols and family semantics directly from the
saved projection and never calls `createSceneSkeleton`. This is what lets a
scene survive later layout, wrapping, guide or anatomy changes.

For subsequent live edits and card resolution, the chain viewer supplies the
already admitted saved scene as a baseline. Text-tier order and glyph topology
are preserved relative to that baseline, not to a newly generated skeleton;
canonical text, mappings, bindings, containment and sequence order still come
from the saved model projection. The admitted reading-guide roster, groups,
copy, symbols and sample associations are likewise checked relative to the
baseline. The same baseline gate runs before exporting a copy or writing a bound document, so a live
drift refusal cannot become a newly admitted baseline after reopen. Thus a
valid admitted v4 anatomy stays editable without weakening the previous live-edit
protections. The stricter skeleton-relative gate remains for fresh adapter
conversion and its existing callers.

## Reading guide and exports

The two layout engines are loaded only by `await initLayoutEngines()` before a
fresh semantic/decision skeleton is generated. Placement and routing are then
synchronous. Opening an admitted saved chain scene does not load either engine;
saved scene geometry remains the portable source of presentation truth. When an
admitted legacy file is re-saved, old `originalText` line breaks are silently
normalized to the current canonical source while visible text and geometry stay
unchanged.

Custom `draw-scene-v1` scenes have no generated [Viewer key](VIEWER.md#single-vertical-legend).
Draw any required key directly in the scene. For card profiles the Viewer
opens the guide from `ⓘ` beside the minimap. Fresh Map scenes keep authored `page.legend`
declarations in the model (retaining coverage/collision checks and protected
owner treatments) while omitting painted `legend-*` elements at composition.
Fresh official 2B scenes omit native title/scope/key, so their canvas and
ordinary image exports contain only the diagram. Retained saved scenes that
already carry painted `page.legend` parts or native guide `:key` elements are
validated in full first; the interactive viewer suppresses only those known
generated legend elements from canvas and minimap display while preserving
headers, descriptions, ordinary notes, and round-trip edit/save/reopen. Fresh
ArchiMate scenes retain their native guide in the saved scene for existing
admission and export contracts while suppressing the native `:key` block on the
interactive canvas.

Static delivery is the exception. When the research packet's `delivery.surfaces`
includes `static-images`, the builder composes a separate export snapshot P from
the built scene S by adding the complete native guide above the graph: the title,
the reader question, and a key of the roles and relation styles present in the
view. `images/<viewId>.png` is exported from P. P never re-lays out the graph; its
graph elements must equal S, and guide text is never smaller than the node names.
S remains the scene that is saved, restored, opened and edited, so the viewer keeps
the HTML guide without a native duplicate. This applies to `c4-2b`,
saved `compact-b-structure-v1` and `compact-b-scenario-candidate-v1`; a scene that
already carries a complete guide, such as ArchiMate, is exported without a second
block and unchanged. English service text, the minimum font size and the static
guide checks apply only to a guide that P adds; the authored title and question
stay verbatim in the map language. Manual image export from the viewer keeps the
ordinary behavior.
 The pure skeleton
retains native guide references for existing consumers and saved-scene validation. A saved 2B scene
may have no native guide or the complete guide; any presence, including deleted
guide elements, requires the full strict contract. E2/pre-E2 retain their
mandatory guide. Existing complete guides keep their geometry and export;
identities, text, groups, glyph topology, arrowheads and sample/label association
remain drift-protected. A live edit cannot remove an admitted guide. Temporary
selection/highlight UI never enters the scene.

Only an explicit `edge.kind: "data"` receives the blue filled-triangle relation
style. Other relations use the neutral open arrow. Claim status remains a
separate stroke convention: solid current, dashed proposed, dotted unknown.
Source freshness and selection color do not encode claim status.

Fresh official conversion may restore validated source/display text channels
from the skeleton. That repair is not applied to an arbitrary loaded or edited
scene. Native `.excalidraw`, SVG and PNG remain presentation exports. The root
application opens and saves [chain bundles](BUNDLE-FORMAT.md).

## Native application-subset notation

The `archimate-application-v1` profile uses ordinary official Excalidraw rectangles, line glyphs,
text and arrows through the existing card adapter. Process glyphs, right-angle Component cards with a two-tab icon, and Data Object header glyphs
come from explicit notation. Its shared relation resolver defines Flow as **dashed with a filled
triangle end**, and both Access modes as **dotted with an open end arrow**. All have no start head
and point toward canonical `to`; the active owner distinguishes read from write. Directed
Association uses a solid line with an open end arrow and no start head, only for the bounded
component-to-component reviewed call relation. The saved key
and viewer explain that Flow is not execution order and Access arrows show data flow.

State the common Current claim status once for the selected source snapshot, rather than repeating
it on every node and edge. Show Proposed, Unknown and other supported non-current exceptions
individually. Full status values remain in the model and detail cards; evidence freshness is reported
separately and is not implied by Current. Follow `docs/DIAGRAM-COMMUNICATION.md` for this reading
context. Canonical labels are not rewritten. Relation stroke is reserved for notation, not claim
status. One display resolver supplies sizing, rendered labels and drift expectations.

Saved admission checks notation glyph topology/styling, relationship patterns/heads/bindings,
status/guard text and the key against the embedded model. Whole-group geometry edits remain
possible; reopening uses saved geometry without layout engines. A contract-valid changed model
is a different semantic document, not authenticated by its recomputed scene/manifest hashes.

## Verification

The checks for this document and their limits are listed in `tests/README.md`
(source checkout only).

## Composite cards and catalog images

`c4-modern-v2`, `editorial-v4` and `editorial-v5` put the name first and omit the `icon-badge` backing.
For a C4 component using Node.js, the `type` tier stores `Component: Node.js` and displays
`[Component: Node.js]`. Without technology it displays `[Component]`. An ordinary editorial action
keeps its semantic `Component` type, shows authored technology on a separate row, and omits the
type row and default glyph. The card and its guide sample use the role's ink for architecture icons.

Arrows bind to the card owner. The document fold, cylinder, hexagon, badge and catalog image are
individually mapped parts that move with it. The guide samples the visible card outline and fill.
Modern C4 relations retain their authored stroke color, width, dash and target head, including
when the legend is disabled. The bundle admits scene references before the browser hydrates
local artwork. See [portable scene mapping](BUNDLE-FORMAT.md).
