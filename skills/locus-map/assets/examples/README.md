# Invented source examples

Read when learning the source route or checking its installed environment. Run from the selected Map product root
with `npm ci --no-audit --no-fund` already completed. Node, an installed Chromium and loopback access are required;
read the [build-environment preflight](../../references/05-check/build-environment.md) before the first build. No new package or browser is installed by these examples.

- [Library flow](library-flow.puml): an explicit request for the Editorial style. Three action titles follow a loan from request to receipt.
- [Library C4](library-c4.puml) uses `c4-reference-v1` in a semantic view. Its boundary groups the two components
  of the Lending API. Source C4 does not establish canonical component containment.
- [Preparation](prepare.mjs) copies the chosen source and the installed Draw preview stub into a new directory.
  For C4 it also copies the [invented loan contract](loan-contract.json). All citations are relative to this directory.

```sh
node skills/locus-map/assets/examples/prepare.mjs library-flow .local/library-flow-input
node scripts/build-map.mjs --source .local/library-flow-input/library-flow.puml --out-dir .local/library-flow-build
```

Create `.local/` first if absent. Both named output directories must be new. To retry, choose another build directory.
Inspect `library-flow.png` and `check.json`. Expect three nodes and two directed relations on the reader → desk → result path.
`library-flow.locus-map.json` is editable in the Map viewer.

For installed Map, resolve this resource against `productRoot` from `locus-map doctor --json`, invoke preparation by
that absolute product path, and use `locus-map build` with the same flags from the target project.

All examples retain `claims: "unverified"`. Check source truth, viewer move/Save/reopen and reader understanding separately.

## Check a C4 view with two callers

```sh
node skills/locus-map/assets/examples/prepare.mjs library-c4 .local/library-c4-input
node scripts/build-map.mjs --source .local/library-c4-input/library-c4.puml --out-dir .local/library-c4-build
```

Find **Library · C4 · Lending API components** in the built document and on the canvas.
The question sits below the title. Trace the librarian's `POST /loans` from above and the portal's
`GET /loans` from the right. Both reach the API, but only `LoanIntake` can write to the ledger.

Compare `LoanIntake` with the [contract](loan-contract.json) and the rendered PNG.
The card shows `«component»`, `LoanIntake`, `[JavaScript]` and what the component checks to register a loan.
The `copies.csv` lookup belongs on its arrow. The access arrow points down to this input file.
The catalog team owns the export. The library owns the ledger. Both stores sit outside the API process boundary.

These seven nodes and six relationships have no single execution order. Expect no `MAIN_PATH_MISSING` row.
Record the two callers and their dependencies in the handoff and check each route independently.
This example uses `LM_Position` in 40-unit increments so the author can shift a store without moving a whole column.
The increment and positions are local choices. Keep stores clear of the boundary and call labels clear of its title.

## Check a wide C4 scene

Compare the [Forecast Runner plan](c4-role-zoned/artifacts/plan.md) with the [Draw scene](c4-role-zoned/c4-role-zoned.mjs).
Use the [invented contract](c4-role-zoned/forecast-runner-contract.json) to check the component names and relationships.
Use a new copy outside the package so publication of the editable topic cannot change the installed example.

```sh
mkdir -p .local
cp -R skills/locus-map/assets/examples/c4-role-zoned .local/c4-role-zoned
node scripts/build-map.mjs --source .local/c4-role-zoned/c4-role-zoned.mjs --out-dir .local/forecast-build
```

At Fit, locate the initiator, callers and both stores. At 100%, trace a snapshot read and a write to the registry.
Compare a component's visible name with its Inspector heading. Read its technology and responsibility separately.
The same scene is too large for `--single-screen`. Inspect the smaller lending view or recompose for a fixed target.
For a sequence or refusal flow in the same library, [plan the set](../../references/01-context/series.md) first.

## Reader walkthrough cases

Use these requests to check authoring guidance; they are not additional build gates.
Compare the actual composition with the request even when geometry checks pass.

| Request | Author route and reviewer check |
| --- | --- |
| All directions in adjacent columns on one canvas; experiments ordered downward, groups linked to side conclusions, originals on click | Interactive source map with original reading files. Retain all columns and complete series; inspect the last column, chronology, each shared conclusion and original-file access. A two-column paginated result fails. |
| Fixed slide or print size | Use `--single-screen` for a source build. Select a form readable at that size and inspect the delivered image there. Panning or Inspector-only required content cannot satisfy it. If it cannot fit, disclose the concrete conflict. |
| Explicit nested pages or a different reading order | Use supported topic links/pages or explicit placement; inspect requested boundaries and order. Do not force one canvas, TB or a common main path. `readingTree` has a fixed LR projection, so choose an ordinary graph if that conflicts. |
| Source grid needs a row beyond index 63 | Keep the schema limit; consider explicit placement within its bounds before proposing a split. Name the failing field and lost requirement if no admitted route fits. Interactive mode cannot expand the grid index range. |
| Ten sequential events with layout left open | Compare TB and a clearly ordered snake at the intended reading scale. A compact chain layout is allowed; it sets no rule for unrelated multi-column boards. Keep an explicitly requested layout intact. |
