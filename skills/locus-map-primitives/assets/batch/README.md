# Trace an incoming batch

The [batch importer](run-batch.mjs) calls the [filter](accept-batch.mjs) and stores eligible rows. Run `node validation/run-batch.mjs` from either generated project to reproduce the comparison. Read it alongside the [protocol](protocol.md) and [four-row comparison](results.html). The [PlantUML intake](intake.puml) and its [JavaScript equivalent](sources.mjs) tell the same story on one canvas. The optional second canvas expands its validation rules.

From a project with Map installed, run the [example builder](build.mjs). Use two new directories to compare the source formats. Each invocation retains the input, the build artifacts, the reading materials and the [library manifest](locus-map.toml).

```sh
BIN="$(pwd)/node_modules/.bin/locus-map"
EXAMPLE="$(node -p "require('node:path').join(require('node:path').dirname(require.resolve('@locus-forge/locus-map/primitives-skill')), 'assets/batch/build.mjs')")"
node "$EXAMPLE" plantuml batch-puml
node "$EXAMPLE" javascript batch-js
"$BIN" view batch-puml/.locus-map/batch --source-root batch-puml
```

Open the printed address. Repeat with `batch-js` as both the project directory and original source root.

1. Follow **Incoming batch** → **Validate batch** → **Store unique rows**.
   Select **submits rows** to learn why all four rows reach the filter. Read the protocol on **Validate batch**.
   Click the line and caption of **sends first dated row per ID**. Both open the same note and comparison. Check which B row reaches storage and why.
   Each node and arrow on both maps has its own note and sources.
2. Open ↘ on the intermediate **Validate batch** card. Its second canvas explains the date and identity checks. The far-left context card takes you back to that step. Then hover or focus ↘ on **Store unique rows**. Its destination names **Validation rules** and **First eligible row per ID**. Open it. **Return to** leads to the store card. The fixed ↘ on **Checks used by batch intake** leads to **Validate batch**. Open the card-qualified detail address afresh and repeat both checks.
3. On **Validation rules**, collapse **Date check**. **Sample date supplied** disappears while **Identity checks** stays visible. Expand the branch. Edit shows all five nodes. Save and reopen a disposable copy to inspect the complete drawing.

The rules tree describes two sibling requirements. Its build reports `MAIN_PATH_MISSING` because there is no single execution sequence through those branches. Inspect the hierarchy at reading zoom.
