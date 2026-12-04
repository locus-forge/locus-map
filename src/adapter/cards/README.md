# Native card templates

Fresh diagrams use `templates/c4-2b.js`. The scene records `c4-2b` on each canonical node shape. `template.js` resolves an installed scene from that marker: `e2` opens the saved E2 anatomy, and no marker opens the pre-E2 anatomy. Unknown or mixed markers are refused before the scene is installed; opening a file never upgrades its layout.

- **Appearance and anatomy:** `templates/c4-2b.js` owns sizes, palette, spacing and the selected shape family. `geometry.js` lays out the complete text and creates native cylinder/hexagon parts. `glyphs.js` defines role icons. `text.js` owns measurement, wrapping and exact semantic text matching.
- **Semantic role and application:** `../nativePresentation.js` resolves explicit C4 roles and applies the selected template. Contract rules remain in `../../contract/c4Presentation.js`.
- **A different saved anatomy:** add a concrete template, deliberately select it for fresh generation and admit its marker in `template.js`. Adapt its geometry and strict semantic expectations together. Do not edit E2 or legacy to resemble a new template, infer versions from colors, or silently fall back to the latest one.
- **Reading context:** HTML `DiagramGuide` uses the installed template and model-backed roles. It precedes the canvas only for `archimate-application-v1`; retained profiles keep it after the canvas. This disclosure is distinct from the native export key: fresh official 2B scenes omit native title/scope/key to avoid a duplicate, while fresh ArchiMate scenes retain their native key above the graph. Saved scenes with a complete native key retain it, its geometry, export and strict checks; partial keys are refused.
- **Node / relationship popups:** `../../viewer/details/MeaningFirst.jsx` is 3b, `PhraseAndCondition.jsx` is 4a, and `SourceEvidence.jsx` owns the shared safe evidence display. `Inspector.jsx` owns the popup lifecycle. Navigation and camera history stay with the existing viewers.
- **General application UI:** `../../viewer/theme.css` contains visual tokens, `viewChain.css` the shell/navigation, `diagramControls.css` camera/settings and `details/details.css` the floating windows. Templates never control navigation or persistence.

Use `/tests/viewer/card-catalogue.html` for the synthetic catalogue and `/` for all eight real self-map diagrams. Both use the production adapter and React viewer. A fixture or a build passing is not visual acceptance.

The map label language is set by `technical.language`: no value or `en` means English, `ru` means Russian. `labels.js` owns the type, status, and legend labels; C4 type values in the model are preserved. This field does not change the language of the editor's utility buttons.
