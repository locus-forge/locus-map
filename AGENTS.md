# Locus Map repository instructions

## Goal and boundaries

Build a reusable product for diagrams with verifiable evidence on the official React Excalidraw. Keep semantic facts, the presentation scene, portable save, and interface interaction separate. One semantic contract supports the semantic, component, sequence, and decision view families. Do not add a second rendering mechanism, a full UML engine, a universal extension platform, automatic architecture inference, or server features and accounts.

## Language

Write all material committed to this repository in English, including instructions, code comments, documentation, diagram titles, questions, labels, Inspector content and PNG previews. Keep each example in `.locus-map/` with its author source, portable `.locus-map.json` document and a PNG embedded in the [example gallery](.locus-map/README.md). Refresh the document and preview together when the source changes.

For maps outside this repository's committed examples, use the language requested by the user. Product service text, such as the ArchiMate legend, stays in English. Chat replies and reports follow the user's language.

## Ownership

An executor changes only the paths assigned to its task. A single integration owner applies changes to shared files sequentially and performs delivery. Every substantive final change passes independent review and Code Quality before acceptance. Do not revert other people's changes. Do not modify the restored pilot outside this repository.

## Commands

- `npm ci --no-audit --no-fund`: install dependencies from the lockfile, including the pinned npm release of Locus Draw. See [source setup](CONTRIBUTING.md#source-setup).
- `npm run validate`: first check the installed Draw revision, then run `check:workflow`, `npm test` and `npm run build` in order, stopping at the first failure. Revision, workflow and test stages reset `LOCUS_MAP_LOCAL_DRAW=0` to require the pinned revision. The test stage sets `LOCUS_MAP_BROWSER_TESTS=0` to exclude browser tests even with an inherited opt-in. Run this against the final code before pushing.
- `npm test`: deterministic Node tests.
- `npm run test:browser`: run the existing test runner with `LOCUS_MAP_BROWSER_TESTS=1`; requires a supported browser and stays outside the pre-push hook.
- `npm run build`: prepare local fonts and layout assets, build the Vite application, and check the WASM assets.
- `npm run dev`: development server on `127.0.0.1:4180`.
- `node scripts/locus-map.mjs view`: standard local workspace viewer on `127.0.0.1:8181` using `~/.locus-map/projects.toml`, auto-selecting the current directory's tab. Open the private address it prints in the built-in browser. Reuse the running workspace on `8181` with the same command or [resume the current map](docs/VIEWER-LAUNCH.md#recover-a-running-workspace). Never post or save private launch links. The bare address, `?cwd=` and copied links show the configured project tabs and local Zed actions without granting write access. Avoid ad-hoc ports and individual `docs/assets/` files.

## Source map

- `src/`: canonical product sources; contracts and adapters are separated from the React UI.
- `src/chain/`: shared admission of linked views over one canonical model.
- `tests/fixtures/`: test data for contracts, layout, and explicit layout.
- `scripts/`: deterministic build and check entry points.
- `docs/`: product documentation shipped in the npm package; start at [the documentation index](docs/index.md). [The documentation contract](docs/AGENTS.md#where-text-belongs) says where instructions belong instead.
- `skills/`: `locus-map` for authoring, `locus-map-research` for opt-in Pi-backed research and `risk-storming` for an explicitly requested risk exercise. `.locus-pi/workflows/` contains the Pi workflow.
- `tests/`: Markdown beside the tests holds source-checkout verification and debugging guides, starting at [the verification guides](tests/README.md); the package ships none of them.
- `licenses/`: third-party component notices.
- `.locus/`: optional local configuration and working notes for the Locus developer tools.
- `.tasks/`, `.reports/`, `.local/`: ignored execution state and evidence.
- `node_modules/`, `dist/`, `public/fonts/`, `public/licenses/`, `public/layout-runtime/`: ignored dependencies and generated output.

### Library layout and legacy migration

Legacy `project.json`, `topic.json`, `details-files.json`, `pages/` wrapper folders, `~/.locus-map/projects.json`, generic `draft.*` filenames, `/report/` URLs, and `.viewer.toml` registries have been removed. Each `.locus-map/` library keeps only an optional `locus-map.toml` (library `title`, `entry`, `order`, `[topics."..."]`, `[[links]]`, `[models]`, and `[[taskSources]]`/`[[mapSources]]` gated on locally authorized `source_root`), optional `settings.toml` (`[inspector]` description policy overrides), optional `preferences.md`, and namesake topic folders `<dir>/<name>/` containing `<name>.locus-map.json`, `<name>.mjs` (with inline `materials`), `<name>.excalidraw`, or `<name>.puml`. Reserved directories (`archive`, `artifacts`, `builds`, `materials`, `source`, `helpers`, `data`, `__pycache__`, `node_modules`) and `.*` entries are excluded before recursion; active drafts live under `<topic>/drafts/<variant>/<variant>.*`; machine-local settings (`port`, `html_port`, `[[projects]]` with `name`, `folder`, `source_root`) live in `~/.locus-map/projects.toml`. Machine-local build-input receipts (`~/.locus-map/build-inputs/`) and generated map baselines (`~/.locus-map/generated/`) stay outside user folders (see [Source-route updates](docs/LOCAL-DOCUMENT.md#source-route-updates)); keep legacy or local sidecars (`.*.build-inputs.json`, `.*.generated`, `.*.locus-map-revisions/`, `*.lock`) outside Git.

## Safety and checks

Do not allow hidden semantic changes from the scene into the model: placement and presentation style may change, but changes to labels, identity, and relation direction in the scene must be detected and reconciled with the model. A modified embedded model that conforms to the contract is a different semantic document; it still requires the usual reconciliation with sources and review. Manifest hashes do not confirm its authenticity. Validate URLs, portable asset paths, archive structure, and versions before use. Do not store selection, highlighting, or interface card state in semantic data or the scene. Scene embedding on export is off by default. Freshness checks compare source identity; unchanged bytes do not prove semantic truth.

Before creating or changing a workflow, read the actual current Locus/Pi APIs. Label deterministic execution of test data and a real model-backed workflow run separately.

## Delivery

When `AGENTS.local.md` exists, read and follow it: it holds local rules that are never committed. In a linked worktree, also check the primary checkout listed by `git worktree list`.

Enable the tracked `.githooks/pre-push` once per clone with `git config core.hooksPath .githooks` (it replaces `.git/hooks`). Before a push that sends a commit, it runs `npm run validate` from the repository root, after refusing tracked changes relative to `HEAD`, untracked non-ignored files, or a pushed revision that does not point to `HEAD`. Up-to-date and deletion-only pushes are not validated. It needs `node` and `npm` on the hook `PATH`.

When the shared checkout holds other executors' uncommitted work, the integration owner pushes the accepted commit from a clean linked worktree that shares `node_modules` as shown in [contributor checks](CONTRIBUTING.md#checks). Never stash or revert other people's changes to make a push pass. `git push --no-verify` is only for a real emergency, and a green `npm run validate` must then come from a clean worktree of that exact commit.

Only the integration owner performs commit/push. Stage the exact task paths. Commit messages are in English, in Conventional Commits format, and include the task ID.

Start changes on short-lived branches from `origin/dev`. Deliver accepted work through a PR to `dev`, squash-merge the reviewed change, and verify the remote `dev` commit. Promote a tested candidate through a release PR from `dev` to `main` with a merge commit. Each `main` update and release requires explicit owner authorization. Follow the [branch and release guide](CONTRIBUTING.md#branches-and-pull-requests). Deployment and installation on the user's Mac require separate authorization.

An assigned npm packaging or release preparation follows the owner's local procedure, which is never committed or packaged. If that procedure is not available in this checkout, stop and ask the owner; do not reconstruct it from the package scripts or CI.
