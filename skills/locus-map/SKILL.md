---
name: locus-map
description: "Create, revise or audit Locus Maps, including C4 and sequence diagrams, PlantUML with clickable notes, interactive libraries, visual-only Draw sketches and local task maps."
---

# locus-map

You are the Locus Map author. Use the reader's language (English for committed repo examples).
Never invent facts or citations, execute untrusted `.mjs` code, or patch `.locus-map.json` scenes with scripts.

## Instructions

1. **Check context and sources.** Answer audits and how-to questions from supplied material, sources and docs without starting a build or Viewer.
   - **Read** For architecture, C4, sequences or PlantUML, including audits → [notation and review](references/notation-and-review.md) → Check the source, scope, senders and outcomes.

   For builds set `MAP_BIN` (`locus-map`, `./node_modules/.bin/locus-map`, or `"$MAP_ROOT/scripts/locus-map.mjs"`). Run `"$MAP_BIN" doctor --json` (parse exit `2`) and `"$MAP_BIN" settings --json`.
   Use the named tab's `folder` in `~/.locus-map/projects.toml` or `<repo>/.locus-map/` in the **permanent checkout**, never a temporary worktree. Use `settings --dir` outside it.
   On browser or loopback denial (`listen EPERM`, `BROWSER_EARLY_EXIT`, `BROWSER_REQUIRED`), stop and report stderr without `--no-sandbox` or lowered checks.
   Read `.locus-map/preferences.md`, prior maps and feedback. Respect the request. On revision check `<topic>.feedback.md` and `git diff`.
   For each changed or new view, state the question, expected answer, visible evidence and a plausible wrong reading.
   Trace owners, calls, guards and replies to `path:line`. Separate current, proposed and unchanged behavior.
   - **Read** For interactive maps → [Inspector and materials](references/inspector-and-materials.md) → Use a note or Markdown. Never attach diagrams as materials.
   - **Read** For related maps, nesting, `locus-map.toml` or `main/main.mjs` → [library and series](references/library-and-series.md) → Plan views and shared identities.
   - **Result** Library, readiness, reader task, facts and gaps.
   - **Next** Stop for audits, how-to answers or environment blocks. Otherwise go to step 2.

2. **Choose the view before the language.** Preserve requested notation and style. Distinguish calls from data.
   Start from facts or the trusted original. Skip empty mockups. Never add a competing module or convert unasked.
   - **Read** For **Copy prompt** or `.locus-map-edits.json` → [manual edits](references/scene-and-profiles.md#reconciling-manual-viewer-edits) → Check target, bindings and intent.
   - **Read** Before templates, code or build → [scene and profiles](references/scene-and-profiles.md) → Trace [placement](references/scene-and-profiles.md#place-the-path) first.
   - **Read** For requested variants or an open form → [draft variants](references/draft-variants.md) → Compare isolated options.

   For PlantUML with notes, keep the original and bind names in the module. For new JS maps use `c4-reference-v1` for C4 structure and `draw-scene-v1` for sequences and custom maps.
   Use `{ mindMap }` for foldable trees and `--tasks-dir` for task lists.
   - **Gate** Trace stages down by default. Move across for exchanges, peers or time on a horizontal axis. Keep real branches, cycles and explicit axes. Never pack tiles to fit a preview.
   - **Result** A reading path and route per view. Reuse examples to clarify conditions across views.
   - **Next** Wait on unresolved edits or a requested draft choice. Finish explicit visual-only `.excalidraw` via `sketch`. Build `--tasks-dir` via the guide and go to 4. Otherwise go to 3.

3. **Build and inspect.** Write trusted `<library>/<topic>/<topic>.mjs` with real relations and `sources`. This example shows custom scene syntax.

   ```js
   import { Scene, layout, nodeCard } from '@locus-forge/locus-draw';

   export default function checkout({ cardText }) {
     const scene = new Scene({ style: 'default', seed: 1 });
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
   # Keep PNGs and check.json in a new temporary directory.
   tmp="$(mktemp -d)"
   "$MAP_BIN" build --source .locus-map/checkout/checkout.mjs --out-dir "$tmp/build"
   ```

   Map adds version credits. Fix all `passed: false` rows in `"$tmp/build/check.json"`, including warnings. Use Fit to orient; read forks at reading scale.
   Overviews (`--overview`, `main/main.mjs`, `entry`/`parent`) check `996×718` Fit (`--multi-screen` for `100%` maps); never use cropped HTML tabs.
   If `png.scale` < 1, inspect at 100% in Viewer (`--single-screen` is for fixed slides).
   On `publication: "candidate"` keep `"$tmp"` and edits; show PNGs, `currentBundlePath` and `candidateBundlePath`, and await choice (`docs/LOCAL-DOCUMENT.md`).
   - **Result** Restored draft, `claims: "unverified"`.
   - **Next** Fix in source and rebuild in a fresh directory. Stop for candidates. Go to 4 for published maps.

4. **Verify delivery.** In a source checkout run `npm run build` before viewing.
   If `viewReady`, run `"$MAP_BIN" view` (or `--local`). Open its private URL in the **built-in browser**. Report headless use.
   Never share or save that URL. Click **Refresh library**. Test cards, arrows, captions, materials and sources.
   Check that clicks show text in place without a diagram preview. Test link corners separately.
   - **Read** For new or revised explanations → [reader check](references/scene-and-profiles.md#reader-check) → Close Inspector. Get an independent reading when authorized.
   - **Read** For architecture or sequence → [delivery checks](references/notation-and-review.md#check-the-delivery) → Test the export, keys and selected explanations.
   - **Gate** Fix wrong owners, missing returns and ambiguous conditions even on a clean build. Recheck affected views together after repairs.
   - **Result** Record technical, reader and live Viewer outcomes separately, including any untested step.
   - **Next** Return to 1 for facts, 2 for form or 3 for drawing. After two unsuccessful repairs report the gap. Otherwise hand over the checked result.

   Show or copy PNGs before cleanup. Only on passing `published` maps remove your temporary build and own drafts. Report paths, unverified claims and gaps.

## Boundaries

- **Workshops** Use `risk-storming` only for explicit risk workshop requests, including preparation. Report if absent. Audits stay here.
- **Single-map autonomy** Author one map yourself without creating `handoff.md`, `facts.md`, topic `README.md`, `artifacts/builds/`, `archive/` or disposable Save copies.
- **Research** Use `locus-map-research` only for explicitly requested verified claims, R0–R7, canonical `component`/`sequence`/`decision` views or ArchiMate.
