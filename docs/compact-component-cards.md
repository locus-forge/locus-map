# Component cards B (retired for new authoring)

> **Status:** `compact-b-structure-v1` is **retired** for new Locus Map authoring and research admission (`PROFILE_RETIRED`). Existing saved `.locus-map.json` documents using `compact-b-structure-v1` remain readable and layout-editable without migration.

For new standard C4 diagrams (actors, containers, components, data stores, and boundaries), use `c4-reference-v1` (admitted on both `--source` and the research route) or a custom `draw-scene-v1` scene. For non-C4 diagrams, select the diagram type, route (`--source` Draw composition vs admitted research profile such as `compact-b-scenario-candidate-v1` or `archimate-application-v1`), and visual style through [source layouts](DIAGRAM-SOURCE.md#choosing-a-source-layout) and [scene and profiles](../skills/locus-map/references/scene-and-profiles.md). Do not fall back to `compact-b-structure-v1`.

## Historical contract

The `compact-b-structure-v1` profile shows the short name of a software element, then its responsibility. Additional lines contain the type, technology, and significant statuses. The full explanation and sources stay in the details.

## Legacy scope and compatibility

Saved B documents describe program structure: modules, libraries, validators, services, applications, and their environment. `action`, `process`, `workflow`, `activity`, `decision`, `outcome` are not accepted by this profile. For a process, the `compact-b-scenario-candidate-v1` profile with the `semantic` and `decision` families is available; its exact roles and restrictions are described in [the authoring contract](DSL-AUTHORING.md).

`layout.family` selects the placement algorithm, not the card's meaning. `semantic` suits a flat component graph; `component` is needed for nesting by `contains`.

If all nodes of a view have the `Component` type, the word "Component" is hidden on the cards: the shared type is visible in the "About this map" line. The technology is kept if specified. In a mixed diagram, all types are visible as a small line without brackets. Labels for an external element, a proposal, and an unknown state are not hidden.

## Saved documents and profile selection

A saved standalone model uses `schemaVersion: 2` and `presentationProfile: "compact-b-structure-v1"` (retained in `ALL_PRESENTATION_PROFILES` for read/save compatibility only). The chain of such a model uses `schemaVersion: 3`; each diagram explicitly sets its own `presentationProfile`, and the root one matches the canonical model's profile.

For new research and authoring, `PRESENTATION_PROFILES` admits `c4-2b`, `c4-reference-v1`, `compact-b-scenario-candidate-v1`, and `archimate-application-v1`. Selecting `compact-b-structure-v1` at R6, in manual DSL authoring, or on `--source` fails with `PROFILE_RETIRED`.

Old model v1 / chain v1–v2 do not switch to B. Their fresh scenes use `c4-2b`, and saved scenes keep their previous `undefined`, `e2`, or `c4-2b` markers. A saved scene is checked for conformance with its explicit profile. Moving a card is permitted; changing meaning, removing a required line, and substituting the profile are rejected.

## Repository responsibilities

Locus Draw provides the pure subexport `@locus-forge/locus-draw/card`: `fitCard` and `fitText`. It computes line breaks, sizes, and the relative position of lines with explicit metrics and line spacing. Old calls keep the previous defaults.

Map selects the lines, localization, statuses, and profile; it ties the computation to stable semantic identifiers and official Excalidraw elements. The generator and the saved-scene check use one visible-line policy. The card grows with long text: there is no truncation and no automatic paraphrasing.

## Example and verification

Open a saved result file through [the local viewer](LOCAL-DOCUMENT.md). The checks and their limits are listed in `tests/README.md` (source checkout only). Visual assessment is performed in the official viewer.
