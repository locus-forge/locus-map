# From an open question to a working prompt

Use the request, supplied material and [existing preferences](revise.md) to decide what the reader needs to understand.
Keep the user's words in the [handoff](../../assets/artifact-handoff.md). The working prompt is your interpretation. Revise it as you learn more.

## Read just enough to choose a view

1. Start with the supplied context. If it already establishes the subject and boundaries, use it directly.
   For a repository, try its README or architecture index. Follow one entry point, manifest or top-level directory only if it could change the choice.
2. Identify the reader's task. What should they be able to locate, explain or predict?
   For a system, identify likely owners, important stored state and a change that connects them. Mark uncertainty.
   A broad question about how a system works needs its structure even if you follow a single interaction.
3. Stop when you can describe the whole subject at the requested scale and explain which visual choice matters.
   Leave exact paths, field semantics, caller chains, line references and failure conditions for [verification](../04-author/grounding.md).
   If a single unknown would change the diagram family, check that point now.

For a large unfamiliar project, an already authorized helper may perform this same pass. Otherwise do it locally.
Pass the actual question, allowed sources and access limits with this short assignment.

> Read the project introduction and only the entry points needed to orient the diagram author.
> Return the project's purpose, major responsibilities, one representative change across them,
> likely source locations and uncertainties that affect the type of diagram. Stop before detailed tracing or drawing.

## Write the prompt for this diagram

Write one or two sentences for each canvas. Specify the audience, the question, the bounds of the explanation and what the reader should recover at a glance.
Keep explicit notation, language, layout and interaction requirements. Add a proposed form and its tradeoff after [selection](../02-choice/selection.md).
Keep assumptions and optional examples separate. A short request does not set a low detail budget.

For example, “How does importing work?” might become “Help an operator follow one import from the selected input to the stored result.
Show which part decides whether to accept the input and where the operator can see a rejection.” Verify these roles in the next source pass.
If the reader is instead choosing where to change an importer, show ownership and dependencies first.

Do not force an interview. Ask only when the answer changes the result and the available sources cannot settle it.
Run `"$MAP_BIN" settings --json` at intake. If all Inspector keys report `source: "defaults"` and the request did not state description preferences, ask the single concise question in [inspector descriptions](../04-author/inspector-descriptions.md#when-settings-are-unconfigured) (defaulting to short inline notes if unanswered).
For a revision, reuse the settled frame and revisit the part affected by feedback.
