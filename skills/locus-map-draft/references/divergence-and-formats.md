# Divergence axes and dummy templates

Use this reference during `locus-map-draft` to pick the right number of template candidates, keep
drafts as lightweight annotated dummy wireframes (without reading full repositories upfront), and
keep Canvas primary (without hijacking it with `readingTable`).

For viewer launch and `projects.toml`, see `docs/VIEWER-LAUNCH.md`.
For namesake topic folders, `drafts/`, excluded directories, and optional `locus-map.toml`, see
`docs/LOCAL-DOCUMENT.md`.
For choosing between `.locus-map.json` and visual-only `.excalidraw` charts, see
`skills/locus-map/references/visual-composition.md`.

## Choose the number of drafts

| Count | When to use | Typical scenario |
| --- | --- | --- |
| `0` (skip) | Layout and card schema are already agreed | Explicit C4 diagram, targeted chart, or revision of an existing map. Route directly to `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`. |
| `1` | One specific layout needs validation before filling data | Confirming one multi-column dummy template with slot provenance before scanning ~200 files. |
| `2` | Two layout archetypes compete | Compact side-by-side outliner vs. structured multi-column card grid (both `.locus-map.json`). |
| `3` (default) | Open layout choice for a multi-block report or overview | Three distinct Canvas layouts using the same dummy-template contract (e.g., WBS direction columns, compact status lists / foldable `readingTree`, and 4-column semantic grid with areas). |
| Explicit count | The user requests a number | Honor it; group comparisons for readability when useful. |

**Single-agent fallback:** when subagents are unavailable or disallowed, author the chosen number of candidates
sequentially in isolated subfolders under `TOPIC/drafts/VARIANT_SLUG/`, varying only open choices
(layout archetype, density or card treatment) rather than a cosmetic color swap.

## Annotated dummy-template rule (save tokens, show provenance)

During drafting, do **not** read hundreds of source files or replace the user's review with finished
data-dense dashboards unless the user explicitly asked for real slices:

1. **Label every slot with its contract:** on each card, branch, or section block, write
   `[What goes here ← source path or field · who/how fills it]` (plus at most 1 brief format hint),
   and attach the full slot specification in clickable Inspector Markdown under `materials/`.
2. **Preserve the spatial model:** keep requested axes, continuity and grouping. Side-by-side columns
   suit parallel categories when layout is open; their count follows the content, not the specimen.
   Let the canvas grow horizontally and vertically at reading scale.
3. **Always declare `page` on-canvas:** declare `page` (`title`, `eyebrow`) so every template opens
   flush in the unified viewer chrome without extra HTML heading shifts.
4. **Never substitute Canvas with `readingTable`:** `readingTable` defaults to `defaultMode: "table"`,
   which hides the Canvas behind a full-screen table. Do **not** add `readingTable` during drafting
   unless the user explicitly asks for a table-first view (if requested alongside a canvas, set
   `defaultMode: "canvas"` when Canvas should open first).

## Three structural divergence axes

Vary useful unresolved structural choices while keeping fixed requirements. Do not rotate, paginate
or fold an agreed layout to meet an axis quota. Keep interactive `.locus-map.json` by default:

| Axis | Contrasting choices |
| --- | --- |
| 1. Layout archetype | Multi-column WBS direction tree (`grid` columns + vertical chains) vs. compact side-by-side status lists / foldable `readingTree` vs. 4-column semantic grid with grouped `areas` (`editorial-v4`, `c4-reference-v1`; `c4-modern-v2` opt-in only) |
| 2. Visual density | Compact single-line pills/rows (`badge` rollups + status tones) vs. slim annotated cards vs. structured multi-slot cards with Inspector deep-dives |
| 3. Detail depth on click | Short inline slot note on card + full template Markdown checklist (inline `materials`) vs. linked subtopic drill-downs (`locus-map.toml` `[[links]]`) vs. foldable branch overview (`readingTree`) |

## Draft worker brief and budget

- Put each candidate in `TOPIC/drafts/VARIANT_SLUG/` with zero shared mutable files:
  - `VARIANT_SLUG.mjs` (or `.puml` / `.map.json`) — authored generator/source (auto-bound to **Source** in Zed)
  - `VARIANT_SLUG.locus-map.json` — built interactive map with descriptive `model.title` (never `draft.*`)
  - `VARIANT_SLUG.png` — inspected render
  - `materials/` — dummy Markdown slot contracts referenced inline by `VARIANT_SLUG.mjs` (skipped by library scan)
  - `artifacts/builds/1/` — build output directory (skipped by library scan; avoids `OUTPUT_EXISTS`)
- Pass the shared Framing Packet (verbatim request, audience, `outputLanguage`, `Must show`,
  `provided-facts`, `missing-or-unverified`), the assigned axes, and an anti-clone note.
- Keep drafts lean: 1–2 render passes, visible `DRAFT · CONCEPT` badge, and `[slot ← source]` / `[TBD]`
  tags. Avoid angle-bracket tokens, which trigger Draw `INVALID_TEXT` and R5–R7 HTML-tag checks.
- Omit `citations.json`, `--record-for`, and move/save/reopen checks during drafting.
- Inspect every `VARIANT_SLUG.png` directly before presenting it.

## Evidence firewall

1. Never cite any file under `drafts/` or `archive/` inside `facts.md`, `citations.json`,
   `sourceBindings`, or R4 `sources`, and never pass draft files or `chosen-direction.md` through
   `--snapshot-documents` or final inline `materials`.
2. Never rename or copy a draft `.locus-map.json` into the topic root as a finished deliverable.
3. On `skills/locus-map-research/SKILL.md`, keep draft artifacts out of R1–R5 source investigation;
   only R0 receives the verbatim request framing and R6 receives `chosen-direction.md`. In native
   Pi runs (`locus-map-compact`), restrict draft layout guidance to `duties: ["authorBuild"]`.
