---
updated: "2026-12-25T21:40:45Z"
---

# PlantUML input in Locus Map

Locus Forge Locus Draw (`@locus-forge/locus-draw`) owns the language, source schema,
import/printing, diagnostics, preview stub and examples. Map consumes the installed
package and owns its canonical model, evidence, document and viewer. There is no
second grammar or copied example library in this repository.

## Locate the installed language contract

From a Map checkout with dependencies installed:

```sh
node --input-type=module -e 'console.log(import.meta.resolve("@locus-forge/locus-draw/skill"))'
```

Read `SKILL.md` as Markdown and resolve `references/index.md` against its file URL.
Map imports the C4 subset described in `references/legacy/plantuml-macros.md`.
See `references/legacy/source-schema.md` for schema-v1 data and limits.
`assets/locus-map.puml` is the preview stub and `assets/examples/` contains the
invented C4, editorial and minimal sources. Some Draw examples use [retired Map profiles](DIAGRAM-SOURCE.md#retired-source-profiles).
For new Map authoring, prefer native `.mjs` sources (`draw-scene-v1` or schema-v1 profiles)
described in [Map sources](DIAGRAM-SOURCE.md) and [the Map skill](../skills/locus-map/SKILL.md).
PlantUML input remains supported by the builder for existing and text-first sources.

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

The existing Map conversion command remains available for compatibility:

```sh
node scripts/convert-map-source.mjs --source diagram.map.json --out diagram.puml
node scripts/convert-map-source.mjs --source diagram.puml --out restored.map.json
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
