---
title: "Documentation contract"
type: guide
status: active
updated: "2026-11-21T02:00:00Z"
description: "Read order for changing Map behavior and maintaining its documentation"
---

# Documentation contract

This directory is the maintained documentation root and ships in the npm
package. The
[repository development rules](https://github.com/locus-forge/locus-map/blob/dev/AGENTS.md) apply to a source checkout. Start with the [index](index.md), then
read the owner of the behavior you are changing. Keep instructions, service text, code comments and docs in
English; authored map content follows the user's requested language.

## Read order

| Kind of work | Read in order |
| --- | --- |
| Semantic model or evidence | [Model](MODEL-CONTRACT.md), then [compatibility](LANGUAGE-COMPATIBILITY.md). |
| Linked views or portable format | [Model](MODEL-CONTRACT.md), [view chain](VIEW-CHAIN.md), then [bundle](BUNDLE-FORMAT.md). |
| Viewer interaction design | [Accepted viewer design decisions](decisions.md), then the viewer contract linked by the applicable decision. |
| Scene, layout or cards | [Scene adapter](SCENE-ADAPTER.md), then [automatic layout](C4-AUTO-LAYOUT.md), [explicit layout](EXPLICIT-LAYOUT.md) or [component cards](compact-component-cards.md) for the affected surface. |
| Viewer, camera or local persistence | [Viewer component boundary](VIEWER.md#component-boundary) and [zoom and framing](VIEWER.md#zoom-and-framing), then [local document](LOCAL-DOCUMENT.md); read [bundle](BUNDLE-FORMAT.md) for persistence admission. For a camera fault, start with `tests/viewer/CAMERA.md` in a source checkout. |
| Source build or authoring | [Diagram source](DIAGRAM-SOURCE.md), [PlantUML integration](PLANTUML-SOURCE.md) to find the installed language owner, or [code authoring](DSL-AUTHORING.md) for the research route; then [communication](DIAGRAM-COMMUNICATION.md). |
| Pi research workflow | [Communication](DIAGRAM-COMMUNICATION.md), [Pi workflow](PI-WORKFLOW.md), then [code authoring](DSL-AUTHORING.md); the index routes a single phase. Read actual installed Locus/Pi APIs before editing a workflow. |
| Freshness | [Freshness API](FRESHNESS.md), then [model evidence](MODEL-CONTRACT.md#evidence-catalog). |
| Skill instructions under `skills/` | The owner document of each rule the skill states, found through the [index](index.md); skills link to owners instead of copying their rules. |

## Where text belongs

- A document here states behavior, contracts and how to use them. It may name
  the test that guards a contract.
- Procedures for running and judging checks, and debugging guides, live beside
  the tests in a source checkout, starting at `tests/README.md`. The package does
  not ship them, so refer to them by code path, not by a relative link.
- Agent workflow instructions live in `skills/` and the Pi workflow; repository
  rules live in the root `AGENTS.md`.
- Owner-only procedures, such as preparing an npm release, stay local: they are
  never committed, packaged or quoted here.

## Maintenance rules

- Update the owner document when its behavior or contract changes. Link to it
  from guides and skills instead of copying its rules. Check the source modules
  and real callers named by the document before describing current behavior.
- Keep the flat document paths stable. Do not move or rename documents merely
  to improve navigation. Ten documents are loaded in full by the Pi workflow
  (`scripts/lib/workflow/compact-methods.mjs`) and some of their headings are
  named in its instructions; editing them changes what a prepared run reads.
- Update the [index](index.md) when adding or removing a document or changing its
  topic owner or reading purpose. Every document must stay reachable from the
  index by links; a document in a new subdirectory may be listed by that
  directory's own index page.
- Update [the capabilities registry](capabilities.json) alongside changes to
  capabilities, routes, limits or applicable evidence. Its paths resolve from the
  explicit Map product/repository root. Keep available test coverage separate
  from observed Node/browser execution, native model-backed runs and independent
  reader trials; empty evidence lists remain empty without a suitable result.
  Draw owns its source language and source profiles; the registry links to their
  owner guide.
- Update incoming links when a heading changes. Heading anchors follow GitHub:
  rendered heading text is lowercased, punctuation is removed, spaces become
  hyphens, and duplicate anchors receive numeric suffixes. Inline code contributes
  its text. `npm test` checks local Markdown links and heading anchors in
  `README.md`, root `AGENTS.md`, `CONTRIBUTING.md`, `docs/`, `skills/` and the
  test guides, and checks the index for complete document coverage.
- Relative link targets must be repository files: tracked, or new and not
  ignored. The pre-push hook refuses untracked files, so a pushed commit links
  only to committed files and works in a clean clone. Do not link published docs to ignored tasks, reports, local
  settings, dependencies or generated output. Keep local execution evidence in
  ignored storage and state necessary public facts in the owning document.
- Preserve the difference between current contracts, proposals and historical
  measurements. Date historical comparisons and verify current behavior against
  source. Source identity and successful validation do not prove semantic truth.
- Run `npm run validate` after the final changes. Distinguish deterministic
  fixture checks from real model-backed workflow runs and browser acceptance.
