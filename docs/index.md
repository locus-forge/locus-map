---
title: "Locus Map documentation"
type: index
status: active
description: "Route a reader or agent from its current task or symptom to the one section it needs"
updated: "2026-12-30T23:14:19Z"
source_commit: "21a0fe41024d"
update_event: "user_request"
context: "changes=L files=28"
---

# Locus Map documentation

These documents ship with the package and state how Map behaves. Find the row
for what you are about to do or what you see, and open only that section; it
links onward when more is needed. Setup and installation are in
[the repository README](../README.md). In a source checkout, the checks and
debugging guides live beside the tests (`tests/README.md`), and
[the documentation contract](AGENTS.md) holds the reading order for changing Map
and the rules for maintaining these documents.

## By task or symptom

| You are about to… or you see… | Open |
| --- | --- |
| Start one viewer with named project tabs or skip home configuration | [Start the local viewer](VIEWER-LAUNCH.md) |
| Open a saved `.locus-map.json` | [Open a saved document](LOCAL-DOCUMENT.md#open-a-saved-document) |
| Navigate between separately saved diagrams | [Open a project](LOCAL-DOCUMENT.md#open-a-project) |
| Save fails or reports a conflict | [What Save does](LOCAL-DOCUMENT.md#what-save-does) |
| Rebuild without losing the previous map | [Regeneration](LOCAL-DOCUMENT.md#regeneration-without-losing-the-previous-map) |
| The zoom centre jumps, the zoom percentage is stale, Fit or Readable frames wrongly | `tests/viewer/CAMERA.md` (source checkout only); the behavior is in [Zoom and framing](VIEWER.md#zoom-and-framing) |
| A new model or scene, a View/Edit reset, `onSceneChange` | [Component boundary](VIEWER.md#component-boundary) |
| A card or path behaves wrongly | [Interaction and persistence](VIEWER.md#interaction-and-persistence), [Directed path](VIEWER.md#directed-path) |
| Plan a viewer interaction or find the reason for a design choice | [Accepted viewer design decisions](decisions.md) |
| Connect canvases, fold a dependency tree or attach reading material | [Project links](LOCAL-DOCUMENT.md#open-a-project), [foldable trees](DIAGRAM-SOURCE.md#fold-an-authored-tree), [reading materials](DIAGRAM-SOURCE.md#package-reading-files-with-the-diagram), [inspector and materials](../skills/locus-map/references/inspector-and-materials.md), [library and series](../skills/locus-map/references/library-and-series.md) |
| Choose a diagram family or authoring route | [Capabilities registry](capabilities.json) |
| Attach notes to a standard PlantUML sequence, C4 container or class | [Named PlantUML bindings](PLANTUML-BINDINGS.md) |
| Build from `.mjs` or `.puml`; a build check fails | [Custom Draw scenes](DIAGRAM-SOURCE.md#custom-draw-scenes-draw-scene-v1), [Compile the Map document](PLANTUML-SOURCE.md#compile-the-map-document), [Checks and Inspector warnings](DIAGRAM-SOURCE.md#checks-and-inspector-warnings) |
| Build from accepted research | [Choose the authoring level](DSL-AUTHORING.md#choose-the-authoring-level) |
| Prepare a risk workshop or reconcile released notes | [Risk-storming](../skills/README.md#risk-storming), [register template](../skills/risk-storming/assets/register.md) |
| Frame the reader's question | [Define the reader's question](DIAGRAM-COMMUNICATION.md#1-define-the-readers-question) |
| Change a model field or evidence | [Model and IDs](MODEL-CONTRACT.md#model-and-ids) |
| Change view selection or navigation | [Admission, projection and navigation](VIEW-CHAIN.md#admission-projection-and-navigation) |
| A file is refused on open; change the portable format | [Admission order](BUNDLE-FORMAT.md#admission-order) |
| “Scene and model are out of sync.” | [Identity and drift](SCENE-ADAPTER.md#identity-and-drift) |
| Judge layout quality; zone a C4 map; author explicit positions | [Role-based C4 zoning](C4-AUTO-LAYOUT.md#role-based-spatial-zoning-for-c4), [Node-level acceptance metrics](C4-AUTO-LAYOUT.md#node-level-acceptance-metrics), [Explicit layout contract](EXPLICIT-LAYOUT.md#contract) |
| Retired compact component cards | [Legacy scope and compatibility](compact-component-cards.md#legacy-scope-and-compatibility) |
| A cited source changed | [Report and result semantics](FRESHNESS.md#report-and-result-semantics) |
| Bump a format version | [Version change rule](LANGUAGE-COMPATIBILITY.md#version-change-rule) |

## Pi workflow by phase

The coordinator prepares and checks a run; an executor inside a run reads only
the methods its assignment declares. Use these rows to prepare a run, change a
phase's method or diagnose its result. The phase codes are those of
[the phase table](PI-WORKFLOW.md#phases); the binding per-phase rules are in
[the phase contract](../skills/locus-map-research/references/stages.json).

| Phase or step | Open |
| --- | --- |
| Prepare or resume a run | [What is needed before launch](PI-WORKFLOW.md#what-is-needed-before-launch), then [Check and launch](PI-WORKFLOW.md#check-and-launch) |
| Request framing (`R0`) | [R0 in the research skill](../skills/locus-map-research/SKILL.md#r0--frame-the-request), [Define the reader's question](DIAGRAM-COMMUNICATION.md#1-define-the-readers-question) |
| Repository overview (`R1`) | [R1–R5 in the research skill](../skills/locus-map-research/SKILL.md#r1r5--research-the-mechanism), [Reading sources](PI-WORKFLOW.md#reading-sources) |
| Components and boundaries (`R2`) | [Establish the mechanism from actual owners and calls](../skills/locus-map-research/references/explanation-design.md#establish-the-mechanism-from-actual-owners-and-calls), [Nodes](MODEL-CONTRACT.md#nodes) |
| Questions and depth (`R3`) | [Phase rules](PI-WORKFLOW.md#phase-rules), [Define the reader's question](DIAGRAM-COMMUNICATION.md#1-define-the-readers-question) |
| Source dossiers (`R4`) | [Phase rules](PI-WORKFLOW.md#phase-rules), [Reading sources](PI-WORKFLOW.md#reading-sources), [Concrete explanation of a transfer](../skills/locus-map-research/references/explanation-design.md#concrete-explanation-of-a-transfer), [Evidence catalog](MODEL-CONTRACT.md#evidence-catalog) |
| Relations and scenarios (`R5`) | [Explain the nodes and relations](DIAGRAM-COMMUNICATION.md#4-explain-the-nodes-and-relations), [Concrete explanation of a transfer](../skills/locus-map-research/references/explanation-design.md#concrete-explanation-of-a-transfer), [Relation explanation](MODEL-CONTRACT.md#relation-explanation) |
| Views (`R6`) | [R6 in the research skill](../skills/locus-map-research/SKILL.md#r6--confirm-the-form-and-project-one-view), [Choose the form by comparison](../skills/locus-map-research/references/explanation-design.md#choose-the-form-by-comparison), [Sufficient set of views](VIEW-CHAIN.md#sufficient-set-of-views) |
| Independent acceptance (`R7`) | [R7 in the research skill](../skills/locus-map-research/SKILL.md#r7--independent-decision), [Independent reader-question check](DIAGRAM-COMMUNICATION.md#6-independent-reader-question-check-and-acceptance) |
| Build (`authorBuild`) | [Author module](DSL-AUTHORING.md#author-module), [Rebuilding within the author call](PI-WORKFLOW.md#rebuilding-within-the-author-call) |
| Reading and Assessment (`reader`, `assessor`) | [Reading and Assessment](PI-WORKFLOW.md#reading-and-assessment) |
| A phase returned `revise`, `blocked` or `no_progress` | [Responses and decisions](PI-WORKFLOW.md#responses-and-decisions), [Phase rules](PI-WORKFLOW.md#phase-rules) |
| Reuse or continue an earlier run | [Carry-over and continuation](PI-WORKFLOW.md#carry-over-and-continuation) |
| Accept a finished run | [Post-launch check and acceptance](PI-WORKFLOW.md#post-launch-check-and-acceptance) |
