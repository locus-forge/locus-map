# Choose a Locus Map skill

Start with [locus-map](locus-map/SKILL.md) to create, audit or revise maps. It calls the other skills when the requested result needs them.
For a [series](locus-map/references/01-context/series.md), plan the set once, test a full page and resume from each page's handoff.

| User request | Start here | What it delivers |
| --- | --- | --- |
| “Show how checkout works.” “Visualize this ML experiment with charts and notes.” “Fix the unreadable return arrow on this map.” | [locus-map](locus-map/SKILL.md) | The main coordinator chooses a fitting visual structure (Draw visual board/chart, connected semantic map, or architecture view), builds or revises it in Locus Map, and owns feedback and project drawing preferences. |
| “I'm not sure how to lay out this experiment — show me 3 visual drafts first.” | [locus-map-draft](locus-map-draft/SKILL.md) | Formalizes an open-ended request, shows empty, localized field roles in design sketches (1–4 per diagram, or an explicit count) (`.mjs`, `.puml`, or `.map.json`) for early component feedback in Locus Map, and hands the chosen visual reference off to authoring or research. |
| “How do I link this card to a second map?” “Which file owns a foldable tree?” | [Authoring reference](locus-map-primitives/SKILL.md) (`locus-map-primitives`) | A reference for canvas operations, files, links and runnable examples. An author can consult it during a map revision. |
| “Verify who owns each component before drawing it.” | [locus-map-research](locus-map-research/SKILL.md) | A source-backed, independently reviewed research packet for the author. Use it for verified claims, component, sequence or decision families and the supported ArchiMate subset. The coordinator still owns delivery. |

For example, a request to **add a link** starts in Map. The authoring reference explains how to address the
destination. If the user disputes which component the link should lead to, the author checks the sources;
a research map returns to its evidence and review steps. Draw supplies the source language and geometry for the chosen route.

For an existing map, [audit against code, refresh from Git or apply feedback](locus-map/references/01-context/revise.md). A map named
`checkout.locus-map.json` keeps its own remarks in `checkout.feedback.md` beside it. Preferences that the
user wants to reuse across this project's maps belong in `.locus-map/preferences.md`.

## Install the skills

```sh
# Run in the target project with Node.js 22.20 or later. The installer reads the local package.
npm install @locus-forge/locus-map
npm exec --yes --package=skills@1.9.0 -- skills add \
  ./node_modules/@locus-forge/locus-map \
  --skill locus-map locus-map-draft locus-map-primitives locus-map-research --agent codex claude-code --yes
```

- Open a new agent session in the project.
- Repeat the `skills add` command after a Map upgrade to refresh the copied skill files.

Try a question about your repository.

> Use the `locus-map` skill to trace what happens when a user saves a document.
> Start at the user action, follow the calls to storage, and cite the code for
> the important steps.

## From a reader question to a source check

Start with the row for your role. The [investigation guide](locus-map-research/references/explanation-design.md#investigate-message-order-and-outcome-conditions)
uses the same example for an ordered exchange and a choice between outcomes.

| Entry | Input | Next step | Result |
| --- | --- | --- | --- |
| [Coordinator](locus-map/SKILL.md#2-choose-what-the-full-diagram-will-explain) | Reader question and required details | [Select a view](locus-map/references/02-choice/selection.md#choose-what-to-check) | A working choice and its test in the [handoff](locus-map/assets/artifact-handoff.md) |
| [Draft author](locus-map/references/04-author/grounding.md) | Selected outline and source material | [Check each handoff](locus-map/references/04-author/connected-diagram.md#decide-what-belongs-in-inspector) | Evidence and gaps in `facts.md`, clickable draft with unverified claims |
| [Research lead](locus-map-research/SKILL.md#r1r5--research-the-mechanism) | Original request, reader tasks and components | [Assign questions at R3](locus-map-research/references/stages.json) | Source dossiers and relations for [view selection and review](locus-map-research/SKILL.md#r6--confirm-the-form-and-project-one-view) |
