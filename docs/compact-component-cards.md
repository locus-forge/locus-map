# Component cards B

The `compact-b-structure-v1` profile shows the short name of a software element, then its responsibility. Additional lines contain the type, technology, and significant statuses. The full explanation and sources stay in the details.

## When to use

Use B for program structure: modules, libraries, validators, services, applications, and their environment. "Scene adapter" is a component; "Building the diagram" is a process action. `action`, `process`, `workflow`, `activity`, `decision`, `outcome` are not accepted by this profile. For a process, the `compact-b-scenario-candidate-v1` profile with the `semantic` and `decision` families is already available; its exact roles and restrictions are described in [the authoring contract](DSL-AUTHORING.md).

`layout.family` selects the placement algorithm, not the card's meaning. `semantic` suits a flat component graph; `component` is needed for nesting by `contains`. The example uses the first option so that relations do not cross neighboring cards.

If all nodes of a view have the `Component` type, the word "Component" is hidden on the cards: the shared type is visible in the "About this map" line. The technology is kept if specified. In a mixed diagram, all types are visible as a small line without brackets. Labels for an external element, a proposal, and an unknown state are not hidden.

## Explicit selection and saving

A standalone model uses `schemaVersion: 2` and the required `presentationProfile` field: `c4-2b` or `compact-b-structure-v1`. The chain of such a model uses `schemaVersion: 3`; each diagram explicitly sets its own `presentationProfile`, and the root one matches the canonical model's profile. The rest of the chain contract matches version 2. The projection passes the selected value into its scene's model.

```js
map.view({
  id: 'components', title: 'Компоненты',
  question: 'За что отвечает каждый модуль?',
  family: 'semantic', presentationProfile: 'compact-b-structure-v1',
  nodeIds: ['adapter', 'validator'], edgeIds: ['checks'],
  claimIds: ['adapter-role', 'validator-role'], readerTaskIds: ['responsibility'],
  maxNodes: 4,
  arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 220 }),
});
```

The example declaration is illustrative: the identifiers must exist in the accepted research. The profile is first specified in all R6 views and passes R7; the author keeps it unchanged. A change after R7 or a divergence in the author's declaration is rejected. Old research without the field still creates model v1 / chain v2.

Old model v1 / chain v1–v2 do not switch to B. Their fresh scenes use `c4-2b`, and saved scenes keep their previous `undefined`, `e2`, or `c4-2b` markers. A new scene is checked for conformance with the explicit profile. Moving a card is permitted; changing meaning, removing a required line, and substituting the profile are rejected. The portable file format remains bundle v3.

## Repository responsibilities

Locus Draw provides the pure subexport `@locus-forge/locus-draw/card`: `fitCard` and `fitText`. It computes line breaks, sizes, and the relative position of lines with explicit metrics and line spacing. Old calls keep the previous defaults.

Map selects the lines, localization, statuses, and profile; it ties the computation to stable semantic identifiers and official Excalidraw elements. The generator and the saved-scene check use one visible-line policy. The card grows with long text: there is no truncation and no automatic paraphrasing.

## Example and verification

Open a saved result file through [the local viewer](LOCAL-DOCUMENT.md). The contracts for uniform and mixed roles are checked with small data; the former subject-matter demo has been removed.

The checks and their limits are listed in `tests/README.md` (source checkout only). Visual assessment is performed in the official viewer.
