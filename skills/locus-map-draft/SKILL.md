---
name: locus-map-draft
description: "Formalizes an open-ended visual request, builds 1–3 annotated dummy templates (wireframe + source contract) as interactive .locus-map.json canvases for early layout feedback, and routes the approved format onward."
---

# locus-map-draft

Agree on visual structure and field provenance in Locus Map before full research or delivery.
Use `locus-map` (`MAP_BIN`), `npx @locus-forge/locus-map`, or checkout `scripts/locus-map.mjs`.
Resolve `productRoot` and `drawSkillPath` from `"$MAP_BIN" doctor --json`.
This skill grants no agent-launch authority. When the host permits subagents, run 1–3 draft workers
in parallel; otherwise author sequentially, guided by
[divergence axes and dummy templates](references/divergence-and-formats.md).

Viewer launch, `~/.locus-map/projects.toml`, and `:8181` reuse are owned by `docs/VIEWER-LAUNCH.md`.
Nested topic folders, `drafts/`, excluded build folders, and optional `topic.json` are owned by
`docs/LOCAL-DOCUMENT.md`.

## 0. Decide whether drafting helps

Skip drafting when layout and visual form are already fixed: route directly to
`skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`.
Use `locus-map-draft` when the layout is open (e.g., an ML overview, multi-direction board, or
hierarchy), competing Canvas compositions fit, or the user wants dummy templates first.

## 1. Formalize framing without scanning the full repo

Record the verbatim request, `reader-question`, `audience`, `outputLanguage`, `Must show`, spatial requirements from any sketch within `Must show`, known
`provided-facts`, and template slots (`missing-or-unverified`) in
`TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/session.md` (or
`~/.locus-map/maps/TOPIC/artifacts/drafts/SESSION_ID/session.md` when no project directory is given).
**Save tokens:** do NOT read hundreds of cards or code files during drafting; read at most top-level
entry docs or ask only about unknowns that materially change the template layout.

## 2. Design 1–3 annotated dummy templates

Pick 1–3 Canvas candidates (`1` to validate one layout, `2` for a focused trade-off, `3` for a genuinely open comparison; honor an explicit count)
using [divergence axes and dummy templates](references/divergence-and-formats.md).
**Dummy-template rule (wireframe + source contract):** annotate each card/section slot with
**what goes there**, **where it comes from (`source`)**, **who/how populates it**, and **what opens
on click** (keep at most one short format example). Do NOT dump real tables or long prose on drafts.
Do NOT enable `readingTable` unless a table view was explicitly asked: keep Canvas as the primary
surface. Vary only choices the user left open; differences may be density or card treatment within a fixed spatial model.

## 3. Author interactive `.locus-map.json` drafts and inspect PNGs

Place active drafts under `TARGET_PROJECT/.locus-map/TOPIC/drafts/VARIANT_SLUG/` (never inside
`artifacts/` and never using generic `draft.*` filenames):

- **Default format (`.locus-map.json`):** author `VARIANT_SLUG.mjs` (or `.puml` / `.map.json`)
  generating a schema-v1 map with `claims: "unverified"`, a descriptive `model.title`, `page`
  declared on-canvas, visible `DRAFT · CONCEPT` badge, and `--details-files` dummy Markdown slot
  contracts under `VARIANT_SLUG/materials/`. Build into `VARIANT_SLUG/builds/1/` (skipped by
  library scans), visually inspect the PNG, and copy the bundle and PNG to
  `VARIANT_SLUG/VARIANT_SLUG.locus-map.json` and `VARIANT_SLUG/VARIANT_SLUG.png`.
  Keeping `VARIANT_SLUG.mjs` beside the bundle automatically enables **Source** (`Open source in Zed`).
- **Explicit visual-only chart exception (`.excalidraw`):** use Draw → `VARIANT_SLUG.excalidraw`
  only when the user explicitly requests a non-semantic chart board (`heatmap`, `waterfall`, `radar`,
  `sankey`) with no clickable Inspector cards.
- Add an optional `TARGET_PROJECT/.locus-map/TOPIC/topic.json` (e.g., `{ "version": 1, "title": "..." }`)
  and optional `drafts/topic.json` (`order`) if you want a custom topic title or fixed variant order.
- Use `[slot ← source]` / `[TBD]` tags (never angle-bracket tags, which fail `INVALID_TEXT`).

## 4. Preview in Locus Map and gather feedback

Show every `VARIANT_SLUG.png` inline beside a short trade-off table (Canvas layout, density,
click-detail contract, and target route).

Preview through the standard workspace viewer on `8181` (never create `.viewer.toml` and never pass
`LOCUS_MAP_PROJECTS_FILE` or `--port 0`; see `docs/VIEWER-LAUNCH.md`):
- If `TARGET_PROJECT` is registered in `~/.locus-map/projects.toml` and `8181` is running, open
  `http://127.0.0.1:8181/?cwd=TARGET_PROJECT&map=TOPIC/drafts/VARIANT_SLUG/VARIANT_SLUG.locus-map.json`
  (or click **Refresh library**).
- If `TARGET_PROJECT` is unregistered, either suggest adding its `[[projects]]` stanza to
  `~/.locus-map/projects.toml` or run `locus-map view TOPIC` / `locus-map view --local`.

Ask which template (or component combination) to lock before filling real repository data.

## 5. Lock the visual reference and route onward

Save the approved composition, slot contracts, and grounding checklist in
`TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/chosen-direction.md` using the
[chosen-direction handoff template](assets/chosen-direction.md). Once the final map is delivered,
move `TARGET_PROJECT/.locus-map/TOPIC/drafts/` to `TARGET_PROJECT/.locus-map/TOPIC/archive/drafts/`
so finished topics stay clean in **Contents**.

**Evidence firewall:** dummy templates express visual structure only. Never cite any file under
`drafts/` or `archive/` in `facts.md`, `citations.json`, `sourceBindings`, `--snapshot-documents`,
or final `--details-files`, and never promote a draft directly as a verified map.

Route the approved template into the matching downstream flow (full repo reading happens here):
- **Interactive semantic map (`.locus-map.json`):** populate via `skills/locus-map/SKILL.md` (`source`).
- **Explicit Draw chart visual (`.excalidraw`):** populate via `skills/locus-map/SKILL.md`.
- **Verified source-backed research (`skills/locus-map-research/SKILL.md`):** pass verbatim framing
  to R0, withhold drafts from R1–R5, and supply `chosen-direction.md` only at R6 (`duties: ["authorBuild"]`).
