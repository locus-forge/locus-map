---
title: "Keep library tabs and document location on fixed rows"
type: adr
status: active
accepted: "2026-12-05"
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
