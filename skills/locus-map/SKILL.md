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
[Compare compositions](references/02-choice/visual-composition.md). For an explicit style or notation use [named styles](references/02-choice/named-styles.md).
Plan [architecture titles and C4 layout](references/04-author/connected-diagram.md#technical-architecture-maps) from the graph.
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

## 3. Show the plan and settle the visual choice

Present the full scope before any sample. Separate what the excerpt shows from what the full map will add.
Follow the [component checkpoint](references/03-preview/component-checkpoint.md) outside Pi.
Run [preflight](references/05-check/build-environment.md) before the first build, including samples and delegated builds.

- An established form can use one choice. A checkpoint sample shows 2–4 elements of that form. Its size never limits the full diagram.
- For open or analytical work use `skills/locus-map-draft/SKILL.md` for 1–4 distinct templates per diagram. Honor explicit counts.
  Reuse an approved direction and slot design without a second approval of the same choice.

**Result** — record the selected form and approval or applicable skip reason. Wait when required. A sample leaves the full source, facts and reader understanding outstanding.

## 4. Trace the facts and author the complete diagram

[Verify the mechanism](references/04-author/grounding.md) against the full outline, including service coverage where relevant.
Use `facts.md` for source drafts or the independently reviewed packet for research. Revisit the form with the reader if it hides a required distinction.

Follow `docs/DIAGRAM-COMMUNICATION.md`, `docs/DIAGRAM-SOURCE.md` and [Draw authoring and versions](references/02-choice/draw-skill.md).
Read [direction rules](references/05-check/checks.md#main-reading-path-warnings) before layout. Use Draw's **Ordinary workflow cards** only for steps chosen as cards.
For card slots see `skills/locus-map-primitives/references/card-presentation.md`. Populate every part of the approved composition.
Follow [connections and Inspector](references/04-author/connected-diagram.md). Give every interactive node and arrow a useful explanation and supporting sources by default.
**Result** — a complete source with the first answer visible and the evidence attached. Preserve requested grouping, chronology, continuity and destinations.

## 5. Build and check the result

Run [preflight and delegation checks](references/05-check/build-environment.md) if still outstanding. Use one trusted input and a fresh build number under the topic's `artifacts/builds/`.
Choose the matching source command. Never combine research flags with `--source`.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.mjs --out-dir .locus-map/intake/artifacts/builds/1
```

Or use PlantUML with its preview stub.

```sh
"$MAP_BIN" build --source .locus-map/intake/intake.puml --out-dir .locus-map/intake/artifacts/builds/1
```

[Inspect PNG and check.json](references/05-check/checks.md) against the outline, `Must show` and request. Check warnings, Fit and each region at 100%.
For panning use `--multi-screen` with `build --source`. Repair geometry in the next build. Return disputed meaning to stage 4.
Check [publication](references/01-context/folder.md#updates) before replacing a document. Preserve manual edits and distinguish candidates from delivered files.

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
