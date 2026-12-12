# Choose card presentation

Card anatomy and brevity recommendations fill open choices. Keep requested canvas text visible;
move only supporting detail to Inspector. If a profile cannot express the agreed card, choose an
admitted alternative or report its exact limit before changing the content or surface.

Run `locus-map doctor --json` and read `references/presentation-profiles.md` relative to the
returned `drawSkillPath` URL. Compare the Draw specimens, then follow the chooser to its
per-node appearance reference and icon catalog.

## Select the profile by diagram role

| View purpose | Default profile | Opt-in / specialized alternative |
| --- | --- | --- |
| Standard C4 architecture (Context, Container, Component) | `c4-reference-v1` | `c4-modern-v2` only when colored modern C4 cards are explicitly chosen |
| Workflows, pipelines, roadmaps, grouped overviews | `editorial-v5` or `editorial-v4` | `editorial-v2` for light compact cards |
| Analytical summaries, experiment catalogs, matrices, comparisons | Draw JS (`open-leaf`, `wbsTree`, `windowFrame`+`calloutRail`, or calm white analytical cards with `insetPanel`/`keyValueRow`/`segmentBar`) | Neutral `editorial-v5`/`editorial-v4` `.locus-map.json` when interactive Inspector/`materials`/`[[links]]` are required |
| Canonical local task list (`locus-map build --tasks-dir`) | `task-card-v1` (single vertical column) | Simplified editorial profile for multi-column grouped task boards |

- Adhere strictly to canonical **`c4-reference-v1`** for standard C4 architecture overviews: use standard C4 roles and its built-in low-chroma palette (blue owned elements, cylinders for data stores, muted grey for external participants, dashed system boundaries) without ad-hoc pastel color overrides, decorative badges, or icon clutter. Use `c4-modern-v2` only when the user explicitly opts into colored modern C4 cards.
- **Neutral base and anti-traffic-light color discipline:** keep the canvas and cards **neutral by default** (white/light surface, thin neutral border). Color is a scarce signal: reserve `accent` and `tone` (`negative`, `caution`, `positive`) for **1–2 genuine semantic highlights per canvas** (such as an active pivot/decision or live operational blocker) or use a compact status dot/corner pill instead of flooding whole cards with color.
  - **Closed / negative research outcomes stay neutral:** a completed experiment branch with no winning candidate (`no_candidate`, `closed`, `stopped`, `rejected`) is a normal completed status — keep it neutral and state the result in text or a quiet pill, **never** paint most of the board red (`tone: "negative"`) or amber (`tone: "caution"`).
  - **Calm analytical card pattern (Draw JS):** prefer white cards with thin neutral borders (`#cbd5e1`), a compact status pill in the top-right corner, a subtle `insetPanel` with `keyValueRow` pairs separating key dimensions (e.g. Forecast vs Account), and a 1-line takeaway below — with color only on the 1–2 cards that genuinely require attention.
- **No artificial boxes-and-arrows graphs:** never invent synthetic arrows (such as `"36 cards → Verdict"`) to tie catalog, taxonomy, or comparison-matrix cards together when there is no real execution flow, data handoff, or causal dependency. Draw arrows only for real relationships.
- For custom scenes use the module's `cardText` sizes. Check the reading frame with about five adjacent cards on a desktop. Bind the frame, arrow and one caption as described in "Editable connections and type" in `docs/DIAGRAM-SOURCE.md` at the Map product root.
- When a line wraps despite unused space, check the font metrics first. Use `metrics: "helvetica"` with Draw `textBox` for Helvetica (`family: 2`) in a default-style scene. Keep intentional breaks. For profile cards, see "Fit a card to its text" in the same guide.
- For wrapped titles, follow `skills/locus-map/references/checks.md` at the Map product root. Keep requested canvas qualifiers visible; move only supporting detail to Inspector.
- On profiles that admit node appearance overrides (`editorial-v2`–`editorial-v5`, `c4-modern-v1`–`c4-modern-v2`; `c4-reference-v1` rejects node `iconId`, `shape`, `badge`, `tone`, and root `source.accent` with `PROFILE_KIND` and ignores PlantUML style overrides with `PLANTUML_STYLE_IGNORED`), set `iconId` only when it literally disambiguates sibling nodes of the same role, using only as many as clarify the requested distinctions. Leave `iconId` unset to use the profile's default glyph otherwise.

