# Two-step component checkpoint (outside Pi duties)

Complete this two-step gate before authoring full diagrams whenever an interactive request risks style, card-anatomy, or diagram-type mismatch. Autonomous Pi duties (`authorBuild` and R0–R7) keep their own `Narrative Decision` and review gates and do not pause for this checkpoint.

## When this checkpoint is mandatory

Require Step 1 approval before building the full deliverable whenever any of the following holds:

- The request calls for **2 or more connected canvases** or a multi-document library (`locus-map.toml`).
- The request covers broad scope across system architecture, workflows, tasks, and roadmap together.
- The diagram family, presentation profile, or sequence-vs-workflow boundary is open (see [selection](selection.md)).
- It is the **first diagram in a project** with no approved `.locus-map/preferences.md` visual defaults.

You may skip Step 1 when none of the triggers above apply, when the user already approved visual form and slot anatomy in Phase 1 (`locus-map-draft` + `chosen-direction.md`), for a targeted revision to an already-approved canvas, when the user explicitly opts out, or when a non-interactive / delegated one-shot brief cannot pause for human approval. When skipping a triggered workflow, record `Component checkpoint: skipped — <reason>` in `handoff.md`.

## Step 1: Diagram plan and real Draw specimens (wait for approval)

Before writing full diagram sources or `locus-map.toml`:

1. **Present the diagram plan:** list every planned canvas, its Map family (`semantic`, `component`, `sequence`, `decision`), authoring route (`--source`, `research --single-diagram`, or standalone Draw if an unverified sketch is explicitly agreed), Draw profile (strict canonical `c4-reference-v1` with standard C4 roles/palette and no ad-hoc pastel color overrides as default for architecture overviews; `editorial-v4` for workflows; `task-card-v1` for `--tasks-dir`; `c4-modern-v2` only when explicitly chosen), and what each candidate shows or loses. State explicitly when an option falls outside Map admission: standalone Draw `.excalidraw` files can be targeted by `locus-map.toml` `[[links]].to` (`view = "sketch"`, without `node`), but cannot be `[[links]].from` triggers, cannot be pinned in `[models]`, and carry no semantic Inspector `details`, `materials`, or `sources`.
2. **Build 2–4 real specimen cards/components:** author a minimal specimen source file at `<diagram>/artifacts/checkpoint/specimen.puml` (or `.map.json`) and build it to a separate build subdirectory `--out-dir <diagram>/artifacts/checkpoint/builds/1` (never put the specimen source inside `--out-dir` or the published project root so output checks and project discovery stay clean). When `sequence` vs workflow is the open decision, include a small participant pair with ordered messages rather than isolated cards alone. Specimen counts demonstrate card roles, not final column or node limits. Compare the plan with the
   recorded spatial requirements before approval. Populate profile-accurate slots:
   - **Standard C4 architecture (`c4-reference-v1`):** keep canonical C4 roles and low-chroma palette without ad-hoc pastel color overrides, decorative badges, or extra icons (`«role»` → `Title` → optional `[Technology]` → `body`).
   - **Code-backed workflows (`editorial-v4` / editorial profiles):** for code-backed workflow steps, follow the 3-slot workflow card pattern — Line 1 (`label`): `Step N · <action>` (or localized `Шаг N · <действие>`), Line 2 (`technology`): compact code anchor `Code: :module → File :: fn()` (or localized `Код: :module → File :: fn()`), Line 3+ (`body`): 2–3 concise bullets using Unicode `• ` (literal UTF-8 `• ` in `.puml`, where `\u` escapes fail with `TEXT_ESCAPE_UNSUPPORTED`; literal `• ` or `\u2022 ` in `.map.json` / `.mjs`) — never leading `- `, which `locus-draw`'s `MARKUP` regex (`src/source/diagramSource.ts`) rejects with `INVALID_TEXT`. On grouped task grids or non-code editorial boards, keep the appropriate 3-slot editorial layout (for example `T-xxx · Title` + single status subline in `technology`).
   - **Card-anatomy reading guide:** on non-trivial workflow diagrams, include a small left-side or top-left card-anatomy breakdown note/block (for example `Card anatomy (how to read slots)` / localized `Разбор карточки (как читать слоты)`) via `page.notes` (`LM_Note`) on non-`readingTree` canvases — in `grid` mode via an unoccupied row cell such as `page.notes[].cell: [0, 0]` (`LM_Note(..., $place="cell:0,0")`) inside a node-occupied column `0` (dedicated note-only columns fail with `LAYOUT_COVERAGE`), or in `auto`/`explicit` mode via `below: "<leftmostNodeId>"` (`$place="below:<node>"`) or `page.footer` (since `cell` fails with `GRID_CELL_CONFLICT` and unattached `page.notes` render at the bottom) — keeping it clear of area contours (or setting matching `area`) to avoid `AREA_NOTE_BOUNDARY`, and using `• ` bullets rather than `- `. Check area clearance on the rendered specimen. On foldable `readingTree` views, put the reading guide in `page.footer` alongside `page.legend` (never `page.notes`, which disables folding). Follow `skills/locus-map-primitives/references/card-presentation.md` and [draw skill](draw-skill.md).
3. **Show the specimen PNG inline and stop:** inspect the rendered specimen PNG and ask the user for explicit approval (`approve`) or adjustments before authoring full canvases.

## Step 2: Full build and delivery (only after approval)

1. Apply any adjustments requested on the specimens, then author and build every planned canvas using the selected route's delivery flow (`artifacts/builds/<n>/` + `check.json` for `--source`; `build.json`, metrics, and saved-scene checks for `research`).
2. Inspect every route report (`checks[]`, including warnings such as `EDGE_ROUTE_DETOUR`, `ADJACENT_EDGE_DETOUR`, and `MAIN_PATH_MISSING`; see [checks](checks.md)) and every rendered PNG. On revisions to existing documents, follow the replacement guard in [deliverable updates](folder.md#updates) (`cmp` against the last published build before replacing the canvas root; keep a candidate when the root differs or its origin is unknown so saved viewer edits are never overwritten) before updating `locus-map.toml`.
3. Verify the viewer opens cleanly and offer to save reusable visual defaults into `.locus-map/preferences.md`.

## Evidence firewall

Approving Step 1 specimens approves **visual grammar, profile, and card anatomy only**. It never verifies architectural or factual claims: `--source` outputs remain `status: "draft"` and `claims: "unverified"`, and `research` maps still execute full R0–R7 source verification independently.
