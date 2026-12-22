# Review the diagram plan

Use this for a source draft before writing the full `.mjs`, `.puml` or `.map.json`. Recheck affected decisions before a structural revision.
A small layout fix can reuse the existing outline. For research the accepted R6 projection and independent R7 decision own this step.

## Write once

Use the [handoff](../../assets/artifact-handoff.md) to expand the full outline into a plan that someone else can inspect.
Link to `facts.md` for supporting evidence. For a large inventory, keep the detail in `artifacts/plan.md` and link it from the handoff.
Record the decision in one place. A source comment, a second template and another approval of the same design are unnecessary.

1. **Content.** Start with the [full breakdown](grounding.md#show-the-full-breakdown) shown to the reader.
   Account for each subitem, output, dependency, parallel track and alternative. Treat an empty sample as a style reference only.
   Match each required fact to the object, connection or region that shows it. Identify the boundary, outside participants and data owners.
   Check the longest real name and one relationship against their sources. Name the action, object, direction and any condition that changes the outcome.
   Spell out project codes on first use or in a visible key. A reader who opens a child page directly should understand each decisive condition.
2. **Layout.** Sketch the reading order or groups, including independent starts. For C4 follow [technical architecture maps](connected-diagram.md#technical-architecture-maps)
   and check the fields in `skills/locus-map-primitives/references/card-presentation.md`.
   Match the chosen visual form, including the heading, fields in one unit, direction of repetition and branch meanings.
   Extend the layout for more items without merging fields or dropping a parallel track.
   For [chains and decisions](../02-choice/visual-composition.md#sequential-chains-and-decision-branches) show the main direction and exits.
   For custom `draw-scene-v1` workflows, complete the required Draw reading there before writing code.
   Check each decision and its exits against the actual flow before reusing an old single-screen grid.
   For a matrix, retain the axes that make the comparison meaningful.
3. **Reading.** Choose interactive inspection at 100% (optionally adding `--reading-png` with `--out-dir`) or a fixed `--single-screen` export. Mark the first answer the reader must find without Inspector.
   Identify what a click should explain, which original it opens and where a link leads. Check the [delivery surface](../05-check/checks.md#verify-each-requested-output).
4. **Decision.** Record who checked the plan, which inputs were used, and either the correction needed or why it is ready.
   An author check does not count as independent review. If a new choice needs the reader, use the [existing checkpoint](../03-preview/component-checkpoint.md).
   A missing distinction returns to view selection. A disputed fact returns to its source. Resume after correcting the relevant decision.

## Example · Two ways to reach a ledger

In the [lending service](../../assets/examples/README.md#check-a-c4-view-with-two-callers), the librarian registers a loan while the portal reads open loans.
A plan showing both callers writing to the ledger fails the contract. Correct the portal's path to `LoanLookup` and verify that only `LoanIntake` records loans.
The two operations need no invented common sequence. For a wider custom scene see the [Forecast Runner plan](../../assets/examples/c4-role-zoned/artifacts/plan.md).
