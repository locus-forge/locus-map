---
title: "Use minimalist quiet chrome and free Inspector resizing"
type: adr
status: active
accepted: "2026-12-05"
---

# Use minimalist quiet chrome and free Inspector resizing

## Decision

Adopt minimalist quiet chrome (Variant B) across viewer controls and keep the
reading canvas uncluttered:

- **Inspector header:** always show the selected node, relation or task title in
  the sticky header (single-line truncated with full title on hover). Render
  header icon actions (**Back**, **Reading settings**, **Close**) as compact,
  borderless circular ghost buttons (`border-radius: 999px`) with a subtle hover
  tint and crisp focus outline. Group **Path** (**From** / **To**) inside a
  single soft borderless pill (`#f1f5f9`) whose items lift onto a white pill on
  hover or focus.
- **Immediate free Inspector resizing:** use obstacle-avoiding placement only
  when initially opening a card. Once open, the reader can immediately resize or
  move the Inspector to any size within stage bounds—including over diagram
  elements—without first dragging it or snapping back to an initial gap clamp.
  Pressing `Home` or **Return Inspector** resets to the default non-overlapping
  placement.
- **Structural `Contents` groups:** when a sidebar group row is a structural
  divider without its own dedicated diagram (`aria-disabled="true"` or a nested
  `data-group-entry` section heading), keep its heading weight but mute its text
  (`var(--lm-muted)` with reduced opacity) so it reads clearly as a section
  divider distinct from clickable diagram pages. For disabled group rows
  (`aria-disabled="true"`), also use `cursor: default` and suppress link-style
  hover highlights on the row label so only the disclosure toggle advertises
  interaction.
- **Clean View canvas:** keep live `Area layout` geometry diagnostics in
  **Edit** mode rather than overlaying them on the **View** canvas.

## Reason

Boxy bordered controls and authoring geometry warnings compete with diagram
content and reading notes. Hiding the selected node or relation title left the
Inspector header empty and forced readers to re-check which element was open.
Re-running obstacle-avoiding placement on resize or locking `max-height` to the
initial gap prevented readers from widening or expanding a card to read longer
notes. Muting non-navigable tree groups avoids dead-click affordances.

## Reader example

Click a node near the bottom of a diagram in **View**. The canvas stays free of
`Area layout` warnings. The Inspector opens with the node's title visible beside
borderless circular icon controls and a soft **Path** pill. Drag its corner
resize handle immediately—without dragging the header first—to expand the card
over the diagram and read its full note. In the left **Contents** tree, a folder
header without its own map appears muted so it is immediately distinguishable
from clickable diagram pages.

See [Interaction and persistence](../../VIEWER.md#interaction-and-persistence)
and [Inspector reading order](../../VIEWER.md#inspector-reading-order).
