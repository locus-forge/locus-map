# Diagram folder and source checkout

When the user names a tab, resolve its folder using “Deliver an agent-authored map” in `docs/VIEWER-LAUNCH.md`. A folder supplied by the user is also a destination. The conventional project folder is `<target-project>/.locus-map/<diagram>/`.
When work runs in a temporary worktree, use the selected library or the project's permanent checkout so the only copies do not
disappear with the worktree. Name the folder and its primary source (`<diagram>.mjs` with inline `materials`, or `<diagram>.puml`) alike, so the build writes
`<diagram>.locus-map.json`.

```text
<diagram>/
  <diagram>.mjs              native topic generator + inline materials (or <diagram>.puml)
  <diagram>.locus-map.json   viewer document built from it; viewer Save writes here
  <diagram>.feedback.md      optional user remarks on this map and outcomes
  source/                    optional helper JS modules / data imported by <diagram>.mjs (ignored by scanner)
  data/                      optional topic/instance state such as state.json (ignored by scanner)
  materials/                 recommended default bucket for self-contained HTML / MD materials in flat topics (optional; ignored by scanner)
  <domain>/                  optional semantic subfolders for colocated .md notes or non-namesake helper scripts (when markdown_dir = ".")
  <subtopic>/                optional nested subtopic directly (no pages/ wrapper)
  drafts/                    active draft variants (<variant>/<variant>.*)
  artifacts/
    locus-map.puml           preview stub (when using PlantUML), included as artifacts/locus-map.puml
    handoff.md, facts.md     plan and continuation record, source facts
    plan.md                  optional detail linked from the handoff for a large source plan
    citations.json           optional --citation-bindings input
    builds/<n>/              one directory per build attempt, as build-map writes it
```

The research route has no `.puml`: it keeps the same feedback location, its `.mjs` stays
with each revision in `artifacts/result/<revision>/`, and incomplete runs go to `artifacts/work/<run>/`
(`docs/LOCAL-DOCUMENT.md`). Pi's native run directory, with its logs, stays outside the diagram folder; `handoff.md`
links it.

## Feedback and preferences

Feedback lives beside the delivered document. Follow [Revise a diagram from feedback](revise.md) for the editing workflow and older handoffs.

## Spaces, pages and hierarchy

Start with the space the reader names. Inspect its existing topic folders and `locus-map.toml` before adding pages.
Keep existing paths when changing how readers navigate. For several diagrams [choose a representative page](series.md) before repeating the layout.

| Reader's term | What to use in Locus Map |
| --- | --- |
| Workspace | The running viewer with its project tabs. The machine-local registry is `~/.locus-map/projects.toml`. |
| Space | One library, usually a named project tab. Its root is the configured `folder`, conventionally `.locus-map/`. There is no `space` key or extra directory. |
| Page | A topic in **Contents**. The folder and its source or document share a name. For example, `gates/gates.mjs` and `gates/gates.locus-map.json` represent one page. |
| View | A diagram within a document. Additional views appear under its root view and share its model and Save action. Separate page files save independently. |

### Choose how to nest pages

For a new space, nest topic folders when the file structure should match the reading order.
To show **Lifecycle → Gates → Deployment**, give each parent its own page. Keep each source beside its built document.

```text
.locus-map/
  lifecycle/
    lifecycle.locus-map.json
    gates/
      gates.locus-map.json
      deployment/
        deployment.locus-map.json
```

For existing sibling folders `lifecycle/`, `gates/` and `deployment/`, keep the files in place.
Merge these settings into the library's `locus-map.toml` to show the same tree.
Both the section name and `parent` are folder paths relative to the library root.

```toml
[topics."gates"]
parent = "lifecycle"

[topics."deployment"]
parent = "gates"
```

The link to Deployment still uses `deployment/deployment.locus-map.json`. A topic carries its children and drafts with it.
Remove `parent` to restore the folder hierarchy. Use the parent's `order` to sort its immediate children by folder name.

