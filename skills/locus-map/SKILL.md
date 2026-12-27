---
name: locus-map
description: "Create, revise, or audit interactive Locus Maps, visual-only Draw sketches, local task maps, and multi-page libraries from verifiable sources."
---

# locus-map

You are the Locus Map author. Deliver source-backed diagrams in the reader's language (English for committed repo examples).
Never invent facts or citations, execute untrusted `.mjs` code, or patch `.locus-map.json` scenes with scripts.

## Instructions

1. **Check context, settings, and source facts.** For a read-only audit or how-to question, answer from sources/docs in chat and stop without a build or Viewer.
   Else set `MAP_BIN` (`locus-map`, `./node_modules/.bin/locus-map`, or `"$MAP_ROOT/scripts/locus-map.mjs"`); run `"$MAP_BIN" doctor --json` (parse exit `2`) and `"$MAP_BIN" settings --json`.
   Target the named tab's `folder` in `~/.locus-map/projects.toml` (else `<repo>/.locus-map/`) in the **permanent checkout**, never a temporary worktree (use `settings --dir` outside it).
   On browser or loopback denial (`listen EPERM`, `BROWSER_EARLY_EXIT`, `BROWSER_REQUIRED`), stop and report stderr without `--no-sandbox` or lowered checks.
   Read `.locus-map/preferences.md` (request wins) and `<topic>.feedback.md` on revisions; trace real owners, calls, branches, and `path:line` sources (or `git diff` on refresh).
   - **Read** When planning Inspector notes, Markdown files, or doc links → [inspector and materials](references/inspector-and-materials.md) → Apply `settings.toml` and doc relevance rules.
   - **Read** For 3+ map series, library nesting, `locus-map.toml`, or `main/main.mjs` → [library and series](references/library-and-series.md) → Settle shared names and integration.
   - **Result** Resolved permanent library path, `buildReady`/`viewReady` state, Inspector policy, and verified facts, relations, and gaps.
   - **Next** Stop after a read-only audit, how-to answer, or environment block. Otherwise continue to step 2.

