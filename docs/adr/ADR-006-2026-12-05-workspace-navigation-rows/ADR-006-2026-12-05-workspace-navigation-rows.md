---
title: "Keep library tabs and document location on fixed rows"
type: adr
status: active
accepted: "2026-12-05"
updated: "2026-12-15T23:09:03Z"
source_commit: "f1cddc6a1871"
---

# Keep library tabs and document location on fixed rows

## Decision

Show the configured library tabs in the top row. Place the Contents toggle at
the start of the location row, next to the path within the selected library.
Opening or closing Contents keeps the toggle and path in place. In narrow
windows, diagram and drawing controls use a row below the location.

## Reason

Readers can switch libraries and identify the current document in a side-by-side
window. The toggle stays where the reader clicked it.

## Reader example

In a narrow window, select Billing in the top row and open a map in its Releases
folder. Open and close Contents from the start of the location row. The map's
folder and the toggle stay in the same positions.

See [registering project tabs](../../VIEWER-LAUNCH.md#register-project-tabs) and
[opening a project](../../LOCAL-DOCUMENT.md#open-a-project).

## Status beside the affected control (2026-12-16)

The owner observed that the first edit inserted a row below the document
path and moved the canvas under the pointer. Keep transient feedback next
to the control or object it concerns. Showing or clearing a status must
preserve the existing rows and the positions of the canvas and Contents.

For example, edit a map with Contents open. A yellow reminder appears just
before **View** and **Edit**. Undo the change or save it. The reminder clears
without moving the controls, the map or the navigation tree. On narrow
screens a compact indicator retains the full message as accessible text.
