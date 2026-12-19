---
name: locus-map
description: "Create or revise an interactive Locus Map, Draw board or researched view. Organize pages in a space. Audit a service map against code or refresh it from Git changes."
---

# locus-map

Start new diagrams at 1. For existing maps, [audit, refresh from code or apply feedback](references/01-context/revise.md).
For Pi setup see [Pi handoff](references/04-author/pi-handoff.md). Inside Pi use only assigned methods. This skill grants no agent-launch authority.

From the target project, set `MAP_BIN=locus-map` or use [another executable](references/05-check/build-environment.md#select-the-cli).
Run `"$MAP_BIN" doctor --json`. Check `buildReady` and `viewReady` separately even on exit 2.
Markdown links here stay inside this skill. Resolve Map `docs/` and `skills/` paths from the reported `productRoot`. Resolve Draw guides from the `drawSkillPath` file URL.

## 1. Understand the question and the project

**Input** — the original request, target project and any supplied sketch or preferences.
Check `.locus-map/preferences.md` against the current request, which takes priority.
Read [only enough to orient](references/01-context/orientation.md). A README may suffice. For a technical question, identify the likely parts, state and one change across a boundary.
Save the verbatim request, `reader-question`, `audience`, `outputLanguage` and `Must show` in [handoff.md](assets/artifact-handoff.md) in the [diagram folder](references/01-context/folder.md).
For a space, [choose the library and organize its pages](references/01-context/folder.md#spaces-pages-and-hierarchy).
Preserve literal identifiers, spatial requirements and all repeated units. Pass the original frame unchanged to authorized delegates.
**Result** — a short working prompt and open questions. Keep inferred scope distinct from user requirements. Ask only about gaps that change the result.

## 2. Choose what the full diagram will explain

Use the working prompt and target surface. For [task maps](references/04-author/task-maps.md) start from the task data and requested composition.
Read [installed Draw](references/02-choice/draw-skill.md). Relative to that Draw URL, use `./references/explanations/index.md` before `./references/composition-types/index.md`.
[Compare compositions](references/02-choice/visual-composition.md) on the same question. Consult [named styles](references/02-choice/named-styles.md) for an explicit style or notation.
Check `docs/capabilities.json` and [select an admitted route](references/02-choice/selection.md). Keep explicit notation.
Explain limits and obtain agreement before substituting.

- **Source** — a `semantic` draft via namesake `.mjs` (custom `draw-scene-v1` or schema-v1), `.puml` or admitted `.map.json`. Default when sufficient.
- **Research** — verified claims, canonical component, sequence or decision, ArchiMate subset or independent author/reviewer/reader flow.
  Use `skills/locus-map-research/SKILL.md` and the [research order](references/authoring-order.md). Preserve R0–R7, S4–S9 and the assigned evidence boundaries.
- **Visual only** — an agreed standalone `.excalidraw` board without semantic Inspector or outgoing map links.
  Follow the [board route](references/02-choice/visual-composition.md#deliver-a-visual-only-board).

**Result** — record `View choice` and a full outline per canvas. Name the start, participants, important inputs, changes, outcomes and links where relevant.
For calls or branches, include the question to investigate, when to stop and what would change the proposed form.
State what the reader can explain with Inspector closed. For a space, name each page’s purpose, parent and links.

## 3. Plan the diagram and settle the visual choice

Present the full scope before any sample and separate what an excerpt omits.
Persist the [diagram plan](references/04-author/diagram-plan.md) in `artifacts/` ([plan.md](assets/artifact-plan.md)) with inventory, technical names, C4 role zoning, ASCII sketch and scale intent.
Follow the [component checkpoint](references/03-preview/component-checkpoint.md) outside Pi. Run [preflight](references/05-check/build-environment.md) before the first build.

- An established form needs one choice; a 2–4 element sample never limits the full diagram.
- For open work use `skills/locus-map-draft/SKILL.md` (1–4 templates; honor explicit counts). Reuse an approved form without re-approval.

**Result** — record the form, `Diagram plan` status and approval or skip reason. Wait when required.

## 4. Verify facts, review the plan and author the source

[Verify the mechanism](references/04-author/grounding.md) against the outline; record facts in `facts.md` (or the reviewed research packet).
Before writing or editing `.mjs`, update `artifacts/plan.md` with verified technical names, relations, role-based zones and zoomable ~5-wide scale (no forced grids),
then complete [Plan Review](references/04-author/diagram-plan.md#4-mandatory-plan-review-gate-before-writing-or-updating-mjs).

Follow `docs/DIAGRAM-COMMUNICATION.md`, `docs/DIAGRAM-SOURCE.md`, `docs/C4-AUTO-LAYOUT.md` and [Draw authoring](references/02-choice/draw-skill.md).
Check [direction rules](references/05-check/checks.md#main-reading-path-warnings) (C4 views need no straight main path).
Use Draw's **Ordinary workflow cards** only for card steps (`skills/locus-map-primitives/references/card-presentation.md`).
Follow [connections and Inspector](references/04-author/connected-diagram.md) with concrete names, action+object labels, details and sources.
**Result** — a complete source synced to `artifacts/plan.md` with visible first answers and attached evidence.

## 5. Build and check the result

Run [preflight](references/05-check/build-environment.md) if outstanding. Build into a fresh `artifacts/builds/<n>/`. Never combine research flags with `--source`.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.mjs --out-dir .locus-map/intake/artifacts/builds/1
```

Or PlantUML with its preview stub:

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.puml --out-dir .locus-map/intake/artifacts/builds/1
```

[Inspect PNG and check.json](references/05-check/checks.md) against `artifacts/plan.md`, `Must show` and the request at Fit and 100%.
Interactive builds are zoomable by default; use `--single-screen` only for fixed single-screen static exports.
Check [publication rules](references/01-context/folder.md#updates) before replacing any document; preserve manual edits.

## 6. Test interaction and hand off

Use `docs/VIEWER-LAUNCH.md` and `docs/LOCAL-DOCUMENT.md`. The npm package includes the viewer. In a checkout run `npm run build` once.

```sh
"$MAP_BIN" view
```

Reuse the project workspace on 8181. Open the private launch address locally. Never share or store it. For one isolated topic use `"$MAP_BIN" view <diagram>`.
Click real nodes and arrows, check explanations, sources, navigation and [Contents hierarchy](references/05-check/checks.md#verify-space-and-hierarchy-in-contents).
On a disposable copy move a bound unit, Save and reopen. Check semantic protection.
For research keep a fresh reader's first answers from the public map unchanged, then assess against the sealed key. Without a trial, report comprehension as untested.

Return the source, document, inspected PNG, report and README with a verified reopen command. Show the PNG inline where supported.
Give the revision, claims, warnings, agreed omissions and separate results for rendering, image, interaction and comprehension.
A source build stays `claims: "unverified"`. Human acceptance is separate. See [library examples](assets/examples/README.md).
