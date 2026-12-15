# Invented source examples

Read when learning the source route or checking its installed environment. Run from the selected Map product root
with `npm ci --no-audit --no-fund` already completed. Node, an installed Chromium and loopback access are required;
read the [build-environment preflight](../../references/05-check/build-environment.md) before the first build. No new package or browser is installed by these examples.

- [Library flow](library-flow.puml): an explicit request for the Editorial style. Three action titles follow a loan from request to receipt.
- [Library C4](library-c4.puml): semantic + c4-reference-v1. Two containers share a system boundary. This is bounded
  C4 vocabulary, not canonical component containment, C4 certification or an inferred architecture.
- [Preparation](prepare.mjs) copies the chosen source and the actual installed Draw preview stub into a new directory.

```sh
node skills/locus-map/assets/examples/prepare.mjs library-flow .local/library-flow-input
node scripts/build-map.mjs --source .local/library-flow-input/library-flow.puml --out-dir .local/library-flow-build
```

Create `.local/` first if absent. Both named output directories must be new. Substitute `library-c4` in the path/name
occurrences for the C4 example. To retry, choose another build directory. Inspect `library-flow.png` and `check.json`;
`library-flow.locus-map.json` is editable in the Map viewer. Expected: three nodes, two directed relations, an intact
reader → desk → result path, English action titles for the loan, and `claims: "unverified"`. A warning remains a warning.

For installed Map, resolve this resource against `productRoot` from `locus-map doctor --json`, invoke preparation by
that absolute product path, and use `locus-map build` with the same flags from the target project.

These invented examples prove only their observed compilation/render/restore when actually run. They do not establish
source truth, viewer move/Save/reopen or independent reader understanding. Retain those checks separately.


## Reader walkthrough cases

Use these requests to check authoring guidance; they are not additional build gates.
Compare the actual composition with the request even when geometry checks pass.

| Request | Author route and reviewer check |
| --- | --- |
| All directions in adjacent columns on one canvas; experiments ordered downward, groups linked to side conclusions, originals on click | Source map with `--multi-screen` and original reading files. Retain all columns and complete series; inspect the last column, chronology, each shared conclusion and original-file access. A two-column paginated result fails. |
| Fixed slide or print size | Select a form readable at that size and inspect the delivered image there. Panning or Inspector-only required content cannot satisfy it. If it cannot fit, disclose the concrete conflict. |
| Explicit nested pages or a different reading order | Use supported topic links/pages or explicit placement; inspect requested boundaries and order. Do not force one canvas, TB or a common main path. `readingTree` has a fixed LR projection, so choose an ordinary graph if that conflicts. |
| Source grid needs a row beyond index 63 | Keep the schema limit; consider explicit placement within its bounds before proposing a split. Name the failing field and lost requirement if no admitted route fits. `--multi-screen` cannot expand the grid index range. |
| Ten sequential events with layout left open | Compare TB and a clearly ordered snake at the intended reading scale. A compact chain layout is allowed; it sets no rule for unrelated multi-column boards. Keep an explicitly requested layout intact. |
