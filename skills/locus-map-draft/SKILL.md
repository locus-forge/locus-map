---
name: locus-map-draft
description: "Explore 1–4 visual alternatives for an open diagram request. Confirm the form before detailed research and hand off the chosen design without data loss."
---

# locus-map-draft

Compare Draw scenes or card profiles. Carry the chosen form into Phase 2.
Set `MAP_BIN=locus-map` or use an absolute executable path before changing folders.
Resolve `productRoot` and `drawSkillPath` from `"$MAP_BIN" doctor --json` even on exit 2. Check `buildReady` and `viewReady` separately.
Resolve Draw’s `references/explanations/index.md` against the `drawSkillPath` URL. Keep the reader’s question, output format and visual forms independent.
Before drafting, read `references/composition-types/compare-variants.md`, `references/composition-types/index.md` and `references/diagrams-js/authoring.md`.
This skill grants no agent-launch authority. When the host permits subagents, run draft workers
in parallel; otherwise author sequentially, guided by
[divergence axes and dummy templates](references/divergence-and-formats.md).

Viewer launch, `~/.locus-map/projects.toml`, and `:8181` reuse are owned by `docs/VIEWER-LAUNCH.md`.
Namesake topic folders, `drafts/`, excluded folders, and optional `locus-map.toml` are owned by `docs/LOCAL-DOCUMENT.md`.

## 0. Decide whether Phase 1 drafting applies

- **Skip drafting (default tracks):** standard C4 views with a settled form, step-by-step code
  workflows/pipelines with fixed card anatomy, local task lists (`--tasks-dir`), or targeted revisions.
  Route directly to `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`.
- **Use Phase 1 drafting (custom / open / analytical tracks):** experiment summaries, catalogs,
  comparison matrices, research overviews, multi-stream inventories, or any topic where the right
  visual form is not obvious — and never assume the answer must be a boxes-and-arrows graph.

## 1. Frame the reader need without scanning the full repo

Record the verbatim request, `reader-question`, `audience`, `outputLanguage`, output format, composition, `Must show`, spatial
requirements from any sketch within `Must show`, known `provided-facts`, and template slots
(`missing-or-unverified`) in `TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/session.md`
(or `~/.locus-map/maps/TOPIC/artifacts/drafts/SESSION_ID/session.md` when no project directory is given).
Reuse the working prompt from `skills/locus-map/references/01-context/orientation.md` or frame one here.
Read only entry docs in Phase 1. Ask about gaps only when they change the choice. For “How does it work?”, preserve structure and a change path.

## 2. Design 1–4 visually distinct descriptive templates

Pick 1–4 genuinely contrasting visual forms (`1` to validate one concept, `2` for a focused trade-off,
`3–4` for an open analytical/catalog comparison; honor an explicit count) using
[divergence axes and dummy templates](references/divergence-and-formats.md).
- **Vary the composition.** Preserve explicit notation and style requests. Explore alternatives with the **Locus Draw JS API**
  (`open-leaf` horizontal tree, `wbsTree` columns with status dots, `windowFrame` + `indentedTree` +
  `calloutRail`, minimalist analytical cards using `insetPanel` + `keyValueRow` + `segmentBar`,
  matrices/tables, or charts). Different column counts alone do not demonstrate distinct forms.
- **Descriptive slot contract:** show *what sits where* — `[Title]`, `[Slot ← source]`, clean status
  marker (dot or subtle corner pill on a neutral base — no red/amber traffic-light fills), and
  connections **only where a real dependency exists**.
- **Clear engineering naming:** preserve concrete technical terms (`M5/H1/D1`, `Ridge`, `CatBoost`,
  `Kronos`, `SMA`), state role/meaning explicitly, and keep opaque ticket codes out of titles; follow
  `skills/locus-map-primitives/references/card-presentation.md`.

## 3. Author interactive `.locus-map.json` (`draw-scene-v1`) or `.excalidraw` drafts and inspect PNGs

Place active drafts under `TARGET_PROJECT/.locus-map/TOPIC/drafts/VARIANT_SLUG/` (never inside `artifacts/`
and never using generic `draft.*` filenames):

