---
title: "Keep library tabs and document location on fixed rows"
type: adr
status: active
accepted: "2026-12-05"
updated: "2026-12-27T01:39:42Z"
source_commit: "64af79df4e11"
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

## Share a draft from its status (2026-12-18)

The owner moved the separate **Prompt** action into **Unsaved changes**.
Readers can now share the changes where they first see the reminder. Place
**Discard** beside it and keep both actions on the existing toolbar row.

For example, move a card and open **Unsaved changes**. Copy the component
summary and attach the draft PNG. After the agent rebuilds the file,
**Refresh library** leaves the edit visible. **Discard** opens the saved
replacement. See [sharing a draft](../../VIEWER.md#share-or-discard-unsaved-changes)
for scope and recovery.

## Explain copied cards and share the image separately (2026-12-27)

The owner found that copying one card produced a list of diagnostics for
its individual parts. A new arrow could end at the same point in two
drafts while only one end was attached. Show the affected names, describe
the shared identity once and identify the actual drawing connections.
Let the reader explain the purpose of the copy in the prompt.

For example, copy a card, draw an arrow to it and open **Unsaved changes**.
Check that the summary distinguishes the copy from the original. Paste
the prompt, then use **Copy PNG** and paste the drawing. The separate
actions let the reader choose the clipboard content at each step.
Keep [download and exact edit export](../../VIEWER.md#share-or-discard-unsaved-changes)
available when image paste is unavailable or the agent needs binding details.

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

## Open a page or fold its branch (2026-12-18)

A page can explain a topic and group its details. Select its title to read it.
Use a separate, always visible arrow immediately to the left of the title
to fold the branch. Reserve space for that control when a long title is cut
short. Folding preserves the open page.

For example, open Deployment under Gates, then collapse Gates. Deployment
stays open and the closed branch marks its location. Select Gates to read
the parent page without expanding its children. A page can have several
incoming links, so only the [explicit parent](../../LOCAL-DOCUMENT.md#group-pages-without-moving-files)
or the folder hierarchy determines its place in Contents.

## Inspect library warnings in the header (2026-12-19)

The owner saw three changed files in **Contents** under a message suggesting
that pages were missing. Keep the tree for navigation. Show the count beside
**View** and open the details on demand without moving the canvas.

For example, replace three map files while the library is open. When the
viewer detects the replacements, **Library warnings** lists the three paths
and suggests **Refresh library**. A missing file referenced by
`locus-map.toml` gets its own message naming the path to check.
