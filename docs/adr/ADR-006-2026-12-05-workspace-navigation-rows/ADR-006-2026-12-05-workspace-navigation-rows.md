---
title: "Keep one stable header above the canvas"
type: adr
status: active
accepted: "2026-12-05"
updated: "2026-12-28T15:01:01Z"
source_commit: "31ddff9c21c3"
update_event: "user_request"
context: "changes=L files=10"
---

# Keep one stable header above the canvas

## Show the library root and topic folders (2026-12-28)

The owner wants readers to find the files behind a page directly from
**Contents**. Pin the project name over the registered library folder.
Show the topic folder and its source filename below each title so readers
can tell which file to edit before opening a page. Use the catalog's
`.mjs` or `.puml` source and keep the folder alone if no source is known.
Indent by physical folder depth. For example, `billing/orders/orders.mjs`
appears as `orders/orders.mjs` one level below `billing/billing.mjs`. A manifest
parent still guides direct return and the overview author. It cannot
make sibling folders look nested.

Keep one filename and its actions below the tree. Show `orders.mjs` first
when available and keep the saved document one click away. This replaces
the [three footer rows](#one-workspace-header-2026-12-27) and the former
[placement by declared parent](#open-a-page-or-fold-its-branch-2026-12-18).
See [nesting pages](../../LOCAL-DOCUMENT.md#nest-pages-in-contents).

## One workspace header (2026-12-27)

Reserve one compact header for navigation and drawing controls. This replaces
the separate project, location and selection rows from December 5. The Home
link and **Contents** toggle stay at the left. Keep short project lists in
reach. Use a picker for longer lists and group secondary tools in menus when
space runs short.

Readers following a card link used to lose drawing space to an extra row.
The document build caption also took space away from every map. Place the
card name and **Inspect card** in the header. Keep the running version and
the document's producing versions separate inside **Viewer settings**.
The [folder layout](#show-the-library-root-and-topic-folders-2026-12-28)
replaces the fixed block of project, document and source paths below the
tree. Only the tree scrolls. Inserting file paths after the selected page
made neighboring rows move as the selection changed.

For example, follow a link to a service with **Contents** closed. Inspect the
card, open an attached diagram, then return. The top and bottom of the map
stay in place. Open **Contents** to copy the saved path or open the source.
When the tree already shows the return destination, its row is enough.
Keep a compact return arrow for embedded diagrams and link origins that
would otherwise be hard to find. **Backspace** follows that same return
in View. Editing and text entry retain their own keyboard behavior.

See [registering project tabs](../../VIEWER-LAUNCH.md#register-project-tabs) and
[opening a project](../../LOCAL-DOCUMENT.md#open-a-project).

## Align the project menu with Contents (2026-12-27)

The owner chose a project list that shares the surface and shadow of
**Viewer settings**. With **Contents** visible, align the list with both
edges of the sidebar so fragments of page titles do not show beside it.

For example, open the [project menu](../../VIEWER-LAUNCH.md#register-project-tabs)
after resizing **Contents**. The list fits inside the sidebar and the
drawing stays in place. Close the sidebar and the same list opens under
the project button. In a narrow window, include the choices directly
in **Projects and library**.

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
to a previous launch. Keep it at the far left of the header. The **Contents**
toggle stays next to it.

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
the parent page without expanding its children. The [folder layout](#show-the-library-root-and-topic-folders-2026-12-28)
supersedes the earlier option to place a page under a declared parent in
Contents. The separate title and fold controls still apply.

## Inspect library warnings in the header (2026-12-19)

The owner saw three changed files in **Contents** under a message suggesting
that pages were missing. Keep the tree for navigation. Show the count beside
**View** and open the details on demand without moving the canvas.

For example, replace three map files while the library is open. When the
viewer detects the replacements, **Library warnings** lists the three paths
and suggests **Refresh library**. A missing file referenced by
`locus-map.toml` gets its own message naming the path to check.
