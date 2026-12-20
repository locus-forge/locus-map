---
updated: "2026-10-24T21:40:25Z"
description: "Measurement of the built scene, separate file restore, and receipt v3"
---

# Research route: authoring order

For an installed Map, resolve Map-relative references from the `productRoot`
in `locus-map doctor --json`. Run the installed build and viewer from the
target project, and invoke auxiliary scripts by absolute product path.

This is the research route of the locus-map skill: the step order for a diagram whose claims must be verified
before it is built, and for component/sequence/decision families and the ArchiMate application subset.
[The main skill](../SKILL.md) covers the default loop from a trusted namesake `.mjs`, `.puml` or admitted
schema-v1 `.map.json` through build, inspection and repair. This page decides *when* each rule from
`docs/DIAGRAM-COMMUNICATION.md`, `docs/MODEL-CONTRACT.md` and the layout documents applies; it does not replace
them. Paths in backticks are relative to the product root. Before research, confirm the family/route chosen
through [selection](02-choice/selection.md); research preserves that question and checks the choice's applicability.

## Five phases and local storage

One run of the research route creates one diagram: one view and empty links. The codes R0–R7 and S4–S9 are the identifiers that admission and logs use for these phases.

| Phase | Transformation and result | Transition condition / return |
| --- | --- | --- |
| 1. Question — R0 | Request → frame, audience, surface, and directory | The explicit question is preserved; material uncertainty is clarified |
| 2. Mechanism — R1–R5 | Sources → facts, relations, gaps | Required evidence is available; a gap returns to the fact's owner |
| 3. Design — R6–R7 | Mechanism → one projection, tasks, thresholds | Independent R7 accepts the sources, frame, and sufficiency; otherwise an earlier R stage |
| 4. Build — S4–S8 | Accepted projection → .mjs, scene, portable file | Meaning, measurements, real save/restore, and viewing; meaning → R, geometry → S5 |
| 5. Comprehension — S9 | Public map → first answers and separate assessment | Comprehension confirmed or an explicit gap; the human's choice stays with them |

Results are recorded in one `handoff.md`: question/decisions, current phase, result/gap, check, and links.
authorBuild builds and saves; the coordinator opens the viewer separately. In native, the reader launches
its surface with a separate `reader-start` before reading. A build receipt by itself does not prove this opening.

Several phases may share a packet and a call. The diagram below marks phases with rect blocks but does not require five agents.

