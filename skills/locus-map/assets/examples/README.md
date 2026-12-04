# Invented source examples

Read when learning the source route or checking its installed environment. Run from the selected Map product root
with `npm ci --no-audit --no-fund` already completed. Node, an installed Chromium and loopback access are required;
read the [build-environment preflight](../../references/build-environment.md) before the first build. No new package or browser is installed by these examples.

- [Library flow](library-flow.puml): semantic + editorial-v2. A reader requests a book; the desk records a receipt.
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
reader → desk → result path, Russian diagram text, and `claims: "unverified"`. A warning remains a warning.

For installed Map, resolve this resource against `productRoot` from `locus-map doctor --json`, invoke preparation by
that absolute product path, and use `locus-map build` with the same flags from the target project.

These invented examples prove only their observed compilation/render/restore when actually run. They do not establish
source truth, viewer move/Save/reopen or independent reader understanding. Retain those checks separately.
