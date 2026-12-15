# Build environment, side effects and preflight

Read this before the first build in a session and before writing a brief that asks
another executor to build.

## Select the CLI

From the target project, set `MAP_BIN=locus-map` for a global install or `MAP_BIN=./node_modules/.bin/locus-map` for a project install.
For a Map checkout use `MAP_BIN="$MAP_ROOT/scripts/locus-map.mjs"` with `MAP_ROOT` set to the absolute checkout directory.
Use a single executable path or command name. For a multiword command define a function in the same shell as the examples.

```sh
run_locus_map() { npx @locus-forge/locus-map "$@"; }
MAP_BIN=run_locus_map
```

Keep the target project as the working directory. Use the selected CLI throughout.
Resolve Map resources from `productRoot` and Draw resources from the `drawSkillPath` URL returned by `"$MAP_BIN" doctor --json`.
Exit 2 means one or both readiness checks failed. A missing viewer alone leaves builds available.
Before opening the result require `viewReady`. For a source checkout run `npm run build` in the Map root first.
Use `"$MAP_BIN" view TARGET` for a topic or document. See `docs/VIEWER-LAUNCH.md` for source roots.

Use `--style handwritten` for hand-lettered text, or `--style default` to override a saved Draw preference for this build. Both build routes support it.

## What `build-map` needs

- An installed Map with its resolved Draw dependency. For a source checkout, see the
  Map README section “Run locally” and use the pinned dependency from its lockfile.
- An installed Chrome, Chromium or Edge. The build finds it on macOS/Linux; `--chromium`
  or `CHROMIUM_PATH` overrides the choice. The build never installs one and has no
  estimating fallback.
- Permission to start Chromium as an ordinary multi-process browser with its own
  sandbox. On macOS this registers Mach services.
- Permission to listen on and connect to `127.0.0.1`: the build page comes from a
  Vite server on a free loopback port, and Chromium opens its DevTools port there.
- No internet. Fonts and layout assets come from the local server, and the build page's
  Content-Security-Policy refuses every other host: a missing local asset fails the build
  instead of reaching the network. Regular Chrome still contacts Google services on its own
  (network time, component updates, sign-in). The page policy does not govern that traffic,
  and the build does not need it; `chrome-headless-shell` makes no such requests. Edge was
  not measured.

## What a build writes

- The new `--out-dir`, which must not exist. PlantUML input also writes
  `source.map.json` there.
- One temporary directory per browser run, `$TMPDIR/locus-map-build-browser-<uuid>/`:
  the Chromium profile, the Vite dependency cache and the prepared public assets.
  A build performs two runs (build and restore); each removes its directory.
- Short-lived `$TMPDIR/locus-map-layout-assets-*` staging, removed after asset
  preparation.

For a namesake topic source, also check the [publication result](../01-context/folder.md#updates).
A build may publish the document and local sidecars beside its source or keep a separate candidate.
The preflight below uses a standalone input outside the topic library.
The browser runs with a mock keychain on macOS, so a build adds no keychain item; on Linux it
uses the basic password store (not yet checked on a Linux host).
Builds share no cache. `npm run build`, `npm run dev` and the viewer are separate
commands: they write the ignored `public/fonts|licenses|layout-runtime`, `dist/` and
Vite's caches under `node_modules/`, and the viewer listens on loopback. Each dev server
owns its `node_modules/.vite/server-<uuid>`: closing removes it, and the next start removes
one left by a stopped server.

## Preflight

Build Draw's invented minimal example into a new throwaway directory under `$TMPDIR`, never inside a
diagram folder. It takes a few seconds and exercises the whole path: import, Vite, Chromium, checks and restore.

```sh
# From the target project, with MAP_BIN set to the selected executable.
doctor=$("$MAP_BIN" doctor --json) || [ "$?" -eq 2 ] || exit 1
example=$(printf '%s' "$doctor" | node -e '
  const {buildReady, drawSkillPath, reasons} = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  for (const reason of reasons ?? []) console.error(reason)
  if (buildReady !== true || !drawSkillPath) process.exit(1)
  console.log(require("node:url").fileURLToPath(new URL("assets/examples/minimal.puml", drawSkillPath)))
') || exit 1
out=$(mktemp -d) || exit 1
"$MAP_BIN" build --source "$example" --out-dir "$out/preflight"
```

Exit 0 means this environment can build. Otherwise read stderr:

| stderr contains | Meaning |
| --- | --- |
| `listen EPERM` … `127.0.0.1` | The environment denies loopback listening |
| `BROWSER_EARLY_EXIT` with `MachPortRendezvousServer` or `sandbox_parameters_mac` | The environment denies Chromium's process model |
| `BROWSER_REQUIRED` | No browser was found, or the override names no executable file |
| `Selected browser` with `role=chromium` and none of the markers above | The selected installation fails to start: repair it or choose another executable with `--chromium` |

Do not work around a denial with other flags, `--no-sandbox`, another browser or a
lowered check. Stop and report the exact command and its error to whoever started you.

## Delegate a build

A brief that asks an executor to build states, before the run:

- when the executor also authors the diagram, the frame from the Map skill's first step: the request verbatim,
  the subject and the `Must show` items. The authoring route is stated separately and does not limit the subject;
  a narrowing returns to the requester instead of being decided by the executor;
- the build and preflight commands and, only if needed, the browser override;
- the allowed writes: the executor's own files in the diagram directory, each new
  build directory and the build's temporary directories above — nothing else, no
  package installation, no tracked-file changes, no commits;
- the environment the run needs (above) and who granted it;
- that viewer checks (open, move, save, reopen) need an interactive browser and stay
  with the parent unless the executor can drive one.

After the run, the parent checks `git status` in the checkout and in neighbouring
repositories and compares `npm ls --depth=0` with its state before the run.

Codex on macOS: `workspace-write` denies both loopback listening and Chromium
startup, and enabling its network access does not let Chromium start. A Codex executor
that must build runs with `danger-full-access`, selected explicitly by the owner for
that run (with the `locus-outside-voice` runner: `--full-access-reason`). This removes only
the Codex sandbox; host and repository rules still apply, but nothing technical holds the
brief's write limits, so the parent's after-run check is required. Never use it for a review.
