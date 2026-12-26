# Explore Locus Map

Try the [C4 map from the README](#builder-and-viewer) or start with the [overview](#overview).
Explore [system architecture](#system-architecture), [your first edit](#build-and-edit-sequence), [saving](#saving-a-map), [finding maps](#the-workspace), [research roles](#workflow-ownership) or the [foldable capabilities roadmap](#capabilities-roadmap).
In the viewer, select a card or an arrow to read its explanation and inspect the cited code.

## Open the interactive library

From the repository root, open this library on a free port with the installed CLI.

```sh
locus-map view --local --read-only
```

Use the private address printed in the terminal. Choose a topic in **Contents** or click the folded corner of a topic card on the overview.
To try an edit, [open a writable copy](../docs/LOCAL-DOCUMENT.md#open-a-saved-document) of the [overview](main/main.locus-map.json). Move **One portable file**, save and reopen the copy.
The maps are source drafts. Their references let you check the claims.

## Overview

How does the author turn a question into a file you can edit? Select **One portable file** to see what connects the facts to the drawing.
Compare moving a node with renaming it, then pick a topic along the bottom.

[Open document](main/main.locus-map.json) · [Author source](main/main.mjs) · [Library navigation](locus-map.toml) · [How the overview links to topics](../docs/LOCAL-DOCUMENT.md#reserved-project-main-page-mainmainmjs)

![An author and a viewer share one map file. Five topic cards suggest where to go next.](renders/01-overview.png)

## Builder and viewer

Follow the two arrows into **Map file**. Which tool creates the file and which one opens it?
Select **Map viewer** and expand **Sources** to find the code behind the Inspector.

[Open document](architecture/map/map.locus-map.json) · [PlantUML source](architecture/map/map.puml) · [Build your copy](../README.md#create-your-first-map)

![The author supplies the builder with a source file. The reader uses the viewer to open the resulting map.](renders/07-map.png)

## System architecture

Which parts build a portable topic, guard against semantic drift, render notes and previews, and return edit proposals to the author? Read across the three zones — **Author & Build**, **One portable topic**, and **Browser viewer** — then follow the bottom **Edit handoff** loop.

[Open document](architecture/system-architecture/system-architecture.locus-map.json) · [Author source](architecture/system-architecture/system-architecture.mjs) · [Portable file format](../docs/BUNDLE-FORMAT.md) · [Scene identity](../docs/SCENE-ADAPTER.md#identity-and-drift)

![Three-zone horizontal atlas showing Author and Build on the left, One portable topic with Semantic admission and Local server in the center, Browser viewer and Inspector on the right, and an Edit handoff loop below.](renders/02-system-architecture.png)

## Build and edit sequence

Read down the five columns. Follow a source module through the build and a separate viewer launch.
Trace the reply that confirms the new revision. The four bands show time from top to bottom.

Keep the participant columns in place while reading. Moving **Local server** can make its messages overlap even when Save accepts the new positions.
This editable drawing illustrates the message order. For a first move, use the overview above.

[Open document](architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json) · [Author source](architecture/build-and-edit-sequence/build-and-edit-sequence.mjs) · [Participants and messages](architecture/build-and-edit-sequence/source/trace.json) · [Open a single document](../docs/VIEWER-LAUNCH.md#open-one-topic-or-document-isolated-launch)

![Messages between the user, CLI, viewer, local server and file, from build through the first save.](renders/03-build-and-edit-sequence.png)

## Saving a map

Start with a move or a new label. Follow the checks for each edit, then see what happens if another window has already saved the file.

[Open document](architecture/save-and-admission/save-and-admission.locus-map.json) · [Author source](architecture/save-and-admission/save-and-admission.mjs) · [Steps and branches](architecture/save-and-admission/source/workflow.json) · [Save behavior](../docs/LOCAL-DOCUMENT.md#what-save-does)

![The viewer checks the drawing and the local service decides whether it can replace the file.](renders/04-save-and-admission.png)

## The workspace

Follow **Orders** from a file on disk to a row in **Contents**. Compare a new map in an existing library with a change to the project registry.

[Open document](architecture/workspace-and-surfaces/workspace-and-surfaces.locus-map.json) · [Author source](architecture/workspace-and-surfaces/workspace-and-surfaces.mjs) · [Layout](architecture/workspace-and-surfaces/source/layout.mjs) · [Inspector notes](architecture/workspace-and-surfaces/source/inspector.json) · [Library discovery](../docs/LOCAL-DOCUMENT.md#browse-the-project-library)

![Project tabs, a directory scan and the workspace show how a file becomes a page.](renders/05-workspace-and-surfaces.png)

## Workflow ownership

At R4, compare a single research call with an assignment per component. Follow both paths to the source reviewer.
Then follow **Fresh reader** to see when the assessor can use the answer key.

[Open document](architecture/workflow-ownership/workflow-ownership.locus-map.json) · [Author source](architecture/workflow-ownership/workflow-ownership.mjs) · [Research phases](../docs/PI-WORKFLOW.md#phases) · [Run verification](../docs/PI-WORKFLOW.md#post-launch-check-and-acceptance)

![The research team gathers evidence, reviews a proposed view and checks what an independent reader understood.](renders/06-workflow-ownership.png)

## Capabilities roadmap

Start at **Locus Map** in the center and fold or expand any branch with the markers beside each heading.
**Author & Build** fans left through sources, layouts, verification and bundles. **Explore & Edit** fans right through workspace browsing, the Inspector, canvas controls and safe edits.

[Open document](architecture/capabilities-roadmap/capabilities-roadmap.locus-map.json) · [Author source](architecture/capabilities-roadmap/capabilities-roadmap.mjs) · [Foldable reading trees](../docs/DIAGRAM-SOURCE.md#fold-an-authored-tree)

![A two-sided roadmap tree centered on Locus Map, with Author & Build branches extending left in purple and Explore & Edit branches extending right in teal.](renders/08-capabilities-roadmap.png)

## Refresh an example

From the repository root, use the installed CLI to rebuild a trusted source into a new directory. Keep each module with its referenced inputs.

```sh
out=$(mktemp -d)
locus-map build --source .locus-map/architecture/workflow-ownership/workflow-ownership.mjs \
  --out-dir "$out/workflow-ownership"
```

Inspect the PNG and `check.json`. A candidate can differ from a saved layout.
[Compare the two versions](../docs/LOCAL-DOCUMENT.md#regeneration-without-losing-the-previous-map) before replacing an edited map.
Update the matching preview under `renders/` with the selected document. When a topic changes, check its overview link and rebuild the overview last.
