# Two-step component checkpoint (outside Pi duties)

Complete this two-step gate before authoring full diagrams whenever an interactive request risks style, card-anatomy, or diagram-type mismatch. Autonomous Pi duties (`authorBuild` and R0–R7) keep their own `Narrative Decision` and review gates and do not pause for this checkpoint.

## When this checkpoint is mandatory

Require Step 1 approval before building the full deliverable whenever any of the following holds:

- The request calls for **2 or more connected canvases** or a multi-document library (`locus-map.toml`).
- The request covers broad scope across system architecture, workflows, tasks, and roadmap together.
- The diagram family or presentation profile is open, including a choice between structure and interaction or between sequence and workflow (see [selection](../02-choice/selection.md)).
- It is the **first diagram in a project** with no approved `.locus-map/preferences.md` visual defaults.

You may skip Step 1 when none of the triggers above apply, when the user already approved visual form and style in Phase 1 (`locus-map-draft` + `chosen-direction.md`), for a targeted revision to an already-approved canvas, when the user explicitly opts out, or when a non-interactive / delegated one-shot brief cannot pause for human approval. When skipping a triggered workflow, record `Component checkpoint: skipped — <reason>` in `handoff.md`.

## Step 1. Show the plan and an empty design sketch

Start with the [working prompt](../01-context/orientation.md) and the proposed scope. Use one suitable form when the choice is clear, for example a requested C4 view.
For a meaningful open choice, compare what each option reveals and loses on the same question. Keep four decisions distinct: **variants** (`1–4` alternatives per canvas in `skills/locus-map-draft/SKILL.md`), **empty sample count** (`2–4` empty units illustrating one form below), **style choice**, and **real final content**. Approval keeps the selected layout and field roles. It leaves the number, order and depth of real items open. An approved Phase 1 sketch covering the same visual choice satisfies this checkpoint.

Before writing full diagram sources or `locus-map.toml`:

1. **Present the diagram plan.** Give each canvas its own reader question and say what
   each candidate shows or loses. Name its Map family (`semantic`, `component`,
   `sequence` or `decision`), authoring route (`--source`, research via
   `--single-diagram` or an explicitly agreed standalone sketch) and Draw profile.
   For a **structural** C4 view, show the boundary and connector slots when relevant. Default to
   `c4-reference-v1` when using cards. An overview
   can also follow an interaction. Choose workflow geometry by handoffs, use
   `task-card-v1` for `--tasks-dir` and use `c4-modern-v2` only when explicitly chosen.
   Keep the [route limits](../02-choice/selection.md) visible. A standalone Draw `.excalidraw`
   sketch can be a `[[links]].to` target (`view = "sketch"`, without `node`).
   It cannot trigger outgoing links or be pinned in `[models]` and has no semantic
   Inspector `details`, `materials` or `sources`.
   Show the planned explanation first. For several maps, use one expandable summary per question when supported, or a compact outline in plain text.
   State what begins and ends the full explanation, who or what participates and which files, decisions and outcomes the reader will see.
   Distinguish likely roles from facts still to check. Identify what the preview leaves out and where the complete canvas will reconnect.
2. **Build 2–4 empty units.** Use the “Reusable design-sketch executor brief” in
   `skills/locus-map-draft/references/divergence-and-formats.md` for both local and delegated work.
   Translate “Design sketch” and the empty roles into the reader's language. Name what each field
   describes, such as `[File name]` and `[What the file does]`. Repeat the unit along its final reading axis.
   Use an ellipsis. Keep project and invented content out of the sketch, including numbering and statuses.
   For a branch, show only structural lines and localized condition slots. A parallel band can stay empty.
   Use `DIAGRAM_DIR/artifacts/checkpoint/sketch.mjs` (or `.puml` / `.map.json`) with a fresh
   `--out-dir DIAGRAM_DIR/artifacts/checkpoint/builds/1`. Keep the source outside that directory.
   - Compare the plan with the recorded spatial requirements before approval and match profile anatomy:
     - **Standard C4 architecture (`c4-reference-v1` and corresponding custom C4 cards):** keep canonical C4 roles and low-chroma palette without ad-hoc pastel color overrides, decorative badges, or extra icons. Check the type, name, technology and responsibility field slots against “Technical C4 cards” in `skills/locus-map-primitives/references/card-presentation.md`.
     - **Workflow** — Show a representative empty handoff in the chosen form. For card steps only, apply Draw’s **Ordinary workflow cards**. Select a bound element and check its Inspector destination.
     - **Plain text and reading guides** — follow `skills/locus-map-primitives/references/card-presentation.md` for bullet syntax, placement and folding. Check the rendered design sketch for clipping, area clearance and readable text. For grouped grids see [task maps](../04-author/task-maps.md).
3. **Show the design-sketch PNG inline and stop:** compare the empty role slots with the rendered preview at reading scale. Ask for explicit approval (`approve`) or visual adjustments before authoring full canvases.
   When the starting point is uncertain, include it in the same question. For example,
   “Should this start with the user's request or with a source file already on disk?”
   Record the answer separately from any preference about visual style.

## Step 2. Build and deliver after approval

Return to [step 3](../../SKILL.md#3-check-the-facts) with the approved style/form and the full outline.
Show the [full breakdown](../04-author/grounding.md#show-the-full-breakdown) before placing real content.
If the work outgrows the sample, expand the canvas. Check the map against the list and the approved
sketch. Preserve the reading direction, field columns, connections, grouping and parallel tracks.
For [several pages](../01-context/series.md), check one complete page before repeating choices. Record a reusable preference only at the user's request.

## Evidence firewall and real-map boundary

Approval selects the style and card anatomy. Build the complete map separately from the sources.
Do not use a checkpoint as factual evidence or as the final document. Keep its files out of R1–R5.
