---
title: "Select canvas projects from one user registry"
type: adr
status: superseded
accepted: "2026-12-03"
---

# Select canvas projects from one user registry

## Decision

Use one project selector in the viewer header. List every entry from the operator's `~/.locus-map/projects.json` in registry order, using its configured display name. Selecting an entry opens the canvas or map library for its configured folder in the running viewer. Remove the separate **Maps / Tasks** switch.

Each entry names a project, its repository root and the folder to display. Resolve relative repository roots from the registry directory and folder paths from the declared repository root. Several entries may share a repository root. The [viewer launch guide](../../VIEWER-LAUNCH.md#register-project-tabs), reachable from `locus-map view --help` and the Map skills, is the owner of the instructions for adding a folder.

## Reason

A reader chooses the collection they want to open. Putting its name and folder in one entry lets the operator expose maps and tasks from the same repository as peers alongside projects from other repositories. Adding a collection requires a registry entry and no change to the navigation code.

## Acceptance example

For one repository, register **Locus Map: Maps** for `.locus-map` and **Locus Map: Tasks** for `.tasks`. Register **Prediction** from another repository. All three names appear in the same selector. Selecting **Locus Map: Tasks** opens its task canvas in one action. Task records supply the dependency graph; the operator does not have to maintain a separate `.mjs` file for those edges.

## Implementation status

Superseded by [ADR-005](../ADR-005-2026-12-04-named-libraries/ADR-005-2026-12-04-named-libraries.md). Libraries can be registered directly, and Tasks remains a section for configured sources.
