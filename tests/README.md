# Verification guides

These guides serve a source checkout; the npm package ships no tests. Documents
under `docs/` state behavior and contracts, and these pages say how to check
them. `npm test` runs the deterministic Node suite, `npm run test:browser` adds
the automated browser pages, and `npm run validate` is the pre-push gate (see
[contributor checks](../CONTRIBUTING.md#checks)).

Report each kind of evidence separately. A Node suite or a successful build is
never a browser pass, and the presence of a harness page is not proof it ran.

| Area | Guide |
| --- | --- |
| Zoom and framing faults | [Camera debugging](viewer/CAMERA.md) |
| First reading of an architecture change | [Blind series check](skill/first-reading.md) |
| Risk workshop triggers and privacy | [Risk-storming exercises](skill/risk-storming.md) |
| Family acceptance scenarios | [Acceptance](acceptance/README.md) |
| Viewer interaction and cards | [Viewer](#viewer) |
| Authored positions and layout diagnostics | [Explicit layout](#explicit-layout) |
| Official scene conversion and drift | [Scene adapter](#scene-adapter) |
| Compact component cards | [Component cards](#component-cards) |

## Viewer

Contract: [the viewer document](../docs/VIEWER.md). Deterministic Node checks:

```sh
node --test tests/viewer/interaction.test.js tests/viewer/inspector.test.js tests/viewer/directed-path.test.js
```

They cover adapter-only routing, all model families, container/child precedence,
rotation/line hit geometry, thin lifelines, unsupported image rejection, drift,
repeated/drag/multitouch gestures, detached callback snapshots, installation
identity, highlight immutability, layer structure, enabled native theme action,
unchanged mode transition scope and exclusion of theme from saved snapshots.
Inspector checks cover edge clamping, resize/content growth, constrained
containers and keyboard step sizes. They are not browser QA.

`tests/viewer/documentation.test.js` renders the actual card to static HTML and
checks field order/omission, meaningful interfaces, direction/guards/order, status
exceptions and evidence identities. It is not a browser or readability proof.

The real-browser harness lives at `/tests/viewer/browser.html` on the product
Vite server (`npm run dev`, port 4180). Open it with the supported browser; read
`#result` for `{ "ok": true, "results": [...] }` or the exact failure. It mounts
the actual React component, uses official scene conversion and checks all four
families, mode continuity, close/reopen/Escape, label/lifeline routing, component
children, missing/decoded card images, overlay opacity/layer order, preserved
geometry, native edited-scene callbacks, drift/repair and a narrow viewport. It
also clicks the actual official main-menu theme action, checks light/dark popup
opacity and text color, repeated close/reopen, geometry/API identity and theme
continuity across mode/scene changes, and verifies theme-only changes do not emit
persisted scene data. Its injected pointer events test browser DOM integration; a
human/automation pass with trusted pointer input and screenshots remains useful
for visual/panning QA.

The focused `/tests/viewer/inspector-browser.html` harness mounts the same real
viewer and checks card width, handle-only movement, arrow/Home controls,
cancellation/blur/unmount cleanup, explain-first content, bounds after source
expansion and resizing, one source-details disclosure, missing-evidence summary,
Back/close/Escape focus restoration, failed-replacement refusal, mode continuity
and unchanged scene inputs/callbacks. Its source fixtures cover 29 compact
repository references, distinct exact repository/revision pairs, nonadjacent
matching sources, and document snapshots without invented revisions. Fixture
buttons retain those surfaces for trusted keyboard and screenshot checks; at
807×918 the visible compact source list must show at least three complete rows.
It injects pointer events. Independent browser QA must additionally check trusted
dragging, source-link activation, text selection and readability in light/dark
themes; a source or compile check is insufficient.

Optional isolated compile check:

```sh
node node_modules/vite/bin/vite.js build --config tests/viewer/vite.config.js
```

This emits only `tests/viewer/.build` (remove it after inspection). No shell
Chromium run is required by this harness.

## Explicit layout

Contract: [explicit JSON layout](../docs/EXPLICIT-LAYOUT.md).

- `node --test tests/adapter/explicit-layout.test.js`: boundary, deterministic
  recipe, unchanged semantic fixture and bounded diagnostic regressions.
- `/tests/adapter/explicit-layout-browser.html` on Vite: actual official converter,
  measured before/after clearance, restore, edited bundle round-trip and SVG/PNG.
  The page reports `ok` and raw counts, and displays both official previews.
- `npm test`, `npm run build`: current compatibility gates.

Run the browser harness; its existence is not a passed browser check. Test doubles
must not be used as evidence of real label placement or collision improvements.

## Scene adapter

Contract: [the official scene adapter](../docs/SCENE-ADAPTER.md).

- `tests/adapter/native.test.js` and `native-b.test.js` cover current v4 anatomy,
  glyphs, groups, guide associations, family invariants, edit tolerance and
  fail-closed drift.
- `tests/adapter/presentation.test.js` checks the migrated layout fixtures,
  tiered names, marker refusal and explained-v4 geometry rules.
- `tests/adapter/conversion.test.js` covers official-conversion normalization
  boundaries without repairing arbitrary loaded scenes.
- `tests/viewer/native-integration.html` is the retained real-browser synthetic
  integration harness.

Run `npm test` for deterministic checks and `npm run build` for production
compilation. Actual official rendering and visual quality still require a
browser run and inspection of the delivered scene.

## Component cards

Contract: [component cards B](../docs/compact-component-cards.md).

```sh
node --import ./tests/setup.mjs --test tests/presentation/*.test.mjs
```

Then run the usual `npm test` and `npm run build`. The checks cover the authoring
path, versions, rejection of process roles, full lines, significant labels,
save/open, and detection of semantic changes. Visual assessment is performed in
the official viewer.
