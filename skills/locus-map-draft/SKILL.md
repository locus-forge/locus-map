---
name: locus-map-draft
description: "Explore 1–4 empty visual design sketches for an open diagram request. Confirm style before Phase 2 breakdown and hand off without data loss."
---

# locus-map-draft

Choose a visual form using empty field roles. Keep the actual scope with the full author.
Set `MAP_BIN=locus-map` or use an absolute executable path before changing folders.
Resolve `productRoot` and `drawSkillPath` from `"$MAP_BIN" doctor --json` even on exit 2. Check `buildReady` and `viewReady` separately.
Resolve all four Draw guides against `drawSkillPath`. Read `./references/explanations/index.md` first, then
`./references/composition-types/compare-variants.md`, `./references/composition-types/index.md`, and `./references/diagrams-js/authoring.md`.
Only parallelize variants when authorized. Follow series planning in `skills/locus-map/SKILL.md`.
See [divergence axes and reusable sketch brief](references/divergence-and-formats.md).

Viewer launch, `~/.locus-map/projects.toml`, and `:8181` reuse are owned by `docs/VIEWER-LAUNCH.md`.
Namesake topic folders, `drafts/`, excluded folders, and optional `locus-map.toml` are owned by `docs/LOCAL-DOCUMENT.md`.

## 0. Decide whether Phase 1 drafting applies

- **Skip drafting (default tracks):** standard C4 with a settled form, step-by-step code workflows with
  fixed card anatomy, local task lists (`--tasks-dir`), or targeted revisions. Route directly to
  `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`.
- **Use Phase 1 drafting (custom / open / analytical tracks):** experiment summaries, catalogs,
  matrices, research overviews, inventories, or any topic with an open visual form — never assume boxes-and-arrows.

## 1. Frame the need and preserve owner requirements

Record the verbatim request, `reader-question`, `audience`, `outputLanguage`, output format, explicit
owner requirements, `Must show`, spatial rules, and open visual choices in
`TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/session.md`
(or `~/.locus-map/maps/TOPIC/artifacts/drafts/SESSION_ID/session.md` without a project folder).
Reuse `skills/locus-map/references/01-context/orientation.md` or frame the working prompt here.
Use permitted repository reading to identify useful forms. Keep the source material out of the sketch.
Ask about gaps only when they change the visual choice.

## 2. Assign an empty sketch

Use the [reusable brief](references/divergence-and-formats.md#reusable-design-sketch-executor-brief)
for every design sketch, including your own. Translate the visible “Design sketch” marker and empty
roles into `outputLanguage`. Separate the number of alternatives (normally 1–4) from the 2–4 empty
units showing a pattern within each one. Use an ellipsis for additional repetitions. Honor explicit variant counts.
Preserve explicit user requirements. Choosing style leaves the content, order, depth and volume open.
Show the [specific layout](references/divergence-and-formats.md#show-what-the-reader-will-get).
Name the entity and purpose of each field. Show the real reading direction and repeat the chosen unit.

## 3. Author `.locus-map.json` (`draw-scene-v1`) or `.excalidraw` sketches and inspect PNGs

Place active sketches under `TARGET_PROJECT/.locus-map/TOPIC/drafts/VARIANT_SLUG/` (never inside
`artifacts/` or using generic `draft.*` filenames):
- **Interactive sketch (default):** author `VARIANT_SLUG.mjs` (`{ profile: "draw-scene-v1", id, title, scene, nodes }`
  or neutral card source) with a localized `Design sketch` marker. The builder reports `claims: "unverified"` in `check.json`.
  Draw the title in custom scenes; declare `page` only for card profiles. Build into `artifacts/builds/1`
  (fresh number per run) via `"$MAP_BIN" build --source VARIANT_SLUG.mjs --out-dir artifacts/builds/1`
  (`--single-screen` for fixed export). Inspect the PNG and `check.json`. Copy `pngPath` to `VARIANT_SLUG.png`
  on `published`, or compare a candidate first (`skills/locus-map/references/01-context/folder.md`).
- **Visual-only board:** export charts (`heatmap`, `waterfall`, `radar`, `sankey`) via Draw to
  `VARIANT_SLUG/artifacts/builds/1/` and publish `VARIANT_SLUG.excalidraw` via `"$MAP_BIN" sketch publish`
  with `VARIANT_SLUG.png`.
- Keep angle-bracket markup tokens out of diagram text (they fail Draw `INVALID_TEXT`).

## 4. Preview in Locus Map and gather feedback

State full intended scope, sketch omissions, and count variants separately from empty sample units.
Explain what a row, card or branch represents and where another one goes. Selecting a table keeps
its field columns. The number of sample rows or horizontally repeated cards never limits real items.
Show every `VARIANT_SLUG.png` inline beside a compact comparison table (visual form, footprint, what
it reveals best, empty field roles, target Phase 2 route). Preview on `:8181` (`docs/VIEWER-LAUNCH.md`):
- Registered project with `8181` running: run `"$MAP_BIN" view` from `TARGET_PROJECT`, open its private
  address, click **Refresh library**, and open the sketch in **Contents** (read-only URL:
  `http://127.0.0.1:8181/?cwd=TARGET_PROJECT&map=TOPIC/drafts/VARIANT_SLUG/VARIANT_SLUG.locus-map.json`).
- Unregistered project: suggest `[[projects]]` in `~/.locus-map/projects.toml` or run `"$MAP_BIN" view --local`.

Ask which visual direction (or combination) to lock before starting Phase 2.

## 5. Lock direction and enter Phase 2 without extra approval gates

Save approved visual style, explicit owner requirements, and the Phase 2 no-data-loss checklist in
`TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/chosen-direction.md` using
[chosen-direction handoff template](assets/chosen-direction.md). Move `TOPIC/drafts/` to
`TOPIC/archive/drafts/` after final delivery.

**R1–R5 firewall and real-map boundary:** design sketches express visual style only. Never cite
`drafts/` or `archive/` in `facts.md`, `citations.json`, `sourceBindings`, `--snapshot-documents`,
or final `materials`, and never promote or fill a sketch in place as the real final map. Author the
real final map separately from grounded Phase 2 sources.

**Phase 2 pre-layout breakdown and delivery:** before laying out the final map, show the source-backed list of
items and subitems, outputs, alternatives, dependencies, parallel work, gaps and exclusions. Use “Show the full breakdown” in
`skills/locus-map/references/04-author/grounding.md`. Populate the real map from full sources without
dropping facts or verbatim identifiers. Check both coverage and visual correspondence. Repeat units,
adjust spacing or grow the canvas freely. Get agreement before switching the chosen form.
- **Interactive semantic map (`.locus-map.json` / `draw-scene-v1`):** author `TOPIC/TOPIC.mjs` via
  `skills/locus-map/SKILL.md` with grounded data, `details`, `materials`, `sources`, and `[[links]]`.
- **Visual-only Draw board (`.excalidraw`):** author via `skills/locus-map/references/02-choice/visual-composition.md`.
- **Verified research (`skills/locus-map-research/SKILL.md`):** pass verbatim framing to R0, withhold
  drafts and `chosen-direction.md` from R1–R5, supply `chosen-direction.md` only at R6 outside Pi,
  and in Pi restrict layout guidance to `authorBuild` after R7.
