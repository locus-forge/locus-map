# Choose card presentation

The installed Draw skill owns card composition. Keep requested canvas text visible;
move only supporting detail to Inspector. If a profile cannot express the agreed card, choose an
admitted alternative or report its exact limit before changing the content or surface.

Use this guidance after choosing a card composition. For named requests see `skills/locus-map/references/02-choice/named-styles.md`.
Consult only the applicable Draw specimen via `drawSkillPath`, then check per-node appearance and icons as needed.

## Select the profile by diagram role

For C4 layout and titles see `skills/locus-map/references/04-author/connected-diagram.md`.
The card profile controls appearance. Choose positions separately.

| View purpose | Default profile | Opt-in / specialized alternative |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | `c4-reference-v1` | Custom `draw-scene-v1` scene when cards constrain the graph. Use `c4-modern-v2` only when colored modern C4 cards are explicitly chosen |
| Workflows and pipelines | Choose by handoffs and reading direction | Preserve an explicitly named style when supported |
| Roadmaps, task groups and schedules | Horizon columns, compact leaves or aligned lanes, as described in `skills/locus-map/references/02-choice/visual-composition.md` | Bind Draw scene elements to Inspector details |
| Analytical summaries, experiment catalogs, matrices, comparisons | Draw JS (`open-leaf`, `wbsTree`, `windowFrame`+`calloutRail`, or calm white analytical cards with `insetPanel`/`keyValueRow`/`segmentBar`) | Keep semantic bindings on the chosen Draw scene for Inspector, `materials` and `[[links]]` |
| Canonical local task list (`locus-map build --tasks-dir`) | `task-card-v1` (single vertical column) | Choose a separate layout for grouped overviews |

- For **`c4-reference-v1`** keep standard C4 roles and the built-in low-chroma palette (blue owned elements, cylinders for data stores, muted grey for external participants, dashed system boundaries) without ad-hoc pastel color overrides, decorative badges, or icon clutter.
- **Neutral base and anti-traffic-light color discipline:** keep the canvas and cards **neutral by default** (white/light surface, thin neutral border). Color is a scarce signal: reserve `accent` and `tone` (`negative`, `caution`, `positive`) for **1–2 genuine semantic highlights per canvas** (such as an active pivot/decision or live operational blocker) or use a compact status dot/corner pill instead of flooding whole cards with color.
  - **Closed / negative research outcomes stay neutral:** a completed experiment branch with no winning candidate (`no_candidate`, `closed`, `stopped`, `rejected`) is a normal completed status — keep it neutral and state the result in text or a quiet pill, **never** paint most of the board red (`tone: "negative"`) or amber (`tone: "caution"`).
  - **Calm analytical card pattern (Draw JS):** prefer white cards with thin neutral borders (`#cbd5e1`), a compact status pill in the top-right corner, a subtle `insetPanel` with `keyValueRow` pairs separating key dimensions (e.g. Forecast vs Account), and a 1-line takeaway below — with color only on the 1–2 cards that genuinely require attention.
- **No artificial boxes-and-arrows graphs:** never invent synthetic arrows (such as `"36 cards → Verdict"`) to tie catalog, taxonomy, or comparison-matrix cards together when there is no real execution flow, data handoff, or causal dependency. Draw arrows only for real relationships.
- For custom scenes the module supplies `cardText` sizes. Bind the frame, arrow and one caption as described in "Editable connections and type" in `docs/DIAGRAM-SOURCE.md` at the Map product root.
- When a line wraps despite unused space, check the font metrics first. Use `metrics: "helvetica"` with Draw `textBox` for Helvetica (`family: 2`) in a default-style scene. Keep intentional breaks. For profile cards, see "Fit a card to its text" in the same guide.
- For wrapped titles, follow `skills/locus-map/references/05-check/checks.md` at the Map product root. Keep requested canvas qualifiers visible; move only supporting detail to Inspector.
- Check the profile guide before using node appearance overrides. Standard `c4-reference-v1` rejects node `iconId`, `shape`, `badge`, `tone`, and root `source.accent` with `PROFILE_KIND` and ignores PlantUML style overrides with `PLANTUML_STYLE_IGNORED`. On supported profiles set `iconId` only when it literally disambiguates sibling nodes of the same role, using only as many as clarify the requested distinctions. Leave `iconId` unset to use the profile's default glyph otherwise.

