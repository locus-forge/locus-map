# Library layout, navigation, and multi-page series

Each topic folder `<dir>/<name>/` holds **either** a semantic map (`<name>.mjs` building `<name>.locus-map.json`, with optional `<name>.feedback.md`) **or** a standalone `<name>.excalidraw` sketch (never both in one folder).
Workspace tabs (`port`, `[[projects]]` with `name`, `folder`, `source_root`) live in `~/.locus-map/projects.toml`. When a workspace tab is requested, resolve its `folder` and write into the project's permanent checkout rather than a temporary worktree.

## Folder boundaries and shared helpers

- **Excluded folders and local state:** discovery skips `archive`, `artifacts`, `builds`, `materials`, `source`, `helpers`, `data`, `__pycache__`, `node_modules`, and `.*` entries. Topic and task baselines live outside user folders under `~/.locus-map/generated/` (or `LOCUS_MAP_STATE_DIR` outside the repo/library/target); deleting state or moving a path safely yields `publication: "candidate"`, portable `.locus-map.json` files need no private state, and `publication: "published"` does not confirm source facts (see `docs/LOCAL-DOCUMENT.md`). Keep legacy or local sidecars (`.*.generated`, `.*.build-inputs.json`, `.*.locus-map-revisions/`, `*.lock`) out of Git, and never delete a temporary `--out-dir` holding an unreviewed `candidate`.
- **Shared workflow helpers:** keep shared specs and `draw-scene-v1` renderers in `.locus-map/helpers/` and per-run state in `<topic>/<instance>/data/state.json`. Rebuild the instance on state edits, or all consumers when a helper changes.

## Hierarchy and cross-map links (`locus-map.toml`)

For a new tree, nest namesake topics up to eight levels deep. Give each visible parent a page of its own and use `title` for the descriptive name.
Contents indents topics by folder depth and labels each page with its folder. A folder without a page contributes no row. Keep `main/` at the library root. Reserve `archive/` for excluded work.

Use `parent` for overview grouping and direct return. Contents still follows physical folders. Neither arrangement creates a canvas link.
Only move a topic on request. First protect open edits and save a backup of the complete topic and manifest. List every old and new address.
Update topic keys, ordering, entries, parents, model pins, `[[links]]`, source references, imports, material paths, bookmarks and the overview.
Check the old links with their owners before retiring them. Keep the saved document and reconcile any new build candidate with its manual edits.
See **Nest pages in Contents** and **Source-route updates** in `docs/LOCAL-DOCUMENT.md` under the Map package root.

Root `entry.map`, `[models]` keys, `[[links]]` `map` paths, `[topics."<folder>"]` names, and `parent` resolve from the library root (`.locus-map/`).
Inside `[topics."<folder>"]`, `order` lists immediate child folder names (no slashes) and topic `entry.map` / `models` keys resolve relative to `<folder>/`.

```toml
version = 1
title = "Checkout Platform"
entry = { map = "main/main.locus-map.json", view = "main" }
order = ["main", "checkout", "board"]

[topics."checkout"]
order = ["overview", "orders"]

[topics."checkout/orders"]
parent = "checkout/overview"   # Library-relative folder path (acyclic, depth <= 8, outside main/ and drafts/)
title = "Order write workflow" # Concise Contents row without repeating parent's "Checkout · " prefix

[[links]]
from = { map = "checkout/overview/overview.locus-map.json", view = "overview", trigger = "orders-api" }
to = { map = "checkout/orders/orders.locus-map.json", view = "orders", node = "validate" }

[[links]]
from = { map = "checkout/overview/overview.locus-map.json", view = "overview", trigger = "wireframe" }
to = { map = "board/board.excalidraw", view = "sketch" } # Standalone .excalidraw: view = "sketch", no node, never from
```

On a child canvas, add at most one link back on an entry context card when helpful. The viewer’s **Return to** control handles visit history and `parent`. Within a multi-view bundle, `chain.links` takes precedence.

