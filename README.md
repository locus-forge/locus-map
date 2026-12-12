# Locus Map

**Explain a codebase with an editable architecture map.** Give a coding agent a
repository and a question. Follow the answer in
[Excalidraw](https://github.com/excalidraw/excalidraw) and select a
component or connection to see its role and its source references.

## How Locus Map works

![A vertical flow starts with a repository question and ends by reopening the saved map. The repository, optional research and drawing libraries appear beside the steps that use them.](docs/assets/locus-map-repository.png)

[Full-size diagram](docs/assets/locus-map-repository.png) ·
[Editable Map document](docs/assets/locus-map-repository.locus-map.json) ·
[JavaScript source](docs/assets/locus-map-repository.mjs) ·
[Browse all examples as PNGs, interactive maps and source files](.locus-map/README.md)

Start at the highlighted question and follow the central arrows down to the
saved map. The agent reads the target repository and cites the code and docs that support
its answer. Map keeps those claims in a model and uses Locus Draw to build the
scene. The local viewer uses official React Excalidraw to show the scene and
adds cards with explanations and source references. Saving keeps the model and
the edited scene together in a portable `.locus-map.json` document.

## Install from npm

Use Node.js 22.16 or later and npm. Install Map globally to run `locus-map` from
any repository, run it directly with `npx`, or install it inside a project. npm
automatically installs the exact Locus Draw version declared by Map. The package
includes the viewer.

```sh
# Install once globally:
npm install -g @locus-forge/locus-map
locus-map doctor

# Or run without installing globally:
npx @locus-forge/locus-map doctor

# Or install inside one project:
npm install @locus-forge/locus-map
npm exec --no -- locus-map doctor
```

To try a release candidate before publication, install its two matching archives.
Set `DRAW_TARBALL` and `MAP_TARBALL` to their absolute paths and run these
commands in an empty project.

```sh
npm install --omit=dev --ignore-scripts "$DRAW_TARBALL" "$MAP_TARBALL"
npm exec --no -- locus-map doctor
```

The setup check reports viewer and build readiness separately. To build a new
map, install a [supported browser](#browser-discovery-for-builds).

### Open the example

The installed package includes the editable map shown above. Open the local
address printed by the command and click a card to inspect it.

```sh
# With a global install:
locus-map view \
  "$(npm root -g)/@locus-forge/locus-map/docs/assets/locus-map-repository.locus-map.json" \
  --read-only

# Or with a project-local install:
npm exec --no -- locus-map view \
  "$(npm root)/@locus-forge/locus-map/docs/assets/locus-map-repository.locus-map.json" \
  --read-only
```

### Register the agent skills

For Codex or Claude Code, use Node.js 22.20 or later to install the four skills
into the current project.

```sh
npm exec --yes --package=skills@1.9.0 -- skills add \
  ./node_modules/@locus-forge/locus-map \
  --skill locus-map locus-map-draft locus-map-primitives locus-map-research --agent codex claude-code --yes
```

Open a new agent session in the project. Repeat registration after a Map
upgrade to refresh the copied skill files.

## Make your first map

Ask the agent a question someone new to the project would ask. For example:

> Use the `locus-map` skill to trace what happens when a user saves a document.
> Start at the user action, follow the calls to storage, and cite the code for
> the important steps.

The agent builds a draft and opens it in the local viewer. Click a node or
connection to inspect its explanation and source references. Switch to Edit
to arrange the canvas, then save and reopen the document to continue from the
saved layout. Map checks scene edits against the model before saving. See
[viewing and saving](docs/LOCAL-DOCUMENT.md).

See [Choose a Locus Map skill](skills/README.md) for the authoring, drafting, primitives and research entry points.
For several related documents, use a
[project catalog](docs/LOCAL-DOCUMENT.md#open-a-project). See the
[documentation index](docs/index.md) for more authoring routes and contracts.

## Browser discovery for builds

Building an official scene uses an existing Chrome, Chromium or Edge
installation on macOS or Linux. Map checks `--chromium PATH`, then
`CHROMIUM_PATH`, then supported installation locations. The build reports
which browser it used. The [Pi workflow](docs/PI-WORKFLOW.md) takes an explicit
`chromiumPath`.

## Run locally

To develop Map, use a source checkout. Its manifest and lockfile pin a Draw
revision from the [Draw source archive](https://github.com/locus-forge/locus-draw).
Source setup requires read access to that repository. Keep credentials in your
Git credential helper or SSH configuration.

```sh
npm ci --no-audit --no-fund
npm run dev
```

Keep install scripts enabled in a source checkout so Draw builds `dist/`.
npm 12 may report a blocked `prepare` warning even when the build succeeds.
Run `npm run validate` to confirm the installed Draw revision and output.

The dev server listens on `127.0.0.1:4180`. To try a source build from another
project, see the [source installer](CONTRIBUTING.md#install-from-a-source-checkout)
or install the two npm archives as described above.

<details>
<summary>Develop Map and Draw together</summary>

Use a Draw checkout beside Map. Use the explicit override when running tests
with the packed local installation. Run the last command to restore the pin.

```sh
(cd ../locus-draw && npm ci --ignore-scripts --no-audit --no-fund)
npm install --no-save --install-links ../locus-draw
LOCUS_MAP_LOCAL_DRAW=1 npm test
npm ci --no-audit --no-fund
```

npm can retain a packed local copy with the same version. Before repeating a
local install, remove the installed copy. The override accepts an installed
`file:` dependency and is disabled by `npm run validate`. See
[joint development with Draw](CONTRIBUTING.md#joint-development-with-draw).

</details>

## Checks

```sh
git config core.hooksPath .githooks
npm run validate
```

The pre-push hook checks the installed Draw revision, workflow, deterministic
tests and production build. It requires a clean checkout at the pushed commit.
Run `npm run test:browser` for the opt-in browser suite. See
[contributor checks](CONTRIBUTING.md#checks) for pushing from a clean worktree,
and [rebuilding the diagram](CONTRIBUTING.md#rebuild-the-readme-diagram).

## Built on

Locus Map is built on [Excalidraw](https://github.com/excalidraw/excalidraw)
([`@excalidraw/excalidraw`](https://www.npmjs.com/package/@excalidraw/excalidraw))
for interactive canvas rendering and editing, and uses
[Locus Draw](https://github.com/locus-forge/locus-draw) to generate scenes.
Locus Map is an independent project and is not affiliated with Excalidraw.

## License

Locus Map is available under the [MIT license](LICENSE). See
[third-party notices](THIRD_PARTY_NOTICES.md) for bundled components.
