---
name: locus-map-draft
description: "Formalizes an open-ended visual request, builds 1–4 quick draft variants in Locus Map for early component feedback, and hands the chosen visual reference off to authoring or research."
---

# locus-map-draft

Explore visual structure and component composition in Locus Map before full research or delivery.
Use `locus-map` (`MAP_BIN`), `npx @locus-forge/locus-map`, or checkout `scripts/locus-map.mjs`.
Resolve `productRoot` and `drawSkillPath` from `"$MAP_BIN" doctor --json`.
This skill grants no agent-launch authority. When the host permits subagents, run 1–4 draft workers
in parallel; otherwise author the selected variants sequentially, guided by
[divergence axes and draft formats](references/divergence-and-formats.md).

## 0. Decide whether drafting helps

Skip drafting when the reader question and visual form are already clear: route directly to
`skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`.
Use `locus-map-draft` when the request is open-ended (such as an ML experiment, comparison, or
problem breakdown), competing visual forms fit, or the user wants to review quick drafts first.

## 1. Formalize the problem and request

Record the verbatim request, `reader-question`, `audience`, `outputLanguage`, `Must show`, known
`provided-facts`, and unverified placeholder zones (`missing-or-unverified`) in
`TARGET_PROJECT/.locus-map/TOPIC/artifacts/drafts/SESSION_ID/session.md` (or
`~/.locus-map/maps/.drafts/SESSION_ID/session.md` when no project directory is given).
Ask only about unknowns that materially change the candidate structures.
If source files exist, only the coordinator runs one light intake scan so workers do not re-read
the repository repeatedly.

## 2. Design 1–4 structural variants

Pick 1–4 variants (`1` to validate a single complex layout, `2` for a binary trade-off, `3`
default for open problems, `4` maximum) using
[divergence axes and draft formats](references/divergence-and-formats.md).
Design divergence before writing scripts: every variant must differ on at least two structural
axes (inference lens, visual grammar, unit of meaning, or delivery format), never cosmetic color
swaps.

## 3. Author quick drafts and inspect PNGs

Put each variant in an isolated directory `v1-SLUG/` .. `vN-SLUG/` with its authored source
(`draft.mjs`, `draft.puml`, or schema-v1 `draft.map.json`), editable output, `draft.png`, and a
short `summary.md`. Build or export each pass into `vN-SLUG/builds/PASS/` (skipped by library scans
and avoiding `OUTPUT_EXISTS`), then copy the inspected output to `vN-SLUG/draft.excalidraw` (or
`vN-SLUG/draft.locus-map.json`) and `vN-SLUG/draft.png`.

- **Draw (`draft.mjs` or `draft.puml`) → `draft.excalidraw` + `draft.png`:** default for charts,
  matrices, freeform notes, analytical or ML experiment boards, and prototypes across Draw's 53
  catalog genres resolved from `drawSkillPath`.
- **Lightweight Map source (`"$MAP_BIN" build --source`) → `draft.locus-map.json` + `draft.png`:**
  use when clickable Inspector cards, `--details-files` reading materials, a foldable
  `readingTree`, or `readingTable` (via schema-v1 `draft.map.json`) are central to the concept.

Keep drafts fast and scannable: 5–10 core blocks, at most 1–2 render passes, a visible canvas
marker (`DRAFT · CONCEPT V1` in `outputLanguage`), and `[example]` / `[TBD]` tags on unverified
placeholders (avoid angle-bracket tags, which trigger Draw `INVALID_TEXT`). Visually inspect every
`draft.png` before presenting it.

## 4. Review drafts in Locus Map and gather feedback

Show every rendered `draft.png` inline where the chat supports images, alongside a short trade-off
table (what stays visible on canvas, what moves to cards/reports, what is lost, and target route).
Preview all drafts together in Locus Map (`artifacts/` stays hidden from normal library scans; see
`docs/LOCAL-DOCUMENT.md` and
[previewing drafts in Locus Map](references/divergence-and-formats.md#preview-drafts-in-locus-map)):

```sh
LOCUS_MAP_PROJECTS_FILE=DIR/artifacts/drafts/SESSION_ID/.viewer.toml \
  "$MAP_BIN" view --port 0
```

Collect feedback on which variant or specific components to keep, drop, or combine.

## 5. Lock the visual reference and route onward

Save the chosen composition, component feedback, and grounding checklist in `chosen-direction.md`
using the [chosen-direction handoff template](assets/chosen-direction.md).
**Evidence firewall:** drafts express visual intent only. Never cite draft files in `facts.md`,
`citations.json`, `sourceBindings`, `--snapshot-documents`, or final `--details-files`, and never
promote a draft directly as a verified map.

Route the approved reference into the matching downstream flow (verified architecture review is one
branch, not mandatory):

- **Draw-authored visual in Locus Map (`.mjs`/`.puml` → `.excalidraw`):** replace placeholders with
  real data, charts, and copy via `skills/locus-map/SKILL.md` and deliver into `.locus-map/TOPIC/`.
- **Connected semantic map (`.locus-map.json`):** continue in `skills/locus-map/SKILL.md`
  (`source` route), transferring `Request (verbatim)`, `Must show`, `View choice`, and
  `Orientation` into `artifacts/handoff.md` and verifying every claim against real sources.
- **Verified source-backed research (`skills/locus-map-research/SKILL.md`):** pass only the
  verbatim framing into R0; withhold draft layouts from R1–R5 to avoid confirmation bias; supply
  `chosen-direction.md` at R6 (or only `duties: ["authorBuild"]` in Pi). If real sources contradict
  the draft layout, sources prevail and return the conflict to the user.
