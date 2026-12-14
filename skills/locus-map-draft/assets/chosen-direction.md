# Chosen Visual Direction (Phase 1 -> Phase 2 Handoff)

## 1. Status and evidence boundary

- Draft status: `VISUAL_DIRECTION_ONLY` (may contain illustrative `[slot <- source]` / `[TBD]` placeholders)
- Allowed downstream use: reader framing, visual form, slot contract, color restraint, naming conventions, and Phase 2 data-grounding checklist
- Forbidden downstream use: MUST NOT be cited as factual evidence, passed via `--snapshot-documents` or `sourceBindings`, or used to bypass source checks or R7 review

## 2. Original framing (preserved verbatim)

- Request (verbatim):
- `reader-question`:
- `audience`:
- `outputLanguage`:
- `Must show`:
  - REQUIRED_ITEM -> canvas | inspector-card | click-target; spatial requirement -> how preserved

## 3. Selected visual reference and component feedback

- Session directory: `artifacts/drafts/SESSION_ID/`
- Selected concept: `vN-SLUG` (note any combined elements from other drafts)
- Reference files:
  - PNG preview: `drafts/VARIANT_SLUG/VARIANT_SLUG.png`
  - Source script/input: `drafts/VARIANT_SLUG/VARIANT_SLUG.mjs` (or `.puml` / `.map.json`)
  - Editable scene/document: `drafts/VARIANT_SLUG/VARIANT_SLUG.excalidraw` (or `.locus-map.json`)
- User feedback on components:
  - Keep:
  - Remove or simplify:
  - Add or adjust:
- Rejected variants (for `View choice` rationale):
  - `vA-SLUG`: WHAT_IT_HID_OR_LOST

## 4. Target Phase 2 route and visual rules

- Target skill and route: `locus-map` (Draw `.mjs` -> `.excalidraw`) | `locus-map` (`source` -> `.locus-map.json`) | hybrid sibling (`.excalidraw` + `.locus-map.json`) | `locus-map-research` (R0–R7)
- Admitted Map family (when targeting `.locus-map.json`): `semantic` | `component` | `sequence` | `decision` | `n/a (Draw visual)`
- Output format and file type:
- Visual forms and composition (what links the parts, including shared identities across views):
- Map profile:
- Color & emphasis budget (neutral base + at most 1–2 explicit semantic accents; closed/negative outcomes stay neutral):
- Connections policy (list only real causal/handoff dependencies; no synthetic catalog arrows):
- Engineering naming rules (technical specifics to preserve verbatim; opaque ticket codes kept out of headings):
- Orientation & layout notes (canvas continuity/pages, axes, grouping, order, adjacency and shared results):
- Disclosed capability limits:

## 5. Phase 2 Grounding and No-Data-Loss Contract

Moving from the simple Phase 1 template to the final map MUST preserve every essential fact, metric,
formula, comparator, constraint, and source link. Do not drop technical substance to fit a shorter
placeholder.

- Confirmed user inputs / files / datasets to read in full during Phase 2:
- Slot-to-source mapping (every Phase 1 slot -> real repository source -> target surface):
  - [ ] SLOT_OR_SECTION -> SOURCE_PATH_OR_DATASET -> canvas | inspector-materials | companion-doc
- Critical facts, metrics, formulas, and caveats that MUST NOT be lost in Phase 2:
  - [ ] REQUIRED_FACT_OR_FORMULA -> TARGET_ELEMENT_ID
- Technical identifiers to preserve verbatim (timeframes, models, algorithms, modules):
  - [ ] IDENTIFIER_LIST
- Open questions for Phase 2 research or data gathering:
  - [ ] OPEN_QUESTION
