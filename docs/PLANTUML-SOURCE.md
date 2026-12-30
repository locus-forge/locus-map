---
updated: "2026-12-30T21:41:43Z"
source_commit: "e8f75c0f3686"
update_event: "user_request"
context: "changes=L files=27"
---

# PlantUML input in Locus Map

To keep a native PlantUML diagram unchanged and bind Inspector content from
a namesake `.mjs`, use [named PlantUML bindings](PLANTUML-BINDINGS.md).
That route uses a separate optional transfer CLI. This page covers the
legacy C4 adapter used when the input itself is a `.puml` file.

Existing `.puml` sources and canvas attachments still build. Open a saved
`.locus-map.json` directly to keep its manual edits. No library conversion is required.

Map uses Draw 0.10.x for schema validation, layout and rendering. For PlantUML
syntax, printing and source locations it installs the public Draw 0.9.12 package
under the npm alias `@locus-forge/locus-draw-legacy`. The standalone Draw CLI
does not select either dependency. A new map records the Draw version used
for the build. Opening an older document preserves its original version caption.

## Locate the installed language contract

```sh
locus-map doctor --json
```

In a checkout, run `node scripts/locus-map.mjs doctor --json` from the repository
root. Check `plantumlAvailable` separately from `buildReady` and `viewReady`. If
it is false, read `plantumlError` for the cause and
[keep the original and use a saved map or JSON source](#work-without-plantuml-support).

Open `drawSkillPath` for current JavaScript authoring. Resolve these paths
against the **`plantumlSkillPath`** file URL for existing PlantUML sources.
If the guide is missing, reinstall Map to restore its references.

- `references/legacy/plantuml-macros.md` describes the C4 subset.
- `references/legacy/source-schema.md` describes schema-v1 data and limits.
- `assets/locus-map.puml` is the preview stub. `assets/examples/` contains
  C4, editorial and minimal sources. Some examples use [retired Map profiles](DIAGRAM-SOURCE.md#retired-source-profiles).

For new maps, prefer native `.mjs` sources described in [Map sources](DIAGRAM-SOURCE.md)
and [the Map skill](../skills/locus-map/SKILL.md).

Node ESM code in the Map checkout can also resolve the reference directly.

```js
import { readFile } from 'node:fs/promises';
const skill = new URL(import.meta.resolve('@locus-forge/locus-draw-legacy/skill'));
const contract = await readFile(new URL('references/legacy/plantuml-macros.md', skill), 'utf8');
const example = new URL('assets/examples/c4.puml', skill);
const guide = new URL('references/diagrams-plantuml/authoring.md', skill);
```

The `guide` URL above covers standalone PlantUML transfer in Draw.
For Map, check the supported language in `contract`. Copy the stub
to the diagram folder's `artifacts/` only when using `LM_*` calls or closed tags,
and include it as `!include artifacts/locus-map.puml` after the C4 include.
Bare C4 with a title and graph needs neither the extension include nor a question.
A missing question remains absent; it is never copied from the title. A successful real-PlantUML preview checks graph syntax, not the
Map rendering or claim validity. Map's importer does not read includes.

Under `plantumlSkillPath`, see `references/legacy/card-profiles.md` for card profiles and `assets/examples/presentation-profiles/` for editable examples.
Use `LM_Profile("c4-reference-v1")` as the default for standard C4 architecture overviews,
`LM_Profile("editorial-v5")` for an explicit Editorial request, or `LM_Profile("c4-modern-v2")`
when opting into colored modern C4 cards. For `c4-modern-v2`, `editorial-v5` or `c4-modern-v1`, `LM_Decision(alias)` marks a declared component. On a supported
profile, `LM_Icon`, `LM_NodeShape` and `LM_Badge` specify per-node appearance.

## Compile the Map document

```sh
locus-map build --source diagram.puml --out-dir new-build
```

Chrome, Chromium or Edge is discovered automatically on macOS/Linux. Optional `--chromium PATH`
overrides `CHROMIUM_PATH`; invalid overrides fail without fallback, and no browser is downloaded.
See [browser discovery](../CONTRIBUTING.md#browser-discovery-and-overrides). The separate research Pi workflow
still requires an explicit `chromiumPath`.

Map validates the converted source with its current Draw dependency and builds the model and view chain. It writes
`source.map.json` beside the result. Outputs, failures, checks and edit admission
are in [Map source delivery](DIAGRAM-SOURCE.md); opening and saving are in
[local documents](LOCAL-DOCUMENT.md). Source builds always have unverified claims.

To convert in either direction, work in a folder containing a copy of the source.
Use the compatible Map installation's `productRoot` from `locus-map doctor --json`.

```sh
map_root='<PRODUCT_ROOT>'  # Replace with productRoot from the compatible installation.
node "$map_root/scripts/convert-map-source.mjs" --source diagram.puml --out diagram.map.json
node "$map_root/scripts/convert-map-source.mjs" --source diagram.map.json --out restored.puml
```

Conversion does not render or verify a diagram. The output file must not exist;
a refusal preserves existing files. Printed text includes `artifacts/locus-map.puml`;
copy the installed stub there before previewing legacy-compatible text with real PlantUML.
Raw CommonMark containers require a separate preview for real PlantUML.
From a folder containing a copy of the source, run the public compatibility
CLI for this command only. Draw 0.10.0 has no PlantUML preview command.

```sh
npm exec --yes --package=@locus-forge/locus-draw@0.9.12 -- locus-draw preview --source diagram.puml --out-dir new-preview
```

This writes `<id>.preview.puml` and `artifacts/locus-map.puml` in a new directory.
Preview omits Inspector details. Keep the original or use canonical conversion
above to preserve details and their format.

## Work without PlantUML support

If the compatibility package or one of its required functions is missing, builds that need a `.puml` source or canvas attachment and both
conversion directions report `PLANTUML_UNAVAILABLE`. The viewer keeps an unbuilt
`.puml` topic visible with **Build** disabled. Map never evaluates includes.

- Open a saved `.locus-map.json` directly. Its scene, links and embedded materials
  need no source conversion.
- To rebuild from the original, reinstall Map and verify `plantumlAvailable: true`.
  Keep the original and any manual layout edits. Build into a new directory.
- To continue without PlantUML, use the `source.map.json` from a successful build
  or convert a copy as shown above. Review the diagnostics and profile, convert
  any referenced `.puml` canvases separately and update their references in a copy.
  Build the JSON into a new directory and compare it with the saved map before
  [replacing anything](LOCAL-DOCUMENT.md#regeneration-without-losing-the-previous-map).

```sh
locus-map build --source diagram.map.json --out-dir new-build
```
