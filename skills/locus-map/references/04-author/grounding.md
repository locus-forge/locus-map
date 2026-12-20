# Verify the full explanation against its sources

Start with the original request, working prompt, full outline and selected form. Include approved adjustments.
A preview settles visual choices. Its example, number of items and first or last visible step do not define the scope.
For research, use the [research order](../authoring-order.md) and its evidence packet. Keep visual drafts outside factual research.

## Show the full breakdown

Use this prompt for the full author, including when delegating. Give the author the original request,
available sources and explicit constraints. Carry forward the approved visual choices separately.

> Which items and subitems belong on the diagram? What does each produce? Where are the alternatives,
> dependencies and parallel work? What is outside the scope?
>
> Read the sources. Show the reader a separate, expanded list before placement. Group the work by its
> purpose and spell out each distinct step, its output and what depends on it. Distinguish alternatives
> from prerequisites. Mark gaps and exclusions with reasons. Use the depth the question needs.
> Carry forward any counts or ordering the reader actually specified. Never derive them from sketch slots.
> Map each item to its visible location and check the finished diagram against this list. If space runs
> out, repeat units, resize them or extend the canvas. Preserve the chosen reading direction, field order,
> groups, nesting and connections. Compare the first complete item with the sketch field by field.
> A new field, missing connector or switch from a flow to a table changes the design. Show the revised
> form for agreement before substituting it. Extra items alone need no new approval.

Use the existing `Full outline` or link its detailed plan. A short request may give a short list.
For a series, identify the page for each item. No extra approval is required. In research, the coordinator
uses the source-backed R6 coverage before placement. Keep drafts out of R1–R5 and respect Pi duty boundaries.

For example, finding data and obtaining it have different outputs. Comparing candidate sources produces
a choice and a list of gaps. Retrieval produces files. A count of attempts describes neither result.
When testing options, establish the question and the evidence needed before comparing outcomes.

## Return to the actual mechanism

Read the implementation, configuration and callers, or the original records, definitions and limits for supplied data.
For drafts, link each planned node and relation to evidence such as `path:line` in `artifacts/facts.md`.
Include roles, exclusions, gaps and any main path. A valid citation leaves claims unverified.
Never cite design variants under `drafts/` or `archive/` as evidence. A source draft goes to [plan review](diagram-plan.md) once the facts are ready.
For read-only audits, give findings and evidence in the reply instead.

For service maps, calls or branches, use `skills/locus-map-research/references/explanation-design.md` from the Map product root.

- **Service maps and integrations.** Apply “Establish the mechanism from actual owners and calls” within scope.
- **Calls or branches.** Use “Investigate message order and outcome conditions” for the [chosen question](../02-choice/selection.md#choose-what-to-check).
  Test a case that could contradict the proposed reading.

Check the relevant details:

- **Structure.** Identify real modules, interfaces, contracts, data ownership, what each part delegates, what persists and what exists only during one operation.
  Distinguish directed calls from data transfers and trace a concrete change across that structure. Keep the boundary where control, data or responsibility changes hands.
- **Configuration and discovery.** If a setting explains the result, trace who reads it, its location, the decisive section or key, how paths resolve and which files qualify.
  Show the default or competing input when it changes the outcome. Distinguish discovering a file from executing it.
- **Interactions.** Follow a caller to the observable result. Show helpers that explain a check, transformation or failure.
  Distinguish invocations, in-memory changes and confirmed writes. Keep independent actions unordered and alternatives separate.
- **Other views.** For comparisons check units, denominators, scope and exceptions. For a navigator check the actual destinations and explain what each adds.

## Decide what must be visible

Cover the complete outline. If a reader needs an identifier, file path, decision or participant to explain why the result changes, label it directly on the canvas.
Make key names easy to find through hierarchy, placement and restrained emphasis allowed by the selected profile. Keep them literal and legible at the intended size.
Use [Inspector notes and sources](connected-diagram.md#decide-what-belongs-in-inspector) for supporting detail.
Do not use an interaction, a fixed item count or generic step names to hide a required part of the explanation.

Before building, follow one example with Inspector closed. Can a reader tell which input controlled the result, where it changed hands and what would change a different outcome?
Compare the answer with the original question and each explicit requirement. Replace placeholders with supported facts.
If evidence changes the plan, correct the brief and affected source. If it forces a different form or less coverage, explain the loss and resolve that choice before continuing.
