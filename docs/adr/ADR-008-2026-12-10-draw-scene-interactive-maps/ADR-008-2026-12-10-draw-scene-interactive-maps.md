---
title: "Admit custom Draw Scene sources as first-class interactive maps"
type: adr
status: active
accepted: "2026-12-10"
updated: "2026-12-12T20:02:06Z"
---

# Admit custom Draw Scene sources as first-class interactive maps

## Decision

Custom `@locus-forge/locus-draw` `Scene` modules (`profile: "draw-scene-v1"`) are
admitted directly through `locus-map build --source <topic>/<topic>.mjs` and compile
into standard `.locus-map.json` documents with full clickable Inspector (`details`,
inline `materials`, `sources`, and `[[links]]`), official Chromium
restore/PNG verification, and safe View/Edit/Save persistence.

## Composition and named styles

On 2026-12-12 the owner replaced the general card recommendations and the earlier v4-only retirement.
Start from the reader's question, the installed Draw examples and the available space. Use standard C4
for a C4 request. For an explicit Editorial request, use the single active version in the
[source profile policy](../../DIAGRAM-SOURCE.md#retired-source-profiles). Preserve old portable documents.

This keeps a task inventory from turning into a wide grid just because each task has a title.
A reader looking up status should be able to scan individual rows and open a task's evidence.
A reader looking for blockers needs actual dependency links. Both views can use the same facts.

`locus-map-draft` explores competing layouts using `locus-draw` primitives and
promotes the approved variant straight into a clickable `.locus-map.json` by
attaching semantic metadata to the scene's elements, without rewriting it into rigid
card boxes.

## Reason

Previously, authors faced an artificial split: boxed card profiles (`editorial-*`,
`c4-*`) produced clickable `.locus-map.json` maps with Inspector support, whereas
custom `locus-draw` `Scene` compositions (WBS strips, open-leaf horizontal trees,
callout rails, segment bars, and tailored analytical boards) could only be published
as visual-only `.excalidraw` sketches without Inspector `details`, `materials`,
`sources`, or outgoing `[[links]]`.

Unifying both behind one authoring cycle (`<topic>.mjs` → `locus-map build --source`
→ `<topic>.locus-map.json`) keeps `locus-map` focused on reusable interactive
primitives while preserving semantic admission: cosmetic canvas edits (moves,
resizes, restyles, decorative additions) survive Save/Reopen, while deleting or
duplicating bound parts, editing bound text, or reversing bound arrowheads is
rejected.

## Reader example

An author sketches a 7-family experiment comparison strip with `Scene` primitives
(`segmentBar`, open columns, and conclusion callouts) during `locus-map-draft`,
binds each family header and conclusion block via `withSemanticId(...)` or inline
`block` / `elements` metadata, attaches Markdown `details`, `materials`, and
`sources` in the same `.mjs` file, and builds `<topic>.locus-map.json`. In View,
clicking any family block or conclusion card opens its full Markdown analysis and
source links in the Inspector; in Edit, repositioning blocks saves cleanly while
preserving every semantic binding.
