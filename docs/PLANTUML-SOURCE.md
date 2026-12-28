---
updated: "2026-12-28T00:07:33Z"
source_commit: "198b95a16da5"
update_event: "user_request"
context: "changes=L files=24"
---

# PlantUML input in Locus Map

Check `locus-map doctor` before building or converting a `.puml` file. The JSON
report (`locus-map doctor --json`) lists `plantumlAvailable` separately from
`buildReady` and `viewReady`. If it is false, [keep the original and use a saved map
or JSON source](#work-without-plantuml-support).

## Locate the installed language contract

For a Map checkout, check its own Draw installation from the checkout root.

```sh
node scripts/locus-map.mjs doctor --json
```

Open `drawSkillPath` and resolve `references/index.md` against that file URL.
Draw releases with PlantUML support describe Map's C4 subset in `references/legacy/plantuml-macros.md`.
See `references/legacy/source-schema.md` for schema-v1 data and limits.
`assets/locus-map.puml` is the preview stub and `assets/examples/` contains the
invented C4, editorial and minimal sources. Some Draw examples use [retired Map profiles](DIAGRAM-SOURCE.md#retired-source-profiles).
For new Map authoring, prefer native `.mjs` sources (`draw-scene-v1` or schema-v1 profiles)
described in [Map sources](DIAGRAM-SOURCE.md) and [the Map skill](../skills/locus-map/SKILL.md).
JavaScript-only Draw builds omit the legacy guides, preview stub and PlantUML examples on this page.

Node ESM consumers can resolve resources independently of installation layout:

```js
import { readFile } from 'node:fs/promises';
const skill = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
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

The Draw skill's `references/legacy/card-profiles.md` summarizes card profiles for existing sources. The installed Draw skill keeps editable examples in `assets/examples/presentation-profiles/`.
Use `LM_Profile("c4-reference-v1")` as the default for standard C4 architecture overviews,
`LM_Profile("editorial-v5")` for an explicit Editorial request, or `LM_Profile("c4-modern-v2")`
when opting into colored modern C4 cards. For `c4-modern-v2`, `editorial-v5` or `c4-modern-v1`, `LM_Decision(alias)` marks a declared component. On a supported
profile, `LM_Icon`, `LM_NodeShape` and `LM_Badge` specify per-node appearance.

## Compile the Map document

```sh
node scripts/build-map.mjs --source diagram.puml --out-dir NEW-DIRECTORY
```

Chrome, Chromium or Edge is discovered automatically on macOS/Linux. Optional `--chromium PATH`
overrides `CHROMIUM_PATH`; invalid overrides fail without fallback, and no browser is downloaded.
See [browser discovery](../CONTRIBUTING.md#browser-discovery-and-overrides). The separate research Pi workflow
still requires an explicit `chromiumPath`.

This real Map command uses the Draw source API, translates the admitted source
to Map's model/chain and follows the existing document build. It writes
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
Raw CommonMark containers are not directly runnable PlantUML. Use the installed Draw
`locus-draw preview --source diagram.puml --out-dir NEW-DIRECTORY` command for a
compatible `<id>.preview.puml` graph and `artifacts/locus-map.puml` stub without
details. No Chromium is required, and an existing output directory is refused. Canonical source printing
preserves details and their format; preview export intentionally does not. The selected standalone `locus-draw`
command produces `.excalidraw`, PNG and `diagnostics.json`; Map commands produce
the semantic document and its checks. Use the installed Draw skill for standalone commands.

## Work without PlantUML support

Map uses the parser, printer and diagnostic locations from its own Draw dependency.
Installing a separate Draw CLI does not change those capabilities. If any function
is missing, builds that need a `.puml` source or canvas attachment and both
conversion directions report `PLANTUML_UNAVAILABLE`. The viewer keeps an unbuilt
`.puml` topic visible with **Build** disabled. Map never evaluates includes.

- Open a saved `.locus-map.json` directly. Its scene, links and embedded materials
  need no source conversion.
- To rebuild from the original, use a Map installation with `plantumlAvailable: true`
  (for example, with npm Draw 0.9.12). Keep the original and any manual layout edits.
- To continue without PlantUML, use the `source.map.json` from a successful build
  or convert a copy as shown above. Review the diagnostics and profile, convert
  any referenced `.puml` canvases separately and update their references in a copy.
  Build the JSON into a new directory and compare it with the saved map before
  [replacing anything](LOCAL-DOCUMENT.md#regeneration-without-losing-the-previous-map).

```sh
locus-map build --source diagram.map.json --out-dir new-build
```
