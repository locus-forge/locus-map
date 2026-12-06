# Two-step component checkpoint (outside Pi duties)

Complete this two-step gate before authoring full diagrams whenever an interactive request risks style, card-anatomy, or diagram-type mismatch. Autonomous Pi duties (`authorBuild` and R0–R7) keep their own `Narrative Decision` and review gates and do not pause for this checkpoint.

## When this checkpoint is mandatory

Require Step 1 approval before building the full deliverable whenever any of the following holds:

- The request calls for **2 or more connected canvases** or a multi-document atlas (`project.json`).
- The request covers broad scope across system architecture, workflows, tasks, and roadmap together.
- The diagram family, presentation profile, or sequence-vs-workflow boundary is open (see [selection](selection.md)).
- It is the **first diagram in a project** with no approved `.locus-map/preferences.md` visual defaults.

You may skip Step 1 when none of the triggers above apply, for a targeted revision to an already-approved canvas, when the user explicitly opts out, or when a non-interactive / delegated one-shot brief cannot pause for human approval. When skipping a triggered workflow, record `Component checkpoint: skipped — <reason>` in `handoff.md`.

## Step 1: Diagram plan and real Draw specimens (wait for approval)

Before writing full diagram sources or `project.json`:

1. **Present the diagram plan:** list every planned canvas, its Map family (`semantic`, `component`, `sequence`, `decision`), authoring route (`--source`, `research --single-diagram`, or standalone Draw if an unverified sketch is explicitly agreed), Draw profile (`c4-reference-v1` default for standard C4 architecture, `editorial-v4` for workflows, `task-card-v1` for `--tasks-dir`), and what each candidate shows or loses. State explicitly when an option falls outside Map admission: standalone Draw `.excalidraw` files cannot be registered or linked in `project.json` and carry no Inspector `details` or `sources`.
2. **Build 2–4 real specimen cards/components:** author a minimal specimen source file at `<diagram>/artifacts/checkpoint/specimen.puml` (or `.map.json`) and build it to a separate build subdirectory `--out-dir <diagram>/artifacts/checkpoint/builds/1` (never put the specimen source inside `--out-dir` or the published project root so output checks and project discovery stay clean). When `sequence` vs workflow is the open decision, include a small participant pair with ordered messages rather than isolated cards alone. Populate profile-accurate slots (`c4-reference-v1` vs editorial 3-slot `title -> role/tech -> essence`; `T-xxx · Title` on grouped task grids) and place any bottom card-anatomy reading guide in `page.footer` on foldable `readingTree` views (not `page.notes`, which disables folding) alongside `page.legend` (follow `skills/locus-map-primitives/references/card-presentation.md` and [draw skill](draw-skill.md)).
3. **Show the specimen PNG inline and stop:** inspect the rendered specimen PNG and ask the user for explicit approval (`approve`) or adjustments before authoring full canvases.

## Step 2: Full build and delivery (only after approval)

1. Apply any adjustments requested on the specimens, then author and build every planned canvas using the selected route's delivery flow (`artifacts/builds/<n>/` + `check.json` for `--source`; `build.json`, metrics, and saved-scene checks for `research`).
2. Inspect every route report (`checks[]`, including warnings such as `EDGE_ROUTE_DETOUR`, `ADJACENT_EDGE_DETOUR`, and `MAIN_PATH_MISSING`; see [checks](checks.md)) and every rendered PNG. On revisions to existing documents, follow the replacement guard in [deliverable updates](folder.md#updates) (`cmp` against the last published build before replacing the canvas root; keep a candidate when the root differs or its origin is unknown so saved viewer edits are never overwritten) before updating `project.json`.
3. Verify the viewer opens cleanly and offer to save reusable visual defaults into `.locus-map/preferences.md`.

## Evidence firewall

Approving Step 1 specimens approves **visual grammar, profile, and card anatomy only**. It never verifies architectural or factual claims: `--source` outputs remain `status: "draft"` and `claims: "unverified"`, and `research` maps still execute full R0–R7 source verification independently.