- Use `parent` for placement in **Contents**. Use `[[links]]` for [card destinations](../04-author/connected-diagram.md#choose-what-a-card-opens).
  A link does not set a page's parent. For a foldable tree inside a drawing, use `readingTree`.
- Put shared renderers in `.locus-map/helpers/` and run data in `<topic>/<instance>/data/state.json`.
  See the [shared workflow pattern](../02-choice/visual-composition.md#shared-workflow-spec-renderer-and-nested-instances).
- Keep nested child titles in **Contents** free of a repeated parent system prefix (for example, `Loan request sequence` or `C4 · Lending storage` under `Library · C4 · Lending API components`).
  Author the unprefixed child title directly, or set `title` in the child's `[topics."..."]` table in `locus-map.toml` when the canvas keeps a standalone system prefix ([technical titles](../04-author/connected-diagram.md#technical-architecture-maps)).
- A folder without its own page passes its children up a level. A source awaiting its first build appears as **UNBUILT**.
  Keep active variants in `<topic>/drafts/<variant>/<variant>.*`. They appear last as **DRAFT** rows. Avoid a `pages/` wrapper.
- Both ends of a declared parent relationship need a page outside `main/` and `drafts/`. A missing endpoint leaves that assignment inactive.
  A cycle or a tree over eight levels deep disables all declared parents. Check **Contents** for `INVALID_TOPIC_PARENT`.

[Verify the tree](../05-check/checks.md#verify-space-and-hierarchy-in-contents) and deliver the topic folders, manifest if used,
and a verified reopen command. See `docs/LOCAL-DOCUMENT.md` for the scanner rules and `docs/VIEWER-LAUNCH.md` for choosing a library.

## Project main page (`main/main.mjs`)

For a visual project overview / table of contents, scaffold the reserved `<library>/main/main.mjs` page with `locus-map init main` (or copy [main-page.mjs](../../assets/main-page.mjs)) and build it via `locus-map build --source .locus-map/main/main.mjs`. The build injects a frozen read-only `project` catalog snapshot (`{ project }`) derived from `discoverLibrary` (excluding `main/`, `drafts/`, and ignored folders). Reference each target topic via `sources: [topic.mapPath]` so the viewer automatically binds `↘` drilldowns and Inspector previews in memory without editing `locus-map.toml`. When topics change later, the viewer shows a non-blocking rebuild notice without executing `main.mjs` automatically.

## What stays out

Task reports, tracker drafts, roadmaps, screenshots, HTML index pages, viewer logs and process lists belong to the
task or a temporary directory. A preflight build goes to a temporary directory. Never store a viewer address: its
`#write=` fragment grants Save.

## Updates

An update rebuilds the layout from the source; it never preserves an old arrangement by patching the saved scene.

1. Before structural edits, [review the affected plan](../04-author/diagram-plan.md). Edit the namesake `.mjs`, original `.puml`, authored schema-v1 `.map.json` or its retained generator. Regenerate its input if needed and build into the next `artifacts/builds/<n+1>/`; create `artifacts/builds/` before the
   first build, because the build refuses a missing parent directory. Those builds are the revision history: add no
   snapshot folders, stage dumps or second copies of the map. Never edit the saved scene or document with scripts.
2. For card layouts apply [main-path readiness and exceptions](../05-check/checks.md#main-reading-path-warnings). For a straight reading path, when the declaration is missing or the old cells or coordinates fold it (`MAIN_PATH_TURNS` or the
   entry/result rows fail), remove every `LM_Cell` and `LM_Position`, because one of them keeps the whole source in
   grid or explicit mode, where the engine does not place the path; remove the `LM_Row` that held the path too. Then
   the engine places the path from `LM_MainPath` and the other cards by their relations.
   For an intended straight flow, check the declared path even when the profile does not warn about a missing one. For a structural graph with no single flow,
   independent series or an intentional non-straight order, use the linked exception.
   Repair unintended folding introduced only to fit a viewport. Preserve a requested non-straight order
   or a compact snake selected for a single unbranched chain, and check every transition.
   Use grid or explicit placement where alignment explains the relationships.
   Inspect actual forks at reading zoom. Automatic placement can put a side branch beside its parent even when both
   children represent the next stage. When that hides the fork, compare the automatic result with one sibling
   alignment (a row for top-down reading, a column for left-to-right). Keep the same nodes, directed
   relations and main path. If the dense view still fails at reading size, compare a source-authored placement
   with the branches beside their consumers. Check the resulting picture and build diagnostics before choosing.
   A single traceable crossing within the existing limits can stay. For an ambiguous label, try a line break
   or a label position on its own relation before moving cards. Describe an isolated dependency in its card
   when its actual consumer is outside the view.
3. For a namesake `.mjs`, read the build’s `publication`, paths and any warning. The builder may update an untouched
   generated document in place even when the new layout differs. After a manual edit changes the saved document, the builder preserves it
   even on a repeated identical rebuild. With `candidate`, keep the current document and compare the **complete**
   rebuilt document at `candidateBundlePath` with the original before asking about replacement. Without `--out-dir`,
   a candidate goes under `artifacts/` and the temporary PNG and checks are removed. Use a fresh output directory
   to retain build evidence. Never copy a candidate over protected work automatically.

   For a manually delivered build, decide whether the root document may be replaced. `handoff.md` names the build it was copied from
   (`Current document: artifacts/builds/<n>`). Replace it automatically only when it is byte-identical to that
   build’s document (`cmp <diagram>.locus-map.json artifacts/builds/<n>/<diagram>.locus-map.json`). Any difference,
   including a viewer Save without visible edits, or a missing `Current document` line, is a change of unknown
   origin (`docs/LOCAL-DOCUMENT.md`): leave the new build as a candidate in its build directory, show the user the
   current and new images, and replace the root only on the user's explicit choice. To keep saved edits instead,
   carry them into the author source (for example `LM_Cell`, `LM_Ports` or `LM_Route` in PlantUML) and rebuild.
4. After a replacement, set both `Current document` and `Latest build` to the new build. A kept candidate changes
   only `Latest build`, which names the newest build whether or not it was copied to the root.

In a writable project, **Save chain file** persists allowed presentation edits to the map. **Download a copy**
keeps the project file intact. Both check the drawing against the model. Neither writes back to the author source.
Open **Unsaved changes** to share a proposed label or relation change. Use **Copy prompt** and attach
the image from **Download PNG**. For exact edits, **Export edits** supplies a `.locus-map-edits.json` file
with both scenes and diagnostics. Treat these files as evidence of a proposal. The agent checks
the proposal against the sources, applies agreed changes and rebuilds. The user inspects the result. Run the
move/Save/reopen check on a copy outside the folder root, so the check itself never makes the root differ from its
build.

## Source checkout

Read code only in the checkout where the work started; for another repository the question names, read its main
checkout. Use any other worktree or checkout only when the user asks for it. If the needed revision is missing
there, or the checkout has unrelated uncommitted changes, report that and ask instead of switching trees.
Citation bindings name that checkout as `root`; record its revision in `handoff.md` and the footer.
