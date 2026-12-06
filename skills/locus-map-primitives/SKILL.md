---
name: locus-map-primitives
description: "Explains Locus Map files, canvas elements, cross-canvas destinations, foldable trees and reading materials. Use to select a supported primitive or run its installed example."
---

# Locus Map primitives

Start with the operation the reader needs. For the process of researching and delivering one connected diagram, use `locus-map`. For independently reviewed claims, use `locus-map-research`.
Resolve product paths below from `productRoot` in `locus-map doctor --json`. Its `primitivesSkillPath` locates this installed entry.

## Which file owns the change?

| Author's change | File and scope |
| --- | --- |
| Add a step, directed relation or note | Edit the Draw-authored `.puml` or the admitted schema-v1 `.map.json` input in the diagram folder. Draw owns source syntax and geometry. |
| Build a researched view | An author `.mjs` consumes the accepted packet projection. Use the research skill for source bindings and independent admission. |
| Open or save a canvas | A delivered `.locus-map.json` contains the model, views and scenes. Viewer Save preserves presentation edits. Update facts in the source and rebuild. |
| Link separate documents | A project catalog names member files, stable addresses and links. Each member keeps its own model and save boundary. |
| Group project tabs | The user registry `~/.locus-map/projects.toml` names library folders. See `docs/VIEWER-LAUNCH.md`. |
| Select supported input and family | Read the product's `docs/capabilities.json`. It lists routes, profiles and limits. |

Use the library selected by the reader for delivery. The conventional project folder is `.locus-map/DIAGRAM/`.
Keep its named source, delivered `DIAGRAM.locus-map.json` and reopen instructions there.
Build into a new `artifacts/builds/N/` directory. For PlantUML the build emits `source.map.json` there, alongside the finished document, PNG and check report.
A JavaScript generator can write the schema-v1 JSON **input** deliberately, for example to declare a folding tree. Keep the generator. Generated build files belong to the build.
For updates to a file a reader may already have saved, follow `skills/locus-map/references/folder.md`.

## Nodes, arrows and reading material

A node has a stable ID and a visible label. A relation names its source and target and gives the connection a meaning. Placement, reading areas and proximity do not add relations.
Use [element fields and reading files](references/reading-files.md) to add a short note, a full Markdown or HTML document or supporting sources to a node or arrow.

## Which navigation does the reader need?

- **Within one saved document.** Each view selects existing nodes and edges from one model. A `chain.links` entry names `fromViewId`, a node/edge `trigger` there and `toViewId`.
  These links form an acyclic graph and target views. Return via the ancestor trail, sidebar or visit history.
  The ordinary `build --source` creates one semantic view. Linked views of one model use an admitted author module or canonical integration (`docs/VIEW-CHAIN.md`).
- **Between saved documents.** Register the delivered files in one catalog. For a parent and child in one section, use `.locus-map/TOPIC/project.json`. Member paths resolve beside that catalog.
  Copy each member's `modelId` and view ID from its saved document. Bind one source `{map, view, trigger}` to one `{map, view}` with an optional `node`.
  A trigger belongs to its source view. An internal link on that trigger takes precedence. See the [worked catalog](assets/batch/project.json).
- **What a destination looks like.** A linked element can show ↘ on the canvas. Hover or focus it to see **Destination diagram** and the destination name.
  A project target names the document, view and optional card, omitting repeated titles. Click ↘ or the named Inspector action to open it.
- **Two ways back.** An authored ↘ on the child can point to one fixed parent card. The viewer's **Return to** remembers the actual source of the visit.
  On direct entry it looks for a matching incoming link, preferring the section entry as source for the same target. It can fall back to the section entry.
  For this behavior in an explicit project, keep parent and child in one contents section, as in the example. A section entry on a fresh visit has no parent to return to.
  The viewer uses incoming links for this lookup. An outgoing reverse link on every content card is unnecessary.
- **Project contents.** By default, omit `navigation` or list only diagram pages (`{map, view}`, optionally grouped) so the sidebar reflects real canvases.
  Add in-page card anchors (`{map, view, node}`) to `navigation` only when the reader explicitly asks for sidebar jumps to cards inside a page;
  the viewer renders card anchors smaller and muted so they stay distinct from page destinations. Expanding a group shows its children in the sidebar.
  Use `locus-map view TOPIC` (or `locus-map view --project [TOPIC|FILE]`, or `npx @locus-forge/locus-map view ...`)
  from the project root; `--source-root` defaults automatically under `.locus-map/`.
  See `docs/LOCAL-DOCUMENT.md` and `docs/VIEWER-LAUNCH.md` for discovery and launch modes.

## Fold a branch on the canvas

For a single-root semantic tree, use a schema-v1 JSON source with `readingTree.rootId` and `readingTree.edgeIds`.
List the existing ownership edges in sibling reading order. A second parent, cycle or cross-link needs an ordinary graph to preserve the actual dependencies.
The compact reading projection lays the tree out left-to-right. Branch controls collapse descendants in View. Edit and Save retain the full drawing.
Use the [installed batch example](assets/batch/README.md) to build linked documents, open an addressed card, read its material and fold one branch.

For per-node bodies, badges and icons, follow [card presentation](references/card-presentation.md).
