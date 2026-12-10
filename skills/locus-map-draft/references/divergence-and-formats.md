# Divergence axes and descriptive templates (Phase 1)

Use this reference during `locus-map-draft` to produce genuinely contrasting visual forms via
`@locus-forge/locus-draw` (aligned with Draw's `references/explore-variants.md`), keep Phase 1 fast
and lightweight (no deep repo scan), and establish a clear slot contract for Phase 2 grounding.

For viewer launch and `projects.toml`, see `docs/VIEWER-LAUNCH.md`.
For namesake topic folders, `drafts/`, excluded directories, and optional `locus-map.toml`, see
`docs/LOCAL-DOCUMENT.md`.
For routing between default tracks and custom/analytical tracks, see
`skills/locus-map/references/visual-composition.md`.
For neutral-base color discipline, slot limits, and engineering naming, see
`skills/locus-map-primitives/references/card-presentation.md`.

## Choose the number of Phase 1 templates

| Count | When to use | Typical scenario |
| --- | --- | --- |
| `0` (skip) | Default track with fixed visual form | Standard C4 architecture (`c4-reference-v1`), step-by-step code workflow, `--tasks-dir`, or targeted revision. Route directly to `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`. |
| `1` | One custom layout needs quick confirmation before full data extraction | Confirming one descriptive template and its slot provenance before reading ~200 files. |
| `2` | Two genuinely different visual forms compete | Open-leaf hierarchy tree vs. minimalist analytical cards with `insetPanel` metric rows. |
| `3–4` (open analytical default) | Open visual form for an experiment overview, catalog, or comparison | Contrasting Draw forms: (1) `open-leaf` horizontal tree, (2) `wbsTree` columns + status dots, (3) `windowFrame` + `indentedTree` + `calloutRail`, (4) minimalist analytical cards (`insetPanel` / `keyValueRow` / `segmentBar`). |
| Explicit count | The user requests a specific number | Honor it; group comparisons clearly. |

**Single-agent fallback:** when subagents are unavailable or disallowed, author the chosen candidates
sequentially in isolated subfolders under `TOPIC/drafts/VARIANT_SLUG/`, varying real visual form
rather than swapping colors or reordering identical cards.

## Descriptive template rule (save tokens, lock structure before data)

During Phase 1, do **not** read hundreds of source files or dump finished dense dashboards unless the
user explicitly supplied real slices to preview:

1. **Label every slot with its contract:** show where the title, technical scope, structured metric
   rows, status marker, and real connections (if any) belong, using `[What goes here ← source path or
   field · who/how populates it]` (plus at most one short format example).
2. **Neutral canvas and calm color:** default to a clean white/neutral surface with thin neutral
   borders (`#cbd5e1` / `#e2e8f0`). Use color sparingly on at most 1–2 real semantic highlights (for
   example, active pivot or open blocker) or tiny status dots/pills — never flood a draft with red
   (`negative`) or amber (`caution`) cards. Closed research branches (`no_candidate`, `closed`) stay
   neutral.
3. **No invented arrows:** if the topic is a catalog, taxonomy, or comparison matrix, do NOT connect
   every card to a summary block with synthetic arrows (`"36 cards -> Verdict"`). Draw arrows only for
   real causal dependencies, pivots, or handoffs.
4. **Clear engineering naming:** keep technical specifics (`M5/H1/D1`, `Ridge`, `CatBoost`, `Kronos`,
   `SMA`) visible, spell out ambiguous nouns (e.g., forecast target vs realized outcome), and keep
   opaque internal ticket/wave codes out of titles unless defined in context.
5. **Preserve the spatial model:** keep requested axes, continuity and grouping. Let the canvas grow
   at reading scale rather than shrinking everything into unreadable postage stamps.
6. **Keep Canvas primary:** do NOT enable `readingTable` during drafting unless the user explicitly
   asked for a table-first view (if requested alongside a canvas, set `defaultMode: "canvas"` when
   Canvas should open first).
7. **Always declare `page` on `.locus-map.json` candidates:** include `page` (`title`, `eyebrow`) so
   interactive `.locus-map.json` drafts open flush in the unified viewer chrome.

## Visual-form divergence axes (Draw-first, not box-grid clones)

Vary unresolved **visual form** while keeping fixed requirements unchanged. Do not generate 3 copies
of the same `editorial-v5` card grid with different column counts:

| Axis | Contrasting choices |
| --- | --- |
| 1. Visual form (primary) | **Open-leaf tree** (`layout.horizontalTree`, `nodeStyle: "open-leaf"`, borderless leaves) vs. **WBS columns** (`layout.wbsTree`, vertical spines + status dots + bottom-corridor cross-links) vs. **Windowed registry + walkthrough rail** (`layout.windowFrame` + `layout.indentedTree` + `layout.calloutRail`) vs. **Minimalist analytical cards** (white cards, thin border, corner status chip, `insetPanel` + `keyValueRow` + `segmentBar`, 1–2 accents) vs. **Chart / matrix board** (`heatmap`, `bar`, `line`, `waterfall`, `quadrant`, table) vs. **Recommended card grids** (`editorial-v5`/`editorial-v4`, `c4-reference-v1`; `c4-modern-v2` opt-in only) |
| 2. Visual weight & density | Borderless single-line tree leaves + subtle branch tint vs. compact dot-status WBS items vs. structured 2–3 slot analytical cards (`Title + meta`, `insetPanel` metric split, 1-line takeaway) |
| 3. Detail & click contract | Interactive `draw-scene-v1` `.locus-map.json` (custom Draw `Scene` + bound clickable blocks, inline `materials`, `sources`, `readingTable`, `[[links]]`) vs. card-profile `.locus-map.json` (foldable `readingTree`, `[[links]]`) vs. purely visual-only Draw board (`.excalidraw`) |

Card profiles are **recommendations for common scenarios, not a ceiling**: any draft built on `locus-draw` `Scene` primitives (`draw-scene-v1`) compiles into an interactive `.locus-map.json` immediately and carries forward to Phase 2 by attaching real metadata/details to its bound elements — without rewriting into boxed cards.

## Draft worker brief and budget

- Put each candidate in `TOPIC/drafts/VARIANT_SLUG/` with zero shared mutable files:
  - **For Draw `.excalidraw` candidates (primary Phase 1 route):**
    - `VARIANT_SLUG.mjs` — Draw JS authoring script (`@locus-forge/locus-draw`, `inspectSceneQuality`)
    - `VARIANT_SLUG.excalidraw` — published via `locus-map sketch publish` (natively viewable in `:8181`)
    - `VARIANT_SLUG.png` — inspected render
    - `artifacts/builds/1/` — raw Draw export + `diagnostics.json` (skipped by library scan)
  - **For `.locus-map.json` candidates (when testing interactive Inspector / `readingTree` / `[[links]]`):**
    - `VARIANT_SLUG.mjs` (or `.puml` / `.map.json`) — authored source (auto-bound to **Source** in Zed)
    - `VARIANT_SLUG.locus-map.json` — built interactive map with descriptive `model.title` (never `draft.*`)
    - `VARIANT_SLUG.png` — inspected render
    - `materials/` — dummy Markdown slot contracts referenced inline by `VARIANT_SLUG.mjs`
    - `artifacts/builds/1/` — build output + `check.json` (skipped by library scan)
- Pass the shared Framing Packet (verbatim request, audience, `outputLanguage`, `Must show`,
  `provided-facts`, `missing-or-unverified`), the assigned visual form, and an anti-clone note.
- Keep drafts lean: 1–2 render passes, calm neutral palette, visible `DRAFT · CONCEPT` marker where
  helpful, and `[slot ← source]` / `[TBD]` tags. Never use angle-bracket markup tokens, which trigger
  Draw `INVALID_TEXT` and R5–R7 HTML-tag checks.
- Omit `citations.json`, `--record-for`, and move/save/reopen checks during Phase 1 drafting.
- Inspect every `VARIANT_SLUG.png` directly before presenting the side-by-side comparison.

## Evidence firewall and Phase 2 no-data-loss handoff

1. Never cite any file under `drafts/` or `archive/` inside `facts.md`, `citations.json`,
   `sourceBindings`, or R4 `sources`, and never pass draft files or `chosen-direction.md` through
   `--snapshot-documents` or final inline `materials`.
2. Never rename or copy a Phase 1 draft file into the topic root as a finished deliverable.
3. In `chosen-direction.md`, list every required data dimension (metrics, formulas, comparators,
   constraints, technical identifiers, source paths, and click-detail destinations) so Phase 2
   populates the approved visual form with complete, grounded substance and zero silent omissions.
4. On `skills/locus-map-research/SKILL.md`, keep draft artifacts out of R1–R5 source investigation;
   only R0 receives the verbatim request framing and R6 receives `chosen-direction.md`. In native
   Pi runs (`locus-map-compact`), restrict draft layout guidance to `duties: ["authorBuild"]`.
