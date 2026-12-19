---
title: "Handing work off to the Pi workflow"
type: reference
status: active
updated: "2026-11-09T00:20:00Z"
context: "workflow=locus-map-compact"
description: "Handing a map request to the locus-map-compact workflow and its acceptance boundaries"
---

# Handing work off to the Pi workflow

The user asks for a project map; the coordinator prepares the execution and parameters inside this same task. There is no need to separately ask the user to choose Pi or to collect its flags. A Pi map as a research subject does not by itself launch models.

First read the actual API of the installed Locus Pi and `docs/PI-WORKFLOW.md` relative to the product root; its phase table maps phase names to the codes used in logs and fields. Map uses `dataflow-v1`, native `agent()`, and a structured result. The handoff fields `reader-question`, `audience`, and `outputLanguage` preserve the question, audience, and language; launch uses the `language` field. Keep `scopeIn` as the declared included subject/source scope and `scopeOut` as explicit exclusions; Request framing returns both unchanged. Required visible dimensions come from the verbatim request and reader tasks within that scope, not from treating scope rows as labels. The shared rules are `docs/DIAGRAM-COMMUNICATION.md`.

The research packet and each phase result use `schemaVersion: 2`, and the method is `question-map-authoring-v2`. The workflow `locus-map-compact` has six model roles: `researchAuthor` performs Request framing through Views in single mode, or Request framing through Questions and depth plus synthesis in parallel mode; `researchUnitAuthor` performs each parallel Source dossiers unit, `sourceReviewer` performs Independent acceptance, `mapAuthor` performs Build, then `reader` and `assessor`. A launch input has `schemaVersion: 5` with `instructions.schemaVersion: 3` (historical inputs with version 2 keep the same rule and remain verifiable): exactly one view and empty links are checked at Views, at Independent acceptance, and before the build. The preparer refuses any other input before subject reads or writes.

Pass the preparer the base `inputValue`, `budget`, explicit additional `methodFiles`, and, on carry-over, the closed `reuse` choice; do not substitute ready-made imports. Obtain the final `{inputValue,budget}` pair through `scripts/prepare-locus-map-run.mjs`, and check the final generated source with the real Pi checker. Run the registered `workflow` tool with both fields and the chosen name. The installed Pi does not support `--launch-json`; `--input-json` does not pass the budget. The preparer does not install Pi and does not launch models.

The physical response is `{schemaVersion:2,proposal,decision}`. The `finish` command preserves the original proposal and a separately computed final reason; native replay repeats its computation. An arbitrary model marker does not replace admission.

Small path: Request framing through Views in one call, then Independent acceptance by a separate executor, then Build (the exact `.mjs` and the production `buildMap` in one call), then unchanged first answers in Reading, then a separate Assessment. The large path gives each Source dossiers unit its own `researchUnitAuthor` call. The preparer defaults an omitted unit selector to `openai-codex/gpt-6-luna:medium`; explicit selectors are preserved and validated. Earlier five-role v5 launch requests remain valid through preparation. Historical v4/v5 journal inputs without this role retain `researchAuthor` for their unit checks; new prepared inputs declare all six roles. All other model selections remain unchanged. Source reading returns bounded ranges of the exact revision; before geometry, Node checks the real completed native prefix and full source coverage. After the run, `scripts/verify-locus-map-workflow-run.mjs` repeats admission and checks the built file.

The reader receives only the public questions and the map, without the answer key and the research materials. The interactive surface cannot be replaced by JSON or PNG. The ordinary installed Pi SDK does not yet certify the completeness of the initial context: this gap remains `incomplete` even if the file is built. The structural form of evidence does not prove actual reading. The closed audit of reader tools rejects reading private inputs, bundle JSON, a free shell, or an unknown tool; such answers are unusable. This is a check of observed calls, not file isolation. The context and each surface have a separate result; physical calls and completed verified results are counted separately.

Distinguish the recorded workflow, the check by the real checker, deterministic tests with stubbed answers, real model execution, and independent reader acceptance. An unavailable capability does not become a passed check. Do not create fictitious receipts or a second model executor.

## Presentation and sources

Standard C4 diagrams use `c4-reference-v1` (`diagram-card-v1` nodes, `Person` actor and `Data Store` cylinder shapes, dashed boundaries, 4-slot card anatomy without module paths in `technology`, and optional `routing: "rounded"` / `boundaryCorners: "rounded"` when requested by the project). Process/scenario flows use `compact-b-scenario-candidate-v1` in `semantic`/`decision`. `compact-b-structure-v1` is retired (`PROFILE_RETIRED`; see `docs/compact-component-cards.md` for saved-bundle compatibility only) — do not select or fall back to it for C4 or non-C4 requests. Non-C4 requests select their diagram type, route (`--source` Draw composition vs admitted research profile such as scenario or ArchiMate), and style via `skills/locus-map/references/02-choice/draw-skill.md` and `selection.md`.

Before R6, record the requested notation, reference profile, role shapes, card field order, and project-specific geometry (such as rounded boundaries or connector bends) in `visualContract` when applicable. Check eligibility against the delivery route before R6; if a chosen Draw profile is source-only (for example `draw-scene-v1`, `editorial-v5`, or `c4-modern-v2`), report a route/profile conflict naming the profile and route instead of silently substituting another profile. Label any `--source` mockup explicitly as an unverified preview outside verified research output.

At R7 and S8, verify the selected presentation and reopened/exported image against those visual requirements (actor, store, boundary, card anatomy, requested corner/connector treatment). At S9, record what a reader can infer from the whole overview image separately from answers that required zoom or Inspector.

The ordinary path requires exactly one view and empty links; numeric limits do not prove readability.

The explanation method is `skills/locus-map-research/references/explanation-design.md`. The coordinator sets `delivery` and `sourceScope`; the Build executor reads the accepted `packet.projection`. Document copies are created before research through `--snapshot-documents`; the state of the original is reflected separately in `documentOrigins`.

## Project drawing preferences

The coordinator reads project preferences at intake. When they apply, pass the preferences file to the preparer
as an additional `methodFiles` entry with id `project-drawing-preferences`, its resolved path and
`duties: ["authorBuild"]`.

On revision, the coordinator follows [Revise a diagram from feedback](../01-context/revise.md) outside native duties.
Keep the original public diagram request verbatim in `inputValue.request`: Pi shows it to the blind reader.
Keep the user's correction in the sidecar even when it was the latest chat message. Pass an actionable
layout correction as a run-local method for `authorBuild`. For a disputed fact, send a question to the
research duties that must verify it from sources before independent review. Keep the raw history and
expected answers out of these methods; assign them to neither the reader nor the assessor.

## Handoff and opening

The coordinator maintains one `handoff.md` with links to the materials of each phase in the target project's local `.locus-map/<diagram>/artifacts/`. The number of physical calls, phases, or reader tasks does not set the number of diagrams. A new revision does not replace the user's previous file.

The Build executor does not open the viewer: in native execution, the reader separately calls `reader-start` before reading the surface. One build receipt is not enough to confirm the opening; record its observation separately.
