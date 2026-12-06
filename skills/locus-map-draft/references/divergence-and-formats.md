# Divergence axes, draft formats, and Locus Map preview

Use this reference during `locus-map-draft` to pick the right number of variants, enforce real
structural diversity, preview drafts in Locus Map without polluting the main library, and preserve
the evidence boundary.

## Choose the number of drafts (N = 1..4)

| Count | When to use | Typical scenario |
| --- | --- | --- |
| `0` (skip) | Reader question and visual form are already clear | Explicit C4 diagram request, targeted chart, or feedback revision of an existing map. Route directly to `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`. |
| `1` | Structure is plausible, but layout density or framing needs quick validation | Confirming one non-standard board composition before collecting full details or running research. |
| `2` | Exactly one clear design trade-off competes | Process flow vs. metrics matrix, or single dense Draw canvas vs. connected Map graph with Inspector. |
| `3` (default) | Open-ended request with an understandable domain | Covers the main space cleanly: 1) flow or story, 2) measurements or comparison, 3) structure or decisions. |
| `4` (max) | Broad multi-faceted topic or explicit request for 4 options | Hard ceiling: more than four images overwhelm side-by-side comparison and strain local browser renders. |

**Single-agent fallback:** when subagents are unavailable or disallowed, keep the selected count N
(`1–4`, defaulting to `2–3` when the user did not request a specific number), generate the variants
sequentially in isolated subfolders, and check each new script against `session.md` so later
variants do not repeat earlier layouts.

## Four structural divergence axes

Do not ask multiple workers to "visualize X your own way" with identical prompts; that converges
on nearly identical box-and-arrow diagrams with cosmetic color differences. Design divergence upfront
by requiring every pair of concepts to differ on at least two structural axes:

| Axis | Contrasting choices |
| --- | --- |
| 1. Inference lens | Mechanism / flow ("how data moves") vs. comparison ("what improved and why") vs. chronology / causality ("what changed over time") vs. ownership / structure ("who owns what") |
| 2. Visual grammar | Quantitative chart or matrix (`heatmap`, `waterfall`, `line`, `scatter`, `quadrant`) vs. freeform board (`Scene`, `textBox`, frames) vs. connected card graph (`editorial-v4`, `c4-reference-v1`; `c4-modern-v2` opt-in only) vs. ordered interaction or timeline (`sequence`, `timeline`, `story-map`) |
| 3. Unit of meaning | Pipeline steps vs. hypotheses and findings vs. metric slices vs. software components or decisions |
| 4. Delivery surface & route | Self-contained `.excalidraw` visual via Draw (`locus-map`) vs. clickable `.locus-map.json` with Inspector reading materials vs. R0–R7 verified map (`locus-map-research`) |

### Worked example: four variants for an ML experiment

1. **Experiment discussion board** (`draft.mjs` → `.excalidraw`): left column holds hypothesis and
   success criteria; center shows slice behavior and anonymized error examples; right side frames
   competing explanations and next checks.
2. **Methodology verification map** (`draft.puml` / `draft.map.json` → `.locus-map.json`,
   `editorial-v4`): shows split → threshold tuning → evaluation with an explicit caveat on canvas,
   attaching LaTeX formulas, split dates, PNG figures, and static HTML reports in Inspector via
   `--details-files`.
3. **Metrics comparison canvas** (`draft.mjs` or `draft.puml` → `.excalidraw`): pairs headline
   deltas with a weekly trend and a slice `heatmap` or additive `waterfall`, composed with Draw and
   `embedSvg`.
4. **Topic index** (`draft.map.json` / `project.json` preview): splits overview from per-topic
   detail views when stakeholders revisit data, thresholds, and error slices independently.

## Draft worker brief and budget

- Put each worker in its own folder `vN-SLUG/` with zero shared mutable files.
- Export or build each render pass into a fresh `vN-SLUG/builds/PASS/` directory (`builds/` is
  skipped by library discovery and prevents `OUTPUT_EXISTS` / `OUTPUT_OVERLAPS_INPUT`), then copy
  the inspected scene/bundle and PNG to `vN-SLUG/draft.excalidraw` (or `vN-SLUG/draft.locus-map.json`)
  and `vN-SLUG/draft.png`.
- Pass the shared Framing Packet (verbatim request, audience, `outputLanguage`, `Must show`,
  `provided-facts`, `missing-or-unverified`), the assigned concept's four axes, and a short
  anti-clone list of the other concepts.
