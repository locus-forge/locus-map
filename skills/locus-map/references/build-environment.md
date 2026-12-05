# Build environment, side effects and preflight

Read this before the first build in a session and before writing a brief that asks
another executor to build. Prefer installed `locus-map` (global or
`./node_modules/.bin/locus-map`) or `npx @locus-forge/locus-map`, and run
`locus-map doctor --json` from the target project to read `productRoot` and
`drawSkillPath`. Resolve resources against `productRoot`. Keep the target
project as the working directory. Use `locus-map build` with the same arguments
as the source build and `locus-map view TARGET` (topic name or relative path)
for the built document or project catalog (`--source-root` defaults
automatically under `.locus-map/`). The package and installer prepare the
viewer. For the smoke test, resolve the example next to the reported Draw
skill. The Node and npm examples below run in an unpublished Map development
checkout.

Use `--style handwritten` for hand-lettered text, or `--style default` to override a saved Draw preference for this build. Both build routes support it.

## What `build-map` needs

- The Map checkout with dependencies installed using `npm ci --no-audit --no-fund`, including
  built Draw at Map's pinned GitHub commit. Installation needs private-repository read access
  and install scripts; see Map's `README.md`, section `Run locally`.
  The build CLI checks npm's installed-tree record before importing Draw. A local `file:`
  override requires `LOCUS_MAP_LOCAL_DRAW=1`; it never bypasses a different Git SHA.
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

Nothing else: no files in the checkout, `node_modules/` or the checkout's `public/`.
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
example=$(node --input-type=module -e 'import { fileURLToPath } from "node:url"; console.log(fileURLToPath(new URL("assets/examples/minimal.puml", import.meta.resolve("@locus-forge/locus-draw/skill"))))')
node scripts/build-map.mjs --source "$example" --out-dir "$(mktemp -d)/preflight"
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