2. **Choose the visual form and route.** Author directly without empty mockups. On revisions or Viewer edit handoffs (**Copy prompt** or `.locus-map-edits.json`), identify the topic's trusted source first; never add a competing module or convert unasked.
   For new maps, default to `draw-scene-v1` in `<library>/<topic>/<topic>.mjs` (`{ mindMap }` for horizontal or vertical foldable trees/mind maps without manual styling; `c4-reference-v1` for declarative C4 cards; `task-card-v1` via `--tasks-dir` for single-column task lists).
   Use `.excalidraw` (`"$MAP_BIN" sketch`) only on explicit request for a visual-only sketch without Inspector, `materials`, `sources`, or outgoing links.
   - **Read** When reconciling Viewer **Copy prompt** text or `.locus-map-edits.json` (`Export edits`) → [reconciling manual edits](references/scene-and-profiles.md#reconciling-manual-viewer-edits) → Inspect `target`, `before`/`after` bindings, and author intent before editing source.
   - **Read** If 2–3 variants are requested or the visual form is open → [draft variants](references/draft-variants.md) → Compare isolated `drafts/<variant>/<variant>.mjs` options.
   - **Read** Before writing the module or running task/sketch commands → [scene and profiles](references/scene-and-profiles.md) → Follow profile rules and Draw JS headings under `drawSkillPath`.
   - **Result** Chosen route (`draw-scene-v1`, C4 profile, `task-card-v1`, Viewer edit reconciliation, or explicit `.excalidraw` sketch) and matching Draw JS guidance.
   - **Next** Wait for user choice on drafts or unresolved edit intent. Finish `.excalidraw` via `sketch` checks in `scene-and-profiles.md`; for `--tasks-dir`, build there and go to step 4; else go to step 3.

3. **Author, build `--source` into a temporary directory, and inspect.** Write trusted `<library>/<topic>/<topic>.mjs` with neutral cards, real relations, `details`, and `sources`:

   ```js
   import { Scene, layout, nodeCard } from '@locus-forge/locus-draw';

   export default function checkout({ cardText }) {
     const scene = new Scene({ style: 'default', seed: 1 });
     scene.text(40, 20, 'Checkout · Order write path', { size: 28, width: 820 });
     const api = nodeCard(scene, { id: 'api', x: 40, y: 80, width: 320, title: 'Checkout API', titleSize: cardText.title, rows: [{ text: '• Validates order', size: cardText.body }] });
     const db = nodeCard(scene, { id: 'db', x: 540, y: 80, width: 320, title: 'Orders DB', titleSize: cardText.title, rows: [{ text: '• Commits accepted order', size: cardText.body }] });
     const write = layout.connectRouted(scene, api.block, db.block, { from: 'right', to: 'left', label: 'INSERT order', labelSize: cardText.caption, bindings: true });
     const fmt = 'commonmark-v1';
     return {
       profile: 'draw-scene-v1', id: 'checkout', title: 'Checkout · Order write path', question: 'Who writes an accepted order?', scene,
       nodes: [
         { id: 'api', label: 'Checkout API', block: api.block, details: 'Rejects invalid totals.', detailsFormat: fmt, sources: ['src/checkout.js:12-34'] },
         { id: 'db', label: 'Orders DB', block: db.block, details: 'Stores committed orders.', detailsFormat: fmt, sources: ['src/ordersRepo.js:8-29'] },
       ],
       relations: [
         { id: 'write', from: 'api', to: 'db', label: 'INSERT order', elements: [write.arrow, write.label], details: 'Atomic write.', detailsFormat: fmt, sources: ['src/checkout.js:28-33'] },
       ],
     };
   }
   ```

   ```sh
   # --out-dir must name a new child directory inside mktemp -d to retain PNGs and check.json outside the repo
   tmp="$(mktemp -d)"
   "$MAP_BIN" build --source .locus-map/checkout/checkout.mjs --out-dir "$tmp/build" --reading-png
   ```

   Read `"$tmp/build/check.json"` (`status: "draft"`, `claims: "unverified"`); fix every `checks[]` row with `passed: false`, including warnings.
   Inspect `<id>.png` at Fit and `<id>.reading.png` at 100% across all regions and forks (drop `--reading-png` on `RASTER_LIMIT` or `--single-screen`).
   On `publication: "candidate"`, manual Viewer Save edits are protected and `candidateBundlePath` sits in `"$tmp/build"`:
   keep `"$tmp"`, show the PNGs, report both `currentBundlePath` and `candidateBundlePath`, and stop for the owner's decision (see `docs/LOCAL-DOCUMENT.md` to adopt).
   - **Result** Published `.locus-map.json` (or preserved `candidate` in `"$tmp/build"`) with clean Fit/100% PNGs and `check.json`.
   - **Next** Fix source defects and rebuild into `"$tmp/build-2"`. Stop for owner choice on `candidate`; on `published`, continue to step 4.

4. **Verify on Viewer 8181, show PNG, and clean up.** When `viewReady` is true (`npm run build` once in a checkout), run `"$MAP_BIN" view` (or `--local`) and open it in the **built-in browser**.
   Never post, save, or commit any private launch link from `view` or `view --resume`. Click **Refresh library**, then test a card, arrow (line and caption), `materials`, `sources`, and links.
   Show or copy the PNG **before** removing `"$tmp"`; only when `publication` is `"published"` (no candidate conflict) and checks pass, delete `"$tmp"` and your own temporary `drafts/<variant>/`.
   - **Result** Live `:8181` map verified (or marked untested if headless), PNG shown, and temporary build artifacts cleaned safely.
   - **Next** Report delivered paths, `claims: "unverified"`, check results, and remaining source gaps.

## Boundaries

- **Single-map autonomy** Deliver one map yourself without creating `handoff.md`, `facts.md`, topic `README.md`, `artifacts/builds/`, `archive/`, or disposable Save-test copies.
- **Verified claims** Use `locus-map-research` only on explicit request for R0–R7 reviewed claim packets, canonical `component`/`sequence`/`decision` views, or ArchiMate.
