# Choose contrasting forms and assign a design sketch

Use this brief whether you draw the sketch yourself or assign it to an authorized worker.
The owner chooses the visual form. The final author establishes the content from the request and sources.

## Choose the variants

| Count | When to use | Typical scenario |
| --- | --- | --- |
| `0` (skip) | Default track with fixed visual form | Standard C4 with a settled form, step-by-step code workflow, `--tasks-dir`, or targeted revision. Route directly to `skills/locus-map/SKILL.md` or `skills/locus-map-research/SKILL.md`. |
| `1` | One custom form needs confirmation before full research | Confirming one empty layout grammar before reading a large source set. |
| `2` | Two genuinely different visual forms compete | Open-leaf hierarchy tree vs. minimalist analytical cards with `insetPanel` rows. |
| `3–4` (open default) | Open visual form for an overview, catalog, or comparison | Contrasting Draw forms: (1) `open-leaf` horizontal tree, (2) `wbsTree` columns, (3) `windowFrame` + `indentedTree` + `calloutRail`, (4) minimalist analytical cards (`insetPanel` / `keyValueRow` / `segmentBar`). |
| Explicit count | The user requests a specific number | Honor it; group comparisons clearly. |

Follow the original constraints across variants. Vary how the reader follows groups, compares
values or finds a parallel track. Color or column count alone makes a poor comparison.
Keep a neutral background and use accents for visual structure.

- For hierarchies compare `horizontalTree` with `open-leaf` nodes and `wbsTree` columns.
- For an inventory try `windowFrame`, `indentedTree` and `calloutRail`.
- For repeated measures try `insetPanel`, `keyValueRow` or an empty matrix. In a chart sketch,
  show field positions without plotting values or suggesting a ranking.
- For standard C4 use `c4-reference-v1`, with `c4-modern-v2` opt-in only.
- When a preset requires data or adds sample facts, draw its empty structure in a custom
  `draw-scene-v1` scene. Tell the reader which final profile is planned and which limits remain untested.

## Show what the reader will get

Name the specific layout and what it reveals. A request for a file tree leaves several choices open.
For the same scope, an indented file list lets a reader scan names and purposes down two aligned columns.
A left-to-right tree shows containment through connectors from the root to directories and files.
Use the same neutral roles in both, such as `[Directory name]`, `[File name]` and `[What the file does]`.
Indent the children in the first option and draw the actual fork in the second. Add a short explanation
beside each preview of what readers follow and where the next sibling or deeper level will go.

For a work plan, a row with the headers **Stage**, **What to check**, **Result** repeats down the page.
Show `[Action at this stage]`, `[Question this check answers]` and `[What this stage produces]` in that order
in every sample row. A separate parallel band can repeat the same fields. An arrow with a condition
would promise a different diagram. Show it only if the final map uses that relationship.

## Reusable design-sketch executor brief

Fill in the language, form, explicit visual constraints, format and destination. Keep the verbatim
request and content inventory with the coordinator. Supply the worker only what it needs to draw the form.
For multiple options, assign a distinct folder per option. When working alone, build them in sequence.

```markdown
Build one empty design sketch for style selection.
Reader language: OUTPUT_LANGUAGE
Specific layout, reading direction and relationship convention: FORM_AND_CONSTRAINTS
Repeating unit, field meanings and parallel or nested groups: UNIT_AND_FIELDS
Deliverable and destination: FORMAT_AND_FOLDER

Put “Design sketch” visibly on the canvas in the reader's language.
Draw the same header, groups, field order and connections that the finished map will use.
Name what each field will contain in the reader's language. Identify the entity and purpose,
for example [Directory name] and [What this directory contains], or [Stage name],
[What to check at this stage] and [Result of this stage]. Avoid bare [Title],
[Description] or [Repeatable item]. Keep stable field headings visible.
Repeat the same empty unit and place the ellipsis along its actual growth axis.
Show the parallel band or nested level if it is part of the selected design.
Only put [Condition for this outcome] beside a connector that will carry a condition.
Do not add real or invented tasks, names, values, metrics, statuses, relationships,
sources, item numbers or step counts. Lines may demonstrate alignment or branching
without asserting dependencies. Check the title, legend and clickable details too.
Do not collect data, fill the sketch or decide the final number, order or depth of items.

Build and inspect the PNG. Return the editable sketch, PNG, checks and any visual limits.
Describe what one unit represents, how to read it and how the form grows. Stop before authoring content.
```

The requester can explicitly ask to see named content. Preserve that request separately and
identify it as a content preview. A style choice alone cannot authorize invented facts.

## Deliver and hand off

Use the [draft build and review steps](../SKILL.md).
Inspect the PNG and reject any unintended content, including automatic numbering or chart legends.
Show the proposed scope outside the sketch. Record only the [approved visual choices](../assets/chosen-direction.md)
and explicit requirements. Keep the number of variants separate from the number of empty units.

For the full author, use “Show the full breakdown” in `skills/locus-map/references/04-author/grounding.md`.
A small sketch can lead to many heterogeneous items. For example, a selected parallel band stays
parallel while the main work expands to include a search with alternative sources, acquisition,
preparation, and evaluation. Give each item its own output. Repeat the chosen unit and extend the canvas.
Compare both images side by side. Verify the same fields, groups, visual relationships and direction.
If the content needs a different form, show a revised sketch and get agreement before substituting it.
