---
updated: "2027-01-02T07:25:35Z"
source_commit: "5dd18c3e58bd"
update_event: "user_request"
context: "changes=S files=1"
---

# Viewing and saving the result file

For launch modes, `~/.locus-map/projects.toml`, **Viewer settings**, named project tabs and agent instructions, see [Start the local viewer](VIEWER-LAUNCH.md). The local viewer opens the workspace library, a topic directory, or a saved `.locus-map.json` file. **Save** writes the current document. Single-file mode also supports comparing a regenerated candidate with the previous version.

## Browse the project library

For all registered projects, [open the workspace](VIEWER-LAUNCH.md#open-a-viewer) with `locus-map view`. To isolate the current library, run the following from the directory that contains its `.locus-map`.

```sh
locus-map view --local
```

Open the address printed by the launcher. The library uses a **namesake topic whitelist**: a folder `<dir>/<name>/` (up to eight levels deep under `.locus-map/`) is a **topic** iff it contains at least one namesake primary file: `<name>.locus-map.json`, `<name>.mjs`, `<name>.excalidraw`, or `<name>.puml`. Only `locus-map.toml`, optional `settings.toml`, optional `preferences.md`, and topic/group folders belong at the library root — loose files at root are ignored. Every row in `Contents` maps directly to a real page: a source (`.mjs` / `.puml`) paired with its built `<name>.locus-map.json` collapses into a single sidebar row, while a source without a built `.locus-map.json` renders as an [UNBUILT topic](#build-an-unbuilt-topic) with source details and the available actions. A folder without its own page contributes to the indentation of its descendants but has no row. Pages from the same folder stay together. Nested subtopics live directly under `<topic>/<subtopic>/` (no `pages/` wrapper).

Open **Library warnings** in the header to check the paths of unavailable files, competing files or configuration errors. The warning count is visible even in an empty library. If a file changed on disk, select **Refresh library** to read it again. If the viewer cannot find a file listed in `locus-map.toml`, check the relative path or restore the file.

Place deliverable files outside ignored directories. Before recursing, the scanner skips hidden `.*` entries, symbolic links, and reserved directories: `archive/`, `artifacts/`, `builds/`, `materials/`, `source/`, `helpers/`, `data/`, `__pycache__/`, `node_modules/` (as well as legacy `build-N/`, `preflight/`, and `viewer-check/`). Active review variants live under `<topic>/drafts/<variant>/<variant>.*` and appear inline as individual `DRAFT` rows at the end of their nearest real parent page (or at top level when no final parent exists yet), with no `Drafts` folder wrapper row. Remove temporary agent-created draft variants after publishing the chosen final map (any legacy files left under `<topic>/archive/` remain hidden from discovery). Select **Refresh library** to discover added or removed files, revalidate atomically replaced regular files, and update a clean active map while keeping its `map`, `view`, and `node` selection when still present; unsaved edits and write locks stay intact. To define cross-document links, custom ordering, topic titles, `modelId` pins, `taskSources`, or `mapSources`, add a single optional [library manifest](#open-a-project) (`<folder>/locus-map.toml`).

### Shared workflows and run data

A workflow and each of its runs can have separate pages in **Contents** while sharing
[one Draw renderer](DIAGRAM-SOURCE.md#processes-and-repeated-runs). For example, in a document review library,
put the step definitions in `.locus-map/helpers/review-spec.mjs`. Have `helpers/review-renderer.mjs`
import the spec and export `render(id, state = {})`. Keep all coordinates and measurements there.
The two entry modules below are relative to `.locus-map/`.

```js
// review/review.mjs
import { render } from '../helpers/review-renderer.mjs';
export default () => render('review');
```

```js
// review/batch/batch.mjs
import { render } from '../../helpers/review-renderer.mjs';
import state from './data/state.json' with { type: 'json' };
export default () => render('batch', state);
```

For a status change, edit only `review/batch/data/state.json` and rebuild `batch.mjs`.
For example, changing `{"item-0":"Pending"}` to `{"item-0":"Approved"}` updates that badge
in the run when the renderer reads `state[step.id]`. The template stays neutral.
Rebuild all affected pages after changing the shared spec or renderer. The library skips
`helpers/` and `data/` during page discovery. To observe changes, explicitly
[declare each page's inputs](VIEWER-LAUNCH.md#observe-inputs-for-an-ordinary-map), including its
helpers and any state file. Refreshing the library does not execute the modules.

### Build an unbuilt topic

Open the writable operator address for a library registered in `projects.toml`. Select an **UNBUILT** row in **Contents** and check the source path. Use the source button to open it in your [selected editor](VIEWER-LAUNCH.md#choose-an-editor).

**Build only trusted sources.** JavaScript runs as local Node code with your permissions, including access to files and the environment. Review its imports and any code in referenced materials too. The worker limits runtime and output but provides no sandbox. Opening a topic or refreshing the library never runs the module.

Select **Build** next to the source button. For a map source, the viewer checks the result with the [usual browser build](DIAGRAM-SOURCE.md#output-and-failure-behavior), creates the sibling map and opens its first saved view. For example, `billing/billing.mjs` creates `billing/billing.locus-map.json`. If you leave the topic, the build can finish without moving you back. Use **Refresh library** to find it.

- A namesake `.puml` source up to 24 MiB with [PlantUML support](PLANTUML-SOURCE.md) or a parseable `.mjs` file up to 1 MiB with an explicit `default`, `diagram` or `source` export builds a map. **DRAFT** marks a variant and does not prevent a build.
- For a parseable `.mjs` within the same limit without a recognized map export, **Build** runs the script once. Its working directory is the declared source root, or the topic folder if no source root is configured. The script can overwrite files. A failure can leave partial changes. Review its code before running or retrying.
- After the script exits successfully the viewer refreshes the list of HTML and Excalidraw files in the topic’s `materials/` folder. The list may include earlier files. A successful exit alone does not verify any output. The page stays **UNBUILT** until a saved map exists. File paths can be copied, and the viewer grants no new HTML access. Use the CLI to convert a diagram printed to standard output.
- Read-only sessions, automatically discovered tabs and standalone launches cannot start builds. Where **Copy command** is available, run it from the project directory, then select **Refresh library** and **Open built map**.
- If a build fails or the reply is lost, refresh before trying again. The viewer rechecks the source, the topic lock and the saved file version before automatic opening. A version mismatch leaves the file in place and asks you to inspect it. A warning about build records or cleanup means the map opened but some local housekeeping failed. The viewer creates a new map only. If a map already exists or appears during the build, your copy stays in place. Use the [regeneration workflow](#regeneration-without-losing-the-previous-map) for existing documents.

### Reserved project main page (`main/main.mjs`)

A library can declare a single reserved overview page at `<folder>/main/main.mjs` (and its built `<folder>/main/main.locus-map.json`), using the same namesake topic structure (`main/source/`, `main/materials/`, `main/artifacts/`, `main/drafts/`) in repository checkouts, `--local`, git worktrees, and `Personal` (`~/.locus-map/maps/main/`):

```sh
locus-map init main
locus-map build --source .locus-map/main/main.mjs
```

- **Default entry and sidebar placement:** When `main/` exists (built or unbuilt, subject to `[models]` pin eligibility) and `locus-map.toml` does not explicitly set `entry`, the library opens `main` by default. `main` is pinned as the first top-level row (depth `0`) using its `model.title`, on the same level as other root topics — never as a parent wrapper around unrelated topics, and without attaching a permanent **Return to** pill to topics opened directly from `Contents`. Switching back to an already-open tab preserves the reader's last route; clicking the first row returns to `main`.
- **Read-only `{ project }` catalog injection:** During `locus-map build`, `.mjs` author functions receive `{ ...sourcePrimitives, project }`, where `project` is a deeply frozen portable snapshot derived from the same `discoverLibrary` scanner (excluding `main/`, `drafts/`, and ignored folders; sorted by `locus-map.toml#order`; containing `slug`, `title`, `question`, `mapPath`, `rootViewId`, `kind`, `status`, and `children`, without host absolute paths).
- **Automatic card links.** Any card in `main/main.locus-map.json` whose `sources` unambiguously point to one available library document (`.locus-map.json` or `.excalidraw`, whether `.locus-map/<topic>/...` or library-relative) is automatically bound in memory to that document's root view for [canvas links](VIEWER.md#links-on-cards-2026-12-26) without modifying `locus-map.toml`. Explicit `[[links]]` in `locus-map.toml` always take precedence; ambiguous multi-target cards and unavailable or pin-conflicted targets are skipped.
- **Freshness notice (no auto-execution):** Opening or refreshing the library never executes `main.mjs`. Publishing `main/main.locus-map.json` records the built `project.topics` snapshot in the machine-local `.build-inputs.json` state directory outside Git. When topics are added, removed, or renamed, they appear immediately in `Contents` after **Refresh library** and `main` shows a non-blocking banner (`Project pages changed — rebuild main`) with a copyable rebuild command. Manual Viewer Save layout edits on `main.locus-map.json` are protected by the same candidate/baseline flow as every other `.mjs` topic.

### Find a page and its files

**Contents** keeps the project name and library folder above the scrolling tree. A tab named Platform with `folder = "diagrams/maps"` shows Platform over `maps/`.

The second line of each row shows the topic folder and source filename, such as `billing/billing.mjs` or `orders/orders.puml`. If the library cannot identify a single source, the folder stands alone. Two pages titled API in different `api/` folders include their parent folders, for example `billing/api/api.mjs` and `orders/api/api.mjs`. Hover or focus the row to read the full path from the library root.

The fixed line at the bottom shows the selected page's source filename, such as `billing.mjs` or `billing.puml`. Choose **Show saved map** to use the saved document's actions and **Show source** to return. A page with one file shows that file directly.

Hover over the filename or select it to read or copy the relative path, such as `.locus-map/billing/billing.mjs`. Paths start at the project directory (`source_root` when configured). An external library uses its own folder name as the prefix. **Copy full path** copies the absolute local path. Shared views without host access show and copy only the portable path.

Use the folder icon to reveal a file or the editor icon to open it. The controls beside the project name act on the declared source directory or, without one, the library folder. A missing source directory leaves document actions available. Opening a copied link or disabling saving keeps available local file actions. A manual import has no registered project path.

## Open a saved document

```sh
# From the project root (topic name or relative/absolute path)
locus-map view billing
locus-map view .locus-map/billing/billing.locus-map.json
```

`locus-map` is the installed command (globally via `npm install -g @locus-forge/locus-map` or `./install.sh`, `./node_modules/.bin/locus-map` in an npm project, or `npx @locus-forge/locus-map` without installing); `locus-map doctor` reports whether the viewer is ready. In an unpublished source checkout, run `npm run build` once and then `node scripts/locus-map.mjs` with the same arguments. After a build, open the delivered topic or the actual `bundlePath` it reports.

The command prints an address on `127.0.0.1` with a free port (and also accepts same-origin requests on `localhost` on the same port for local previews). The address's `document` parameter contains the actual absolute path; spaces and Cyrillic are encoded in the usual URL way. Keep the process running while the map is needed in the browser. `Ctrl+C` releases the write permission. `--port` selects the port explicitly; `--read-only` disables writes and locks process-wide.

The address opens the saved scenes through the same [chain bundle admission](BUNDLE-FORMAT.md) as a manual import. Layout is not recomputed. A wrong path or an unsupported document produces a rejection; there is no fallback subject-matter map. Without a document, the application offers to open a file; old `?example=` addresses no longer select demos.

To give another browser on the same computer the current saved view, open the **Share saved diagram** link icon in the toolbar. Choose **Copy address** or **Open saved diagram in a new tab**. Save first to include pending edits. The link carries the document or project and view IDs and grants read access while the viewer process is running. A file imported with **Open** only exists in that tab. Download a copy and launch the saved file with `locus-map view FILE` to give it an address.

## Open a project

Nested topic folders need no manifest to appear in **Contents**. Add a single optional `<folder>/locus-map.toml` at the library root only when you want library-level `title`, `entry`, `order`, per-folder `[topics."<relative-folder>"]` metadata (`title`, `entry`, `parent`, `order`, `models`), cross-document `[[links]]`, or project-level `[[taskSources]]` and `[[mapSources]]`. `locus-map.toml` is read through `openStableDocumentFile` (rejecting symlinks and hardlinks) and overlays independently discovered topics — it never requires re-listing every file.

```toml
version = 1
title = "Architecture"
entry = { map = "overview/overview.locus-map.json", view = "context" }
order = ["overview", "workflows"]

[models]
"overview/overview.locus-map.json" = "context"
"workflows/viewer/viewer.locus-map.json" = "drilldown"

[topics."workflows"]
title = "Workflows"
order = ["viewer"]

[[links]]
from = { map = "overview/overview.locus-map.json", view = "context", trigger = "viewer" }
to = { map = "workflows/viewer/viewer.locus-map.json", view = "drilldown" }
```

Every `map` path at root in `locus-map.toml` is a portable relative path below `<folder>/` (and inside `[topics."<relative-folder>"]`, relative to that folder). A trigger is a node or relation ID on the source view. `[[links]].to` can target either a `.locus-map.json` view (with optional `node`) or a `.excalidraw` sketch (`view = "sketch"`, without `node`). When `models` pins a `modelId`, a replaced file with a different model ID will not inherit stale links or topic entries. `[[taskSources]]` and `[[mapSources]]` activate only when the tab or `--local` launch has a locally authorized `source_root`.

Machine-local build-input receipts (`~/.locus-map/build-inputs/`) and generated map baselines (`~/.locus-map/generated/`) live outside user folders (see [Source-route updates](#source-route-updates)); keep legacy or local sidecars (`.*.build-inputs.json`, `.*.generated`, `.*.locus-map-revisions/`, `*.lock`) outside Git (`.gitignore`).

```sh
# From the project root: open a topic folder (.locus-map/billing/) or the library manifest (omit --read-only to save edits)
locus-map view billing
locus-map view --read-only .locus-map/locus-map.toml
```

Passing an explicit target already starts an isolated launch and cannot be combined with `--local` (omit the target when running `locus-map view --local`; see [isolated launches](VIEWER-LAUNCH.md#open-one-topic-or-document-isolated-launch)).

Open the printed address (or open the registered tab on `127.0.0.1:8181`). Every row in **Contents** opens its own real page; its arrow shows or hides nested subviews, subtopics, or drafts. Drag the sidebar border or focus it and use the arrow keys to adjust its width. The sidebar icon restores the chosen width. Use **Expand all** to expose hidden descendants, then select a page by name. The header shows the saved document title, and breadcrumbs reflect only real ancestor pages. The rail identifies the active page or its collapsed branch. Following a deep link opens the necessary real ancestors and reveals the selected row, including for cards reached through a link. The tab remembers manual expansion choices on reload using stable page-address keys so adding or building pages never collapses unrelated branches. Hover over a page or focus it with the keyboard for its location. Click a mapped node or relation to open its floating Inspector. Activate the named diagram action to open its target in this tab. Browser Back and Forward return to visited canvases and unbuilt topic screens. Links inside a single file continue to come from its own view chain.

To reopen a page after a workspace restart, [copy a read-only link](VIEWER-LAUNCH.md#copy-a-read-only-link) for the exact project or page. A folder address such as `?tab=Platform&map=architecture` lists the pages in that folder when it exists. A missing card opens its view with a notice. A malformed address shows an error and leaves Contents available. The header keeps project switching available throughout. The server verifies the path, parent chain, and file identity (`nlink === 1`, no symbolic links) of each registered file. If an external builder atomically replaces a library member at the same path with the same model ID, **Refresh library** (or reloading the browser tab) revalidates the replacement and loads the updated content without restarting the project server. If a bookmarked map address (`/?tab=...&map=...`, `/?cwd=...&map=...`, `/?project=...&map=...`, or `/?map=...`) is missing or unavailable, the viewer keeps the requested address visible in the URL and page instead of silently redirecting to the project entry, and offers **Refresh library** alongside available maps and the **Contents** sidebar; restoring the file and refreshing opens the requested map directly.

### Group pages without moving files

In `locus-map.toml`, use `parent` to group pages in the overview author's `project.topics` snapshot and set the return destination for a direct visit. Both names are folder paths relative to the library root. These three folders remain siblings in **Contents**.

```toml
[topics."gates"]
parent = "lifecycle"

[topics."deployment"]
parent = "gates"
```

Choose **Refresh library**. Open Deployment directly and press **Backspace** in View to return to Gates. Following a card link preserves the originating card as the return destination. Changing `parent` preserves document addresses, source paths, model pins and cross-map links.

Both folders must have a page of their own outside `main/` and `drafts/`. A missing or unavailable endpoint leaves that assignment inactive. A cycle or a hierarchy deeper than eight levels disables the parent assignments as a group. **Library warnings** explains the problem. The available pages stay in **Contents**.

For a three-level nested library where a direct visit to a detail page should step up one level at a time (`payments/gateway/audit` → `payments/gateway` → `payments` → `main`), keep the root `entry` on `main/main.locus-map.json`, omit redundant `[topics."..."].entry` on intermediate sections, and declare `parent` on eligible nested folders:

```toml
entry = { map = "main/main.locus-map.json", view = "main" }

[topics."payments"]
title = "Payments"

[topics."payments/gateway"]
parent = "payments"

[topics."payments/gateway/audit"]
parent = "payments/gateway"
```

Top-level sections cannot set `parent = "main"` because `main/` is reserved; without a section `entry` of their own, they return to `main` via the root `entry` (a declared section `entry` treats that section as its own root and stops automatic upward return on a direct visit). A direct visit resolved through `parent` returns to the parent view as a whole without selecting a specific card; following an actual card link in the viewer takes priority and returns to the originating card. When the parent page is already visible directly above the current page in an open **Contents** tree (without a card target), the duplicate return button in the header stays hidden while **Backspace** in View still returns upward (hiding **Contents** reveals the button).

### Nest pages in Contents

With `checkout/orders/orders.mjs` and `checkout/orders/retry/retry.mjs`, Retry appears under Orders. Give each visible parent a page of its own. Set `[topics."checkout/orders/retry"].title` to name the page. Use `order` to sort sibling folders. A title opens the page, its arrow folds or expands the branch, and a dot marks a closed branch containing the current page.

Moving an existing folder changes
its library-relative identity, even when its model and view IDs stay the same.
Old bookmarks have no automatic redirect. Moving the document alone does not
transfer [local build state](#source-route-updates).

### Address a named card through a link

A `[[links]]` entry targeting a `.locus-map.json` view may also specify `node` in its `to` address (`{ map = "...", view = "...", node = "..." }`); an address containing only `map` and `view` opens the whole diagram (or `.excalidraw` sketch when `view = "sketch"`). Opening a card highlights its position and shows its name. Use **Inspect card** to open details. First visits fit the whole graph. Later visits restore the last camera for the same project, map and view. The viewer pans only when the requested card is outside the visible area. A document link names its destination. Press **Backspace** in View to return. If the tree does not already show the parent as the destination, the return arrow in the header names the target on hover. Opening a nested view in a multi-view document directly returns to its parent view in that document's view chain. Opening a topic directly uses its [declared parent](#group-pages-without-moving-files) when present, and otherwise its enclosing **Contents** parent or declared section/library `entry` (using an explicit or automatic `main` card link from that entry when one targets the page) ahead of unrelated sibling `[[links]]`. When no enclosing parent or declared `entry` applies, a direct visit uses an explicit incoming `[[links]]` source, preferring an automatic `main` entry link over a sibling link when both target the page. Following a link in the viewer always keeps the originating card as the return destination. Reload and browser Back restore the destination. Unavailable contents destinations appear disabled. Each nested folder path can contain up to eight levels.

Selecting the active page in the sidebar checks its current revision. A changed
page uses the normal unsaved-changes choice; an unchanged page keeps the
current editor. **Refresh library** and browser reload revalidate atomically
replaced library files (preserving `nlink === 1`, symlink rejection, `modelId`
matching, and held write locks) and update a clean active map while preserving
`map`, `view`, and `node` when still present. A fresh revision binds the newly
admitted model, view set and assets. A dirty editor keeps its unsaved draft and
write lock intact; any save against an earlier revision is rejected with
`DOCUMENT_CHANGED` so the tab must reopen the document or download its edits
before reconciling the change. Choose **Open latest version** in the warning
to recheck the library and open the affected page. If a draft is open,
**Stay** keeps it in the editor. **Download a copy** protects a valid draft
before **Discard and open** loads the replacement. For edits that change
semantics, open [**Unsaved changes**](VIEWER.md#share-or-discard-unsaved-changes)
and choose **Export edits** before leaving. The adjacent **Discard** button
reopens the saved document immediately and drops unsaved edits across its views.
**Save** writes the active file with its admitted scenes. Changing views in
one file preserves edits to its other views. Leaving an edited file offers a
choice to save, discard the edits or stay. An unavailable target leaves the
current file open. A standalone `.excalidraw` scene can be edited in
Excalidraw. Project inspection and navigation require the model and view IDs
provided by a Map document.

If another tab saved first, the viewer keeps your draft and offers **Reopen
file**. Download a copy to keep your version, or discard its edits to open
the latest saved scene at the same address.

## Local diagram library

The main skill saves a diagram to its [selected library](VIEWER-LAUNCH.md#deliver-an-agent-authored-map). The conventional location is `<repo>/.locus-map/<diagram>/`.
The directory is local and ignored by Git. In a linked worktree, choose a permanent checkout of the target project
so that the only copies of the materials do not disappear along with a temporary worktree. An explicit user path takes precedence.
An ordinary topic folder holds `<diagram>.locus-map.json`, its namesake source (`<diagram>.mjs` or compatibility `<diagram>.puml`),
optional `materials/`, `source/` helpers, `<diagram>.feedback.md`, and active `drafts/<variant>/<variant>.*` variants during layout comparison.
Put disposable PNG and `check.json` inspection outputs in a private temporary `--out-dir` outside the topic, keeping any protected `candidate` until the user chooses.
Recorded builds using `--record-for` require a separate persistent `--out-dir` inside `<diagram>/artifacts/` ([observe inputs](VIEWER-LAUNCH.md#observe-inputs-for-an-ordinary-map)).
For the opt-in Pi research route, run outputs live under `artifacts/`: `work/<run>/` (incomplete and failed materials) and `result/<revision>/`
(the portable file, `.mjs`, accepted evidence and checks); Pi's native run directory and logs stay outside the diagram folder.
Task reports, tracker drafts, screenshots, viewer logs, process lists and write addresses
never enter the folder. Keep unique authored sources and reading materials in the topic folder, not in temporary directories.
Sources are read from the checkout where the work started, other repositories from their main checkout; another
worktree is used only on the user's request.

Opening uses the command above with a topic name or a relative/absolute path, including spaces. The presence of the library does not
install the viewer: an available product with dist is needed. An old localhost URL may become stale; a repeated `view`
issues a new address and loads the ready scene without layout. Project mode lists the members of the supplied catalog.
A new generation creates a sibling revision without replacing the previous file with user edits.

### Inspector description settings

| Tier | Record | What belongs there |
| --- | --- | --- |
| User defaults | `~/.locus-map/settings.toml` | Optional personal `[inspector]` description defaults (`mode = "either" \| "note" \| "document" \| "dedicated"` — default `"either"`, and `markdown_dir` — default `"materials"`, or `"."` / any clean topic-relative folder outside reserved lifecycle folders; legacy `allow_note` and `markdown` remain readable as deprecated aliases when `mode` is omitted). Disabled with `LOCUS_MAP_USER_SETTINGS=0`. |
| Library overrides | `<library>/settings.toml` | Optional per-library `[inspector]` overrides (identical schema to `~/.locus-map/settings.toml`; overrides personal defaults per key). In Git-tracked libraries, whitelist `!/.locus-map/settings.toml` in `.gitignore`. |

Read resolved settings via `locus-map settings [--dir DIR] [--json]` (read-only). Keep `<library>/locus-map.toml` Viewer-only (catalog, navigation, links, and sources) and `~/.locus-map/projects.toml` registry-only.

### Diagram feedback and project drawing preferences

The target project's permanent checkout owns two editable Markdown records:

| Scope | Record | What belongs there |
| --- | --- | --- |
| One diagram | `<diagram>.feedback.md` beside the delivered `<diagram>.locus-map.json` | The user's feedback on a particular revision, the correction and its observed outcome. |
| Future diagrams in this project | `.locus-map/preferences.md` at the project root | Optional drawing defaults the user chose to reuse. Use one plain-language bullet per preference, naming when it applies. |

Use the delivered filename stem even in a custom output directory. Project preferences still come from the target
project's permanent checkout. The feedback file and preferences remain separate from the portable document.
Viewer Save writes the diagram only. For map revisions, agents update the namesake source and rebuild through [the Map skill](../skills/locus-map/SKILL.md) (see [library and series](../skills/locus-map/references/library-and-series.md)).

## What Save does

**Save** writes edits to the active saved document. The author source stays unchanged. The server checks the whole document (including any embedded canvas attachments), the original scenes of semantic admission, and that the model, embedded assets, and semantic chain structure are unchanged (while deriving updated page geometry and below-note offsets from admitted scenes when page elements move). Moves and style are permitted; substituting a label, role, direction, or model does not become an admissible edit.

A temporary file is created in the same directory and replaces the previous one through `rename`. Before the replacement, a separate restore copy is kept; it is not rolled back automatically. Success appears after readback of the written result. A second Save uses the new revision. Edits made while waiting for the response remain on screen and are marked unsaved.

If the response is lost after a possible write, the client only rereads the document. A match with the sent snapshot confirms that snapshot. Different content means a conflict; an unavailable read leaves the outcome unknown. There is no repeated write and no blind rollback. Local edits are available in the window; **Download a copy** lets you save a separate portable file before reopening.

Isolated `locus-map view` launches targeting files under `.locus-map/` or the launch directory infer `--source-root` automatically to enable editor actions on attached Markdown, HTML and canvas sources. Pass `--source-root DIR` to bind a different source checkout, or `--no-source-root` to disable original-file links:

```sh
# From the project root
locus-map view --local --read-only
locus-map view billing --source-root . --read-only
```

The same option works with a saved document and with original-only references declared in the details index. The viewer resolves each declared `sourcePath` under that root and opens the existing regular file in the selected editor. Both the editor action and **Copy path** work independently of Save permission. Imported files retain their packaged reading materials. Opening an original requires the file-backed viewer, a source root and an available editor.

Attached HTML materials in the Inspector offer **Preview HTML** (floating sandboxed preview) and **Open in browser ↗**; declared HTML `sources` and `evidence` offer **Open in browser ↗** while keeping the Inspector open. HTML originals are served on the main viewer port via two HMAC-signed same-origin routes:

```text
/html/<project-slug>/<sourcePath>?t=<context>.<hmac>        # standalone browser tab wrapper shell
/html-frame/<project-slug>/<sourcePath>?t=<context>.<hmac>  # iframe-only sandboxed HTML payload
```

`<sourcePath>` is strictly relative to `source_root` (never exposing host paths). Every `GET` verifies the allowed `Host`, rejects foreign `Origin` and cross-site/same-site `Sec-Fetch-Site`, rejects traversal/encoded path tricks, checks the per-launch HMAC binding the route, project, map, file ID, source path, and canonical pathname, and rereads the saved map to confirm the file is still assigned (unlinking revokes access immediately with `404`). Standalone `/html/` tabs return a zero-JS trusted wrapper shell (`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-src <origin>/html-frame/; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'`) that embeds `/html-frame/` in a fullscreen `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer">`. Direct top-level document loads to `/html-frame/` are refused (`Sec-Fetch-Dest` must be `iframe` and `Sec-Fetch-Site` must be `same-origin`). Payload responses on `/html-frame/` carry `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`, `COOP: same-origin`, `CORP: same-origin`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`. The viewer page likewise constrains embedded frames with `Content-Security-Policy: frame-src <origin>/html-frame/;` (or `frame-src 'none';` when no source root is bound) and mounts `HtmlPreview` with `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer">` strictly without `allow-same-origin`, `allow-top-navigation`, `allow-popups`, `allow-forms`, or `allow-modals`. Served HTML originals must be **self-contained single-file HTML** (inline CSS, inline JS, `data:`/`blob:` images, `data:` fonts, and no external network requests or relative sibling assets).

For an authoring rebuild of a bound single file, write the newly built result
in place with the same model ID and root view ID. Reload reads and admits that
disk version, rotates its revision, and uses it as the new Save baseline. A
semantic rebuild published by renaming a different file needs a new viewer
launch. Earlier tabs must reload before saving.

A manual **Open** does not give the browser a reliable absolute path. A successful import removes the previous binding and its address; downloading a copy is available for it. A failed import keeps the current map and binding. A late Save response for the previous map does not change the new document. An explicit restore from the model for an unsupported display also does not inherit the original file's write permission.

## Regeneration without losing the previous map

To compare a new build with the previous version, specify it explicitly:

```sh
locus-map build --single-diagram --author map.mjs --research accepted-packet.json --source-bindings bindings.json --out-dir /new/directory --previous-document /full/path/previous.locus-map.json
```

The result directory must be new. The usual admissions of research, sources, semantic compilation, and the official scene are kept. The build additionally saves the exact previous snapshot to `regeneration/previous.locus-map.json` and a report to `regeneration/comparison.json`. The command result contains `previousSnapshotPath` and `comparisonPath`. The previous original file is not opened for writing; coordinates, style, routes, and annotations are not carried over automatically.

```sh
locus-map view BUNDLE_PATH --previous-document PREVIOUS_SNAPSHOT_PATH
```

Use the `bundlePath` and `previousSnapshotPath` that the build reports; the bundle's file name comes from the model ID.

The panel groups changes in meaning by stable ID and lists changes to the saved presentation separately. A read-only link opens the previous version. Choose **Continue with candidate** to work on the new file. **Save** then writes only to that file. Closing the comparison, rejecting the candidate or choosing it leaves the old file intact. Replacing a specific old version requires a separate explicit request after you check the result.

The comparison refers to the saved candidate. Unsaved edits are marked; a confirmed Save updates the report in the window. If the previous file has changed or the comparison is unavailable, the candidate's write confirmation and its new revision are kept. A lost Save response is still reconciled by a separate read without a repeated write.

An unknown origin of differences is not called a manual edit. An unsupported display version allows only a limited comparison of the model and chain; the previous geometry stays unconfirmed and is not opened as a verified scene. Other format violations are rejected. The report does not attest the authenticity of the previous file and does not replace source reconciliation, build checks, or an independent reading. The additional version1 `regeneration` form in `build.json` sets only two fixed relative paths; the current verifier reopens both documents and recomputes the report. The main receipt3 contract and its `outputs` are kept.

### Source-route updates

The source route (`--source`) has no `--previous-document` comparison. Rebuilding a namesake `<topic>/<topic>.mjs`
with `locus-map build --source` (or a task map with `locus-map build --tasks-dir`) overwrites the existing
`.locus-map.json` automatically only while it still matches the last generated baseline. Any difference—including
a Viewer Save without visible edits—has unknown origin: the builder leaves the existing document untouched and
returns `publication: "candidate"`.

- **Machine-local baseline (`~/.locus-map/generated/`):** Both topic and task builds store the full generated
  baseline outside user folders, repositories, and diagram libraries under `~/.locus-map/generated/` (private `0o600`
  files keyed by kind and canonical target path).
- **`LOCUS_MAP_STATE_DIR` override:** Sets the state directory directly (no `generated/` or `build-inputs/`
  subdirectory is appended). Relative paths resolve from the current working directory (`process.cwd()`), not
  `~/.locus-map/`. The raw and canonical path must be a regular directory with no symlink ancestors (aside from
  macOS `/var`, `/tmp`, `/etc`) and stay outside the repository, the diagram library (and a `.locus-map` library's
  parent directory when not `$HOME`), the target folder, `source_root`, and `--out-dir`. When no usable baseline is
  readable or the state path is unsafe at check time, an existing map is left untouched (`publication: "candidate"`,
  with `publicationWarning` if recording fails). If a valid baseline was read at check time (central or legacy `v1`)
  and only writing the updated baseline fails afterward (for example in a read-only `0o500` state directory), the
  replacement may already be published (`publication: "published"`) with `publicationWarning` and any legacy `v1` file
  stays intact; the next build without a matching baseline then protects the file (`publication: "candidate"`).
- **Legacy and unknown `.*.generated` files:** When no central baseline exists yet, a recognized legacy in-folder
  `v1` baseline (`locus-map.<kind>-generated.v1`) is read once (honoring any preserved-file guard) and deleted only
  after the central `v2` baseline is written; if central state validation or writing fails, the recognized `v1` file
  stays intact. Unknown, corrupt, or wrong-kind `.*.generated` files never authorize replacement and are never
  deleted. Symlinks or hardlinks on a target or baseline path fail with `UNSAFE_LOCAL_PATH`.
- **Deleted state or moved paths:** Deleting `~/.locus-map/generated/` (or `LOCUS_MAP_STATE_DIR`) or moving/renaming
  the checkout, library, or target file drops the baseline match. Even for byte-identical output, the builder keeps
  the existing file and returns `publication: "candidate"`.
- **Preserving and adopting candidates:** With `--out-dir`, `candidateBundlePath` is written inside that directory—keep
  a temporary `--out-dir` (or copy the candidate out) until the owner chooses whether to replace `currentBundlePath`.
  Without `--out-dir`, topic candidates go to `<topic>/artifacts/` and task candidates to
  `map-candidate-*.locus-map.json` beside the task map. To adopt the newest candidate after owner approval, close any
  writable viewer session, move the previous `currentBundlePath` to a new safe path, and then move or copy the chosen
  candidate onto the vacated `currentBundlePath`. Overwriting `currentBundlePath` in place preserves its file identity
  and keeps replacement protection active (`publication: "candidate"`).
- **Portability and factuality:** A portable `.locus-map.json` opens, views, and saves without any private state in
  `~/.locus-map/generated/`. Returning `publication: "published"` confirms only baseline match and build checks, not
  semantic truth or verified source claims (`claims: "unverified"`).

Recorded builds with `--record-for` require a separate persistent `--out-dir` inside `<topic>/artifacts`
([observe inputs](VIEWER-LAUNCH.md#observe-inputs-for-an-ordinary-map)). Compatibility builds from `.puml` or
`.map.json` always require a fresh `--out-dir` and never replace an existing saved document. See
[library and series](../skills/locus-map/references/library-and-series.md) for revision and draft-variant hygiene.

### Native Draw sketches

Generate each JS or PlantUML revision into a private temporary directory outside the topic (`out="$(mktemp -d)"`). A generator writing directly to a working drawing can overwrite it outside the viewer lock. To register the first generated version, publish its finished scene to a new namesake drawing. Run all examples below from the project root after generating each revision's `scene.excalidraw` under `"$out"`.

```sh
# From the project root, with "$out/build-1/scene.excalidraw" already generated
locus-map sketch publish .locus-map/board/board.excalidraw \
  --from "$out/build-1/scene.excalidraw" \
  --source .locus-map/board/source/draw.mjs
```

**Save drawing** keeps a full numbered revision beside the working file, including its embedded images. History records its parent. Opening an older drawing registers the observed disk contents on the first save. A generated base is known when the drawing was published or a reviewed candidate was promoted. The hidden history directory travels with the drawing if you need these records on another machine. Ordinary Excalidraw files remain portable on their own.

Check the result's paths and any `cleanupWarnings` after a CLI write. A confirmed result with a cleanup warning has already written the scene. If a command reports an unknown outcome, inspect the drawing and its history before retrying.

After editing the drawing, generate the next version in a separate directory under `"$out"`. Inspect the two sets of changes against their common base.

```sh
# From the project root, with "$out/build-2/scene.excalidraw" already generated
mkdir -p .locus-map/board/artifacts
locus-map sketch candidate .locus-map/board/board.excalidraw \
  --candidate "$out/build-2/scene.excalidraw" \
  --review-dir .locus-map/board/artifacts/review-2
```

The review contains three full scenes and `review.json`. You can copy them for inspection. Keep the original review directory in place for promotion. For an existing drawing with no confirmed generated ancestor, supply `--base` with the original generated file. An optional `--source` identifies the author file for the agent. The command reads the supplied files and leaves the working drawing in place.

For comparisons across builds, a generator can assign a stable string to each native part's `customData.locusMapSketchKey`, for example `experiment.search.title`. Use the same key for that part on each build. Duplicate keys or native IDs alone can be ambiguous when a generator adds or reorders shapes. The review retains unresolved changes for the agent. It also records changes in group membership, layout, text and bindings where correspondence is established.

Give the review and the viewer's **Export edits** file to the agent. Carry agreed edits back into the author source, preserve independent source changes, rebuild to a fresh directory under `"$out"`, and compare again. Promote the reconciled candidate only after checking it. Close a writable viewer for this drawing before promotion so the CLI can acquire its write lock.

```sh
# From the project root, with "$out/build-3/scene.excalidraw" already generated
locus-map sketch candidate .locus-map/board/board.excalidraw \
  --candidate "$out/build-3/scene.excalidraw" \
  --review-dir .locus-map/board/artifacts/review-3
locus-map sketch promote .locus-map/board/board.excalidraw \
  --review-dir .locus-map/board/artifacts/review-3
```

Promotion refuses a changed target or changed review inputs inside the review directory. To recover an earlier scene after a later write, list its revisions and restore the desired version to a new file. A pending revision identifies an attempted write whose completion was not confirmed.

```sh
# From the project root; restore writes .locus-map/recovered/recovered.excalidraw
locus-map sketch history .locus-map/board/board.excalidraw
locus-map sketch restore .locus-map/board/board.excalidraw --version 2 --out .locus-map/recovered
```

## Write and access boundary

Each writable document has one file owner. Project mode acquires that owner when the document is opened for editing and keeps it until the project process closes. Its queue and revisions do not let two windows silently overwrite each other's changes. A second process can still open the document read-only. Undetermined ownership after a crash is not removed automatically: first establish that the previous process has ended, and only then delete the ownership file named in the error.

Changes to the file or its directory are checked on read and before replacement. A detected external edit requires reopening. Ordinary `rename` does not provide a conditional atomic replacement: an uncoordinated external process that changes the file or directory between the last check and the effect is outside this guarantee. This is not isolation from an arbitrary local process.

HTTP serves the assigned document or the members declared in the project catalog, plus a snapshot of compiled assets. Single-file comparison also exposes its explicitly assigned previous version read-only. The result directory, `private/`, the answer key, sources, and the Vite `/@fs` path are not served. Writing requires correct Host/Origin, a separate permission from the address fragment, and the expected revision; the body is limited by the bundle size. The binding and write permission are not part of the portable file. This is a limitation of the file transport, not proof of isolation of all model tools.

See [the portable document format](BUNDLE-FORMAT.md), [chain invariants](VIEW-CHAIN.md), and [map controls](VIEWER.md). Contract checks do not replace independent source reconciliation and reader acceptance of the actual map.
