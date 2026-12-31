# Contributing

Start with [README](README.md) and the [documentation index](docs/index.md).
Keep semantic facts, the presentation scene, portable documents and interface
state separate. Use the official Excalidraw renderer and preserve source/model
reconciliation when changing presentation behavior.

Discuss a concrete bug or proposed change in
[GitHub issues](https://github.com/locus-forge/locus-map/issues). Include a small
reproduction, expected behavior and versions; remove credentials and private
source material. Report vulnerabilities through [the security policy](SECURITY.md).

Install the pinned dependencies and run `npm run validate` before submitting a
change. Browser tests are opt-in through `npm run test:browser`. Package changes
also need the real archive checks from a source checkout: `npm run pack:npm` builds a candidate archive
with a Draw archive, and `npm run check:npm` installs both in an isolated consumer
project; `npm run pack:npm -- --help` and `npm run check:npm -- --help` print
their arguments.

## Branches and pull requests

- Start a short-lived branch from current `origin/dev` and open a PR into
  `dev`. Use an English Conventional Commit title with the task ID. Include
  the user-facing change and how it was verified in the PR.
- The integration owner squash-merges feature, fix, and documentation PRs
  after independent review, relevant QA, and passing pre-merge checks. Use
  the tested PR head. Check the resulting `dev` revision and its full CI
  result before using it for a release.
- Use the same route for fixes. Open a release PR from `dev` to `main` when
  the selected integration revision is ready to release. If the PR head
  advances, verify and review the new candidate. After approval, the
  integration owner prepares a merge commit locally, checks its tree against
  the approved candidate and applies the owner's checks to that exact commit.
  The owner authorizes each update to `main`. Verify the remote commit before
  tagging it.
- Keep published history stable. Use a revert PR for a bad change. Version
  changes and release notes go through review on `dev`. The maintainer tags
  the approved `main` commit for that version.

Pull requests into `dev` run the fast CI checks (source syntax, secrets,
pinned Draw identity, workflow check, and production build) and rely on the
local `.githooks/pre-push` hook (`npm run validate`) for deterministic tests.
Pull requests into `main`, pushes to `main`, and manual `Checks` runs execute
the full suite, including `npm test`, `pack:npm`, `check:npm`, unpacked archive
secret scanning, and dependency advisory reporting.

## Source setup

Use Node.js 22.16 or later and npm. The lockfile pins the published
[Locus Draw package](https://www.npmjs.com/package/@locus-forge/locus-draw).
The `@locus-forge/locus-draw-legacy` npm alias pins the public 0.9.12 release
for the [PlantUML adapter and reference files](docs/PLANTUML-SOURCE.md).
Keep this pin separate when updating the Draw engine. Use the regular
`@locus-forge/locus-draw` imports for validation, layout, assets and rendering.

```sh
npm ci --no-audit --no-fund
npm run validate
npm run dev
```

The development server listens on `127.0.0.1:4180`. After a production build,
`npm run preview` listens on `127.0.0.1:4181`. Both use local fonts and layout
assets. Validation checks the installed Draw version and build output.

### Joint development with Draw

Use a Draw checkout beside Map when changing both together:

```sh
(cd ../locus-draw && npm ci --ignore-scripts --no-audit --no-fund)
npm install --no-save --install-links ../locus-draw
LOCUS_MAP_LOCAL_DRAW=1 npm test
```

npm can keep a packed local copy when its version stays the same. Replace that
installed copy before repeating the local install. Run `npm ci --no-audit --no-fund`
to restore the pinned dependency. The local override accepts only an installed
`file:` entry and is disabled by `npm run validate`. Keep Draw commits pinned
by older Map revisions reachable.

### Browser discovery and overrides

The builder selects an explicit `--chromium PATH` (`chromiumPath` in APIs),
then `CHROMIUM_PATH`, then searches for an installed browser. Relative overrides
resolve from the current directory and must name an executable. Invalid paths
or launch errors are reported for the chosen browser without falling back.

On macOS, discovery uses Chrome, Chromium and Edge in `/Applications` or
`~/Applications`. On Linux, it checks non-snap `PATH` directories and
`/opt/google/chrome/chrome` or `/opt/microsoft/msedge/msedge`. It skips snap
wrappers and browser automation caches. The build and check receipts include
the browser source, product, version and location without its executable path.
The Pi research workflow still takes an explicit `chromiumPath`.

## Checks

Enable the tracked hook once per clone and run validation on the final code.

```sh
git config core.hooksPath .githooks
npm run validate
```

The hook replaces the clone's existing hook path, requires Node and npm on
`PATH`, and checks a clean checkout with the pushed commit at `HEAD`.
Validation checks the installed Draw version or revision, workflow, deterministic
Node tests and production build. Run the browser suite separately with
`npm run test:browser`. The source-checkout guides in `tests/README.md`
explain what each test proves.

When the shared checkout has other changes, use a clean linked worktree and
share the installed dependencies for validation and push:

```sh
# Run from the repository root with the accepted feature commit and branch.
git worktree add --detach ../locus-map-push "<ACCEPTED_COMMIT>"
ln -s "$PWD/node_modules" ../locus-map-push/node_modules
git -C ../locus-map-push push origin "HEAD:refs/heads/<FEATURE_BRANCH>"
git worktree remove ../locus-map-push
```

## Refresh the README screenshot

Build the [C4 example](https://github.com/locus-forge/locus-map/blob/dev/.locus-map/architecture/map/map.puml)
from the repository root. Inspect the PNG and `check.json` before updating the
portable document and its [gallery preview](https://github.com/locus-forge/locus-map/blob/dev/.locus-map/README.md#builder-and-viewer) together.

```sh
out=$(mktemp -d)
locus-map build --source .locus-map/architecture/map/map.puml --out-dir "$out/map"
```

Open the repository library with `locus-map view --local`. Choose **Locus Map · Builder and viewer**,
select **Map viewer** and expand **Sources**. Keep the diagram and references
visible side by side. Capture the application without browser chrome, local
user paths or launch credentials. Save it as [the README screenshot](docs/assets/locus-map-viewer.png).

## Rebuild the bundled walkthrough

The [example source](docs/assets/locus-map-repository.mjs) imports the
[explanations and citations](docs/assets/source/evidence.mjs) and embeds a
[walkthrough of the saved file](docs/assets/materials/inside-the-file.md).
Keep these files together. Run the build from the repository root with a fresh
output directory so that you can compare it with the current example.

```sh
output=$(mktemp -d)
node scripts/locus-map.mjs build --source docs/assets/locus-map-repository.mjs \
  --source-root . --out-dir "$output/example"
node scripts/locus-map.mjs view "$output/example/locus-map-repository.locus-map.json" --read-only
```

Inspect the PNG and `check.json`. Open the printed address, select the file
diagram and follow **Move only**. Check the article and the arrow's explanation.
After reviewing any saved layout changes, update the document and PNG together
in `docs/assets/`. Commit them with the source files they came from.

## Install from a source checkout

Use Node.js 22.16 or later, npm and Git. From the Map checkout, run

```sh
./install.sh
```

The installer builds the viewer and installs the command under `~/.local/bin`.
Add that directory to `PATH` if needed. By default the installer links
[`locus-map`, `locus-map-research` and `risk-storming`](skills/README.md)
for Codex and Claude Code. Research and risk workshops each require an
explicit request. On the first install use `--codex` or
`--claude` to select one host. To install under a separate home, pass `--home` with an
existing absolute directory and add its `.local/bin` to `PATH`. Open a new
agent session and run `locus-map doctor` from the project you want to map.

Re-run the installer to update. It retains previously selected hosts and adds
any newly selected hosts. It adds `risk-storming` to earlier installations
only if the new destinations are free. A conflict stops the upgrade before
activation and leaves the current release in place. Upgrades from generations
with retired skills activate the new release and then remove only managed symlinks for
retired skills (`locus-map-primitives`, `locus-map-draft`) recorded for their
registered hosts; any user directory, file, or custom symlink at a retired skill
name is preserved. The installer refuses occupied destinations, changed active
links, linked destination parents, and conflicting `locus-map` commands on
`PATH`.

Each release records its links in
`~/.local/share/locus-map/<RELEASE>/installation.json`. To return to a retained
release without overwriting your own files:

- Compare `links` in the active and retained `installation.json` files.
- Remove only links added since the retained release, after verifying each
  symlink still points to its recorded target.
- Point `~/.local/share/locus-map/current` at the retained `<RELEASE>`
  directory.
- Recreate any missing symlinks from the retained release's `links` map to
  their exact recorded targets only when the destination path is unoccupied;
  keep any existing user file, directory, or custom symlink untouched.

To disable the command and skills, remove the symlinks listed in the active
release's `installation.json` after verifying each still points to its recorded
target.

## Release to npm

Map declares a patch-compatible Draw range (`~X.Y.Z`) in `package.json` so Draw
patch updates do not force a Map release, while `package-lock.json` pins the
exact tested Draw version for deterministic `npm ci` and CI archive checks. Draw
is published first. Confirm its registry version and the maintainer's write
access to the `@locus-forge` scope.

Once Draw is public, update Map's manifest range (when raising the minimum Draw
version or minor) and lockfile together. CI downloads the locked Draw version
with `npm pack`, verifies the packed Map manifest declares `~X.Y.Z` for stable
Draw releases, and runs the build and consumer checks on release PRs and pushes
to `main`. Verify a clean `npm ci`, full CI, and a Map candidate installed
against registry Draw.

For the first Map release, remove the pending-release note in README before
building the final archive. Check the real archive with the checkout tools
(`npm run pack:npm -- --help` and `npm run check:npm -- --help`).
Review [dependency advisories](SECURITY.md#dependency-review) and
[third-party notices](THIRD_PARTY_NOTICES.md) for the release.

After the release PR is approved and its release tree is verified, publication
is a separate maintainer action performed on the reviewed archives. Verify
registry installation on a clean project before announcing a release.