## Clear engineering naming and titles

Do not compress titles into ambiguous telegraphic stubs or opaque internal tickets just to squeeze onto one line:

- **For requested technical comparisons, preserve specifics:** keep timeframes, models, algorithms, and mechanisms verbatim (`M5/H1/D1`, `Ridge`, `CatBoost`, `Kronos`, `SMA`) rather than replacing them with vague filler words.
- **State role and meaning explicitly:** if a noun is ambiguous (for example, "return / доходность" — prediction target or realized PnL?), name the role clearly in the title or subline (for example, *"Forecast horizon sweep: 1–30d & H1 (`Ridge`, return target)"* instead of *"Returns 1–30d & hourly"*), and let the subtitle/slot answer *"what this does / what was tested"*.
- **Keep opaque internal codes out of headings:** do not put raw internal task or hypothesis IDs (`T-376`, `H2`, `W4`) into diagram titles where a reader lacks context (exception: explicit task boards using `T-xxx · Title`). Put traceability codes in Inspector `details` or `sources`. Work-item profiles keep their own metadata fields.
- Preserve meaningful titles. Use supported width settings or a balanced wrap.

## Technical C4 cards

[C4 notation](https://c4model.com/diagrams/notation) recommends a type and short description for each element
and explicit technology for containers and components. A [component](https://c4model.com/abstractions/component)
groups related functionality behind an interface inside a container. It can span classes or modules.

Use this order on reference cards and on custom scenes that follow the same style.
It is a Map authoring convention. C4 leaves the notation open and the renderer does not validate the meaning
of each line. Other profiles such as `c4-modern-v2` keep their own order.

| Field | Avoid | Prefer |
| --- | --- | --- |
| Type | `«component · training»` | `«component»` |
| Name | Model training | `moex_prediction.workflows.train` |
| Technology | `workflows.train · training.oof` | Python |
| Responsibility | Trains the model. | Prepares data, trains the model and checks the package before publication. |

- **Type.** Keep only the element type. Leave `tag` unset in `c4-reference-v1` for the localized default.
- **Name.** Use a stable, searchable interface, module, package or named group as `label` when it identifies
  the responsibility. Check the implementation. Neither a folder nor a class automatically defines a component.
  Never invent an identifier. For a person, use their role, such as Researcher.
- **Technology.** Verify the language, runtime or framework. If unknown, flag the gap. Keep classes,
  methods, module lists and paths out of `technology`. A person can show a useful interaction channel
  such as CLI, Hydra or Jupyter. For stores, use the engine or format, such as PostgreSQL or Parquet.
  Include Docker only when deployment matters to this view.
- **Responsibility.** In the card source `body`, name the operation, data and result.
  Put supporting identifiers and a link to the original in Inspector `details` and `sources`.

For a custom `draw-scene-v1` card, apply these meanings to the text you draw. Keep the visible name
consistent with the bound node label. Compare the source and rendered rows at reading scale before delivery.

## Map fields and Draw profiles

Use Draw's **Ordinary workflow cards** guidance for steps already selected as cards.
Draw chooses the visible fields. Preserve required C4 roles and task-board conventions.
Map binds the chosen `label` and optional `body` to the card. Additional evidence and
click destinations belong in Inspector `details`, `materials`, `sources` and project links.

Optional `technology`, `tag` and `badge` fields are profile capabilities.
Stacking these with dense bullets can trigger `CARD_SLOT_OVERLOAD_WARNING`.
On older compact profiles exceeding three rendered lines can cause `CARD_TEXT_OVERFLOW`.
A requested code anchor with parentheses in PlantUML may produce `TEXT_PREVIEW_DIFFERS`.
The task-list compiler supplies its own header, title, description and optional outcome.

> **Plain-text bullet rule (`MARKUP` guard):** Never start a line in `body` (or other plain-text fields such as `page.notes` and `page.footer`) with ASCII `- `, `+ `, `* `, or numbered `1. `. In `locus-draw`'s `MARKUP` regex (`src/source/diagramSource.ts`), leading list markers trigger markup rejection and fail validation with `INVALID_TEXT`. Always use Unicode `• ` (`\u2022 ` or literal `• ` in `.map.json` / `.mjs`; literal UTF-8 `• ` in `.puml`, where `\u` escapes fail with `TEXT_ESCAPE_UNSUPPORTED`) for inline bullet lines inside card descriptions/body slots; Markdown `- ` lists belong only in Inspector `details`.

## Restraint with tags, folded corners, and badges

- **Tags (`tag`)**: for C4 keep the element type. On other cards leave `tag` unset unless it carries a self-evident, uniform axis across cards (such as `STEP 1`, `STEP 2`). Avoid cryptic ALL-CAPS shorthand like `INPUT · TODAY` whose meaning cannot be inferred from the card.
- **Folded-corner document shape (`shape: "document"` / default `kind: "artifact"` styling)**: preserve source-backed semantics (`kind: "artifact"` stays `"artifact"` — never relabel an artifact as `kind: "component"` just to hide the corner). Instead, set `shape: "card"` on a profile that admits node appearance overrides, or choose a presentation that keeps a plain rectangular silhouette unless distinguishing physical documents/files from runtime components is load-bearing and explained in the legend and anatomy note.
- **Single status slot & badge discipline**: on profiles with work-item metadata, state status/priority/progress **once** — never duplicate the same state across `badge`, `technology`, and `tag` (for example, `planned · p1` + `Plan reviewed` + `PLAN READY`). On `editorial-v5` a badge occupies its own row below the title. In equal-width `c4-modern-v2` grids, check mixed title lengths because an inline badge can wrap below a longer title.

## Declare custom notation once

Author every map-specific notation meaning **once** in `page.legend.items` (or PlantUML `LM_LegendItem`) referencing a real node, relation, or area in the current view. Do not create free-form legend boxes on the canvas: the interactive viewer displays authored legend entries vertically in order from the circled `ⓘ` button beside the minimap and omits generated canvas legend blocks, while keeping coverage (`LEGEND_STYLE_MISSING`) and collision (`LEGEND_SAMPLE_COLLISION`) checks active. When a map has no custom meanings, omit `page.legend.items` so the viewer shows the profile or bound task conventions.

Keep the legend separate from optional instructions on how to read a card.

- **Only when a reading guide is requested:** add a small left-side or top-left **card-anatomy breakdown** note/block (titled in the user's language, for example `Card anatomy (how to read slots)` or localized `Разбор карточки (как читать слоты)`) explaining only the conventions present on this map. On non-`readingTree` canvases, place this `page.notes` item (`LM_Note`) using a Draw-supported anchor and `• ` (never `- `) bullets:
  - **Grid layout (`layout.mode: "grid"`):** use an unoccupied left/top-left row cell via `page.notes[].cell: [row, column]` (PlantUML `LM_Note(id, text, $place="cell:<row>,<column>")`, for example `[0, 0]`) inside a column `0` that also contains at least one node in another row — a dedicated note-only column fails with `LAYOUT_COVERAGE`.
  - **Automatic or explicit layout (`auto` / `explicit`):** `cell` fails with `GRID_CELL_CONFLICT`, unattached `page.notes` always render in the full-width bottom block, and native PlantUML `note left` / `note top` still place below the node with `NOTE_PLACED_BELOW`. Either anchor `below: "<leftmostNodeId>"` (`LM_Note(id, text, $place="below:<node>")`) under a left/top-left card, or use `page.footer` when the guide needs predictable bottom placement.
  - Keep every `page.notes` block outside all area contours — or set `area` to its enclosing area — and check area clearance on the rendered specimen so it never triggers `AREA_NOTE_BOUNDARY`.
- **If a guide is requested on a foldable `readingTree` view:** put the 1–2 line reading guide in **`page.footer`** near `page.legend`. Never use `page.notes` (`role: 'note'`) on foldable `readingTree` views because it disables foldable reading-tree projection in the viewer.
