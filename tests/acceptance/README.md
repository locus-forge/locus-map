# Family acceptance scenarios

Run from the selected Map checkout:

```sh
npm ci --no-audit --no-fund
node scripts/check-installed-draw.mjs
npm run build
CHROMIUM_PATH=<installed-browser-executable> npm run test:acceptance -- --out-dir <new-evidence-directory>
```

Use the Node/npm versions documented in the repository README. Installation requires Git SSH read access to pinned Locus Draw and executes its prepare/build scripts. Install Chrome, Chromium or Edge separately on macOS/Linux. The existing browser resolver discovers supported installations; an invalid explicit `CHROMIUM_PATH` is an error. Once dependencies and browser are installed, the browser chain requires no network.

The output directory is mandatory, must be new, and resolves relative to the selected repository root. External directories are allowed. Inside the checkout the directory must be ignored by Git. Tracked path intersections and symlink aliases are rejected before build or browser startup. Existing output is never overwritten. No Locus task context is required.

`cases.json` is the single manifest for these six cases:

| Case | Route | Invented subject |
| --- | --- | --- |
| semantic-basic | source | Five-node club request with issuance and conditional refusal |
| component-basic | research | Six-node workshop with two owners and contained parts |
| sequence-basic | research | Three participants, four messages stored outside execution order |
| decision-basic | research | Five-node room choice with two guarded alternatives |
| component-large | research | Twelve-node workshop, two nesting levels and cross-owner handover |
| sequence-large | research | Six participants and sixteen messages, returns, condition and long text |

All stories are invented. R0–R7 packets are deterministic admission fixtures; their review-shaped fields do not establish independent research or a model-backed run. Sizes describe inputs, not quality thresholds. Sequence messages use unique `order` values; this is not a full UML execution model.

The coordinator calls the existing build-map CLI, checks route-owned receipts, independently compiles the authored model, opens the result with the real local viewer, opens a node card and checks its text, clicks Save, confirms the UI success message and reads the disk file. It closes the writable viewer and browser, then opens the saved document read-only in a new viewer and new browser profile at 1600×1000. Official Excalidraw restore and Draw scene admission are separate checks. No React internals or substitute rendering page are used.

Model comparison preserves every field and array order. Before layout only the chain's view layout and page geometry are excluded; after layout the complete built chain must survive Save and cold open. Semantic diffs identify the field, semantic identity, expected and observed values. This is neither pixel equality nor a reader comprehension trial. No numeric graph thresholds are added by these fixtures. Research metric receipts retain `not-configured` for empty threshold sets and `not-applicable` for sequence graph metrics; neither means a metric passed. Source-route status may remain draft and claims unverified even when rendering passes.

Five additional valid documents change a label, role, direction, component owner or message order. Each must build, load, restore and cold-open before the unchanged independent comparator rejects it. A separate scene-only label change has a refreshed scene manifest and must fail semantic admission in both loader and bound viewer before a URL is returned. An archive or browser error does not satisfy comparison sensitivity.

Each step in `report.json` and `report.md` has a `passed`, `failed` or `not-run` outcome. Case directories contain input snapshots/bindings, build outputs, stdout/stderr, screenshots, baseline/diffs and restore/inspection receipts. `runner.tap` records the direct Node runner. Exit 0 requires all six chains and all sensitivity controls; any missing evidence gives exit 1. Do not treat PNG existence, Node round trips or `test:browser` as acceptance.

Acceptance is excluded from `npm test`, `test:browser` and `validate` even with inherited `LOCUS_MAP_ACCEPTANCE=1`. The public acceptance command sets that opt-in only for its direct child Node runner. The deterministic suite tests coordinator refusal/classification boundaries without starting acceptance browsers.

Two clean-install evidence runs, registry updates, independent review, Code Quality, QA and owner acceptance belong to the integration stage. A development run alone does not establish repeatability or approval.
