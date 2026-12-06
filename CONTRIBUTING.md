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
Source build access to private Draw is a separate prerequisite until it becomes
publicly available; CI reports a blocked dependency instead of borrowing a token.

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

Use Node.js 22.16 or later. The source checkout installs the revision pinned in
its manifest and lockfile from the [Locus Draw repository](https://github.com/locus-forge/locus-draw).
Use SSH or a Git credential helper for read access. Keep credentials out of
Git and npm URLs.

```sh
npm ci --no-audit --no-fund
npm run validate
npm run dev
```

The development server listens on `127.0.0.1:4180`. After a production build,
`npm run preview` listens on `127.0.0.1:4181`. Both use local fonts and layout
assets. The source install builds Draw through its `prepare` hook. Leave
install scripts enabled and check `npm run validate` for the installed Draw
revision and build output.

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

### Rebuild the README diagram

Run this from the Map repository root. Use the pinned Draw revision to
build an updated map. Reproducing the published appearance requires a Draw
build with 320-unit `editorial-v2` cards and solid handwritten fills. Use the
[joint-development install](#joint-development-with-draw) for that build and
prefix the `locus-map.mjs build` command below with `LOCUS_MAP_LOCAL_DRAW=1`.
The JavaScript source records the Git revision used for its citations.

```sh
mkdir -p .local
DIAGRAM_WORK_DIR="$(mktemp -d .local/readme-diagram.XXXXXX)"
node docs/assets/locus-map-repository.mjs "$DIAGRAM_WORK_DIR"
node scripts/locus-map.mjs build \
  --source "$DIAGRAM_WORK_DIR/repository.map.json" \
  --citation-bindings "$DIAGRAM_WORK_DIR/citations.json" \
  --style handwritten --multi-screen \
  --out-dir "$DIAGRAM_WORK_DIR/build"
node docs/assets/locus-map-repository.mjs --export-png \
  "$DIAGRAM_WORK_DIR/build/locus-map-repository.locus-map.json" \
  "$DIAGRAM_WORK_DIR/locus-map-repository.png"
```

The build PNG is a whole-map overview. The export command creates the
full-height README image and checks that its scene matches the saved map.
Inspect that PNG and the citation results in `build/check.json`. Copy the
exported PNG to `docs/assets/` alongside the Map document from `build/`.

## Install from a source checkout

Use Node.js 22.16 or later, npm, Git and read access to the pinned Draw
repository. From the Map checkout, run:

```sh
./install.sh
```

The installer builds the viewer and installs the command under `~/.local/bin`.
Add that directory to `PATH` if needed. By default the installer enables all four
Map skills for Codex and Claude Code. On the first install use `--codex` or
`--claude` to select one host. To install under a separate home, pass `--home` with an
existing absolute directory and add its `.local/bin` to `PATH`. Open a new
agent session and run `locus-map doctor` from the project you want to map.

Re-run the installer to update. Existing two- or three-skill generations gain the added skills for their registered hosts. It refuses occupied destinations, changed
installation links, linked destination parents and conflicting commands on
PATH. The installation record lives in the active release under
`~/.local/share/locus-map`. To return to a retained release, remove any links
added since that release after checking their recorded targets, then point the
store's `current` symlink at the preceding release directory. To disable the
command and skills, remove the links listed in the active release's
`installation.json` after checking that they still point to the listed targets.

## Release to npm

Map will depend on the exact published Draw version. Draw is published first.
Confirm its registry version and the maintainer's write access to the
`@locus-forge` scope.

Once Draw is public, update Map's manifest and lockfile together. Make CI
download the same Draw version with `npm pack` and run the build and consumer
checks on PRs as well as pushes to `dev`. Verify a clean `npm ci`, full CI,
and a Map candidate installed against registry Draw.

For the first Map release, remove the pending-release note in README before
building the final archive. Check the real archive with the checkout tools
(`npm run pack:npm -- --help` and `npm run check:npm -- --help`).
Review [dependency advisories](SECURITY.md#dependency-review) and
[third-party notices](THIRD_PARTY_NOTICES.md) for the release.

After the release PR is approved and its release tree is verified, publication
is a separate maintainer action performed on the reviewed archives. Verify
registry installation on a clean project before announcing a release.
