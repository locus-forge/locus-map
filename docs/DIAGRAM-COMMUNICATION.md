---
updated: "2027-01-01T22:22:22Z"
source_commit: "8424896b80e2"
update_event: "user_request"
context: "changes=L files=19 task=T-58"
description: "Question coverage, form comparison and shared authoring boundaries"
---

# Diagram communication contract

This is the shared authoring and acceptance contract for `skills/locus-map/SKILL.md` and the existing
`.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs` agent prompts. It adds communication discipline to the
current model and official Excalidraw renderer, not a new schema, C4 engine, textual DSL or workflow executor.
The original Task, model contract, source evidence and authorization remain authoritative.

In the opt-in **research route**, apply
[explanation through a graph](../skills/locus-map-research/references/explanation-design.md)
within the existing R0–R7 and S4–S9. Ordinary **source-route** authoring follows the reader rules
in this document (one question, clear roles, deletion, form choice) without reading
`skills/locus-map-research/` materials.

## Two authoring routes

The default **source route** builds one diagram from a Draw scene or card source (`.mjs`, `.puml` or `.map.json`,
see [source layouts](DIAGRAM-SOURCE.md#choosing-a-source-layout)) and always produces a draft (`status: "draft"`,
`claims: "unverified"`). Sections 1, 3, 4 and 5 apply to it, though the compiler fills the underlying semantic model:
for card sources, `title`/`question` map to `model.title`/`model.description`; node `kind` selects `node.kind` and
`technical.type`; `body` becomes `technical.responsibility`; `technology`, `tag` and `external` map to matching
`technical` fields; `details` map to `node.body`/`edge.body`; `condition` maps to `edge.condition`; root `language`
sets `technical.language`; and the profile sets the presentation marker. Section 5's closed palette and
"Existing-field presentation convention" apply only to direct semantic-model documents; in card sources the profile
owns colours and shapes. Card sources can supply `page.legend` for the [Viewer key](VIEWER.md#single-vertical-legend).
In a custom `draw-scene-v1` map, draw any needed key in the scene. Check the actual export for standalone use.
In the source route, gather facts directly from sources,
author `<topic>.mjs` (`draw-scene-v1` or a card profile), build with `locus-map build --source`, inspect the result,
and never report a draft as verified. Because `condition` stays in the Inspector, show any behaviour-changing guard on
the canvas too (in the label or a page note). Keep overview and entry pages legible at initial Fit in a `1280×800`
desktop Viewer with `Contents` open (`996×718` canvas, checked via `--overview`, `overview: true`, or library
`main/main.mjs` and `locus-map.toml` `entry`/`parent` targets) while keeping genuine branching process and detail maps
scrollable at `100%` scale ([ADR-008](adr/ADR-008-2026-12-10-draw-scene-interactive-maps/ADR-008-2026-12-10-draw-scene-interactive-maps.md)).
Never compensate for an oversized unreadable diagram by wrapping cropped regions of one giant image in multi-tab HTML
reports or CSS zoom viewports; decompose dense subsystems into a readable overview plus linked child views or topics,
proposing any overview/detail split to the user instead of making it unilaterally.

The opt-in **research route** adds section 2's independent acceptance gate, section 6's reader check, and the
R0–R7/S4–S9 order. Use it when the user explicitly requests a verified model or diagram, a canonical `component`,
`sequence` or `decision` view family (model-enforced containment, total message order, or decision family), or the
ArchiMate application subset. Ordinary branching flows and sequence drawings are allowed on `draw-scene-v1` in the
source route as drafts (`claims: "unverified"`).

The route selects how claims are established, not what the diagram shows. Within its supported forms either route may depict
this authoring or research process without executing it; an instruction not to run a workflow does not
exclude that workflow as the subject. In both routes the diagram keeps what the request asks the reader to see;
deletion and node budgets apply to the rest. Dropping a requested item, merging individually requested steps or
replacing the subject is a substantial narrowing and, like a split, needs the user's decision.

## 1. Define the reader's question

Record the question, intended audience, output language, view type, included/excluded scope and arrow convention
before choosing nodes. Each view answers one visible question. Put its type/scope in `model.title` and a
concise question, scope, arrow convention and visual key in `model.description`; verify they are readable in the
actual scene and requested image exports. Do not create fake semantic nodes for titles or legends.

Keep these distinct:
- Static structure: what responsibilities exist, what owns what, and which components depend on each other.
  The `component` family enforces containment; it does not automatically make a view C4 level 3.
- Runtime scenario: how named participants complete one concrete interaction. Use `sequence` for a sourced total
  message order. A guarded runtime flow may use `decision` with ordered `sequence` edges only on its actual ordered
  segment; never invent a total order across alternatives. Label the trigger, result and relevant failure/guard.
  Position is not execution, and neither form supplies concurrent fragments or proves exhaustive outcomes.
- Authoring/review process: how work is produced, reviewed and branched. Use explicit decision guards;
  this is neither the application's runtime nor an architecture decision record.

For Locus Map, useful separate questions are: “What makes up the Locus Map browser editor?”,
“How does model.json become a validated bundle?” and “When is an authored diagram accepted or returned for correction?”.
These are examples of the domain, not evidence of a native Pi run. A general dependency graph does not replace the concrete scenario
of the second question. An ordinary run answers one question (using one view by default, or a linked `overview → child` chain when needed for overview readability); do not create these separate examples as an unrequested set.

## 2. Accept a Narrative Decision before graph generation

Honor the requested reading direction and the view family's convention. Prefer left-to-right for dependency trees when that makes parent-to-child paths easy to trace. For an ordinary directed flow with orientation open, begin top-down. Check the actual fork at reading zoom before keeping the direction.

For an ordered chain of wide cards, prefer a single top-to-bottom column. A wrapped path that reverses direction on each row
is an option only for a single unbranched chain. Use the relationships and available reading space to decide whether to wrap.
For successive decisions, keep the continuation moving down and separate each exit beside its own decision.
Prefer a direct diagonal for an offset outcome with a clear path. Preserve the conditions, priority and any return paths.
Check that the selected step and its continuation are visible together at reading zoom with the Inspector open.

For local task maps, keep all selected records on one pannable canvas. Put an epic above its subtasks, keep a prerequisite above its dependent where the source graph permits, and stack unrelated wide cards vertically. Status belongs on the card. Use gently curved connectors: offset the attachment points or control points of aligned steps, and separate branches at a shared parent. Check the painted curve, arrowhead and its clearance from neighboring cards. Include selected archived endpoints with their real links. Check a branch, the final archived card and the initial reading zoom. See [local task sources](VIEWER-LAUNCH.md#open-a-projects-local-tasks) for viewer behavior.

For a repository-backed diagram, the sole architecture author first writes a disposable ASCII **Narrative
Decision**. It is the reviewable answer to the reader's question before coordinates or renderer constraints can
distort it. It records:

- the question, audience, view plan (one view by default, or an `overview → child` chain when decomposed) and arrow convention;
- the chosen form and composition with the reason, and each real alternative rejected with what it would hide;
- one system boundary, what stays outside it, confirmed initiators and explicitly labelled role assumptions;
- the structural overview's primary path, alternatives, material guards, persisted handoffs and outcomes;
- focused scenario outlines when order matters; and
- a mapping from every element, relationship and guard to stable canonical IDs, pinned evidence and unknowns.

An independent source reviewer reopens the pinned sources and chooses `accept`, `revise` or `blocked`. One
correction returns to the same author. No model, layout, scene or image generation may begin before acceptance.
After acceptance, the graph author keeps the projection and changes only geometry. Default to one readable view with
empty links; when a dense subsystem would exceed overview readability and delivery permits navigation or static-images,
decompose one canonical model into an acyclic reachable `overview → child` view chain (1–32 views) rather than adding
unmotivated detail views. Choose an abstraction and a form that answer the whole question.
When more than one supported form or composition could answer it, compare them by which requested items each shows,
hides or loses; keep an explicitly requested type and compare compositions within it. No number of alternatives is
required and none is rendered for the comparison. A substantial narrowing requires the user's decision.
Do not mix system and component levels with temporal order
in a flat graph. A spatial boundary expresses ownership; it is not an interaction participant or a branching point.

The ASCII artifact is review evidence, not a persisted product DSL, semantic source or renderer input. In the full
research-to-build route, `.mjs` is the authored source and generated `model.json` is the canonical persisted
semantic projection. A complete view can extend beyond the viewport. At Fit, locate the entry, main direction
and exits. At reading zoom, follow the conditions through the whole canvas, scrolling as needed.
When the requested output has fixed dimensions, check the full explanation at that size.
If the reading order is unclear, revisit the sketch or grouping before adjusting individual arrows.

The step order around this decision — reader tasks before nodes, placement hints and thresholds before the first
build, measurement, the reader check and each return point — belongs to
[the research skill](../skills/locus-map-research/SKILL.md) and [the Pi workflow](PI-WORKFLOW.md).

## 3. Preserve one authored language

Pass `outputLanguage` and `audience` explicitly in the assignment to the author and to each process stage. These are assignment fields,
not model properties. Create explanations, labels, cards, examples, and reader questions in the language the
user asked for; without an explicit choice, use the language of the request. The language of the interface and of previously saved documents
does not change because of this. Record a justified assumption about the audience; clarify only an ambiguity
that changes the result. Keep the selected language and audience through research, authoring, and corrections.

Write titles, labels, card explanation, conditions, captions, key and reports consistently. Preserve stable IDs,
metadata keys, repository/file paths, hashes, commands, API names, technology/product names and machine role
tokens exactly. Do not silently translate an API identity. Viewer chrome is separate from authored copy: verify
its actual language and disclose an unsupported UI translation rather than inventing locale fields.

## 4. Explain the nodes and relations

Choose the workflow layout from the actual handoffs. When the chosen form uses cards,
follow **Ordinary workflow cards** in the installed Draw skill for visible content and wording.
The technical field guidance below applies
to architecture and evidence-backed component descriptions. An available field
does not require another visible row in a process diagram.

Use existing fields deliberately:
- `node.label`: a recognizable name, not merely a source filename or an opaque ID.
- `node.kind`: semantic role; `category`: reader grouping only. Keep tokens stable and explain them with display text.
- `node.technical`: use evidence-backed presentation metadata for type, technology and a short responsibility.
  It is not a checklist of fields to display. Never enumerate arbitrary metadata or invent a framework.
- `node.body` or `materials[0]`: keep one primary text owner per element — either a concise inline explanation (1–3 sentences in `details` with no Markdown in `materials`) or a primary Markdown document in `materials[0]` without inline `details` when `settings.toml` (`inspector.mode`) or the reader selects Markdown descriptions: what behavior
  the role owns, what it delegates, an important constraint or failure case, and why the boundary matters to this view.
  Add only supported detail beyond the short canvas responsibility. Do not pad a simple role with empty headings or duplicate the same prose across `details` and `.md`.
- `edge.label` in a component view: action plus object/data/interface, such as “validates model.json” or “saves the bundle”.
  `from` → `to` must match that sentence. Name protocol/format only where actual evidence supports it.
- `edge.condition`: every behavior-changing gate belongs on the affected arrow as well as in explanation.
  `edge.order` is the explicit total message order in sequence views. Never infer either from layout hints.

Architecture nodes should expose a short recognizable name, readable type/actual technology and a 6–12-word responsibility.
For C4 canvas fields and profile conventions, see
[source layouts](DIAGRAM-SOURCE.md#choosing-a-source-layout) and
[scene and profiles](../skills/locus-map/references/scene-and-profiles.md).
A real decision diamond instead shows a concise question/name and responsibility; it has no C4 type or icon.
In the Inspector, start with the responsibility, then add useful behavior/limit sentences, actual directional relations and
guards, an optional genuine public interface contract, and secondary evidence. Omit generic Inputs/Outputs/Result
scaffolding and repeated canvas text. A private handler name is not a public API. Explain an interface only when
it is a real boundary relevant to the reader's question, including its supported behavior and significant errors.
Do not display generator/global settings, presentation markers or language metadata as component documentation.
Paths, full hashes, source ranges and freshness observations belong in secondary, preferably collapsible evidence.
They establish traceability, not an explanation of a component. Do not hide a condition in a card while leaving an
unconditional arrow on the canvas. “Request”, “uses” or an arrow between filenames rarely explains enough alone.

Describe an in-process library as a library within its actual runtime. In Locus Map, Excalidraw is a third-party
browser library, not an external network service; an HTTP label requires separate source evidence. Show true
ownership/runtime/persistence boundaries only. A package path, shared color or visual proximity is not containment.

## 5. Give presentation a small, explicit vocabulary

Use the adapter's closed palette: dark-to-light blue for Software System, Container and Component; grey for
external Person/Software System; amber for Data Store and Artifact. Explain the mapping in the visible key and
include text type labels and icons so color is never the only signal.
C4 prescribes no universal blue/grey meanings. Claim `status` and evidence freshness remain separate from role
color; green or a filled box must never imply verification. Selection/neighbor highlights are temporary UI state.

Use rectangles for software/data roles, a diamond for a real decision and nesting/boundaries for true ownership.
Explain any line styles or other meaningful shapes in the key. Do not manufacture a decision to get a diamond or
change an adapter-constrained element type cosmetically. Use supported scene styling, not new schema fields.
Keep labels near their arrows, readable at delivery, without overlapping nodes or other labels. Fix spacing,
abstraction, or text without losing essential meaning; do not split the scene automatically. Do not remove a significant condition.
Shape, color, key, and wording must explain the same thing.

### Existing-field presentation convention

For an explained view, set `technical.presentation: "explained-v4"` on **every** node. A missing or partial
marker roster is a contract error; `explained-v3` is retired. Give every non-decision node exactly one
`technical.type` from `Person`, `Software System`, `Container`, `Component`, `Data Store`, or `Artifact`.
Use `Artifact` for a file/document rather than a database icon. Set `technical.external: true` only for a Person
or Software System outside the described system. `category` is reader grouping and never selects C4 role or color.
Use optional `technical.technology`
for actual technology names (at most 120), and required `technical.responsibility` for one sourced sentence
(aim for 70 characters; maximum 240). Keep useful extra explanation in `body`. Optional `technical.interface`
may be a string or string array for a genuine reader-relevant public contract; apply the content relevance rule
above rather than displaying arbitrary metadata. These are existing-field conventions, not new
top-level fields. Do not fill optional technology with generic placeholders when no technology has been chosen.

For a Russian explanation, set `technical.language: "ru"` on every node; `en` and an absent field
keep the English display of existing documents. This is the current `explained-v4` contract.
Other values are not supported: do not substitute a false language marker and do not claim unverified output
as supported. The language controls display and must not leak into the substantive description of a component.

[E2](SCENE-ADAPTER.md#e2)

Current is not a repeated canvas badge; Proposed and Unknown remain visible.
Freshness is separate and never a verified badge. Role fills do not encode
claim status. Inspect actual generated output before claiming visual acceptance.
Keep `description` compact (aim for 180 characters for question/scope); include any family-specific time,
containment or branch convention. The official guide supplies base arrow direction and the default key.
Actual title, question/scope, convention and key must survive export.

## 6. Independent reader-question check and acceptance

An independent reviewer reads the actual diagram, representative cards and exports without relying on the
author's narrated tour. First verify that the graph implements the accepted Narrative Decision and accepted projection.
In addition to source review, record answers and defects for these checks:
1. What single question is answered, for whom, and what is deliberately outside the view? Is its type clear?
2. Can a new reader explain what each main component owns, delegates and cannot do? Do cards add supported
   behavior or limits beyond the canvas, with relevant collaborators and only genuine public interfaces?
   Reject generic metadata dumps, duplicate prose and Inputs/Outputs/Result padding. Paths and hashes do not explain a role.
3. Can the reader trace the main path in the right direction and explain each action, data/interface and guard?
   Does a runtime scenario have a genuine order, and does a process view avoid implying application runtime?
4. Does the visible key explain every meaningful color/shape/line convention without implying evidence truth?
5. Is authored language consistent, are exact identifiers intact, and are title/key/labels readable in exports?

Record unmet or unverified requirements as findings, not an unqualified acceptance. Correctable communication
defects return to the sole author; missing required evidence/tools block. After semantic corrections, rerun source
review, model validation, official scene generation and actual visual/reopen checks. Preserve existing presentation
edits until the caller makes an informed regeneration choice. Follow the existing bounded correction allowance.
Contract/source checks, deterministic agent doubles and a completed native receipt do not prove reader clarity or
browser output. Native Pi execution remains separately blocked where no supported host is available.

## 7. Canonical source and future editing

For the accepted research-to-build route, one trusted `.mjs` file is the authored semantic source. The builder
checks it against the independently accepted R0-R7 packet and generates validated `model.json`, `chain.json`,
official scenes, and a portable bundle. Existing saved JSON inputs remain readable lower-level contracts; they are
not a second hand-maintained source for this route. Scene styling is presentation. The accepted research packet and
semantic sketch stay review evidence. Do not promote the sketch into a textual DSL or edit generated JSON/exports
as a semantic shortcut.
An optional future JSON editor would need separate draft validation, explicit apply and an informed choice before
regenerating a scene that may contain manual edits. That editor is deferred; this contract does not implement it.

## Primary sources and adaptation

Read on 2026-10-10. These support communication principles; the current Locus Map contract remains the authority
for allowed fields and rendering behavior. Borrow the reading hierarchy, not another product's schema or claims.
- [C4 notation](https://c4model.com/diagrams/notation) and [review checklist](https://c4model.com/diagrams/checklist):
  type/scope title, key, explicit element responsibility/technology and labeled directional relationships.
- [C4 component scope](https://c4model.com/diagrams/component) and
  [dynamic diagrams](https://c4model.com/diagrams/dynamic): structural scope and ordered interaction are distinct.
- [Structurizr notation](https://docs.structurizr.com/ui/diagrams/notation): styles/tags and a diagram key;
  this informs a consistent vocabulary, not universal colors or another renderer.
- [arc42 runtime view](https://docs.arc42.org/section-6/) and
  [architecture decisions](https://docs.arc42.org/section-9/): concrete runtime scenarios differ from decision records.
- Archify 3.0.1: its authoring defaults preserve relationship/condition/boundary
  meaning; its language rules localize explanation while preserving identifiers;
  its viewer hierarchy informs readable node/card detail. Its cards and focus views are not a C4 engine or proof of source truth.

[layout.area / composeDslChain / maxNodes](DSL-AUTHORING.md)

### Application-subset reading checks

Use explicit source-reviewed behavior/object mappings, not a C4 relabel. For Access, ask a cold
reader who reads/writes each object and distinguish that from the metamodel owner convention.
Ask whether Flow claims execution order (it does not), and require all original guards and status
to remain recoverable. Inspect actual official rendering and save/cold reopen independently of
Node fixture success. Semantic direction and field rules belong to MODEL-CONTRACT.md; native
patterns and status display belong to SCENE-ADAPTER.md.

### Compact application-profile reading context

For the ArchiMate application subset, put the title, reader question, bounded scope and a compact,
expanded type/relation key above the graph in static exports. The circled `ⓘ` **Legend / About** control
beside the minimap exposes the same context and full pinned source repository/revision in the viewer. Do not rely on
a collapsed control to explain a PNG, or use a long bottom block to compensate for unclear arrows.

Explain Access read as data → consumer and write as active element → data; its active endpoint
owns the relationship. Flow transfers data, not execution order. Preserve the distinction between
claim status and source freshness: state the common current claim status once for the selected
snapshot, show proposed/unknown exceptions individually, and report the actual evidence freshness.
Keep full statuses in the model/cards; current is neither freshness nor a running-job status.

Before acceptance, inspect independently routed contributions to the same object: crossings must
not look like a junction or shared execution path. Reposition with the existing DSL and keep every
condition intact; do not invent a join node. Use short verb-led process labels. Put operational stops,
separate commands and important memory/persistence boundaries in concise surface copy when reader
questions require them, rather than relying on hidden body text. These are communication rules, not
new inferred domain facts.

Use subdued active/object fills with sufficient text contrast and distinct native symbols; avoid
shadows or decorative layers. Verify line and label clicks independently for representative relations,
then save and cold-reopen copies of each affected map, checking every affected view. Record identical
actual viewport/browser zoom for before/after plus Fit and detail-scale viewer zoom. Source tests never
establish these UI outcomes.
