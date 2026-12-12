# Read the installed Draw skill

Use this branch before authoring or repairing a `.puml` source. The installed
`@locus-forge/locus-draw` package owns the language, schema, examples and stub.
For an installed Map, use the `drawSkillPath` file URL from
`locus-map doctor --json`. In a Map development checkout with dependencies
installed, resolve the same package export:

```sh
node --input-type=module -e 'console.log(import.meta.resolve("@locus-forge/locus-draw/skill"))'
```

The result is a file URL to `skills/locus-draw/SKILL.md` in the resolved package.
Read that file. Do not use `import "@locus-forge/locus-draw/skill"`: Markdown is
not a JavaScript module. Resolve its relative links against that URL, independent
of the package's physical installation path or the operator's platform.

The following Node ESM code reads the actual file and locates its resources:

```js
import { readFile } from 'node:fs/promises';
const skill = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
const instructions = await readFile(skill, 'utf8');
const example = new URL('assets/examples/c4.puml', skill);
const stub = new URL('assets/locus-map.puml', skill);
```

For a new diagram, follow the Draw skill. It links the normative PlantUML
contract, source schema, meaning/layout guidance and invented examples. Copy a
chosen example and the stub into the diagram's working directory; adjust the
include path to the copied stub while retaining the `locus-map.puml` basename.
The examples' citations are invented and must not become evidence for the target.

If resolution or reading fails, repair the installed dependency and its `./skill`
export; do not silently fall back to a neighbouring checkout or stale Map copy.
A PlantUML preview is not a Map document. After authoring, return to the
[Map skill](../SKILL.md) for the source build and viewer commands.
Standalone Draw produces an Excalidraw scene and PNG; Map builds its own semantic
document and reader-check report using the same Draw-owned source and scene path.

Draw owns the visible facts and wording. Start with its reader question and level of detail.
For ordinary processes use **Ordinary workflow cards** in the installed Draw skill.
Preserve the user's requested notation. Map adds project placement, semantic links,
Inspector materials, and the build, save and reopen checks.

For visual choices, read `new URL('references/presentation-profiles.md', doctor.drawSkillPath)`,
where `doctor` is the parsed output of `locus-map doctor --json`. Follow the links to individual profile guides.
Draw's catalog also contains standalone specimens. Check Map source admission in `docs/DIAGRAM-SOURCE.md`. For example, see `references/profiles/c4-reference-v1.md`.
For an editable Map source, start with `assets/examples/c4.puml` in the installed Draw skill.
Use `assets/examples/presentation-profiles/c4-reference-v1.png` for visual comparison only.
The standalone specimen's `$cardAnatomy` legend option is outside Map's source contract.
The Map product's `skills/locus-map/assets/task-map.mjs` illustrates `task-card-v1`.
Default to `c4-reference-v1` for standard C4 architecture overviews. Select workflows by the actual handoffs. Use `c4-modern-v2` only when modern colored C4 cards are explicitly selected.
For icon selection and appearance boundaries, follow `skills/locus-map-primitives/references/card-presentation.md` at the Map product root.
