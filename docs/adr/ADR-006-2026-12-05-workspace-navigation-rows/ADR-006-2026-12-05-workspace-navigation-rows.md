---
title: "Keep library tabs and document location on fixed rows"
type: adr
status: active
accepted: "2026-12-05"
updated: "2026-12-16T18:42:28Z"
source_commit: "86086ab81a49"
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

## Keep the drawing still under Contents (2026-12-16)

The owner found that fitting the drawing again when the sidebar changed
made readers lose their place. Opening, closing or resizing **Contents**
now covers or reveals the left side of the drawing. Keep the zoom and the
screen position of every visible object fixed. Keep the controls reachable
in the remaining space.

For example, widen Contents to half the window. A card on the right stays
in place. Close Contents to see the hidden area again, or choose
[Fit](../../VIEWER.md#zoom-and-framing) to see the whole diagram beside it.

## Return home after a restart (2026-12-16)

The owner chose the Locus Map icon as a way home when a tab still points
to a previous launch. Keep it at the far left of the project row, outside
the scrolling tabs. The Contents toggle stays on the location row.

For example, if opening Personal fails because its project ID expired,
choose the icon and then Personal. [Workspace home](../../VIEWER-LAUNCH.md#recover-a-running-workspace)
opens the current server's root without carrying the old project ID or
launch credentials. The same action works on a custom port.
