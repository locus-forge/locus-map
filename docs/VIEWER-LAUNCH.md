# Start the local viewer

Run `locus-map view --help` for the installed command's options and the path to this guide. Use `locus-map` when installed globally (`npm install -g @locus-forge/locus-map` or `./install.sh`), `./node_modules/.bin/locus-map` inside an npm project, or `npx @locus-forge/locus-map` without installing it. Use `node scripts/locus-map.mjs` only from an unpublished Map source checkout. The package includes the built viewer.

## Open a viewer

```sh
locus-map view
```

Open the loopback URL printed on standard output. An agent should keep the command running in a retained process session and give the operator that launch address. Reuse it to switch projects. The URL fragment grants access to the project list and, for a writable launch, permission to save. Use **Share saved diagram** for a read-only address to the selected project and view. Reloading the operator's tab retains the project choices and drops write access. Reopen the original launch URL to save again.

The ordinary workspace listens on `127.0.0.1:8181` unless `~/.locus-map/projects.toml` sets `port`. Opening `http://127.0.0.1:8181/` (or `http://localhost:8181/`) opens the active workspace tabs in read-only mode instead of an empty file opener. When a workspace viewer is already running on `8181`, open `http://127.0.0.1:8181/?cwd=/abs/path/to/project` or `http://127.0.0.1:8181/?tab=ProjectName` (optionally with `&map=<relative-path>&view=<view-id>&node=<node-id>`) to jump straight to that project's tab or diagram in read-only mode. Reopen the operator launch URL with `#write=` whenever you need write/save access.

Use **Viewer settings** (the gear button at the right end of the top header bar) at any time to inspect the active host/port, PID, launch mode, server vs. tab access mode (`Writable` or `Read-only` with reason), loaded configuration path (with **Copy** and **Open in Zed**), and all registered projects with their `folder`, `source_root`, and availability status.

Use `--port N` to override the configured port. A busy port stops a second launch with a diagnostic pointing at the running viewer. Use `--read-only` to disable file saves and write locks process-wide (both `.locus-map.json` maps and `.excalidraw` drawings already open in **View** mode by default on a writable server, so `--read-only` is not required for clickable Inspector cards). Stop the foreground process with Ctrl+C or send SIGTERM to the process you started. Stopping releases document locks and ends the current launch links.

## Register project tabs

Without `~/.locus-map/projects.toml`, **Personal** opens `~/.locus-map/maps` and creates it only on Save. If the launch directory contains a `.locus-map` library, its tab is added and selected.

Create `~/.locus-map/projects.toml` to choose the tabs and their order. This is the single workspace configuration file.

The tabs stay in the top row alongside **Viewer settings**. Use the next row to see the selected document's location, open the source or saved file in Zed, and open or close **Contents**. The toggle and location stay in place while the sidebar changes. On a narrow window, document tools sit below this row.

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

Each entry needs a unique name and a distinct library folder. Folder and source paths can be absolute, relative to `~/.locus-map/projects.toml`, or start with `~/`. The viewer scans the given folder directly. With `source_root`, original materials, configured task directories and build inputs resolve against that checkout, and the folder action in Zed opens it. Without a source checkout the folder action opens the library. The document action opens the registered file; when an authored source file (`.mjs`, `.puml`, `.map.json`) is resolved beside a map or via `topic.json#sources`, **Source** opens it directly in Zed.

The viewer matches the launch directory (or any subdirectory inside a registered `folder` or `source_root`, deepest match first). If the launch directory contains `.locus-map/` but is not listed in `~/.locus-map/projects.toml`, the launcher prints the ready-to-paste `[[projects]]` stanza on standard error. Restart the viewer to apply registry edits or connect a replaced library directory. **Refresh library** updates the contents tree live for newly added maps or drafts while keeping the open editor and its local edits. A file removed from the library loses its save binding. If a new file later appears at the same path, reopen it to save against its new revision.

## Save a drawing

In a native sketch, switch to **Edit** and open **Library** to insert an editable experiment card or C4 container. Insert a template twice for two independent groups. Add your own selections through Excalidraw's **Add to library**. The viewer remembers the palette, including removals, in the current browser for this viewer origin when browser storage is available. Use the library's export and import controls to move a palette between browsers or origins. The package also ships the defaults as `dist/locus-map.excalidrawlib` under the product root reported by `locus-map doctor --json`.

Open **New drawing** in the desired library. An empty workspace library already opens an editable canvas in **Edit** mode. Saved `.excalidraw` drawings open in **View** mode by default (fitted to the viewport) with a **View / Edit** switch in the header; choose **Edit** to unlock drawing tools. Draw with Excalidraw, then choose **Save drawing** and enter a name. The name prompt shows the destination folder. Saving creates one visible `.excalidraw` file and selects it in the same library. Choose a different name if it already exists. If the first save cannot be confirmed, use **Check saved drawing** to bind to a writable file that matches the sent drawing. Edits made after the attempted save stay in the editor. Canceling or leaving an untouched draft creates no file. On later saves, if the file has changed, download a copy to keep your edits or reopen the drawing to see its disk version.