## Clear engineering naming and titles

Do not compress titles into ambiguous telegraphic stubs or opaque internal tickets just to squeeze onto one line:

- **Preserve concrete technical specifics:** keep timeframes, models, algorithms, and mechanisms verbatim (`M5/H1/D1`, `Ridge`, `CatBoost`, `Kronos`, `SMA`) rather than replacing them with vague filler words.
- **State role and meaning explicitly:** if a noun is ambiguous (for example, "return / доходность" — prediction target or realized PnL?), name the role clearly in the title or subline (for example, *"Forecast horizon sweep: 1–30d & H1 (`Ridge`, return target)"* instead of *"Returns 1–30d & hourly"*), and let the subtitle/slot answer *"what this does / what was tested"*.
- **Keep opaque internal codes out of headings:** do not put raw internal task or hypothesis IDs (`T-376`, `H2`, `W4`) into diagram titles where a reader lacks context (exception: explicit task boards using `T-xxx · Title`). Put traceability codes in secondary metadata (`technology`) or Inspector `details`/`sources`.
- **Favor clarity over forced one-line truncation:** when a meaningful title needs more width, use `editorial-v5` `fit-title` / `extra-wide` or a balanced 2-line title rather than amputating words.

## Minimalist 3-slot card anatomy

Keep cards clean and immediately scannable by matching the profile's actual slots without stacking decorative metadata:

1. **Standard C4 (`c4-reference-v1`)**: renders `«role»` stereotype above **`Title` (`label`)** → optional `[Technology]` → **Essence (`body`)** (plus claim status row only when non-current).
2. **Editorial & modern C4 (`editorial-v5`, `editorial-v4`, `c4-modern-v2`) — minimalist 3-slot layout**:
   - **Title (`label`)**: recognizable entity, action, or task name following the engineering naming rules above. On multi-column grouped task boards, put the task ID directly in `label` (for example, `T-264 · Markdown grounding corpus`), not buried in a footer slot.
   - **One role/metadata line**: either `[Type: Technology]` (`c4-modern-v2`) or one concise editorial `technology` subline (module, code anchor, key type, or single status/progress value). **Hard anti-overload rule:** never stack `label` + `technology` + long ALL-CAPS `tag` + `badge` + 3–4 dense bullet lines on the same card (triggers `CARD_SLOT_OVERLOAD_WARNING` in `check.json`).
   - **Essence (`body`)**: 1–3 short lines explaining what the element does or delivers. Move longer detail, full file paths, and edge cases to `details` (Inspector).
3. **Canonical task list (`task-card-v1` via `--tasks-dir`)**: header metadata, complete title, description, and optional expected outcome.

### Workflow card slot pattern

For code-backed step-by-step workflow and pipeline diagrams on editorial profiles (preferring `editorial-v4`), use this validated 3-slot structure (authored in the language the user requested):

1. **Line 1 — Title (`label`)**: action-oriented step heading in the form `Step N · <action>` (for example, `Step 1 · Validate submission`, or localized `Шаг N · <действие>`).
2. **Line 2 — Code anchor (`technology`)**: compact code-location slot in the form `Code: :module → File :: fn()` (or localized `Код: :module → File :: fn()`; in `.puml`, trailing `fn()` emits a benign `TEXT_PREVIEW_DIFFERS` warning while Draw/Map preserves the text literally).
3. **Line 3+ — Details (`body`)**: 2–3 concise bullet lines using the **Unicode bullet `• ` (`\u2022 `)** (within the 240-character `body` limit; keep extended rationale and edge cases in Inspector `details`). Prefer `editorial-v4` (or set `size: "extra-wide"` / `$tags="extra-wide"` when bullets wrap), because standard-width `editorial-v2` and `editorial-v3` cap `body` at 3 rendered lines total and throw `CARD_TEXT_OVERFLOW` on a 4th wrapped line.

```text
Step 1 · Validate submission
Code: :quiz-api → SubmitUseCase :: execute()
• Checks active attempt and deadline
• Rejects duplicate answers with 409
• Persists raw payload before scoring
```

