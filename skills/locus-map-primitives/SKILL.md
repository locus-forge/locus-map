---
name: locus-map-primitives
description: "Locus Map authoring reference for card fields, files, cross-map links, foldable trees and reading materials. Look up a specific operation or run a worked example."
---

# Locus Map authoring reference

Start with the operation the reader needs. For the process of researching and delivering one connected diagram, use `locus-map`. For independently reviewed claims, use `locus-map-research`.
Resolve product paths below from `productRoot` in `locus-map doctor --json`. Its `primitivesSkillPath` locates this installed entry.

## Which file owns the change?

| Author's change | File and scope |
| --- | --- |
| Add a step, directed relation or note | Edit the namesake `.mjs`, Draw-authored `.puml` or admitted schema-v1 `.map.json`. Draw owns syntax and geometry. Map checks semantic bindings. |
| Build a researched view | An author `.mjs` consumes the accepted packet projection. Use the research skill for source bindings and independent admission. |
| Open or save a canvas | A delivered `.locus-map.json` contains the model, views and scenes. Viewer Save preserves presentation edits. Update facts in the source and rebuild. |
| Group pages in **Contents** | Nest topic folders or set `parent` in the child’s `[topics."..."]` table in the library’s `locus-map.toml`. |
| Link separate documents | Use `[[links]]` in `locus-map.toml` for a jump from a card or relation. Each document keeps its own model and save boundary. |
| Group project tabs | The user registry `~/.locus-map/projects.toml` names library folders. See `docs/VIEWER-LAUNCH.md`. |
| Select supported input and family | Read the product's `docs/capabilities.json`. It lists routes, profiles and limits. |
| Set Inspector description policy | Optional `settings.toml` (`locus-map settings --json`). See `skills/locus-map/references/04-author/inspector-descriptions.md`. |

Use the library selected by the reader for delivery. The conventional project folder is `.locus-map/DIAGRAM/`.
Keep its named source, delivered `DIAGRAM.locus-map.json` and reopen instructions there.
Build into a new `artifacts/builds/N/` directory. For PlantUML the build emits `source.map.json` there, alongside the finished document, PNG and check report.
A JavaScript generator can write the schema-v1 JSON **input** deliberately, for example to declare a folding tree. Keep the generator. Generated build files belong to the build.
For updates to a file a reader may already have saved, follow `skills/locus-map/references/01-context/folder.md`.

## Nodes, arrows and reading material

A node has a stable ID and a visible label. A relation names its source and target and gives the connection a meaning. Placement, reading areas and proximity do not add relations.
For interactive explanations, use [element fields and reading files](references/reading-files.md) for a useful note and supporting sources on every node and arrow unless narrowed.
See `skills/locus-map/references/04-author/inspector-descriptions.md` for policy, relevance gating, and organized `materials/`.

## Which navigation does the reader need?

Choose navigation to match the requested spatial model. A growing continuous canvas does not
need child pages merely to fit a viewport; use links or nested pages when they serve the request,
such as linking a structural architecture view into component, workflow or sequence views.

- **Within one saved document.** Each view selects existing nodes and edges from one model. A `chain.links` entry names `fromViewId`, a node/edge `trigger` there and `toViewId`.
  These links form an acyclic graph and target views. Return via the ancestor trail, sidebar or visit history.
  The ordinary `build --source` creates one semantic view. Linked views of one model use an admitted author module or canonical integration (`docs/VIEW-CHAIN.md`).
- **Between saved documents.** Place related subtopics directly under `.locus-map/TOPIC/SUBTOPIC/SUBTOPIC.locus-map.json`
  (no `pages/` wrapper) and add an optional `.locus-map/locus-map.toml` for `[[links]]`, `order`, `entry`, `[models]`, or `[topics."..."]`.
  Every root `map` path in `locus-map.toml` resolves relative to `.locus-map/`. Bind one source `{map, view, trigger}`
  to one `{map, view}` (with optional `node` on `.locus-map.json`, or `view = "sketch"` on `.excalidraw`).
  A trigger belongs to its source view. An internal link on that trigger takes precedence. See the [worked library manifest](assets/batch/locus-map.toml).
- **What a destination looks like.** A linked element can show ↘ on the canvas. Hover or focus it to see **Destination diagram** and the destination name.
  A topic target names the document, view and optional card, omitting repeated titles. Click ↘ or the named Inspector action to open it.
- **Two ways back.** An authored ↘ on the child can point to one fixed parent card. The viewer's **Return to** remembers the actual source of the visit.
  When a topic opens directly, **Return to** uses its declared parent page first. Otherwise the viewer can use an incoming link or the enclosing topic entry.
- **Topic contents.** To group pages without moving files, set the child’s `parent` to the parent topic’s folder path relative to the library root.
  Set `title` in `[topics."..."]` when a nested page keeps a standalone system prefix on its canvas and needs a concise **Contents** label without repeating its parent’s system prefix.
  For both ways to nest pages in a space, see `skills/locus-map/references/01-context/folder.md`. See `docs/LOCAL-DOCUMENT.md` for ordering and drafts.
  Select the page title to open it. The arrow to its left folds or expands the branch. A link between pages leaves the hierarchy unchanged.

## Fold a branch on the canvas

For a single-root semantic tree, use a schema-v1 JSON source with `readingTree.rootId` and `readingTree.edgeIds`.
List the existing ownership edges in sibling reading order. A second parent, cycle or cross-link needs an ordinary graph to preserve the actual dependencies.
The compact reading projection lays the tree out left-to-right. If that conflicts with requested axes or adjacency, use an ordinary graph.
Branch controls collapse descendants in View. Edit and Save retain the full drawing.
Use the [installed batch example](assets/batch/README.md) to build linked documents, open an addressed card, read its material and fold one branch.

For per-node bodies, badges and icons, follow [card presentation](references/card-presentation.md).