Finish a text or image edit before saving, downloading or navigating. Open saved drawings from **Contents**. Sketches retain their native shapes, text bindings, arrows, and embedded images. Use **Download a copy** in a read-only session. Use **Stay**, **Save and open** or **Discard and open** when navigating away from an edited drawing.

Use **Export edits** to hand a drawing change to an agent. For version history, recovery and comparison with a regenerated scene, see [native Draw sketches](LOCAL-DOCUMENT.md#native-draw-sketches).

## Deliver an agent-authored map

When the user names a tab, resolve its `folder` from `~/.locus-map/projects.toml`. Put the finished `.locus-map.json` in `<folder>/<topic>/<topic>.locus-map.json` (and nested subtopics directly under `<folder>/<topic>/<subtopic>/<subtopic>.locus-map.json`, without a `pages/` wrapper; see [viewing and saving documents](LOCAL-DOCUMENT.md)). Use the conventional project `.locus-map` location when the task names a checkout without a destination tab. Keep build artifacts outside discovery (`artifacts/`, `builds/`, `materials/`, `archive/`) and preserve other files in the destination. Do not create hidden `.viewer.toml` files; reuse the running `8181` viewer (`http://127.0.0.1:8181/?cwd=<project-dir>&map=<relative-map-path>`) or use **Refresh library**.

## Observe inputs for an ordinary map

Add `mapSources` to the project's registry entry. Each `document` resolves below `folder`. Each input resolves below `source_root`. Include the author or diagram source, explicit CLI inputs and local files the author imports or reads.

```toml
[[projects]]
name = "Billing"
folder = "~/work/billing/.locus-map"
source_root = "~/work/billing"
mapSources = [
  { document = "billing/flow.locus-map.json", inputs = ["billing.puml"] },
]
```

The operator's Maps tab checks the active diagram's declared files while visible and on returning to the tab. Input checks read file metadata without running the author. A missing or unreadable source can make the state unknown. With no successful build record, changes are reported relative to the time the viewer opened the project registry.

To retain an input record across launches, add `--record-for` to the ordinary build. Run from the declared `source_root`. The result goes into a new directory under the diagram folder's `artifacts` directory. The parent of the chosen output directory must already exist.

```sh
mkdir -p .locus-map/billing/artifacts/builds
locus-map build --source billing.puml --out-dir .locus-map/billing/artifacts/builds/1 --record-for billing/flow.locus-map.json
```

The local record is written beside the configured document after a successful build with stable declared inputs. If those inputs change, the notice includes a shell-quoted command with the original working directory and a new output directory. For a run with an explicit browser executable override, rerun the original command with a new output directory. A replaced or missing recorded artifact makes the comparison unknown. The viewer distinguishes a built candidate from the saved document. A layout save cannot mark an edited input as built. An input omitted from the entry, including a dynamic import, has unknown coverage. Portable documents and shared links carry no local input registration.

## Open one topic or document (isolated launch)

```sh
# From the project root, open one topic folder (.locus-map/<name>/ or .locus-map/<name>.locus-map.json):
locus-map view billing

# Open an explicit directory, topic.json, or .locus-map.json file:
locus-map view .locus-map/billing
locus-map view .locus-map/billing/topic.json
locus-map view .locus-map/billing/billing.locus-map.json

# Browse all topics and sketches in the current project's .locus-map/, skipping the home registry:
locus-map view --local
```

Isolated launches skip `~/.locus-map/projects.toml` and automatically bind a free port (`127.0.0.1:<port>`), so you do not need to pass `--port 0`. Use isolated launches only for an unregistered repository, a single-file diff (`--previous-document`), or a standalone `--read-only` demo. Options such as `--read-only`, `--port N` and `--source-root DIR` may appear in any order.

When an isolated launch targets a file or directory under `.locus-map/` or inside the launch directory, the CLI defaults `--source-root` to the enclosing project directory so **Open in Zed** and original HTML reports work without extra flags. Pass `--source-root DIR` to point at a different checkout, or `--no-source-root` to disable original-file links. The viewer prints a canonical `http://127.0.0.1:<port>/...` URL and also accepts same-origin requests on `http://localhost:<port>` for local previews. See [viewing and saving documents](LOCAL-DOCUMENT.md) for nested topics, `drafts/`, `topic.json`, comparison and saving.

## Open a project's local tasks

Use **Tasks** next to the project name when the library has configured task sources. To open Tasks directly, append `&section=tasks` to the operator URL's `#workspace=…` fragment. A Tasks link to a library without task sources opens Maps. Reloading the same tab restores its selected section when available. **Maps** returns to the same mounted map, including its camera and pending edits. Selecting a different project uses the usual map departure controls. The operator can read tasks in a read-only launch. A shared diagram URL grants access only to the map surfaces.

Declare each task directory in the corresponding registry entry. This entry reads active tasks and the archive from the Billing repository.

```toml
[[projects]]
name = "Billing"
folder = "~/work/billing-api/.locus-map"
source_root = "~/work/billing-api"
taskSources = [
  { name = "Project work", path = ".tasks", map = "map.mjs", includeArchived = true },
]
```

The task directory resolves below `source_root`. Use distinct names and portable relative paths. The archive is opt-in. Restart the viewer after changing the registry or replacing a bound directory. A missing directory, an inaccessible or unsafe source, and a readable directory with no records have distinct states.

The agent authors the project's editable module inside that directory. The optional `map` is a path relative to it and defaults to `map.mjs`. For example, `views/release.mjs` builds the sibling portable document `views/release.locus-map.json`. Use distinct source names to register multiple modules in one task directory. An explicit build runs trusted project JavaScript. The viewer restores its saved scene. **Tasks** also binds its cards to current local originals.

From the declared repository root, build the example entry and then use **Refresh** in Tasks. Repeat after editing the module or its task inputs. Rebuilding preserves project edits to `.tasks/map.mjs`. The export command prints the task IDs, titles, statuses, original paths and directed relationships used by the author module.

```sh
locus-map tasks export --dir .tasks --include-archived
locus-map build --tasks-dir .tasks --map map.mjs --include-archived
```

Open the same portable file directly with `locus-map view .tasks/map.locus-map.json`. Both routes restore its saved card positions and arrow geometry. To retain the generated source, PNG and check report, pass `--out-dir` with a new directory outside the task source. The build takes the same write lock as the document editor. Close a writable view before rebuilding. If the task facts or author module change during the build, the previous portable file is preserved and the new output directory is discarded.

Check the build result's `publication` field. A value of `published` means the generated task map is current. If the working map has edits or its generated origin is unknown, the build keeps it and returns `candidate` with a separate `candidateBundlePath`. Open the candidate to inspect it. To adopt the newest candidate, close the writable viewer, move the current file to a new archive path and copy the reviewed candidate to the vacated `currentBundlePath`. A subsequent build can publish over that known generated version.

When opening or refreshing Tasks detects outdated inputs, the viewer shows the configured rebuild command beside the last saved diagram. It checks input modification times against the document and validates task bindings. Saving a layout can advance the document timestamp and hide an earlier input edit. If the task IDs and original paths no longer match the local records, the saved scene stays readable and the live task index is unavailable until the next build.

The skill's starting example reads `task.v3` records and full subtasks into one vertical canvas. It includes every working status and, when enabled, every archived record. **Working** and **Archive** in the index show all entries in that section. Selecting a section pans to its first card; selecting a task locates it and opens its Inspector. Both actions keep all tasks on the same canvas. Pan to read onward, use the minimap for the overview, or choose **Fit** to zoom out to the supported limit.

Connected families with working tasks come first. Within an acyclic family, parents and prerequisites precede their children and dependents. **Parent of** shows hierarchy, **Blocks** shows a prerequisite. Cards without relationships continue down the column. Each index row displays the source status beside its ID. Canvas cards and status labels use the same muted fill: blue for planning or planned, sand for doing, rose for review, and green for done. The legacy blocked status uses pale red. Draft and unrecognized statuses use neutral gray. Archived cards retain their source status and also say **Archived**. Native curves connect task cards. The **About this map** key below the canvas explains dashed **Parent of** links and solid **Blocks** links when present. Cyclic dependencies retain their actual direction. If curves cannot be drawn with sufficient clearance or within Draw’s geometry budget, the same canvas keeps every card and shows incoming relationships in card text. A notice identifies this mode; each Inspector lists all its resolved links. Map source supports up to 500 nodes and 2,000 edges per view. The author can select a smaller scope for larger inputs.

Selecting a task opens its complete `task.md` in the Inspector. The title appears in the header and an optional frontmatter `description` appears as a plain-text note above the rendered Markdown. Below the document, **View original Markdown** reveals the exact file including its YAML metadata. Expand **Task references** for all resolved relationships and up to 24 unresolved references. The original file retains every reference.

Opening Tasks, switching sources or pressing **Refresh** rereads the last build and the selected task directory. A missing module, a missing build or a newer task or module has its own recovery message. Task records own task facts. The project module owns the view. The standard build produces the portable document, and the ordinary saved-document viewer and Inspector display it.
