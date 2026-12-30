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
   Read `.locus-map/preferences.md`, prior maps and feedback. Respect the request. On revision check `<topic>.feedback.md` and `git diff`.
   For each new or changed view, state the reader's question, expected answer, visible evidence and a plausible wrong reading. Use the existing design document or working context.
   Trace real owners, calls, branches and returns to `path:line`. For architecture changes separate the current path, proposed intervention and what stays unchanged.
   - **Read** For interactive maps → [Inspector and materials](references/inspector-and-materials.md) → Use a note or Markdown. Never attach diagrams as materials.
   - **Read** For related maps, nesting, `locus-map.toml` or `main/main.mjs` → [library and series](references/library-and-series.md) → Plan views and shared identities.
   - **Result** Library, readiness, reader task, supported facts and gaps.
   - **Next** Stop for audits, how-to answers or environment blocks. Otherwise go to step 2.

2. **Choose what to show before placing it.** Fit the form to the answer. Keep requested notation. Reuse layouts only when the relationships still fit.
   Author directly without empty mockups. Distinguish calls from data. On revisions find the trusted source. Never add a competing module or convert unasked.
   - **Read** For **Copy prompt** or `.locus-map-edits.json` → [manual edits](references/scene-and-profiles.md#reconciling-manual-viewer-edits) → Check target, bindings and intent.
   - **Read** Before selecting a template, writing code or building → [scene and profiles](references/scene-and-profiles.md) → Trace [placement](references/scene-and-profiles.md#place-the-path) first.
   - **Read** For requested variants or an open form → [draft variants](references/draft-variants.md) → Compare isolated options.
   Default to `draw-scene-v1` for new maps. Use `{ mindMap }` for foldable trees, `c4-reference-v1` for declarative C4 and `--tasks-dir` for task lists.
   - **Gate** Trace stages down by default. Move across for exchanges, peers or time on a horizontal axis. Keep real branches, cycles and explicit axes. Never pack tiles to fit a preview.
   - **Result** A reading path and matching route per view. Use an example across views when it makes a condition observable.
   - **Next** Wait on unresolved edits or a requested draft choice. Finish explicit visual-only `.excalidraw` via `sketch`. Build `--tasks-dir` via the guide and go to 4. Otherwise go to 3.

3. **Build and inspect.** Write trusted `<library>/<topic>/<topic>.mjs` with neutral cards, real relations and `sources`. This example shows syntax only.

   ```js
   import { Scene, layout, nodeCard } from '@locus-forge/locus-draw';

   export default function checkout({ cardText }) {
     const scene = new Scene({ style: 'default', seed: 1 });
     // The host displays the title. Draw only the relationship here.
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
   "$MAP_BIN" build --source .locus-map/checkout/checkout.mjs --out-dir "$tmp/build"
   ```

   Map adds the build versions to PNGs and Viewer. Never stamp a second credit into the scene.
   Inspect `"$tmp/build/check.json"`. Fix all `passed: false` rows, including warnings. Use Fit to orient. Inspect each region and fork at reading scale.
   The PNG follows the drawing. If `png.scale` is below 1, inspect at 100% in Viewer. Use `--single-screen` only for an explicit fixed slide.
   On `publication: "candidate"` keep `"$tmp"` and manual edits. Show the PNGs and both `currentBundlePath` and `candidateBundlePath`. Await owner choice per `docs/LOCAL-DOCUMENT.md`.
   - **Result** Restored draft, `claims: "unverified"`.
   - **Next** Fix in source and rebuild in a fresh directory. Stop for candidates. Go to 4 for published maps.

4. **Verify delivery.** In a source checkout run `npm run build` before viewing.
   If `viewReady`, run `"$MAP_BIN" view` (or `--local`). Open its private URL in the **built-in browser**. Report headless use.
   Never share or save that URL. Click **Refresh library**. Test cards, arrows, captions, materials and sources.
   Check that clicks show text in place without a diagram preview. Test link corners separately.
   - **Read** For new or changed explanations → [reader check](references/scene-and-profiles.md#reader-check) → Get an independent reading when authorized. Check each answer without Inspector.
   - **Gate** Fix wrong owners, missing returns and ambiguous conditions even on a clean build. Recheck affected views together after repairs.
   - **Result** Record technical, reader and live Viewer outcomes separately, including any untested step.
   - **Next** For faults return to 1 for facts, 2 for form or 3 for drawing. After two unsuccessful repairs report the gap. Otherwise hand over the checked result.
   Show or copy PNGs before cleanup. Only on passing `published` maps remove your temporary build and own drafts. Report paths, unverified claims and gaps.

## Boundaries

- **Workshops** Use `risk-storming` only for explicit risk workshop requests, including preparation. Report if absent. Audits stay here.
- **Single-map autonomy** Author one map yourself without creating `handoff.md`, `facts.md`, topic `README.md`, `artifacts/builds/`, `archive/` or disposable Save copies.
- **Verified claims** Use `locus-map-research` only on explicit request for R0–R7 reviewed claim packets, canonical `component`/`sequence`/`decision` views, or ArchiMate.
