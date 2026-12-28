---
updated: "2026-12-28T09:34:38Z"
source_commit: "e63139022468"
update_event: "user_request"
context: "changes=L files=20"
---

# Start the local viewer

Run `locus-map view --help` for the installed command's options and the path to this guide. Use `locus-map` when installed globally (`npm install -g @locus-forge/locus-map` or `./install.sh`), `./node_modules/.bin/locus-map` inside an npm project, or `npx @locus-forge/locus-map` without installing it. Use `node scripts/locus-map.mjs` only from an unpublished Map source checkout. The package includes the built viewer.

## Open a viewer

To start a workspace, run this command from the project directory. Keep the printed launch address private.

```sh
locus-map view
```

The first launch starts the workspace on `127.0.0.1:8181` by default. Keep that terminal running. The header lists projects from `~/.locus-map/projects.toml`. Open **Contents** for file actions on the selected project, saved map and available source. Opening a bookmark or a copied link offers the same projects and file actions. Use the original writable address to save changes or build a map.

Run the same command again from another registered project to select it on the same port. With the same registry and a private local socket, the second command prints a new private address and exits. The second launch keeps saving disabled.

The viewer clears `#workspace=` and `#write=` from the address bar. Reloading the tab retains workspace access and drops write access. Keep launch addresses private. To send someone a map, [copy a read-only link](#copy-a-read-only-link).

### Recover a running workspace

If a tab says **Unknown project for this launch**, choose the Locus Map icon
at the far left of the top row, then select the project again. A restart
assigns new project IDs. The icon opens `/` on the same host and port so
the viewer can find its current entry project. If the old tab has no icon,
open the bare address or a [named bookmark](#copy-a-read-only-link).

Save or download pending edits before leaving the page. The home link
opens the workspace for browsing and does not restore write access.

To restore a private session for **Tasks** and map input checks without enabling saving, run the following command under the account that started the viewer. You can replace the bare address with the current page address.

```sh
# Use the running viewer's port if it differs from 8181.
locus-map view --resume http://127.0.0.1:8181/
```

Recovery requires a current workspace viewer and access to its private Unix socket in the same temporary directory. It starts no second viewer. If recovery is unavailable, use the original launch address or restart your own workspace. A different service on that port cannot supply the workspace.

In **Viewer settings**, check the host, port, PID and access mode. The configuration section identifies the loaded registry or the built-in defaults. Switch projects by name. Use the copy, file manager and editor controls beside the configuration file, library folder or source root. Unavailable tools and missing or replaced folders disable opening. Restart after changing the registry or replacing a registered directory.

### Choose an editor

Go to **Viewer settings → Open in** and select an available editor.
The button beside each path changes immediately, including in the Inspector.
The browser remembers the choice across projects and tabs at the same viewer
address and port. The setting stays out of maps and shared links.

Map checks for Zed, VS Code and PyCharm at startup, in that order. It uses
the first available editor when your preference is missing or unavailable.
If none is available, you can still copy paths and use the folder button.
That button opens folders and reveals files in Finder on macOS or File Explorer
on Windows. On Linux it opens the folder with `xdg-open`.

If an editor shows **not found**, check the launcher's location and restart
the viewer. Map checks the viewer process's `PATH` and common macOS and Windows
installation folders. Windows uses native executables such as `Code.exe`
and `pycharm64.exe`. For another editor, set `LOCUS_MAP_EDITOR` in the viewer's
environment to the absolute path of a trusted executable (`.exe` on Windows).
It must accept a file or directory as a single argument. Map passes a selected
Markdown line only to the three built-in editors. When Map starts a desktop
application directly, the application reports any later error opening the file.

### Copy a read-only link

In a named library, choose **Share saved diagram** and copy the **Project**, **Map**, **View** or **Card** link. Inspect a card to copy its link. An open card takes precedence over the one from the incoming address. **Viewer settings** also offers a project link beside each addressable tab name, including empty libraries.

These links work again on this computer after restart on the same port while the exact tab name and selected target still exist. They use `?tab=NAME&exact=1` with the applicable `map`, `view` and `node` fields. Changing the library registered under that name changes what the bookmark points to. The address bar uses a temporary `?project=` ID for the current process. For tab names outside the selector limits (128 characters, no control characters), only the temporary address is available.

The bare address opens the entry project. Use `/?cwd=DIR` or `/?tab=NAME` to select another. Tab selectors without `exact=1` still allow a case-insensitive match. The viewer shows all projects configured on the receiving server, even when a named tab is missing. A link carries no launch credentials. Anyone who can reach this local viewer can browse those libraries and use available local file controls. Use an isolated launch with `--local` to expose just one library.

Use `--port N` to override the configured port. Sandboxed HTML originals are served on the main viewer port under `/html/` (`--html-port` and `html_port` in `projects.toml` remain accepted for backwards compatibility). Explicit launch options, different project bindings or an unrelated listener prevent automatic reuse of a busy port. Use `--read-only` to disable file saves and write locks process-wide (both `.locus-map.json` maps and `.excalidraw` drawings already open in **View** mode by default on a writable server, so `--read-only` is not required for clickable Inspector cards). Stop the foreground process with Ctrl+C or send SIGTERM to the process you started. Stopping releases document locks and ends the current launch links.

## Register project tabs

Without `~/.locus-map/projects.toml`, **Personal** opens `~/.locus-map/maps` and creates it only on Save. If the launch directory contains a `.locus-map` library, its tab is added and selected.

Create `~/.locus-map/projects.toml` to choose the machine-local ports and project tabs. Keep `~/.locus-map/projects.toml` outside Git. Project metadata (`title`, `entry`, `order`, `[topics."..."]`, `[[links]]`, `[[taskSources]]`, `[[mapSources]]`) belongs in the optional Git-tracked `<folder>/locus-map.toml`.

The header shows up to five project tabs when space permits. For longer lists or when a card link needs the space, choose the current project name (**Switch project**). The list opens across **Contents** or below the button when the sidebar is closed. A check mark identifies the current project. Use the arrow keys or type the beginning of a name, then press Enter to switch. Escape closes the list and keeps the current project.

The sidebar icon next to Home opens **Contents**. The project name and registered folder stay above the tree. The [active filename and its actions](LOCAL-DOCUMENT.md#find-a-page-and-its-files) stay at the bottom, with the author source shown first. Use **New drawing** or **Refresh library** in the sidebar heading. When the sidebar is closed, those actions move to the header.

In narrow windows, **Projects and library** shows the project list directly. It also holds the library actions when **Contents** is closed. Choose **…** for file actions such as **Save** and **Share saved diagram**.

```toml
port = 8181

[[projects]]
name = "Personal"
folder = "maps"

[[projects]]
name = "Platform"
folder = "~/work/diagrams/Platform"
source_root = "~/work/infra"
```

Each entry needs a unique name and a distinct library folder. Folder and source paths can be absolute, relative to `~/.locus-map/projects.toml`, or start with `~/`. The viewer scans the given folder directly.

- Set `source_root` to resolve original files against a checkout, open that checkout in the selected editor and enable the library's `[[taskSources]]` and `[[mapSources]]`.
- If `folder` names a real `<project>/.locus-map` directory and you omit `source_root`, the viewer uses its parent only for assigned originals, including linked Markdown, HTML previews and original-file actions. This leaves the project folder, tab matching and generator working directory unchanged. Task and map sources stay inactive with a diagnostic.
- The viewer never infers the home directory or filesystem root for a registered library. Personal, symbolic links to library folders and other library names need an explicit `source_root` for original-file access.

The document action opens the registered file. When a namesake source file (`<name>.mjs` or `<name>.puml`) sits beside `<name>.locus-map.json`, **Source** opens it in the selected editor.

The viewer matches the launch directory (or any subdirectory inside a registered `folder` or `source_root`, deepest match first). If the launch directory contains `.locus-map/` but is not listed in `~/.locus-map/projects.toml`, the launcher prints the ready-to-paste `[[projects]]` stanza on standard error. Restart the viewer to apply registry edits or connect a replaced library directory. **Refresh library** updates the contents tree live for newly added maps or drafts while keeping the open editor and its local edits. A file removed from the library loses its save binding. If a new file later appears at the same path, reopen it to save against its new revision.

## Save a drawing

In a native sketch, switch to **Edit** and open **Library** to insert an editable experiment card or C4 container. Insert a template twice for two independent groups. Add your own selections through Excalidraw's **Add to library**. The viewer remembers the palette, including removals, in the current browser for this viewer origin when browser storage is available. Use the library's export and import controls to move a palette between browsers or origins. The package also ships the defaults as `dist/locus-map.excalidrawlib` under the product root reported by `locus-map doctor --json`.

To reuse a generated card, select it in **View** and choose the **Save layout to library**
icon in the Inspector header. Open **New drawing** and insert the template from **Library**.
The template is one movable group. Double-click a text field to edit it.
The command copies supported shapes, lines and typography with blank prompts.
It omits original text, semantic metadata, links and connections. Cards with
unsupported parts such as images are refused. Opening a map alone adds nothing.

**Add to library** in a native drawing keeps the selected content, including
text. To replace a personal item, insert it into a drawing, edit it, add the
updated selection, then remove the old item. Reload the drawing if another
tab added an item. The palette belongs to this browser profile, scheme, host
and port. Use export and import to move it. Inserting a group in a drawing
creates no semantic node in a map.

Open **New drawing** in the desired library. An empty workspace library already opens an editable canvas in **Edit** mode. Saved `.excalidraw` drawings open in **View** mode by default (fitted to the viewport) with a **View / Edit** switch in the header; choose **Edit** to unlock drawing tools. Draw with Excalidraw, then choose **Save drawing** and enter a name (or `group/name`). The name prompt shows the destination folder. Saving creates a namesake topic file `<name>/<name>.excalidraw` (or `<group>/<name>/<name>.excalidraw`) and selects it in the same library. Choose a different name if a drawing or topic already exists there. If the first save cannot be confirmed, use **Check saved drawing** to bind to a writable file that matches the sent drawing. Edits made after the attempted save stay in the editor. Canceling or leaving an untouched draft creates no file. On later saves, if the file has changed, download a copy to keep your edits or reopen the drawing to see its disk version.

Finish a text or image edit before saving, downloading or navigating. Open saved drawings from **Contents**. Sketches retain their native shapes, text bindings, arrows, and embedded images. Use **Download a copy** in a read-only session. Use **Stay**, **Save and open** or **Discard and open** when navigating away from an edited drawing.

Use **Export edits** to hand a drawing change to an agent. For version history, recovery and comparison with a regenerated scene, see [native Draw sketches](LOCAL-DOCUMENT.md#native-draw-sketches).

## Deliver an agent-authored map

When the user names a tab, resolve its `folder` from `~/.locus-map/projects.toml`. Put the finished `.locus-map.json` (and optional namesake `<topic>.mjs`) in `<folder>/<topic>/<topic>.locus-map.json` (and nested subtopics directly under `<folder>/<topic>/<subtopic>/<subtopic>.locus-map.json`, without a `pages/` wrapper; see [viewing and saving documents](LOCAL-DOCUMENT.md)). Use the conventional project `.locus-map` location when the task names a checkout without a destination tab. Keep non-topic folders inside reserved ignored directories (`archive/`, `artifacts/`, `builds/`, `materials/`, `source/`, `helpers/`, `data/`, `__pycache__/`, `node_modules/`) and preserve other files in the destination. Build-input receipts (`~/.locus-map/build-inputs/`) and generated map baselines (`~/.locus-map/generated/`, or `LOCUS_MAP_STATE_DIR`) live in machine-local state outside user folders (see [Source-route updates](LOCAL-DOCUMENT.md#source-route-updates)); keep legacy or local sidecars (`.*.build-inputs.json`, `.*.generated`, `.*.locus-map-revisions/`, `*.lock`) ignored in `.gitignore`. Use **Refresh library** in the open workspace or run `locus-map view` in the registered project directory. Open an existing bookmark directly to inspect that page with local controls.

## Observe inputs for an ordinary map

Add `[[mapSources]]` to `<folder>/locus-map.toml` (activated only when the tab or `--local` launch has a locally authorized `source_root`). Each `document` resolves below `folder`. Each input resolves below `source_root`. Include the author or diagram source, explicit CLI inputs and local files the author imports or reads.

```toml
# <folder>/locus-map.toml
[[mapSources]]
document = "billing/billing.locus-map.json"
inputs = [".locus-map/billing/billing.mjs", ".locus-map/billing/source/model.mjs"]
```

The operator's Maps tab checks the active diagram's declared files while visible and on returning to the tab. Input checks read file metadata without running the author. A missing or unreadable source can make the state unknown. With no successful build record, changes are reported relative to the time the viewer opened the project.

To retain an input record across launches, add `--record-for` to the ordinary build. Run from the declared `source_root`. The result goes into a new directory under the diagram folder's `artifacts` directory. The parent of the chosen output directory must already exist.

```sh
mkdir -p .locus-map/billing/artifacts/builds
locus-map build --source .locus-map/billing/billing.mjs --out-dir .locus-map/billing/artifacts/builds/1 --record-for billing/billing.locus-map.json
```

The machine-local record is stored outside the repository under `~/.locus-map/build-inputs/` after a successful build with stable declared inputs (cloned in-repo `.*.build-inputs.json` files are ignored). If those inputs change, the notice includes a shell-quoted command with the original working directory and a new output directory. For a run with an explicit browser executable override, rerun the original command with a new output directory. A replaced or missing recorded artifact makes the comparison unknown. The viewer distinguishes a built candidate from the saved document. A layout save cannot mark an edited input as built. An input omitted from the entry, including a dynamic import, has unknown coverage. Portable documents and copied links carry no local input registration.

## Open one topic or document (isolated launch)

```sh
# From the project root, open one topic folder (.locus-map/<name>/):
locus-map view billing

# Open an explicit directory, locus-map.toml, or .locus-map.json file:
locus-map view .locus-map/billing
locus-map view .locus-map/locus-map.toml
locus-map view .locus-map/billing/billing.locus-map.json

# Browse all topics and sketches in the current project's .locus-map/, skipping the home registry:
locus-map view --local
```

Isolated launches skip `~/.locus-map/projects.toml` and automatically bind a free port (`127.0.0.1:<port>`, serving sandboxed HTML originals on the same port under `/html/`). When an explicit `--source-root DIR` is supplied, `[[taskSources]]` and `[[mapSources]]` from `.locus-map/locus-map.toml` activate and the launch URL includes an operator `#workspace=` fragment (even with `--read-only`) that authorizes `/api/project/map-inputs` and `/api/project/tasks`; the private token stays out of copied links. Use isolated launches for an unregistered repository, a single-file diff (`--previous-document`), or a standalone `--read-only` demo. Options such as `--read-only`, `--port N`, `--html-port N` and `--source-root DIR` may appear in any order.

When an isolated launch targets a file or directory under `.locus-map/` or inside the launch directory without `--source-root`, the CLI infers the enclosing project directory so the editor action and original HTML files work without extra flags, while keeping `taskSources` and `mapSources` inactive until you pass an explicit `--source-root DIR` (or register `source_root` in `~/.locus-map/projects.toml`). Pass `--source-root DIR` to authorize repository task/map-input reads or point at a different checkout, or `--no-source-root` to disable inferred original-file links as well. The viewer prints a canonical `http://127.0.0.1:<port>/...` URL and also accepts same-origin requests on `http://localhost:<port>` for local previews. See [viewing and saving documents](LOCAL-DOCUMENT.md) for nested topics, `drafts/`, `locus-map.toml`, comparison and saving.

## Open a project's local tasks

Choose **Tasks** next to the project name or in **Projects and library** when the library has configured task sources. The task index shows the selected source and its path. To open Tasks directly, append `&section=tasks` to the operator URL's `#workspace=…` fragment. A Tasks link to a library without task sources opens Maps. Reloading the same tab restores its selected section when available. **Maps** returns to the same mounted map, including its camera and pending edits. Selecting a different project uses the usual map departure controls. The operator can read tasks in a read-only launch. Use a private launch or [resume the workspace](#recover-a-running-workspace) to access task sources.

Declare each task directory in `<folder>/locus-map.toml` (activated only with a locally authorized `source_root`). This entry reads active tasks and the archive from the Billing repository.

```toml
# <folder>/locus-map.toml
[[taskSources]]
name = "Project work"
path = ".tasks"
map = "map.mjs"
includeArchived = true
```

The task directory resolves below `source_root`. Use distinct names and portable relative paths. The archive is opt-in. Restart the viewer after changing the registry or replacing a bound directory. A missing directory, an inaccessible or unsafe source, and a readable directory with no records have distinct states.

The agent authors the project's editable module inside that directory. The optional `map` is a path relative to it and defaults to `map.mjs`. For example, `views/release.mjs` builds the sibling portable document `views/release.locus-map.json`. Use distinct source names to register multiple modules in one task directory. An explicit build runs trusted project JavaScript. The viewer restores its saved scene. **Tasks** also binds its cards to current local originals.

From the declared repository root, build the example entry and then use **Refresh** in Tasks. Repeat after editing the module or its task inputs. Rebuilding preserves project edits to `.tasks/map.mjs`. The export command prints the task IDs, titles, statuses, original paths and directed relationships used by the author module.

```sh
locus-map tasks export --dir .tasks --include-archived
locus-map build --tasks-dir .tasks --map map.mjs --include-archived
```

Open the same portable file directly with `locus-map view .tasks/map.locus-map.json`. Both routes restore its saved card positions and arrow geometry. To retain the generated source, PNG and check report, pass `--out-dir` with a new directory outside the task source. The build takes the same write lock as the document editor. Close a writable view before rebuilding. If the task facts or author module change during the build, the previous portable file is preserved and the new output directory is discarded.

Check the build result's `publication` field. A value of `published` means the task map matched its machine-local baseline under `~/.locus-map/generated/` and updated in place (this confirms build checks, not task or source truth). If the working map has edits, its baseline is missing or moved, or `LOCUS_MAP_STATE_DIR` is unsafe or unreadable at check time, the build keeps it and returns `candidate` with `candidateBundlePath`—keep any temporary `--out-dir` until reviewed (a post-replacement state write failure may still return `published` with `publicationWarning`; see [Source-route updates](LOCAL-DOCUMENT.md#source-route-updates)). Open the candidate to inspect it. To adopt the newest candidate, close the writable viewer, move the current file to a new archive path and move or copy the reviewed candidate to the vacated `currentBundlePath`. A subsequent build can publish over that known generated version; the portable file itself works without private state.

When opening or refreshing Tasks detects outdated inputs, the viewer shows the configured rebuild command beside the last saved diagram. It checks input modification times against the document and validates task bindings. Saving a layout can advance the document timestamp and hide an earlier input edit. If the task IDs and original paths no longer match the local records, the saved scene stays readable and the live task index is unavailable until the next build.

The skill's starting example reads `task.v3` records and full subtasks into one vertical canvas. It includes every working status and, when enabled, every archived record. **Working** and **Archive** in the index show all entries in that section. Selecting a section pans to its first card; selecting a task locates it and opens its Inspector. Both actions keep all tasks on the same canvas. Pan to read onward, use the minimap for the overview, or choose **Fit** to zoom out to the supported limit.

Connected families with working tasks come first. Within an acyclic family, parents and prerequisites precede their children and dependents. **Parent of** shows hierarchy, **Blocks** shows a prerequisite. Cards without relationships continue down the column. Each index row displays the source status beside its ID. Canvas cards and status labels use the same muted fill: blue for planning or planned, sand for doing, rose for review, and green for done. The legacy blocked status uses pale red. Draft and unrecognized statuses use neutral gray. Archived cards retain their source status and also say **Archived**. Native curves connect task cards. The `ⓘ` legend popover beside the minimap explains dashed **Parent of** links and solid **Blocks** links when present. Cyclic dependencies retain their actual direction. If curves cannot be drawn with sufficient clearance or within Draw’s geometry budget, the same canvas keeps every card and shows incoming relationships in card text. A notice identifies this mode; each Inspector lists all its resolved links. Map source supports up to 500 nodes and 2,000 edges per view. The author can select a smaller scope for larger inputs.

Selecting a task opens the formatted body of `task.md` in the Inspector. The title appears in the header and an optional frontmatter `description` appears as a plain-text note above the document. Expand **Task references** for all resolved relationships and up to 24 unresolved references. The original file retains every reference.

Opening Tasks, switching sources or pressing **Refresh** rereads the last build and the selected task directory. A missing module, a missing build or a newer task or module has its own recovery message. Task records own task facts. The project module owns the view. The standard build produces the portable document, and the ordinary saved-document viewer and Inspector display it.