## Visual overview (`main/main.mjs`)

Scaffold `.locus-map/main/main.mjs` with `"$MAP_BIN" init main` (`assets/main-page.mjs`) and build via `"$MAP_BIN" build --source .locus-map/main/main.mjs --out-dir "$tmp/main"`.
Library overview targets (`main/main.mjs` and namesake topics matching `locus-map.toml` root `entry`, section `entry`, or `parent`, plus any module with `overview: true` or `--overview`) automatically run `readingMode: "overview"` checks against the `1280×800` desktop Viewer with `Contents` open (`996×718` canvas: `VIEWER_FIT_ZOOM_MIN >= 0.55`, `VIEWER_FIT_ZOOM_WARNING >= 0.70`, `VIEWER_RENDERED_TEXT_MIN`). Keep overview pages compact and drill down via card links or `parent`; pass `--multi-screen` (or set `overview: false` in the module) only for an intentionally scrollable `100%`-scale index or detail board, and never wrap zoomed crops of one oversized image in a multi-tab HTML report.
The builder injects `{ project }` (`{ name, title, folder, topics }`, where each `topic` has `{ slug, title, question, mapPath, rootViewId, kind, status, children }`).
Any `main` node whose `sources` resolves to one available diagram path (e.g. `...(topic.mapPath && { sources: [topic.mapPath] })` or `sources: ['checkout/orders/orders.locus-map.json']`) gets a link marker without `[[links]]`.
The generated row uses the topic question or status as a starting point. Replace it with an explanation on the source card before delivery. The reader clicks the card for its own note or Markdown and the corner for the other page. Check both actions.
For example, the Orders card in the overview explains where requests enter. Its destination can explain the retry policy in detail.

## Plan linked views

For each related view, name the question, expected inference, decisive visual evidence and what another view receives. Reuse the design document when available.
Reuse one model of entities, boundaries and directed relationships. In an existing chain, project the same node and
edge IDs (`docs/VIEW-CHAIN.md`). Across separate maps, record the correspondence in existing design notes or shared
author code. Match each (document, view, local ID) to a shared ID. For example, `loans` in the overview and
`issuer` in the checkout sequence can both map to `loan-service` if their role and source agree.
Two local `store` IDs can denote an interface and a specific database. Keep those separate.
These are author decisions. Neither matching labels nor a `[[links]]` transition establishes identity.

Check each page alone first. Then follow its reading order from overview to detail and back. Name the object that
each detail opens. Reconcile roles, versions, notation, quantities and units. Compare a decisive relationship with
its caller and both views at their stated levels. A dependency can expand to several calls or returns.
Reuse layout only when it still fits. Avoid duplicate pages. Separate alternative scenarios and keep every requested view.
After feedback, find every view using the disputed assumption, even when the files do not share a helper. Recheck those views and their links before handover.
For example, correcting who issues a booking confirmation on a component map also reopens that exchange on the sequence diagram. A local label move leaves other readings intact.

## Series workflow (`>= 3` maps)

Author 1–2 maps sequentially yourself. For a series of **3 or more** maps:

1. **Shared first page:** settle topic slugs, shared identifiers, `parent` hierarchy, and `[[links]]` targets, then author, build, and verify **one complete representative page first** on real sources. Test the most consequential shared choice before repeating it. Choose the form again for each different question.
2. **Disjoint topic folders:** author remaining pages in separate `<library>/<topic>/` folders. Authorized parallel workers write **only** their assigned `<topic>/` folder and never edit `locus-map.toml`, `main/main.mjs`, or helpers.
3. **Single integrator pass:** one integrator updates `locus-map.toml` and `main/main.mjs`, builds every topic into `"$tmp/<topic>"` (`main/main.mjs` **last** so `{ project }` sees all built pages),
   refreshes `:8181` in the built-in browser, and verifies **Contents** folding (`INVALID_TOPIC_PARENT` absent), card links, and **Return to** paths.
