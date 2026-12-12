# Locus Map example gallery

Browse all six diagrams here on GitHub. The PNGs open without installing Locus Map or starting a server. Each example also includes a portable map for the interactive viewer and the JavaScript source that builds it.

Start with the [overview](#overview), or jump to [system architecture](#system-architecture), [build and edit sequence](#build-and-edit-sequence), [saving a map](#saving-a-map), [the workspace](#the-workspace) or [workflow ownership](#workflow-ownership).

## Overview

Follow a repository question through authoring, layout, editing and saving. In the interactive map, select the ↘ arrow on a topic card to open one of the five detailed views.

![Four steps from a repository question to a saved map, with five linked architecture topics below.](renders/01-overview.png)

[Full-size PNG](renders/01-overview.png) · [Interactive map](main/main.locus-map.json) · [Source](main/main.mjs)

## System architecture

See which modules own the model, scene, viewer and saved document, and where Locus Draw and Excalidraw fit.

![Map modules and their connections to Draw, Excalidraw and local files.](renders/02-system-architecture.png)

[Full-size PNG](renders/02-system-architecture.png) · [Interactive map](architecture/system-architecture/system-architecture.locus-map.json) · [Source](architecture/system-architecture/system-architecture.mjs)

## Build and edit sequence

Follow the numbered arrows from build to save. Select a participant icon or name to read its responsibilities and sources.

![Five participants exchange ten messages to build, restore, edit and save a diagram.](renders/03-build-and-edit-sequence.png)

[Full-size PNG](renders/03-build-and-edit-sequence.png) · [Interactive map](architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json) · [Original source](architecture/build-and-edit-sequence/build-and-edit-sequence.mjs.txt)

## Saving a map

See why moving a card can pass validation while reversing a mapped arrow can prevent a save.

![Checks between the editor and the file store protect the model and preserve earlier revisions.](renders/04-save-and-admission.png)

[Full-size PNG](renders/04-save-and-admission.png) · [Interactive map](architecture/save-and-admission/save-and-admission.locus-map.json) · [Source](architecture/save-and-admission/save-and-admission.mjs)

## The workspace

Follow a project from its local registry through library discovery to the page list, canvas and Inspector.

![Project configuration feeds the library scanner, page list, task views and source navigation.](renders/05-workspace-and-surfaces.png)

[Full-size PNG](renders/05-workspace-and-surfaces.png) · [Interactive map](architecture/workspace-and-surfaces/workspace-and-surfaces.locus-map.json) · [Source](architecture/workspace-and-surfaces/workspace-and-surfaces.mjs)

## Workflow ownership

Locus Map defines the research workflow and checks its results. Locus Pi runs the agents. Locus Skills maintains task records, and Locus Draw lays out the scene.

The dashed arrows show a **proposed** stage summary. For example, a card could explain why two of three required replies leave a stage incomplete. The current viewer does not display this summary.

![Solid arrows connect the workflow, Pi, Map verification, task records and drawing library. Dashed arrows show a proposed path from verification to the Inspector.](renders/06-workflow-ownership.png)

[Full-size PNG](renders/06-workflow-ownership.png) · [Interactive map](architecture/workflow-ownership/workflow-ownership.locus-map.json) · [Source](architecture/workflow-ownership/workflow-ownership.mjs)

## Open the interactive library

From the repository root with the [CLI installed](../README.md#install-from-npm), run the following command and open the local address it prints.

```sh
locus-map view .locus-map/locus-map.toml --read-only
```

For a [built source checkout](../CONTRIBUTING.md#checks), use the repository CLI instead.

```sh
node scripts/locus-map.mjs view .locus-map/locus-map.toml --read-only
```

Select a card or arrow for its explanation and source references. A citation points to material you can check. The diagrams are authored examples, and a successful build alone cannot verify their claims.

## Refresh an example

Run builds from the root of a prepared checkout. Use a fresh output directory to keep the PNG and check report together. For example, to rebuild the workflow diagram, run the following commands.

```sh
out=$(mktemp -d)
node scripts/locus-map.mjs build \
  --source .locus-map/architecture/workflow-ownership/workflow-ownership.mjs \
  --style default --out-dir "$out/workflow-ownership"
```

Inspect the PNG and check report. If the build returns `candidate`, [review the candidate](../docs/VIEWER-LAUNCH.md) before replacing a map that may contain manual edits. Keep the selected document and its matching PNG together in the gallery. For the example above, the preview is `renders/06-workflow-ownership.png` relative to this README.

The system architecture, save and workspace topics use the same build command with their own source paths.

The sequence is a saved compatibility example. Open its portable document directly.
Its original source is archived as text so it cannot overwrite the document or
start a new build with a retired profile. The stored view preserves five compact
icon-and-name headers and the ten ordered messages. To author a new example,
[choose a supported composition](../docs/DIAGRAM-SOURCE.md#choosing-a-source-layout)
and work on a copy.

After adding a topic or changing its title or question, update the [catalog](locus-map.toml) as needed and rebuild the overview last. Use the same preview and candidate checks for the overview.

```sh
out=$(mktemp -d)
node scripts/locus-map.mjs build --source .locus-map/main/main.mjs \
  --style default --out-dir "$out/main"
```
