---
title: "Build and open task maps as ordinary Locus Map documents"
type: adr
status: active
accepted: "2026-12-03"
updated: "2026-12-15T17:07:05Z"
description: "One public build and saved-document opening path for ordinary and task maps"
---

# Build and open task maps as ordinary Locus Map documents

## Decision

The owner chose one public build and opening path for every project. When a build is needed, the agent uses `locus-map build` and delivers the ordinary portable `.locus-map.json` document. Opening Tasks restores its saved scene through the same document-opening path as another map. Selecting a task uses the existing Inspector. The task-specific work is reading `task.v3` facts and resolving the selected task's original `task.md` within its configured source.

For a task project, the agent reads the [Map skill](../../../skills/locus-map/SKILL.md) and its [task map reference](../../../skills/locus-map/references/04-author/task-maps.md). It finds the source through the project registry. Resolve `taskSources[].path` under `sourceRoot` when supplied, otherwise under `root`. Resolve that source's `map` under its task directory, defaulting to `map.mjs`. The agent creates or edits that project file, conventionally `.tasks/map.mjs`, preserving operator edits.

The normal authoring routes include PlantUML, JavaScript that emits a diagram source, and a reviewed research module using the documented `--author` route. A generator may emit `*.map.json` as input to the shared build. The portable document carries the built model and scene. See [diagram sources](../../DIAGRAM-SOURCE.md) and [reading a saved document](../../LOCAL-DOCUMENT.md#open-a-saved-document).

This decision supersedes the build output and opening mechanism in [ADR-003](../ADR-003-2026-12-03-project-authored-task-maps/ADR-003-2026-12-03-project-authored-task-maps.md). The project still owns its editable map source. Task records supply the facts from which it draws nodes and directed relations.

## Implementation at acceptance

The worktree exposes `locus-map tasks build`, which writes a sibling `*.map.json`. The Tasks server reads that diagram source, and the Tasks component calls `createScene` as it opens the result. These are three differences from the accepted contract for the architecture review to trace. This decision records the target. Implementation and verification require separate evidence.

## Acceptance example

Build a task project's document through `locus-map build`. Open it as a saved map and through its project in the viewer. Both should restore the saved card positions and arrow geometry. With the local task source available, selecting a task should open its rendered `task.md` in the Inspector.