Use the [diagram folder rules](01-context/folder.md) to resolve the destination, including a named library when requested. The conventional project destination is `<repo>/.locus-map/<diagram>/`.
A different path explicitly set by the user takes priority. For a linked worktree, choose a permanent checkout
of the target project: the only materials must not disappear when the temporary worktree is removed.
In `artifacts/work/<run>/` save intermediate and failed attempts; the shared record stays in `artifacts/handoff.md`. This is not an automatically cleaned /tmp.
In `artifacts/result/<revision>/` save the new file, .mjs, accepted evidence/necessary snapshots, and the standard checks.
On revision, the coordinator [reads the diagram's feedback and records the checked outcome](01-context/revise.md).
The feedback file stays beside the delivered document (see `docs/LOCAL-DOCUMENT.md`).
Do not add universal input/output/result/event files on top of the native runtime. Keep its logs and absolute paths
in Pi's own run directory outside the diagram folder, chosen at the start; `handoff.md` links it. Do not silently
move already created materials.
The root `README.md` names the question, the selected revision, and the exact reopen command through Codex.
Historical maps are not migrated. A new generation gets a sibling revision under `artifacts/result/`; the previous
document with edits remains.
The viewer accepts an absolute path outside the checkout and reads the finished scene; an available product/dist is still required,
and a localhost URL is not a permanent link. A launcher and a shared library database/service are not required.

## Diagram of the five phases

The diagram explains the coordinator's work in Codex. The agent performs the phases using tools;
the viewer application itself does not research the repository and does not launch this process.

```mermaid
sequenceDiagram
    actor U as User
    participant A as Codex coordinator
    participant S as Sources and tools
    participant R as Independent reviewer
    participant F as .locus-map
    participant V as Viewer
    participant C as New reader
    participant J as Separate assessor
    rect rgb(235, 243, 255)
        Note over U,F: 1. Define the question
        U->>A: Build a diagram / project overview
        alt There is an explicit question
            A->>A: Saves it verbatim
        else Only a launch or a repository name
            A->>A: Declares a general overview as the initial frame
        end
        A->>F: Frame and directory in the shared handoff.md (R0)
    end
    rect rgb(240, 248, 235)
        Note over A,F: 2. Reconstruct the mechanism
        A->>S: Reads sources at the exact revision and real calls
        S-->>A: Inputs, actions, conditions, saved state
        A->>F: Packet with facts, relations, and gaps (R1–R5)
    end
    rect rgb(255, 246, 226)
        Note over A,F: 3. Design one diagram and check the meaning
        A->>A: Chooses the form, one view, empty links, tasks, and thresholds (R6)
        A->>R: Passes the frame, packet, and sources
        R->>S: Rechecks the facts and the answer's sufficiency
        R-->>A: Accepted / revise / gap (R7)
        Note over A,F: A rejection returns to the cause; the build waits for acceptance
        A->>F: Accepted projection and a separate sealed answer key
    end
    rect rgb(236, 244, 247)
        Note over A,V: 4. Build, save, and open
        A->>S: One .mjs → build --single-diagram (S4–S8)
        S->>F: New bundle, scene/PNG, measurement, and restore
        A->>V: Opens the actual file through Codex
        V->>F: Reads the saved scene without a new layout
    end
    rect rgb(247, 238, 252)
        Note over A,J: 5. Check comprehension and hand off
        A->>C: Only the public map and questions, without the answer key or research materials
        C->>V: Reads the map on the assigned surface
        C->>F: Unchanged first answers (S9)
        J->>F: Compares the answers with the separate key
        J-->>A: Comprehension confirmed / reason for revision
        A->>F: README: selected revision and reopening
        A-->>U: One diagram, check evidence, and remaining limitations
    end
```

In Pi, the same five phases map to the workflow executors listed in `docs/PI-WORKFLOW.md`: the research executor performs
R0–R6 in one `researchAuthor` call, or R0–R3 and `synthesis` on `researchAuthor` with separate R4 `units` on
`researchUnitAuthor` (default `openai-codex/gpt-6-luna:medium` from run preparation); `sourceReviewer` performs R7 and completes phase 3; `authorBuild`
builds and saves in phase 4. The coordinator opens the viewer separately; the native reader launches its surface through
`reader-start` before reading. `reader` and `assessor` check comprehension in phase 5.
Neither the five phases nor several check questions permit building several diagrams.

## Choose the mode

- **New diagram:** run the `locus-map-research` R0–R7 contract, then S4–S9 below.
- **Finished-diagram check:** for an existing saved document, run only S7–S8.
  Call the report a finished-diagram check, never a pass through this order.
- **Light route:** a small edit on accepted facts; see "Light route" below.

## Rules for every step

- Save the result and link in the research `handoff.md`: question and decisions, current phase, result or gap,
  check, and links to the packet, `.mjs`, `build.json` and their outputs.
  Use already existing machine artifacts; do not create a separate report for each step.
- The builder maintains the standard append-only `handoff.jsonl`; do not duplicate it by hand. Run the traceability measure (`scripts/measure-traceability.mjs`,
  also `npm run measure:traceability --`) with `--journal handoff.jsonl`: it refuses to run without the
  reader-tasks file and `thresholds.json`, appends a `build` event with its time at the first build, and appends an
  `order-violation` event and fails the run when either file changes after that build.
- Do not fix a comprehension or scale failure with waypoints, corridors or hand coordinates.
- The shared `handoff.md` names the current phase, the material decision, the check result, and the next step.
  Do not turn missing material into an empty successful report.

## Steps

### R0–R7. Research admission

- **Result:** one `ResearchPacket`: the original request, tasks sufficient for the question (at least one), source catalog, entities,
  research depth, facts, gaps, relations, and claims. A separate `packet.projection` defines the published
  meaning, texts, views, transitions, sealed answer key, coverage, and thresholds; an independent R7 accepts it on current evidence.
- **Read:** `skills/locus-map-research/SKILL.md` and its linked `references/stages.json`; do not copy the stages here.
- **Check:** `src/research/cli.mjs` admits every actual handoff. R7 separately accepts truth, the unchanged R0 frame,
  and the semantic sketch. The answer key remains separate from cold-reader tasks.
  Before the key is fixed, confirm that the chosen profile can express the required meaning and that it is
  enough for the question. The research catalog does not set the canvas composition, and selecting a family and profile
  does not replace the composition decision: R6 decides the composition in `placementIntent` (using
  [sequential chains and decision branches](02-choice/visual-composition.md#sequential-chains-and-decision-branches)
  where applicable) without rendering anything before independent R7 acceptance. The canvas keeps all requested visible content;
  only supporting details go to cards; a static image needs short atoms, and any rewording goes back through research
  and a new R7. Every material causal claim of the expected answer needs an explicit carrier on the canvas;
  checking the listed IDs alone is not enough. R7 also checks node count, label length, the recorded
  composition intent, and the sufficiency of the whole answer; it does not accept a Fit forecast.
  For a view with one main flow, R6 gives every canvas node one primary reading role by its purpose in the answer: entry (the source-backed user
  and the origin of the request; they may be one node), core (what the question is about), path (steps and
  integrations the main story passes through), result (what the story produces) or record (logs, journals and
  stored history that support the main story; a report or store that is itself an input, the core or a result
  keeps that role). Show the entry even in a component view; if the user or the request origin is unknown, record
  the gap and return to research rather than inventing an entry. R6 writes the role mapping in
  `projection.views[].placementIntent` and the reading order in `projection.views[].readingOrder`: start at the
  entry, visit the core and path in story order, then the results, and finally inspect records.
  `readingOrder` describes the reader's visit order. The main path ends at its
  outcome. Supporting records sit beside the stages they support. R7 checks the
  roles and the order against the sources. For independent series or another requested spatial model,
  use the same `placementIntent` and `readingOrder` fields to describe groups, axes and chronology
  without inventing a shared entry/core or replacing the requested reading order.
- **Return:** the diagnostic owner and stage named by admission; a `blocked` result never reaches authoring.

### S4. Author source and semantic compilation

- **Result:** one verified `map.mjs`; `scripts/build-map.mjs` creates `model.json`, `chain.json`, and the tasks.
  Nodes, relations, claims, view IDs, conditions, evidence, budgets, and transitions exactly match the accepted
  `packet.projection`. Excluded researched elements are kept in the packet but are not copied into the map model.
- **Read:** `docs/DSL-AUTHORING.md`, `docs/MODEL-CONTRACT.md`, `docs/VIEW-CHAIN.md`.
- **Check:** the ordinary `scripts/build-map.mjs --single-diagram` rejects a multi-view projection before the author code.
  The builder's semantic child process succeeds without invoking any `arrange` callback; the model and chain
  contracts accept the derived values; every trace is a connected directed path inside each listed view.
- **Return:** R2–R7 for changed research, or S4 for an author transcription error. Never patch generated JSON.

### S5. Placement

- **Result:** the composition intent in the shared record (intent → mechanism → constraint). Available mechanisms:
  - full author route: each accepted `semantic` or `decision` view has one deferred `arrange` callback using
    `layout.row`, `layout.column`, `layout.group`, and optional `layout.area`;
  - `component` and `sequence` omit `arrange`; their family layout owns containment and message geometry.
    Author-only `view.layout` may supply supported direction/lane/order, passes closed chain admission and
    remains in the phase snapshot. Participant lane/order is distinct from semantic message `edge.order`;
  - new authoring refuses rank (`NODE_RANK_IGNORED`) and explicit sequence direction
    (`SEQUENCE_DIRECTION_IGNORED`) with view paths. Existing saved documents retain runtime warnings;
  - retained saved-JSON routes may still use the existing hints and `nodeHints` contracts.

  Use `place: left|right` for an exterior side column (up to four cards per side).
  Side cards follow their partners vertically and cannot also use `row`, `below` or `rightOf`.
  Record any inexpressible intent as a gap. Verify side cards and links at
  reading scale. For explicit side columns, follow the relative Fit comparison
  in `docs/C4-AUTO-LAYOUT.md`: a drop above 20% requires owner acceptance, and an
  unavailable baseline leaves the comparison unverified.

  Preserve R6 spatial intent, including independent series without a common spine. For a guarded
  side exit in an explained or compact scenario decision, call `layout.directBranch(edgeId)` inside
  `arrange`. See “Direct decision branches” in `docs/DSL-AUTHORING.md`. Place the exit lower and to
  either side of its check. A blocked diagonal returns to placement. Leave a downward continuation
  on the spine. Equal options can fan out left and right at the same depth. The following
  role arrangement applies to a view with one main flow; it must not replace requested axes or grouping.
  Map the R6 reading roles to regions. The entry comes first in the reading direction (left column or top row);
  the core takes the center; path nodes sit between the entry and the core or around the core in story order;
  the outcome ends the main path. Locate supporting records beside the step they
  support and keep the entry visually distinct. The main path reads in one direction without backtracking.
  Use `layout.area` only for a real owner or a real group in the story. `component` keeps real containment (never
  move a record out of its owner for composition) and uses `view.layout` direction and `nodeHints` lane/order;
  `sequence` places participants with `nodeHints` lane/order and keeps `edge.order` for messages. Record what a
  family layout cannot place as a gap, and the role-to-region mapping as the composition intent.
- **Leaves, optionally:** `placements.json` (see "Placements format") for intents no hint carries, so that S7
  reports each one as met or unmet on the final coordinates. The model's own `place` hints are checked without it.
- **Check:** every accepted R6 placement intent maps to a composition operation or a recorded gap. For a single-flow view, every reading
  role has a region and supporting records do not open the story. Otherwise check the requested
  groups, chronology, conclusions and reading order. The semantic
  phase must not call layout, and the layout phase must not change semantic declarations.
- **Return:** R6 for the wrong view plan; S4 for a callback defect.

The current composition contract is in `src/authoring/excalidrawDsl.js` and `src/authoring/viewTree.js`; it does not replace R7. R6 and `.mjs` admit one sufficient view and a shared technical limit of 500 nodes per view; a chosen smaller budget is preserved. The scenario profile goes through the same path with its original roles and conditions. Readability is confirmed by a separate check.

### S6. Thresholds, then build

- **Leaves:** the accepted R6 `thresholds.json` with a closed exception list, plus the first `build` event in
  `handoff.jsonl`. `scripts/build-map.mjs` writes the pre-layout model/chain and calls
  `measure-traceability --begin-build` before its layout child process.
- **Check:** tasks and thresholds are accepted before the first computation and do not change to obtain success. Diagnostics belong to the same call that created the scene; an incomplete result fails. A threshold change returns to R6/R7 rather than relaxing an already failed attempt.
- **Return:** composition → S5; threshold decision → R6/R7. Do not fix comprehension with hand corridors.

### S7. Build and measure

- **Result:** the official `createScene` and the first `restore` produce one normalized snapshot S. From it come `scenes/`, the PNG, and `metrics.json`; for static delivery the PNG comes instead from the export snapshot P (S plus the reading guide), and the static text sizes are computed from P and the PNG scale; `layout-diagnostics.json` keeps the diagnostics of the same computation. There is no regeneration to measure an already built document.
- **Check:** semantic/decision/component metrics use the real text, points, bindings, and delivery window. The accepted numeric thresholds and exceptions are met. Sequence explicitly gets `not-applicable` for C4/graph metrics; it remains in the full semantic and file comparison. A threshold on an inapplicable metric fails. Measured views without configured thresholds explicitly show `not-configured` and `passed:null`; their metrics and the full comparison are required. Missing data is not replaced by zero or an empty success. Fit is measured here on the actual scene; a Fit forecast from R6/R7 is not evidence. For static delivery, the `staticDelivery` section of `metrics.json` measures the actual PNG, including the guide text size; graph metrics still measure the built scene.
  Inspect the [branch checks](05-check/checks.md) on the actual PNG at the requested size.
- **Return:** scale/text → R6; a path, fork, zigzag, or composition error → S5. A new computation may have different geometry; that is a separate candidate, not a loss on Save.

The ordinary `measure-traceability` remains a separate diagnostic CLI. Its `--compare-fresh` still rebuilds the same model/chain and strictly reports a difference, including the absence of comparable views. It does not serve as grounds for a new production confirmation of saving. A fresh component in this CLI discovers installed Chrome/Chromium/Edge (optional `CHROMIUM_PATH` override; invalid overrides fail without fallback); the Node skeleton for semantic/decision remains an estimate, not an image. The variant matrix is run separately when variants are requested.

### S8. Save and open

- **Result:** bundle v3, `restored-scenes/` read from disk and restored by the official browser, `saved-vs-built.json`, and `build.json` version 3. The exact sets of source scenes, diagnostics, PNG, and restored scenes match `chain.views`.
- **Read:** `docs/SCENE-ADAPTER.md`, `docs/BUNDLE-FORMAT.md`, `docs/DSL-AUTHORING.md`.
- **Check:** the full admissible image of each written/restored scene matches the separately saved source snapshot; the applicable metrics/trace are also checked. Numeric counters, semantic admission, or `passed:true` alone are not enough. `verifyMapOutput` rereads the actual artifacts, reconciles tasks/thresholds with the accepted packet, and recomputes the result with the shared measurer without a new layout. The old receipt2 is available for manual historical reading and does not receive a new confirmation.
- **Failure:** no successful directory appears, and staging is cleaned up. Before the run, the coordinator assigns local stdout/stderr files; they retain the stage, view, and values of the failed threshold or the differing fields. Do not repeat the same build to recover vanished diagnostics. The next fix works from the same actual scene and conflict pairs; saved negative material is never called a verified result.
- **Return:** geometry → S5; an author module error → S4; meaning → R2–R7. Check Fit and reading zoom separately. On each troublesome fork, selecting
  the line and the caption must open the same transition after restore.

To check a document that was already edited by hand, assess its current scene and the actual Save/Open. Do not attribute to it equality with a historical build or a new confirmation of build provenance. A full production build discovers installed Chrome/Chromium/Edge; `--chromium` (API: `chromiumPath`) overrides nonempty `CHROMIUM_PATH`, then discovery. Relative overrides start at the current working directory; invalid overrides fail without fallback. No browser is downloaded and no estimate replaces it. `build.json.browser` records source/product/version/portable location without a user path; schemaVersion stays 3. The separate research Pi workflow still requires explicit `chromiumPath`.

### S9. Reader and owner

- **Leaves:** `qa/reader-check.md`. An independent reader answers the reader tasks on the delivered image at the
  delivered scale, without the author's tour; then the owner gate.
- **Check:** first answers identify the current built document and observed delivery surface, actual canvas dimensions and zoom. Use enlarged images only afterward for diagnosis. Missing delivered-scale evidence remains unverified. A separate assessor compares those immutable answers with the private R5 answer key; the reader never receives that key. For a disputed fork, ask the reader to identify the source, condition and destination before giving hints.
  Count the reader's
  incorrect extra claims separately from the key score; each one is a failure routed below. For static delivery,
  the title and reader question are visible on the delivery surface: with `static-images` in the delivery contract,
  the builder adds them and the legend to the PNG; check them on the real image at the delivered scale.
  For a single-flow view, the reader retells the story from entry to result and names the core.
  Otherwise the reader identifies the requested groups, order and conclusions without being told.
- **Return:** record the stage, cause, fix and check. A wrong fact → R2–R7; scale or long text → R6; correct
  meaning hidden by placement or one failed trace → S5; another comprehension failure → R6; a profile limit → an
  honest alternative for the user. Two failed reader rounds cap one approach: revisit the cause and take the next
  approach within the user's authorization, or stop for an owner decision. An archived rejection does not replace
  readiness; do not rebuild without a fix.

## Light route

- **When:** an edit to one view of at most eight cards, on an unchanged accepted packet and `.mjs` author source.
- **Result:** a link to the unchanged accepted R7 in the shared record, then S4–S8 in full.
  Check the changed readability; recheck comprehension if its conditions are affected.
- **Completion:** S4–S8 establish the technical result, not reader acceptance. Any claim that the
  changed map is understandable requires the applicable independent S9 reader check and owner gate.
  If the task ends at a technical result, state that limit explicitly and leave reader acceptance unverified.
  Reuse earlier reader evidence only with an explanation of its applicability to the actual delivered
  result. A new layout, text or reading scale requires applicable S9 evidence; an old PASS alone cannot
  accept the refinement. Use S9 above, not a separate acceptance route.
- **Skips:** the material reason in the shared record, without a second log.
- **Returns:** at most one per step, then an owner decision.

## Author heuristics

These are heuristics, not thresholds:
- up to 10 cards and up to 1.3 relations per card in a detailed view;
- canvas labels up to 24 characters;
- predict Fit before building;
- when measurement fails, revisit the abstraction, text, or composition; do not split the view automatically.
  A material limit of one scene requires a concrete user decision, not silent removal of meaning.

Exceed them only when the measure and the view's question show the result stays readable.

## File formats

The measure reads these files. Do not add fields; metric names are the ones the measure reports.

### Reader tasks format

```json
{
  "schemaVersion": 1,
  "tasks": [
    {
      "id": "input-to-store",
      "kind": "trace",
      "question": "Как вход попадает в хранилище?",
      "views": ["request-sequence"],
      "edges": ["message-api", "message-store"]
    },
    {
      "id": "storage-role",
      "kind": "distinction",
      "question": "Чем приём запроса отличается от хранения?"
    }
  ]
}
```

A `trace` lists edge IDs in reading order; each edge starts where the previous one ends, inside every listed view.

### Thresholds format

```json
{
  "schemaVersion": 1,
  "views": {
    "request-sequence": { "crossingPairs": 2, "forks": 0, "trace.input-to-store.crossings": 2 },
    "support-map": { "reversals": 0 }
  },
  "exceptions": [
    { "view": "support-map", "edge": "message-store", "metric": "reversals", "limit": 1,
      "reason": "An admitted backward segment; the path is checked separately." }
  ]
}
```

`views` maps a view ID to the maximum allowed value of each metric; `trace.<taskId>.<name>` limits one reader
task. An exception names one edge, relaxes a threshold that exists for its view, and states why; only per-edge
metrics take exceptions. `node scripts/measure-traceability.mjs --help` lists every metric name.

### Placements format

```json
{
  "schemaVersion": 1,
  "placements": [
    { "view": "request-sequence", "node": "actor", "place": "left" }
  ]
}
```

`place` is `top`, `bottom`, `left` or `right`. `top` and `bottom` are met when no other card lies wholly above
(below) the node. `left` and `right` mean an outer column: the node lies wholly left (right) of every card that is
not itself placed on the same side.

## Limits of the evidence

The journal proves order only as far as event and file times go; it does not resist deliberate forgery. The
machine checks neither comprehension nor whether the paraphrase kept the user's question. Trace counters only
approximate how fast and accurately a reader follows a path. S3 and S9 reviewers confirm the rest, and S9 is the
only live-reader check.

The application-subset profile follows this same order: source-backed entity/fact/relation grounds in R2–R5,
explicit notation and consistent profile in the R6 projection, independent R7, ordinary packet-derived author and native adapter.
Migrations reopen affected stages; never patch generated bundles to apply notation. Exact fields
and compatibility are defined in `docs/MODEL-CONTRACT.md` (ArchiMate application subset v1 section).
