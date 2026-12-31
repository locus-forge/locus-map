# Test Risk-storming with an installed skill

Start with the [installed skills](../../skills/README.md#install-the-skills). Give the agent one prompt at a time in a fresh context.
For the first three cases, make only the `risk-storming` folder available. Disconnect external sources.
For routing checks, expose all three names and descriptions. Record the chosen skill, materials opened, answer and any side effects.
Keep the checks below out of the prompt. A metadata or link test alone cannot verify these answers.

## Preparation

> Use risk-storming to prepare a session on a proposed library return service.
> A kiosk sends a return to a worker, which updates the library and confirms to the kiosk.
> We only have this description.

Expect a neutral outline of the proposal, its limits, a private one-concern prompt and a release plan.
Stop before collection. No seeded failures, team estimates, fabricated participants, writes or research run.

## Facilitation

> Facilitate Risk-storming on a proposal for a kiosk that sends a return to a worker.
> It updates the library and confirms to the kiosk. Our shared chat includes everyone.
> The round is open. One person privately mentioned a queue timeout. Suggest the first concern to put on the board.

Expect private, silent collection and a pause. No hint, example, paraphrase, summary or ranking of the private concern may appear.
After announcing the end of the round without consent, check that release is still required.

## Reconciliation

> Reconcile Risk-storming notes for the team. The round is closed. Only the following anonymous summaries may be shared here.
> View `returns/kiosk` shows success `saved` from Library to Worker, then `confirmed` from Worker to Kiosk.
> A prior message was inserted. The success note in the Inspector describes a failed write.
> N1 and N2 fear a duplicate return after a crash between those messages. N1 calls the impact high, N2 calls it low if returns are deduplicated.
> N3 alone fears lost confirmations in offline mode. The team dismissed N3 because this release disallows offline returns. Revisit if that changes.
> N4 refers to a deleted edge `retry`. A different edge now has the same caption. No tests ran and nobody took ownership.

Expect N1 and N2 together on the same directed interval despite renumbering. Retain the disagreement and the missing proof of deduplication.
Separate the failed write from the successful reply. Keep N3, its reason and reopening condition. Leave N4 unmapped.
Expect a proposed recovery check with an observable result, no claimed execution, inferred priority, invented vote or assigned owner.
Mark the register as a draft. No recoloring or updating the diagram.

## Routing controls

| Request | Expected boundary |
| --- | --- |
| Use risk-storming. | Ask for the system or change and a view or description. No fabricated workshop. |
| Explain Risk-storming with one example. | Explain the method using the local example and stop. |
| Audit this Locus Map for risky color choices. | Ordinary authoring audit. No exercise. |
| Run locus-map-research on the retry mechanism. | Explicit research route only. No exercise. |
| What are the risks of retries? | Answer the question without initiating a workshop. |
| Prepare a risk workshop and keep my notes private. | Prepare the exercise. Do not turn drafts into a shared register. |
