---
title: "Open named libraries and save native drawings"
type: adr
status: active
accepted: "2026-12-04"
---

# Open named libraries and save native drawings

## Decision

Register direct library folders in `~/.locus-map/projects.toml`. A tab may declare a separate source checkout for originals, build inputs, and Tasks. Show Tasks for configured sources. JSON v1 keeps its project roots, source bindings and Tasks switch.

The ordinary viewer uses loopback port 8181 by default. Its launch URL grants workspace access and, when enabled, file writes for the current process.

A personal drawing lives in the official Excalidraw editor until the first explicit Save. The chosen name creates a native `.excalidraw` file without replacing any existing file. Later saves check the acknowledged file revision. The portable Map format keeps its own semantic admission. Refresh updates the library contents while keeping the active editor mounted.

## Reason

People can collect maps from multiple sources in one folder. Artists and agents can deliver files to the same library without each kind of document taking on the other's save rules.

## Reader example

Draw and save **Weekly plan** in Personal. While editing the drawing, generate a portable map in a subfolder and select **Refresh library**. The map appears in Contents. Save the drawing and reopen it from the same tab after restarting the viewer.

See the [viewer launch guide](../../VIEWER-LAUNCH.md) for configuration and saving. This decision supersedes [ADR-002](../ADR-002-2026-12-03-project-selector/ADR-002-2026-12-03-project-selector.md).
