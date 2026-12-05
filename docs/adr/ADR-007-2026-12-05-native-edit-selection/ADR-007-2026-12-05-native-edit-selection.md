---
title: "Keep canvas selection native in Edit"
type: adr
status: active
accepted: "2026-12-05"
---

# Keep canvas selection native in Edit

## Decision

In Edit, selecting and manipulating an element uses Excalidraw's canvas
interaction. Open the Inspector deliberately with **Options → Inspect**.
Clicking the Edit canvas closes an open Inspector. View opens the available
primary document on selection under [ADR-001](../ADR-001-2026-12-03-inspector-original-document-first/ADR-001-2026-12-03-inspector-original-document-first.md).

## Reason

A popup over the canvas interferes with selecting, moving and reshaping elements.

## Reader example

Switch to Edit and select a node to expose its handles. Move it using the native
canvas and continue editing. Switch to View and click the same node to read its
details.