> **Plain-text bullet rule (`MARKUP` guard):** Never start a line in `body` (or other plain-text fields such as `page.notes` and `page.footer`) with ASCII `- `, `+ `, `* `, or numbered `1. `. In `locus-draw`'s `MARKUP` regex (`src/source/diagramSource.ts`), leading list markers trigger markup rejection and fail validation with `INVALID_TEXT`. Always use Unicode `• ` (`\u2022 ` or literal `• ` in `.map.json` / `.mjs`; literal UTF-8 `• ` in `.puml`, where `\u` escapes fail with `TEXT_ESCAPE_UNSUPPORTED`) for inline bullet lines inside card descriptions/body slots; Markdown `- ` lists belong only in Inspector `details`.

## Restraint with tags, folded corners, and badges

- **Tags (`tag`)**: leave `tag` unset unless it carries a self-evident, uniform axis across cards (such as `STEP 1`, `STEP 2`). Avoid cryptic ALL-CAPS shorthand like `INPUT · TODAY` whose meaning cannot be inferred from the card.
- **Folded-corner document shape (`shape: "document"` / default `kind: "artifact"` styling)**: preserve source-backed semantics (`kind: "artifact"` stays `"artifact"` — never relabel an artifact as `kind: "component"` just to hide the corner). Instead, set `shape: "card"` on a profile that admits node appearance overrides, or choose a presentation that keeps a plain rectangular silhouette unless distinguishing physical documents/files from runtime components is load-bearing and explained in the legend and anatomy note.
- **Single status slot & badge discipline**: state status/priority/progress **once** — never duplicate the same state across `badge`, `technology`, and `tag` (for example, `planned · p1` + `Plan reviewed` + `PLAN READY`). In equal-width grids using `editorial-v4` or `c4-modern-v2`, avoid combining `badge` pills with varying title lengths: a badge stays inline next to short titles but drops onto a second line under slightly longer titles, breaking list rhythm.

## Declare custom notation once and add a card-anatomy reading guide

Author every map-specific notation meaning **once** in `page.legend.items` (or PlantUML `LM_LegendItem`) referencing a real node, relation, or area in the current view. Do not create free-form legend boxes on the canvas: the interactive viewer displays authored legend entries vertically in order from the circled `ⓘ` button beside the minimap and omits generated canvas legend blocks, while keeping coverage (`LEGEND_STYLE_MISSING`) and collision (`LEGEND_SAMPLE_COLLISION`) checks active. When a map has no custom meanings, omit `page.legend.items` so the viewer shows the profile or bound task conventions.

Whenever a diagram uses non-trivial editorial cards, structured workflow slots, custom accents/tones, shapes, or dashed/solid border rules, add a compact reading guide explaining **what each card slot, shape, fill, and border means** — a shape list in `page.legend` alone does not explain card slots:

- **Non-trivial workflow diagrams (recommended):** add a small left-side or top-left **card-anatomy breakdown** note/block (titled in the user's language, for example `Card anatomy (how to read slots)` or localized `Разбор карточки (как читать слоты)`) so readers immediately understand the slot structure (`Step title → Code anchor → • detail bullets`) without guessing. On non-`readingTree` canvases, place this `page.notes` item (`LM_Note`) using a Draw-supported anchor and `• ` (never `- `) bullets:
  - **Grid layout (`layout.mode: "grid"`):** use an unoccupied left/top-left row cell via `page.notes[].cell: [row, column]` (PlantUML `LM_Note(id, text, $place="cell:<row>,<column>")`, for example `[0, 0]`) inside a column `0` that also contains at least one node in another row — a dedicated note-only column fails with `LAYOUT_COVERAGE`.
  - **Automatic or explicit layout (`auto` / `explicit`):** `cell` fails with `GRID_CELL_CONFLICT`, unattached `page.notes` always render in the full-width bottom block, and native PlantUML `note left` / `note top` still place below the node with `NOTE_PLACED_BELOW`. Either anchor `below: "<leftmostNodeId>"` (`LM_Note(id, text, $place="below:<node>")`) under a left/top-left card, or use `page.footer` when the guide needs predictable bottom placement.
  - Keep every `page.notes` block outside all area contours — or set `area` to its enclosing area — and check area clearance on the rendered specimen so it never triggers `AREA_NOTE_BOUNDARY`.
- **Foldable `readingTree` views and compact bottom guides:** put the 1–2 line reading guide in **`page.footer`** near `page.legend` (for example: `Card anatomy: Title → Code anchor / Status → • Details · Dashed border = proposed`). Never use `page.notes` (`role: 'note'`) on foldable `readingTree` views because it disables foldable reading-tree projection in the viewer.
