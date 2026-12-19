# Read the installed Draw skill

Use the Draw package resolved by Map for a namesake `.mjs`, a PlantUML source or a schema-v1 input.
Start from the `drawSkillPath` file URL returned by `locus-map doctor --json`.
In a Map development checkout with dependencies installed, resolve the same export:

```sh
node --input-type=module -e 'console.log(import.meta.resolve("@locus-forge/locus-draw/skill"))'
```

The result is a file URL to `skills/locus-draw/SKILL.md` in the resolved package.
Read it as Markdown. Open `references/index.md` relative to that URL and follow the links
from each guide. If an older installation has no index, follow its own `SKILL.md` links.

## Choose the explanation before the type

Read `new URL('references/explanations/index.md', doctor.drawSkillPath)`.
Start with whichever part of the request is known. Combine only the relevant reader question, output format
and visual forms. A presentation can include a wireframe and a schematic. A sequence diagram can also
stand alone. Preserve an explicit notation. Only use **Ordinary workflow cards** for steps chosen as cards.

Use `references/composition-types/index.md` for a named diagram and
`references/composition-types/view-conventions.md` to combine views. Keep the original question and requested surface. For a system explanation,
show responsibilities, state and a change crossing a boundary. A list of controls answers a different question.
Resolve type pages and limits from this same installation. Report other read failures or missing required
resources. Do not substitute a neighboring checkout.

## Carry the choice into Map

Use [selection](selection.md) for the actual family and evidence route. Keep the requested question, product
objects and spatial constraints in the [handoff](../../assets/artifact-handoff.md). At each revision, check
what a reader can recover from the canvas alone and which answers need a working Inspector target. Use the installed `references/diagrams-js/authoring.md` for native JS.
A visual draft can establish the composition without proving the claims.

Follow Draw's source comment guidance on new or substantially revised author sources. Keep the authoring
version unchanged on rebuild. Keep JSON strict. Resolve the Map version from `productRoot/package.json`.
For the Draw version, read `new URL('../../package.json', doctor.drawSkillPath)` and confirm its package name
is `@locus-forge/locus-draw`. Record both versions for the delivered build, separately from viewer and file versions.
On new Map examples use the actual producing version in a small caption, such as
`Locus Map [build version] · [purpose] · [composition]`. Use unbound text or a supported footer, preserve any
revision note, and check the rendered caption after rebuilding. If the composition is fixed, place it beside
the export. Omit unknown versions and record the gap. Never invent a semantic node for a caption.

## Choose the source

For a custom scene, follow Draw’s JavaScript guidance and [bind the scene](visual-composition.md).
For Map C4 sources, check `references/legacy/plantuml-macros.md`.
Copy the compatibility stub to `artifacts/locus-map.puml` beside the source when it uses `LM_*` calls
or closed tags. The `references/diagrams-plantuml/authoring.md` guide covers standalone Draw transfer. Example citations are illustrative. Return to the [Map skill](../../SKILL.md)
for the build and viewer checks. A PlantUML preview alone cannot establish Map admission.

For a requested style use [named styles](named-styles.md). Check source admission in `docs/DIAGRAM-SOURCE.md`.
For a C4 request, start from [role-based spatial zoning](../04-author/diagram-plan.md#1-classical-c4-role-based-spatial-zoning-no-forced-grids) (`docs/C4-AUTO-LAYOUT.md`) and `references/legacy/card-profiles.md`:
- For rich multi-component C4 diagrams, prefer a custom `draw-scene-v1` `.mjs` (see the [role-zoned C4 example](../../assets/examples/c4-role-zoned/c4-role-zoned.mjs)) or `c4-reference-v1` with topology-driven/role-based placement — never force a rigid N×M grid.
- Treat `assets/examples/c4.puml` in the installed Draw skill strictly as a minimal PlantUML macro syntax reference; its hardcoded `LM_Cell` grid cells are legacy syntax examples, **not** a layout pattern to copy for real C4 architecture maps.
- Use `assets/examples/presentation-profiles/c4-reference-v1.png` for visual comparison only.
The standalone specimen's `$cardAnatomy` legend option is outside Map's source contract.
The Map product's `skills/locus-map/assets/task-map.mjs` illustrates `task-card-v1`.
Select workflow geometry by the actual handoffs.
For icon selection and appearance boundaries, follow `skills/locus-map-primitives/references/card-presentation.md` at the Map product root.