- **Interactive map (default):** author `VARIANT_SLUG.mjs`
  returning a custom `@locus-forge/locus-draw` `Scene` (`{ profile: "draw-scene-v1", id, title, scene, nodes }`) or a
  neutral card source. Set a descriptive `title`, mark `DRAFT · CONCEPT` and describe slots inline. Draw the title in a custom scene.
  For card profiles, declare `page`. Source builds keep `claims: "unverified"`.
  In the variant folder create `artifacts/builds/`. Use a fresh number for each build.
  Run `"$MAP_BIN" build --source VARIANT_SLUG.mjs --out-dir artifacts/builds/1`. For panning add `--multi-screen`. Inspect the PNG and `check.json`.
  For `publication: published`, copy the reported `pngPath` to `VARIANT_SLUG.png` beside the source and document.
  For a candidate, preserve the current files and compare before replacement (see `skills/locus-map/references/01-context/folder.md`).
- **Visual-only board:** when comparing charts (`heatmap`, `waterfall`,
  `radar`, `sankey`) without Inspector cards, export via Draw to `VARIANT_SLUG/artifacts/builds/1/` and
  publish `VARIANT_SLUG/VARIANT_SLUG.excalidraw` via `"$MAP_BIN" sketch publish` alongside `VARIANT_SLUG.png`.
- Use `[slot ← source]` / `[TBD]` tags (never angle-bracket markup tokens, which fail `INVALID_TEXT`).

## 4. Preview in Locus Map and gather feedback

Show the full scope and template omissions. Count alternatives separately from sample elements.
Show every `VARIANT_SLUG.png` inline beside a compact comparison table (visual form, footprint, what
it reveals best, slot/detail contract, and target Phase 2 route).
Preview through the standard workspace viewer on `8181` (see `docs/VIEWER-LAUNCH.md`):
- Registered project with `8181` running: run `"$MAP_BIN" view` from `TARGET_PROJECT` and open its private address for project tabs and Zed.
  Use **Refresh library** and select the draft in **Contents**. For a read-only link to that draft use
  `http://127.0.0.1:8181/?cwd=TARGET_PROJECT&map=TOPIC/drafts/VARIANT_SLUG/VARIANT_SLUG.locus-map.json`
  (or `.excalidraw`).
- Unregistered project: suggest `[[projects]]` in `~/.locus-map/projects.toml` or run `"$MAP_BIN" view --local`.

Ask which template (or combination of components) to lock before starting Phase 2 data grounding.

## 5. Lock Phase 2 no-data-loss handoff and route onward

Save the approved visual direction, slot contracts, and mandatory **Phase 2 grounding & no-data-loss
checklist** in `TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/chosen-direction.md` using
[chosen-direction handoff template](assets/chosen-direction.md). After delivering the final map, move
`TOPIC/drafts/` to `TOPIC/archive/drafts/` so finished topics stay clean in **Contents**.

**Evidence firewall:** drafts express visual structure only. Never cite any file under `drafts/` or
`archive/` in `facts.md`, `citations.json`, `sourceBindings`, `--snapshot-documents`, or final
`materials`, and never promote a draft directly as a verified map.

Route into **Phase 2 (full repo reading and complete data population without dropping real facts,
metrics, formulas, or sources)**:
- **Interactive semantic map (`.locus-map.json`, including custom `draw-scene-v1` scenes):** populate the
  approved composition directly in `TOPIC/TOPIC.mjs` via `skills/locus-map/SKILL.md` by filling real data
  and attaching metadata (`details`, `materials`, `sources`, `[[links]]`) — without
  rewriting a chosen `locus-draw` `Scene` into card boxes.
- **Visual-only Draw board (`.excalidraw`):** populate via `skills/locus-map/SKILL.md` (`skills/locus-map/references/02-choice/visual-composition.md`).
- **Verified source-backed research (`skills/locus-map-research/SKILL.md`):** pass verbatim framing
  to R0, withhold drafts from R1–R5, and supply `chosen-direction.md` only at R6 (`duties: ["authorBuild"]`).
