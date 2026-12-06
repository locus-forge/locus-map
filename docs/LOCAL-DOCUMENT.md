---
updated: "2026-11-26T22:37:02Z"
---

# Viewing and saving the result file

For launch modes, named project tabs and agent instructions, see [Start the local viewer](VIEWER-LAUNCH.md). The local viewer opens the project library, a saved `.locus-map.json` file, or an explicit project catalog. **Save** writes the current document. Single-file mode also supports
comparing a regenerated candidate with the previous version.

## Browse the project library

Run the following from the directory that contains the project's `.locus-map`.

```sh
locus-map view --local
```

Open the address printed by the launcher. The library finds finished
`*.locus-map.json` files under `.locus-map` and selects the first readable map
in name order. The left rail groups documents by their first folder under
`.locus-map`. Each document keeps its own views. Place the deliverable file
outside working and archive folders. The scan skips `artifacts/`, `archive/`,
`builds/`, legacy `build-N/`, `preflight/` and `viewer-check/` folders, hidden
entries and symbolic links. Select **Refresh library** to discover added or moved files without replacing the open editor. To define cross-document links and a specific initial view, use an
[explicit project catalog](#open-a-project).

The location bar shows the project name and map folder on one line. Each name
sits beside its editor icon. Hover or focus either control to see its full
target path. Narrow windows shorten the names while keeping both icons visible. When a release copy is opened with `--source-root`, the folder icon opens
that declared source directory in Zed. In isolated mode the folder icon opens the launch directory. In a named TOML library it opens the registered folder unless `source_root` is set. The adjacent file icon opens the active JSON at its registered
location. Both actions work in a read-only session when Zed is available. An
unavailable source directory leaves the document action independent. An imported file has no bound project
path. An empty library still lets you open the project in Zed or choose a file.

## Open a saved document

```sh
# From the project root (topic name or relative/absolute path)
locus-map view <diagram>
locus-map view .locus-map/<diagram>/<diagram>.locus-map.json
```

`locus-map` is the installed command (globally via `npm install -g @locus-forge/locus-map` or `./install.sh`, `./node_modules/.bin/locus-map` in an npm project, or `npx @locus-forge/locus-map` without installing); `locus-map doctor` reports whether the viewer is ready. In an unpublished source checkout, run `npm run build` once and then `node scripts/locus-map.mjs` with the same arguments. After a build, open the delivered topic or the actual `bundlePath` it reports.

The command prints an address on `127.0.0.1` with a free port (and also accepts same-origin requests on `localhost` on the same port for local previews). The address's `document` parameter contains the actual absolute path; spaces and Cyrillic are encoded in the usual URL way. Keep the process running while the map is needed in the browser. `Ctrl+C` releases the write permission. `--port` selects the port explicitly; `--read-only` opens read-only access for a reviewer.

The address opens the saved scenes through the same [chain bundle admission](BUNDLE-FORMAT.md) as a manual import. Layout is not recomputed. A wrong path or an unsupported document produces a rejection; there is no fallback subject-matter map. Without a document, the application offers to open a file; old `?example=` addresses no longer select demos.

To give another browser on the same computer the current saved view, open
the **Share saved diagram** link icon in the toolbar. Choose **Copy address** or **Open
saved diagram in a new tab**. Save first to include pending edits. The link
carries the document or project and view IDs and grants read access while the
viewer process is running. A file imported with **Open** only exists in that
tab. Download a copy and launch the saved file with `locus-map view FILE` to
give it an address.

## Open a project

Create `.locus-map/project.json` beside the folders containing the delivered
Map documents. This example connects the `viewer` element on an overview to
the detail canvas in a second file.

```json
{
  "version": 1,
  "id": "architecture",
  "entry": { "map": "overview", "view": "context" },
  "documents": [
    { "id": "overview", "modelId": "context", "path": "overview/overview.locus-map.json" },
    { "id": "viewer", "modelId": "drilldown", "path": "workflows/viewer/viewer.locus-map.json" }
  ],
  "links": [
    {
      "from": { "map": "overview", "view": "context", "trigger": "viewer" },
      "to": { "map": "viewer", "view": "drilldown" }
    }
  ]
}
```

Choose a stable `id` for each document. Copy its `modelId` from the saved
file's `model.id` and its view IDs from `chain.views`. A trigger is a node or
relation ID on the source view. Member paths resolve from the directory
containing the catalog. Register the delivered copy of each file so that
older builds in adjacent folders stay outside the project.

```sh
# From the project root: open .locus-map/project.json
locus-map view --project

# Or open a named topic catalog (.locus-map/<topic>/project.json) or explicit file
locus-map view <topic>
locus-map view --project .locus-map/project.json
```

Open the printed address. The section title opens the entry diagram. Its arrow
shows or hides the children. Drag the sidebar border or focus it and use the
arrow keys to adjust its width. The toolbar toggle restores the chosen width.
The header shows the saved document title and folder. The rail uses single-line labels and identifies the active page or its collapsed branch. Topic groups start folded in a library. Following an address opens the necessary ancestors and reveals the selected row, including for cards reached through a link. The tab remembers manual expansion choices on reload. The bound JSON file remains
the target of document actions. For repeated titles, hover or focus the row to see its document and labeled view ID. Click a
mapped node or relation to open its floating Inspector. Activate the named
diagram action to open its target in this tab. Browser Back and Forward return
to visited canvases. Links inside a single file continue to come from its
own view chain.

To open a canvas in another tab on the same machine, copy its address from
the open project. For this example the detail address ends in
`/?project=architecture&map=viewer&view=drilldown`. A direct visit or reload
of this address opens read-only. The private launch address enables writing
for that tab. Keep the process running to use its addresses. To move a file,
update its registered path and relaunch the project with the same IDs.
The server remembers the identity of each registered file. If another
process replaces a member with a new file at the same path, relaunch the
project to register that version.

To browse all delivered folders, run `locus-map view --local` from the project root.
Each first-level folder with saved documents owns a section. Its optional
`project.json` supplies the entry, links and contents for files found in that
folder. A folder without a catalog uses its namesake document when present,
then a directly contained document, then the first available nested document.
The root model title names the section, with the folder name as fallback.
An explicit `--project` launch uses only its registered documents.

### Open a named card from the project contents

An explicit project catalog can include an optional `navigation` array. By default, omit `navigation` or list only diagram pages (`{ "map", "view" }`, optionally grouped) so the sidebar reflects real canvases without in-page jumps. Groups have a title and ordered children. Selecting the title opens the first available descendant in that order. Put the intended entry first. The separate arrow expands or collapses the group. A leaf names a registered map and view; add an optional `"node"` anchor in that view only when the reader explicitly requests sidebar jumps to cards inside a page. The sidebar takes a leaf’s name from the saved view or card, and renders card anchors visually smaller and muted (`data-node-anchor`, `aria-current="location"` when selected) so they remain distinct from page destinations. Give each destination one place in the contents. Views omitted from the authored list appear in the same contents tree.

```json
"navigation": [
  { "title": "Forecast reliability", "children": [
    { "map": "signals", "view": "comparison" },
    { "map": "signals", "view": "comparison", "node": "timing" }
  ] }
]
```

Selecting a card highlights its position and shows its name. Use **Inspect card** to open details. First visits fit the whole graph. Later visits restore the last camera for the same project, map and view. The viewer pans only when the requested card is outside the visible area. A document link names its destination. The back arrow beside the document location leads to the originating block. Its tooltip names the destination. A direct link uses the authored link to that card or view, preferring its section entry as the source. If no source link is described, it offers the section entry itself. Its read-only address includes `&node=timing`. Reload and browser Back restore the destination. A project link may also specify `node` in its `to` address. An address containing only the map and view opens the whole diagram. Unavailable contents destinations appear disabled. Each path can contain up to eight entries, including its leaf. A catalog can contain up to 2,048 contents entries.

Selecting the active page in the sidebar checks its current revision. A changed
page uses the normal unsaved-changes choice; an unchanged page keeps the
current editor. Opening a project member again admits an in-place rebuild from its registered
file with the declared model ID. A fresh revision binds the newly admitted
model, view set and assets. A tab on an earlier revision must reopen the
document or download its edits before reconciling the change. Replacement of
the assigned file identity still requires reopening the project server.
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
Its top level holds the delivered `<diagram>.locus-map.json`, the optional `<diagram>.feedback.md`,
`README.md` with the question and open command, and the source `.puml` when that route uses one.
Everything else goes under `artifacts/`: the preview stub, `handoff.md`, `facts.md`, citation bindings and
`builds/<n>/` for the source route; `work/<run>/` (incomplete and failed materials) and `result/<revision>/`
(the portable file, the .mjs, accepted evidence and checks) for the research route. Pi's native run directory and
its logs stay outside the diagram folder; `handoff.md` links them. The builder keeps its usual names
inside a build directory. Task reports, tracker drafts, screenshots, viewer logs, process lists and write addresses
never enter the folder. Unique evidence is not left in /tmp; closing the chat does not delete it.
Sources are read from the checkout where the work started, other repositories from their main checkout; another
worktree is used only on the user's request.

Opening uses the command above with a topic name or a relative/absolute path, including spaces. The presence of the library does not
install the viewer: an available product with dist is needed. An old localhost URL may become stale; a repeated `view`
issues a new address and loads the ready scene without layout. Project mode lists the members of the supplied catalog.
A new generation creates a sibling revision without replacing the previous file with user edits.

### Diagram feedback and project drawing preferences

The target project's permanent checkout owns two editable Markdown records:

| Scope | Record | What belongs there |
| --- | --- | --- |
| One diagram | `<diagram>.feedback.md` beside the delivered `<diagram>.locus-map.json` | The user's feedback on a particular revision, the correction and its observed outcome. |
| Future diagrams in this project | `.locus-map/preferences.md` at the project root | Optional drawing defaults the user chose to reuse. Use one plain-language bullet per preference, naming when it applies. |

Use the delivered filename stem even in a custom output directory. Project preferences still come from the target
project's permanent checkout. The feedback file and preferences remain separate from the portable document.
Viewer Save writes the diagram only. Agents follow the [revision workflow](../skills/locus-map/references/revise.md);
`artifacts/handoff.md` records continuation and build information, and `artifacts/facts.md` holds source facts on the draft route.

## What Save does

**Save** writes edits to the active file shown above the map. The server checks the whole document (including any embedded canvas attachments), the original scenes of semantic admission, and that the model, embedded assets, and semantic chain structure are unchanged (while deriving updated page geometry and below-note offsets from admitted scenes when page elements move). Moves and style are permitted; substituting a label, role, direction, or model does not become an admissible edit.

A temporary file is created in the same directory and replaces the previous one through `rename`. Before the replacement, a separate restore copy is kept; it is not rolled back automatically. Success appears after readback of the written result. A second Save uses the new revision. Edits made while waiting for the response remain on screen and are marked unsaved.

If the response is lost after a possible write, the client only rereads the document. A match with the sent snapshot confirms that snapshot. Different content means a conflict; an unavailable read leaves the outcome unknown. There is no repeated write and no blind rollback. Local edits are available in the window; **Download a copy** lets you save a separate portable file before reopening.

Isolated `locus-map view` launches targeting files under `.locus-map/` or the launch directory infer `--source-root` automatically to enable **Open in Zed** on attached Markdown, HTML and canvas sources. Pass `--source-root DIR` to bind a different source checkout, or `--no-source-root` to disable original-file links:

```sh
locus-map view --project --read-only
locus-map view --project .locus-map/project.json --source-root . --read-only
```

The same option works with a saved document and with original-only references declared in the details index. The viewer resolves each declared `sourcePath` under that root and opens the existing regular file with the host's `zed` command. Both the editor action and **Copy path** work independently of Save permission. Imported files retain their packaged reading materials. Opening an original in Zed requires the file-backed viewer, the declared root and Zed on its executable path.

**Open full original HTML** opens an assigned UTF-8 HTML original in a separate tab for both packaged reports and original-only HTML references. The source row keeps the Inspector open. The local report listener serves the original file with an opaque sandbox origin, inline styles and embedded images. Scripts, forms and external resources are disabled. Each read rechecks the saved assignment and regular file under the declared root, with the same 24 MiB bounded read as a local document. The report listener has no editor or Save commands.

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

The panel shows meaning differences by stable ID and, separately, the parameters of the saved presentation. The previous version opens through a separate read-only link. **Продолжить с кандидатом** keeps working with the new file; its **Save** writes only there. Closing, rejection, and choosing the candidate do not replace the old file. Overwriting a specific old version requires a separate explicit assignment after the result is checked.

The comparison refers to the saved candidate. Unsaved edits are marked; a confirmed Save updates the report in the window. If the previous file has changed or the comparison is unavailable, the candidate's write confirmation and its new revision are kept. A lost Save response is still reconciled by a separate read without a repeated write.

An unknown origin of differences is not called a manual edit. An unsupported display version allows only a limited comparison of the model and chain; the previous geometry stays unconfirmed and is not opened as a verified scene. Other format violations are rejected. The report does not attest the authenticity of the previous file and does not replace source reconciliation, build checks, or an independent reading. The additional version1 `regeneration` form in `build.json` sets only two fixed relative paths; the current verifier reopens both documents and recomputes the report. The main receipt3 contract and its `outputs` are kept.

### Source-route updates

The source route (`--source`) has no `--previous-document` comparison. Its update procedure
([`skills/locus-map/references/folder.md`](../skills/locus-map/references/folder.md#updates)) rebuilds the layout from
the `.puml` into a new build directory and replaces the root document automatically only while it is byte-identical to
the build it was copied from, which `handoff.md` records as `Current document`. Any difference, including a Save
without visible edits, is a difference of unknown origin: the new build stays a candidate beside the old document
until the user chooses. The move/Save/reopen check runs on a copy outside the folder root for the same reason.

## Write and access boundary

Each writable document has one file owner. Project mode acquires that owner when the document is opened for editing and keeps it until the project process closes. Its queue and revisions do not let two windows silently overwrite each other's changes. A second process can still open the document read-only. Undetermined ownership after a crash is not removed automatically: first establish that the previous process has ended, and only then delete the ownership file named in the error.

Changes to the file or its directory are checked on read and before replacement. A detected external edit requires reopening. Ordinary `rename` does not provide a conditional atomic replacement: an uncoordinated external process that changes the file or directory between the last check and the effect is outside this guarantee. This is not isolation from an arbitrary local process.

HTTP serves the assigned document or the members declared in the project catalog, plus a snapshot of compiled assets. Single-file comparison also exposes its explicitly assigned previous version read-only. The result directory, `private/`, the answer key, sources, and the Vite `/@fs` path are not served. Writing requires correct Host/Origin, a separate permission from the address fragment, and the expected revision; the body is limited by the bundle size. The binding and write permission are not part of the portable file. This is a limitation of the file transport, not proof of isolation of all model tools.

See [the portable document format](BUNDLE-FORMAT.md), [chain invariants](VIEW-CHAIN.md), and [map controls](VIEWER.md). Contract checks do not replace independent source reconciliation and reader acceptance of the actual map.
