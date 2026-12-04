---
title: "Author task maps with the same primitives as other maps"
type: adr
status: active
accepted: "2026-12-03"
updated: "2026-12-02T23:34:59Z"
description: "Project authorship of task maps and the successor to its original build contract"
---

# Author task maps with the same primitives as other maps

## Decision

Tasks and Maps share their authoring primitives, official Excalidraw renderer and Inspector. Each project owns its task map. During a Map skill run, the agent creates or edits the project's author module, conventionally `.tasks/map.mjs`. On later runs it reads the existing module and preserves the operator's edits.

The module uses `task.v3` records to define the map's nodes, directed relations and presentation. The records own task identities, original file paths, status, hierarchy and dependencies. For example, a task's `depends_on` identifies a prerequisite, which the map can show as a **Blocks** arrow from that prerequisite to the task. A shared exporter may supply those facts as JSON. Each project's module decides how to draw them using standard map primitives.

## Build and reading

The [shared build and opening decision](../ADR-004-2026-12-03-shared-map-build-and-open/ADR-004-2026-12-03-shared-map-build-and-open.md) supersedes the original build output and opening mechanism below. Source selection and project authorship still apply.

In the project registry, resolve `taskSources[].path` against the entry's `sourceRoot` when supplied, otherwise its `root`. The source's optional `map` path resolves inside that task directory and defaults to `map.mjs`. A nested value such as `views/work.mjs` selects an authored file under the same directory.

The original design ran the selected JavaScript module in an explicit local build and wrote `*.map.json` beside it for the viewer's HTTP service to read. General map authoring also supports PlantUML. This task-source contract selects a JavaScript author module.

The current project Tasks section opens the result, and selecting a task opens its original in the existing Inspector. The [project selector decision](../ADR-002-2026-12-03-project-selector/ADR-002-2026-12-03-project-selector.md) can be delivered independently. See the [project Tasks guide](../../VIEWER-LAUNCH.md#open-a-projects-local-tasks).

## Reason and acceptance

The owner wants a project to be able to change its task diagram with the same tools used for its other diagrams. Keeping the map source in the project lets the operator edit card and relation presentation while task records continue to supply the underlying facts.

Change a card's presentation in the project's author module, add a prerequisite in a task record, and rebuild. The project edit survives, the arrow leads from the new prerequisite to its dependent, and selecting the dependent opens its `task.md`. Reopen this decision if a project needs a different authoring or build boundary.
