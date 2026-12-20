---
name: locus-map
description: "Create or revise one interactive Locus Map or a related series. Plan pages, choose a Draw board or a researched view, audit a map against code or refresh it from Git."
---

# locus-map

You are the map author. Give the reader a visible answer and a way to inspect its sources. Keep the original request in scope through delivery.

- **New map or series** — start at 1. For [task maps](references/04-author/task-maps.md), use the task data and its build route.
- **Audit, Git refresh or feedback** — [check the existing map](references/01-context/revise.md) first. An audit ends with findings. For edits resume at the first affected step.
- **One operation** — for files, links, trees or reading material consult the authoring reference at `skills/locus-map-primitives/SKILL.md`. A how-to question can end there.
- **Pi** — see [Pi handoff](references/04-author/pi-handoff.md). Inside Pi follow only assigned duties. This skill grants no agent-launch authority.

From the project set `MAP_BIN=locus-map` or [select the CLI](references/05-check/build-environment.md#select-the-cli).
Run `"$MAP_BIN" doctor --json` and `"$MAP_BIN" settings --json`; check `buildReady` and `viewReady` even on exit 2.
Resolve `docs/`/`skills/` from `productRoot` and Draw guides from `drawSkillPath`.

## 1. Define the request and the pages

1. **Frame** — [orient yourself](references/01-context/orientation.md). The request overrides `.locus-map/preferences.md`.
   Check [inspector descriptions](references/04-author/inspector-descriptions.md); ask only about gaps that change the answer.
2. **Record** — in the [handoff](assets/artifact-handoff.md) in the [diagram folder](references/01-context/folder.md), keep the verbatim request, `reader-question`, `audience` and `outputLanguage`.
   Preserve identifiers, repeated units and spatial constraints in `Must show`. Keep the unchanged frame with the author.
3. **Series** — [plan the pages together](references/01-context/series.md). Name each page’s purpose, parent, dependencies and links. Choose one full page to test the shared decisions first.

## 2. Choose what the full diagram will explain

1. **Choose the form** — read [installed Draw](references/02-choice/draw-skill.md), then `./references/explanations/index.md` before `./references/composition-types/index.md`.
   [Choose a composition](references/02-choice/visual-composition.md) within the selected family.
   Preserve [named styles](references/02-choice/named-styles.md) and explicit notation. Get agreement before substitution.
   For [technical titles and C4 layout](references/04-author/connected-diagram.md#technical-architecture-maps), start with the relationships.
2. **Select the route** — check `docs/capabilities.json` and [selection](references/02-choice/selection.md). Record `View choice` and proposed coverage.
   State what the reader can explain with Inspector closed. For calls or branches, name the question, stopping condition and evidence that would change the form.
3. **Check the sample requirement** — run [preflight](references/05-check/build-environment.md) before any build.
   Follow the [component checkpoint](references/03-preview/component-checkpoint.md). Record approval or a valid skip reason.
   For open choices use `skills/locus-map-draft/SKILL.md`. Give sketch workers its field-only brief. Approval selects the design.

For an agreed visual-only `.excalidraw` without Inspector or map links, [finish through Draw](references/02-choice/visual-composition.md#deliver-a-visual-only-board).

## 3. Check the facts

Before layout, show the [full breakdown](references/04-author/grounding.md#show-the-full-breakdown) separately from the sketch.
Derive it from the request and sources. Give the full author this coverage, independent of sample counts.

- **Source** — for a `semantic` draft, [trace the mechanism](references/04-author/grounding.md) against the full outline. Record sources and gaps in `facts.md`. Continue to 4.
- **Research** — for verified claims, canonical component, sequence or decision families, the supported ArchiMate subset or independent review, use `skills/locus-map-research/SKILL.md`.
  Follow the [research order](references/authoring-order.md) from R0–R7 through S4–S9. Settle composition at R6 without rendering before R7; keep drafts out of R1–R5.
  Outside Pi, supply `chosen-direction.md` only at R6. In Pi restrict layout guidance to `authorBuild` after R7.
  A rejection returns to its cause. After independent R7 acceptance go directly to 5 using the accepted projection.

## 4. Review the source plan

Before writing or revising the full source, [check the diagram plan](references/04-author/diagram-plan.md) against the request and sources.
Record the decision in the handoff. Return a missing distinction to 2 and a disputed fact to 3. For a layout-only fix reuse the unaffected decisions.

## 5. Build and check the result

1. **Author** — follow `docs/DIAGRAM-COMMUNICATION.md` and `docs/DIAGRAM-SOURCE.md`. Use [direction rules](references/05-check/checks.md#main-reading-path-warnings) before placement.
   For card steps only use Draw’s **Ordinary workflow cards**. Look up card fields in `skills/locus-map-primitives/references/card-presentation.md`.
   Keep the approved composition. Bind [descriptions](references/04-author/inspector-descriptions.md)
   and [sources](references/04-author/connected-diagram.md) to nodes and arrows. For research use S4–S8.
2. **Build** — for a source draft use one trusted input. Create `artifacts/builds/` first and choose a fresh build number. Never combine `--source` with research flags.
   Use a namesake `.mjs` (custom `draw-scene-v1` or schema-v1), an admitted `.map.json` or PlantUML with its preview stub.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.mjs --out-dir .locus-map/intake/artifacts/builds/1
```

Alternatively, run the PlantUML build.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.puml --out-dir .locus-map/intake/artifacts/builds/1
```

3. **Inspect** — [read the PNG and report](references/05-check/checks.md). Check Fit and 100% reading scale. Trace each fork by line and label.
   Compare the built map with the full breakdown.
   Use `--single-screen` for an explicit fixed export. Fix geometry here.
   Protect manual edits under the [replacement rules](references/01-context/folder.md#updates). A candidate is separate from the delivered document.

## 6. Test the complete page

Open the project workspace on 8181 per `docs/VIEWER-LAUNCH.md`. In a checkout run `npm run build` once. Keep the launch address private.

```sh
"$MAP_BIN" view
```

Trace the answer, click a node and an arrow, and open their sources. On a disposable copy move a bound unit, Save and reopen. Check semantic protection.
For research keep the fresh reader’s first answers unchanged for S9. A meaning change returns to research and fresh independent review.

For a series, check the first full page before repeating shared choices. [Resume the series](references/01-context/series.md#continue-after-a-page) at 2 for each ready page.

## 7. Deliver the requested set

Check `Must show`, [Contents and links](references/05-check/checks.md#verify-space-and-hierarchy-in-contents). Fix broken navigation and repeat checks.
Return source, document, PNG, report and README with reopen command. Show the PNG inline where supported.
List revision, warnings, gaps and separate render/image/interaction/comprehension results; source builds stay `claims: "unverified"`.
Human acceptance is separate.

## Example

For a lending overview and a refusal flow, [outline both pages](references/01-context/series.md#lending-service-example).
Check the full [C4 example](assets/examples/README.md#check-a-c4-view-with-two-callers) first. Only the intake component writes the ledger.
Reuse that name in the flow. Check the refusal branch against its own source.
