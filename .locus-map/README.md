# How Locus Map Works — Architecture Map Library

This committed `.locus-map/` library documents the current architecture of Locus Map on the `#34`–`#36` library contract (`locus-map.toml`, namesake `<topic>/<topic>.mjs` modules with inline `materials`, 1-row-per-page `Contents` sidebar, and the reserved `.locus-map/main/main.mjs` overview page with automatic `↘` drilldowns).

Every card and relation cites source files and line ranges verified against `origin/dev` (`3dc7ff6`), and attaches links to the authoritative specifications in [`docs/`](../docs/index.md).

## Open interactively in Locus Map

From a source checkout (after `npm ci` and `npm run build`), open the full library in read-only mode or in the local workspace viewer:

```sh
# Open this architecture library directly (read-only)
node scripts/locus-map.mjs view .locus-map/locus-map.toml --read-only

# Or open in the local workspace viewer (:8181)
node scripts/locus-map.mjs view --local
```

With an installed `locus-map` CLI:

```sh
locus-map view .locus-map/locus-map.toml --read-only
```

- **Default entry:** `.locus-map/main/main.locus-map.json` opens automatically without requiring an `entry` override in [`locus-map.toml`](locus-map.toml).
- **Zero-boilerplate `↘` drilldowns:** Each deep-dive card in `main` declares its portable `.locus-map/architecture/<topic>/<topic>.locus-map.json` path in `sources`, automatically enabling `↘` canvas navigation and Inspector mini-previews.
- **Inspector & source links:** Click any node or relation to read CommonMark explanations, `path:line` citations, and attached `docs/` references (with **Open in Zed** when launched with a source root).

---

## 1. Overview (`main`)

**Reader question:** *How does a repository question become an evidence-backed, editable architecture map?*

![Overview of how Locus Map works: a four-step Core Value Loop (Ask & Author, Compile & Layout, View & Edit, Check & Save) above four Architecture Deep Dive cards dynamically generated from the project catalog.](renders/01-overview.png)

[Full-size PNG](renders/01-overview.png) · [Editable Map document](main/main.locus-map.json) · [Author source (`main.mjs`)](main/main.mjs)

---

## 2. System Architecture

**Reader question:** *Which internal modules own authoring, semantic contracts, scene rendering, interactive viewing, and local storage?*

![System Architecture C4 diagram showing Locus Map Core modules (CLI & Workspace Server, Authoring & Build Pipeline, Model Contract & Chain, Interactive React Viewer, Scene Adapter, Bundle & FS Store) and their dashed boundaries to Official React Excalidraw, Locus Draw Library, and the Local Workspace & Git filesystem.](renders/02-system-architecture.png)

[Full-size PNG](renders/02-system-architecture.png) · [Editable Map document](architecture/system-architecture/system-architecture.locus-map.json) · [Author source (`system-architecture.mjs`)](architecture/system-architecture/system-architecture.mjs)

---

## 3. Build & Edit Sequence (`family: "sequence"`)

**Reader question:** *What exact call sequence turns a topic source into an inspected, edited, and revision-checked saved map?*

![Sequence diagram with five lifelines (User / Agent, CLI & Builder, Locus Draw + Chrome, React Viewer :8181, Admission & FS Store) tracing ten ordered steps from locus-map build and headless Chrome rendering to opening on :8181, moving cards in Edit mode, semantic admission, and atomic Save confirmation.](renders/03-build-and-edit-sequence.png)

[Full-size PNG](renders/03-build-and-edit-sequence.png) · [Editable Map document](architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json) · [Author source (`build-and-edit-sequence.mjs`)](architecture/build-and-edit-sequence/build-and-edit-sequence.mjs)

---

## 4. Save & Semantic Admission

**Reader question:** *How does Locus Map allow free layout edits while blocking semantic drift, race conditions, and unsafe originals?*

![Diagram of the Save admission pipeline (Editor Session, Semantic Admission, Bundle & Asset Gate, Atomic File Save) and four companion safety boundaries: Sketch Revisions, Semantic Drift Refused, Rebuild Candidate Guard, and the 2nd-Port HTML Sandbox on :8182.](renders/04-save-and-admission.png)

[Full-size PNG](renders/04-save-and-admission.png) · [Editable Map document](architecture/save-and-admission/save-and-admission.locus-map.json) · [Author source (`save-and-admission.mjs`)](architecture/save-and-admission/save-and-admission.mjs)

---

## 5. Workspace & Surfaces

**Reader question:** *How do `projects.toml`, `locus-map.toml`, reserved `main.mjs`, the 1-row sidebar, Inspector, and skills fit together?*

![Diagram tracing Workspace Registry (~/.locus-map/projects.toml) through Library Scanner & TOML, 1-Row Contents Rail, and Maps/Sketches/Tasks surfaces, alongside Four Agent Skills & Pi, Reserved Main Overview, Unbuilt Source Screen, and Inspector, Zed & :8182.](renders/05-workspace-and-surfaces.png)

[Full-size PNG](renders/05-workspace-and-surfaces.png) · [Editable Map document](architecture/workspace-and-surfaces/workspace-and-surfaces.locus-map.json) · [Author source (`workspace-and-surfaces.mjs`)](architecture/workspace-and-surfaces/workspace-and-surfaces.mjs)

---

## Rebuild maps and static PNG renders

Build the four `architecture/` topics first, then rebuild `main/main.mjs` last so its `{ project }` catalog snapshot reflects the latest topic titles and questions:

```sh
# 1. Build the three schema-v1 Draw-source architecture topics (publishes .locus-map.json in place)
node scripts/locus-map.mjs build --source .locus-map/architecture/system-architecture/system-architecture.mjs
node scripts/locus-map.mjs build --source .locus-map/architecture/save-and-admission/save-and-admission.mjs
node scripts/locus-map.mjs build --source .locus-map/architecture/workspace-and-surfaces/workspace-and-surfaces.mjs

# 2. Build the canonical family: "sequence" topic (and optionally export its static PNG)
node .locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.mjs \
  --export-png .locus-map/renders/03-build-and-edit-sequence.png

# 3. Rebuild the reserved main overview page from the updated { project } catalog
node scripts/locus-map.mjs build --source .locus-map/main/main.mjs
```

To regenerate the remaining four static PNG renders in `.locus-map/renders/`, pass `--out-dir <fresh-temp-dir>` to each `locus-map build --source` command and copy the verified `<id>.png` output into `.locus-map/renders/`. Machine-local build sidecars (`.build-inputs.json`, `.*.generated`, `.*.locus-map-revisions/`, `*.lock`) stay untracked via [`.gitignore`](../.gitignore).