- Keep drafts lean: 5–10 core blocks, 1–2 render passes, visible `DRAFT · CONCEPT V1` (etc.) canvas
  badge, and `[example]` / `[TBD]` markers on unverified values. Avoid angle-bracket tokens, which
  trigger Draw `INVALID_TEXT` and R5–R7 HTML-tag checks.
- Inspect every `draft.png` directly before presenting it. If 1 of the N workers fails to render,
  present the completed drafts and report the failed concept separately rather than blocking.

## Format selection: Draw vs lightweight Map source

- **Draw (`draft.mjs` or `draft.puml`) → `draft.excalidraw` + `draft.png`**: resolve
  `@locus-forge/locus-draw/skill` via `drawSkillPath` from `"$MAP_BIN" doctor --json`. Read its
  `references/diagram-types.md`, `references/javascript-authoring.md`, and
  `references/javascript-layout.md`. Draw splits its 53 catalog categories across JS API
  (`heatmap`, `waterfall`, `radar`, `sankey`, custom `Scene` + `nodeCard` + `embedSvg`) and
  PlantUML transfer (`bar`, `line`, `scatter`, `quadrant`, `timeline`, `story-map`, etc.); follow
  the chosen catalog row's actual authoring language. Export into `vN-SLUG/builds/1/` and copy
  `scene.excalidraw` and `scene.png` to `vN-SLUG/draft.excalidraw` and `vN-SLUG/draft.png`.
- **Lightweight Map source (`"$MAP_BIN" build --source`) → `draft.locus-map.json` + `draft.png`**:
  produces a `semantic` card graph (`draft`, `claims: "unverified"`). Use `draft.puml` for standard
  cards, or schema-v1 `draft.map.json` when JSON-only features such as `readingTree` or
  `readingTable` (`docs/DIAGRAM-SOURCE.md`) are central. Build into `vN-SLUG/builds/1/`, then copy
  the bundle and PNG to `vN-SLUG/draft.locus-map.json` and `vN-SLUG/draft.png`. Omit
  `citations.json`, `--record-for`, and viewer move/save/reopen checks during drafting.
- **Current workspace limits (`docs/LOCAL-DOCUMENT.md`, `docs/VIEWER-LAUNCH.md`)**: `.excalidraw`
  sketches edit and save natively in workspace mode, but have no Inspector panel and cannot serve
  as `project.json` `↘` targets yet. Do not prototype a `sequence` or `component` research map
  with `build --source`; sketch its structure in Draw and note that full Inspector support uses
  `skills/locus-map-research/SKILL.md`.

## Preview drafts in Locus Map

Drafts under `artifacts/drafts/SESSION_ID/` are automatically excluded from normal library scans
because `artifacts/` is skipped (`docs/LOCAL-DOCUMENT.md`). To let the user inspect, pan, and
move components across both `.excalidraw` and `.locus-map.json` drafts in one viewer window without
touching `~/.locus-map/projects.toml` or port `8181`, write a hidden `.viewer.toml` inside the
session folder:

```toml
[[projects]]
name = "Drafts: TOPIC"
folder = "."
```

Launch with:

```sh
LOCUS_MAP_PROJECTS_FILE=DIR/artifacts/drafts/SESSION_ID/.viewer.toml \
  "$MAP_BIN" view --port 0
```

Because workspace registry mode enables sketch discovery alongside `.locus-map.json` bundles
(`docs/VIEWER-LAUNCH.md`) while skipping `builds/` subfolders, every `vN-SLUG/draft.*` appears once
in **Contents**. When a user edits a draft in the viewer:

- For a `.excalidraw` sketch, they click **Save drawing**; read back `vN-SLUG/draft.excalidraw` as
  layout guidance for the final build.
- For a `.locus-map.json` draft, they click **Save chain file**; read back
  `vN-SLUG/draft.locus-map.json` as layout guidance for the final build.

## Evidence firewall

1. Never cite any draft source, scene, or placeholder number inside `facts.md`, `citations.json`,
   `sourceBindings`, or R4 `sources`, and never pass draft files or `chosen-direction.md` through
   `--snapshot-documents` or final `--details-files`.
2. Never rename or copy a draft `.locus-map.json` into the topic root as a finished deliverable.
3. On `skills/locus-map-research/SKILL.md`, keep draft artifacts out of R1–R5 source investigation;
   only R0 receives the verbatim request framing and R6 receives `chosen-direction.md`. In native
   Pi runs (`locus-map-compact`), restrict any draft layout guidance to `duties: ["authorBuild"]`
   so `researchAuthor` stays unbiased.
