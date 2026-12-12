---
title: "Admit custom Draw Scene sources as first-class interactive maps"
type: adr
status: active
accepted: "2026-12-10"
updated: "2026-12-12T17:25:37Z"
---

# Admit custom Draw Scene sources as first-class interactive maps

## Decision

Custom `@locus-forge/locus-draw` `Scene` modules (`profile: "draw-scene-v1"`) are
admitted directly through `locus-map build --source <topic>/<topic>.mjs` and compile
into standard `.locus-map.json` documents with full clickable Inspector (`details`,
inline `materials`, `sources`, and `[[links]]`), official Chromium
restore/PNG verification, and safe View/Edit/Save persistence.

The [source profile policy](../../DIAGRAM-SOURCE.md#retired-source-profiles) now limits
`editorial-v4` to stored document compatibility. The scene contract remains unchanged.

Built-in boxed card profiles (`c4-reference-v1`, `editorial-v5`, `task-card-v1`,
etc.) remain **recommendations** for common, agreed diagram patterns — never a
ceiling or restriction on what can become an interactive `.locus-map.json`.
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
