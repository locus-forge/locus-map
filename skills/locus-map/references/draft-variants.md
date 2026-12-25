# Draft variants for open visual forms

Skip variants when the form is already settled (standard C4, direct code workflows, `--tasks-dir` task lists, or revisions).
Create **2–3 variants** (or an explicit requested count) only when the user asks for options or the visual structure is open,
such as experiment catalogs, multi-axis comparisons, taxonomies, or research overviews.

## Contrast structure, not palette

Use the same reader question, reader language, and real source slice while varying reading mechanics:

- **Hierarchies:** contrast `layout.horizontalTree` (`open-leaf`) against `layout.wbsTree` columns.
- **Code/directory tours:** `layout.windowFrame` + `layout.indentedTree` + `layout.calloutRail`.
- **Analytical comparisons:** calm white `nodeCard` / `insetPanel` + `keyValueRow` / `segmentBar` layouts without synthetic flow arrows.

Use empty role labels only if the user explicitly asks for a content-free style skeleton. Never invent metrics or cite `drafts/`.

## Isolated `drafts/<variant>/` layout

Place each candidate in `.locus-map/<topic>/drafts/<variant>/<variant>.mjs` (never `draft.mjs` or `artifacts/`). Library scans list them as **DRAFT** rows.

- **Solo (default):** write and build the 2–3 `<variant>.mjs` modules sequentially yourself.
- **Authorized parallel workers:** assign each worker **one** self-contained file `.locus-map/<topic>/drafts/<variant>/<variant>.mjs`.
  Workers write **only** that single `<variant>.mjs` file — no helper files, no builds, no `:8181` viewer calls, and no edits to the root topic or shared configs.
- **Coordinator build:** inspect worker modules before executing them, build every variant into `"$tmp"`, inspect PNGs and `check.json`, refresh `:8181` in the built-in browser, and show the PNGs with a short trade-off table:

```sh
tmp="$(mktemp -d)"
for v in tree-rail matrix-cards; do
  "$MAP_BIN" build --source ".locus-map/experiments/drafts/$v/$v.mjs" --out-dir "$tmp/$v"
done
```

## Direct promotion and safe cleanup

1. Adapt the chosen `<variant>.mjs` renderer **directly** into `.locus-map/<topic>/<topic>.mjs` (`id: "<topic>"`) with full source coverage, `details`, `materials`, `sources`, and links.
2. Build `.locus-map/<topic>/<topic>.mjs` into `"$tmp/final"` and verify PNGs, `check.json`, and `:8181` clicks.
3. On `publication: "candidate"`, preserve `"$tmp"` and your `drafts/<variant>/` folders, show the PNG, and report both `currentBundlePath` and `candidateBundlePath` for the owner's decision.
   Only after `publication: "published"` (or owner-approved replacement), show the final PNG and delete `"$tmp"` plus **only** the `drafts/<variant>/` folders you created.
