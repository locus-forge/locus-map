# Two-step component checkpoint (outside Pi duties)

Complete this two-step gate before authoring full diagrams whenever an interactive request risks style, card-anatomy, or diagram-type mismatch. Autonomous Pi duties (`authorBuild` and R0–R7) keep their own `Narrative Decision` and review gates and do not pause for this checkpoint.

## When this checkpoint is mandatory

Require Step 1 approval before building the full deliverable whenever any of the following holds:

- The request calls for **2 or more connected canvases** or a multi-document library (`locus-map.toml`).
- The request covers broad scope across system architecture, workflows, tasks, and roadmap together.
- The diagram family or presentation profile is open, including a choice between structure and interaction or between sequence and workflow (see [selection](../02-choice/selection.md)).
- It is the **first diagram in a project** with no approved `.locus-map/preferences.md` visual defaults.

You may skip Step 1 when none of the triggers above apply, when the user already approved visual form and slot anatomy in Phase 1 (`locus-map-draft` + `chosen-direction.md`), for a targeted revision to an already-approved canvas, when the user explicitly opts out, or when a non-interactive / delegated one-shot brief cannot pause for human approval. When skipping a triggered workflow, record `Component checkpoint: skipped — <reason>` in `handoff.md`.

## Step 1: Diagram plan and real Draw specimens (wait for approval)

Start with the [working prompt](../01-context/orientation.md) and the proposed scope. Use one suitable form when the choice is clear, for example a requested C4 view.
For a meaningful open choice, compare what each option reveals and loses on the same question. The 1–4 templates in `skills/locus-map-draft/SKILL.md` are alternatives per canvas.
The 2–4 components below illustrate one form. An approved template covering the same visual choice satisfies this checkpoint.

Before writing full diagram sources or `locus-map.toml`:

1. **Present the diagram plan.** Give each canvas its own reader question and say what
   each candidate shows or loses. Name its Map family (`semantic`, `component`,
   `sequence` or `decision`), authoring route (`--source`, research via
   `--single-diagram` or an explicitly agreed standalone sketch) and Draw profile.
   For a **structural** C4 view, show a representative relationship across a boundary when relevant. Default to
   `c4-reference-v1` when using cards. An overview
   can also follow an interaction. Choose workflow geometry by handoffs, use
   `task-card-v1` for `--tasks-dir` and use `c4-modern-v2` only when explicitly chosen.
   Keep the [route limits](../02-choice/selection.md) visible. A standalone Draw `.excalidraw`
   sketch can be a `[[links]].to` target (`view = "sketch"`, without `node`).
   It cannot trigger outgoing links or be pinned in `[models]` and has no semantic
   Inspector `details`, `materials` or `sources`.
   Show the planned explanation first. For several maps, use one expandable summary per question when supported, or a compact outline in plain text.
   State what begins and ends the full explanation, who or what participates and which files, decisions and outcomes the reader will see.
   Distinguish likely roles from facts still to check. Identify what the excerpt leaves out and where the complete canvas will reconnect.
2. **Build 2–4 real specimen cards/components.** Author a minimal specimen source file at `<diagram>/artifacts/checkpoint/specimen.puml` (or `.map.json`, or `specimen.mjs` for a custom Draw scene) and build it to a separate build subdirectory `--out-dir <diagram>/artifacts/checkpoint/builds/1` (never put the specimen source inside `--out-dir` or the published project root so output checks and project discovery stay clean). Show the part that could change the choice.
   Use a visible “Sample” label and descriptive slots such as `[setting that selects the input]` when content is provisional.
   Keep angle-bracket markup out of diagram text. For a concrete example check just the facts it asserts. Leave full tracing for the next stage.
   If structure and interaction are both plausible, show who starts the exchange,
   one handoff and what comes back. For sequence versus workflow, include
   a pair of participants with ordered messages. If a branch determines the
   result, show both outcomes. Two middle steps alone can hide the
   missing caller. The specimen count sets no limit on the full canvas.
   Compare the plan with the recorded spatial requirements before approval. Populate profile-accurate slots:
   - **Standard C4 architecture (`c4-reference-v1` and corresponding custom C4 cards):** keep canonical C4 roles and low-chroma palette without ad-hoc pastel color overrides, decorative badges, or extra icons. Check the type, name, technology and responsibility against “Technical C4 cards” in `skills/locus-map-primitives/references/card-presentation.md`.
   - **Workflow** — Show a representative handoff in the chosen form. For card steps only, apply Draw’s **Ordinary workflow cards**. Select a bound element and check its Inspector destination.
   - **Plain text and reading guides** — follow `skills/locus-map-primitives/references/card-presentation.md` for bullet syntax, placement and folding.
     Check the actual example for clipping, area clearance and readable text. For grouped grids see [task maps](../04-author/task-maps.md).
3. **Show the specimen PNG inline and stop:** compare the source fields with the rendered specimen at reading scale. Ask for explicit approval (`approve`) or adjustments before authoring full canvases.
   When the starting point is uncertain, include it in the same question. For example,
   “Should this start with the user's request or with a source file already on disk?”
   Record the answer separately from any preference about card appearance.

## Step 2: Full build and delivery (only after approval)

Return to [step 3](../../SKILL.md#3-check-the-facts) with the approved form and the full outline.
For [several pages](../01-context/series.md), check one complete page before repeating choices. Record a reusable preference only at the user's request.

## Evidence firewall

Approving Step 1 specimens approves **visual grammar, profile, and card anatomy only**. It never verifies architectural or factual claims: `--source` outputs remain `status: "draft"` and `claims: "unverified"`, and `research` maps still execute full R0–R7 source verification independently.
