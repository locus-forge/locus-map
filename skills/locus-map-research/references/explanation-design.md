# Explain a repository through a graph

[Question](#preserve-the-question-before-choosing-a-story) · [Sources](#establish-the-mechanism-from-actual-owners-and-calls) ·
[Form](#choose-the-form-by-comparison) · [C4 and sequences](#review-c4-and-sequence-views) ·
[Transfers](#concrete-explanation-of-a-transfer) · [Coverage and review](#projection-coverage-and-independent-review)

Use this method for a new repository explanation or to repair a reader's misunderstanding.
It supplies the explanation decisions within R0–R7 and S4–S9, not another pipeline, schema or required report.
The stage contract owns admission. Outside Pi or in `authorBuild`, use the [build guide](build-and-reading.md) and
`docs/DSL-AUTHORING.md`. In Pi follow the assigned read paths at every stage. Leave external links closed.
All instructions needed for this method are local. Do not require FPF Work, a global skill resolver,
an external methods repository, or reading the provenance links below.
A source draft uses the reader principles, relevant source checks and "Choose the form by comparison". Draw supplies general
composition guidance when available. Keep its chosen question, format and forms. The research-specific steps
below apply independently of the installed Draw version. A source `.mjs` does not confer research acceptance.

## Preserve the question before choosing a story

At R0 keep the user's request verbatim. Use a clear request immediately; ask only about missing information
that would materially change the answer. If a repository is identified but no narrower question is supplied,
use this declared default: **How does this repository work, from its inputs through the responsible actors
and components to its results, including the checks and stored state that matter?**
Record that framing as an assumption alongside the verbatim request. Do not replace an explicit question.
For a broad overview, a convenient bug, file operation or example must not become the central question.

Keep the coordinator's included subject/source scope (`scopeIn`) and explicit exclusions (`scopeOut`) unchanged.
Unmentioned topics are not automatically excluded. These scope rows are not a list of required diagram labels.
Derive required visible dimensions — named stages, actors, order, parallel branches, hand-offs, decisions or stores —
from the verbatim request within that frame. How a diagram is authored, or an instruction not to run a workflow,
does not exclude that workflow as the subject. A material narrowing is the user's decision.

Choose reader tasks that test those dimensions on the declared delivery surface. Preserve direction or alternatives
where the question requires them. Coverage is recorded per reader task and does not itself check each `scopeIn` row.
Keep the private answer key separate from reader tasks.

Author explanations, labels, cards, examples and reader questions in the language the user asked for; without an
explicit choice, use the language of the request. Preserve exact APIs, paths, IDs and machine values. Record the assumed audience.

## Establish the mechanism from actual owners and calls

Trace inputs through actual callers and owners to the result. Identify state changes, persistence,
guards and refusals. Use the source inventory and component dossiers. Expand only what answers the question
and record why you stopped. Distinguish author instructions, tools, runtime behavior and stored results.
A README, import or valid file alone cannot show what runs or in what order.

- **Service coverage.** For a service overview or coverage audit, start from allowed code and configuration, including
  uncited files. Account for routes, message handlers, scheduled jobs, outbound clients, queues, stores and
  authentication. Match each to a map element, justify its exclusion or flag a gap. For a focused question
  or targeted update, trace only relevant paths. Layout edits need no inventory.
- **Integrations.** Follow calls through intermediaries and callbacks. Check both ends, including token issuer
  and permissions, within authorized sources. If either side is inaccessible, name the gap. Do not infer disuse.
  Check effective timeouts and retries per client, then follow error handlers to the actual response and
  any side effects. Check which state survives a restart.

At R4–R5 bind claims, direction, actions, transferred data, guards and ownership to source bytes and callers.
Record missing or conflicting evidence as gaps. Return findings to their owning stage and readmit affected
results before building. See [R7 review](explanation-design.md#r7-review).

### Investigate message order and outcome conditions

Before the deep read, turn the proposed explanation into a question a source can settle.
Keep the initial form provisional. The same library checkout can call for either investigation.

| Check | In what order do messages pass? | Which condition changes the outcome? |
| --- | --- | --- |
| Ask | Who asks the catalog about a book, and what comes back before the desk replies? | When does the desk issue the book or refuse the loan? |
| Inspect | Follow one concrete path from the initiating call. Locate each sender, receiver, payload and reply. Check repeated calls, missing replies and failure handling against callers and tests. | Locate the code that acts on the check. Trace each relevant guard, default and early exit to its effect. Vary one condition at a time and check the outcome against a source or test. |
| Stop when | The sources establish who sent and received each required message, their order and where delivery failed. | Each requested outcome has a decision maker, a supported condition and an observable consequence. |
| Show | Keep requests and replies distinct. Mark a lost reply where it fails to reach the caller. | Put each decisive condition at its fork and show where that branch ends. |
| Reconsider if | Only imports are known, branches are independent, or the reader needs all alternatives. One trace cannot establish their order. | The reader needs the order of repeated exchanges, or the apparent decision maker merely forwards another actor's result. |

For research, use R3 `question` for the check, `why` for the distinction it protects, `componentIds` for the
accepted owners and `stopWhen` for the evidence that would settle it. Set `depth` accordingly. In parallel,
assign each question to at least one expanded component and each expanded component to a question.

Separate hypotheses from observed facts. Drafts use the existing view choice and facts without a research packet.

If the sources run out first, record the gap and limit the claim. Never infer runtime order from imports or
draw a missing response as received. For a mixed question, keep alternatives separate and order only the
supported exchanges within the chosen form. At R6 or before drafting, check the form against the facts.
If an explicit notation or required distinction would be lost, return the conflict to the coordinator before changing it.

## Design the whole explanation before placing nodes

At R6 confirm the family and profile against the stage contract, `docs/MODEL-CONTRACT.md` and `docs/VIEW-CHAIN.md`. Make the
Narrative Decision required by `docs/DIAGRAM-COMMUNICATION.md`: a disposable outline of the
answer, its main path, guards, outcomes, view projection (one view by default, or an acyclic reachable `overview → child` chain when density exceeds overview readability and delivery permits multi-view access), canonical IDs and evidence. Use the packet's existing
view plan and review evidence; do not create another semantic source or admission gate.

Start with the whole answer: initiator, input, main actions, result, and the conditions that rule out a wrong reading.
Default to one view with empty links when one readable view answers the question; when a dense subsystem would exceed overview readability and delivery permits multi-view access (`delivery.navigation: true` or `static-images`), project an acyclic reachable `overview → child` view chain (1–32 views) instead of packing everything onto one canvas. Do not invent extra views merely per reader question or phase.
Confirm applicability and choose composition within the admitted family, preserving the requested type and content.
An incompatible family, source-only profile, or unsupported formal notation returns to the coordinator or user with the concrete conflict; compare as the next section
describes when useful. Style does not change the question or relations.
At a real limit, report the gap or a concrete compromise; do not silently narrow a material question.
The technical maximum number of views preserves format compatibility and is not a goal of ordinary authoring.

For C4 or sequence requests, [review the notation](#review-c4-and-sequence-views) before choosing a profile.
Use one vocabulary and stable IDs across the diagram, cards and examples. Put an action and its object
on each arrow, and a behavior-changing condition on the affected arrow. Explain what direction means.
Cards add why the step exists, what it delegates, its collaborators, supported interface and relevant limits;
sources support that explanation rather than replacing it. Explain exact unfamiliar terms in ordinary language.
Reading groups and colors do not imply physical containment, runtime ownership or verification.

Name a top-level or standalone architecture view by system, view and subject in Contents and on the canvas.
When a view sits under a parent in Contents that already names the same system, omit that repeated system prefix in Contents
(name the view and subject directly, or set `[topics."..."].title` in `locus-map.toml` when the canvas keeps a standalone system prefix).
Keep the question separate.
For C4, try initiators above the boundary, suppliers and consumers to either side and stores below, including inputs.
Follow actual ownership and dependencies when another arrangement reads better. Never shrink text for Fit.

Keep values as short as the question and verification allow; size ceilings are not targets.
Retain every source, behavior-changing condition, requested distinction and explicit gap, with the full R6 projection.
Correct contract or meaning errors before `finish`; sufficient wording needs no cosmetic pass.
Never introduce a placeholder such as `<id>` into map text you write; write `DIAGRAM_ID` instead and keep verbatim input unchanged.

Use a short sourced example only when it clarifies an important distinction. State the initial conditions,
the changed condition, action, outcome and boundary of the example. Mark hypothetical assumptions explicitly;
do not call a constructed example an observation. Keep the example subordinate to the original question.

## Choose the form by comparison

Use this section on either route when more than one form or composition could answer the request, when the usual
form would hide or lose something the request asks to see, or when the required content is hard to follow at the intended reading scale.
A request with one obvious form needs one sentence naming it and why; do not invent alternatives.

1. Start from what must be seen: the verbatim request and its included items (the request and agreed scope on a source
   draft; the verbatim frame and reader tasks on the research route), on the surface the reader will use.
   A static image shows only the canvas; a card counts only where the delivery makes cards available.
2. Compare supported families and profiles within `docs/MODEL-CONTRACT.md` and `docs/VIEW-CHAIN.md`. Changing a family or profile alone
   does not test a layout. Compare what the reader can follow in each grouping, direction or arrangement.
   Treat unavailable forms as limits. Keep sequence lifelines for ordered messages. See “2. Accept a Narrative
   Decision before graph generation” in `docs/DIAGRAM-COMMUNICATION.md`.
3. For each candidate note which required dimensions it shows on the canvas, which it moves to a card or note, and
   which it loses. A distinction requested on the canvas — separate stages, a branch, an order, who acts — stays distinct
   there. Details requested in available cards stay in cards; preserve the agreed surface for each item.
4. Choose the candidate that keeps every required dimension and requested distinction on its agreed delivery surface,
   including the canvas where requested. Let the canvas grow vertically. Reserve wrapping in a snake for
   a single unbranched path. For successive decisions, try checks down the center with diagonal exits at
   each check. Preserve priorities, all alternatives and returns. Verify a fixed size when explicitly required.
5. Keep an explicitly requested type and compare compositions inside it. If that type cannot show a required dimension,
   or the route cannot build it, report the conflict and the nearest supported options instead of imitating the type.
6. If every candidate loses a required dimension or merges a requested distinction, do not pick the least bad one
   silently. Return the options and what each loses; a split into two diagrams, a priority among the items or
   another route is the user's choice.

No number of candidates is required, and none has to be built or rendered for the comparison; on the research route
nothing is built or rendered before independent R7 acceptance. On a source draft, state the chosen form directly in the
reply or draft comparison without creating a handoff file; on the research route, record the choice in the Narrative
Decision and, in the packet, the view's family, profile and `placementIntent`, which begins with the choice and its
reason, before the role mapping. Name each rejected real candidate with what it would hide.

For example, a request asks for every stage of a process, who performs each stage and where its files are stored.
The reader needs a fixed-size printed handout, and two full rows make its labels too small. Merging the stages into one card
keeps the storage row but loses the requested stage detail; one card per stage with storage reduced to one note
keeps the stages but loses the requested storage detail. Each candidate loses a requested item, so the author
returns both, together with a split into two diagrams, instead of choosing by the card budget.

## Review C4 and sequence views

At R6 select the scope from the question. At R7 check the choice against the original request. JavaScript and
PlantUML express diagrams. Neither language determines the notation or proves a claim.

- **System Context** places one system among the people and other systems that interact with it. Omit protocol detail here.
- **Container** opens one system into running applications and data stores. Independent deployment is a clue.
  An owned schema or file store can count even on shared infrastructure.
- **Component** opens one container. Keep its components and their responsibilities distinct from external collaborators.
  Map's `component` family checks containment. Choosing it alone cannot establish this C4 scope.
- **Code** optionally explains one named component through selected types, operations, functions or tables.
  A class inventory spanning several components would answer a different question.
- **Dynamic** follows one scenario among elements from the static model. A numbered collaboration can show order.
  A requested **sequence** needs named lifelines, time down, distinct calls, returns and self-messages. Use short
  printed labels and one main caption per message. Key asynchronous sends explicitly. Keep guards and branch exits visible.
  Only use the canonical `sequence` family for a sourced total order. Never impose one on alternatives or parallel work.

These are view choices. Check support before committing to a form. Code and Dynamic add no Map family.
C4 leaves notation open. Locus uses `c4-reference-v1` for standard structural C4. Keep explicit custom styles
where admitted. Report a lost guarantee if the requested notation, grouping or style needs an unsupported profile.

For AI-assisted work, prefer model-based tooling that preserves hierarchy and reuses owners and relationships.
Review the generated views against that model. A chain projects shared IDs. For related separate documents, map
each document, view and local ID to a shared identity using role, boundary and source revision.
For example, local `issuer` and `loans` may both name the Loans service. A shared `store` alias can hide two different
roles. Resolve differences before reusing a claim. A single-view run needs no extra diagram or identity file.

Review the proposed representation before rendering. At S8 repeat the visible checks on the delivered image.
In Pi use only the assigned materials. Leave unavailable checks, including image transformations, to separate verification.

| Inspect | What the reader must be able to tell |
| --- | --- |
| View | Find the title, diagram type, scope and key without the author's explanation. |
| Each element | Recover its name, type, responsibility and relevant technology. Expand acronyms and abbreviations. Decode color, shape, icon, border and size, including sizes used only for text. |
| Each relationship | Trace a specific action and object from tail to head. Check for missing links, protocols between containers, abbreviations, colors, arrowheads and line styles. Flag unknown technology. |
| Whole set, if supplied | Follow a clear reading order to the named detail and back. Compare names, notation and boundaries. Check that a dependency expands into compatible interactions. |
| Access | Read the standalone export without Inspector or Viewer controls, at delivery size, reduced and in grayscale. Reinforce color with labels or shapes. |

Independently trace a critical exchange through the actual caller, receiver, intermediary and return. Compare
the cited code with the projection, the relevant neighboring view when available, and the full relation body.
If Inventory returns a hold to Checkout and Checkout calls Loans, a direct Inventory → Loans call is wrong.
If Checkout publishes the receipt, the receipt is data, never its own sender. A reply reporting a successful issue
must explain that result. A note about a failed write alone contradicts it, even on the correct relation ID.
Reopen R4 for new facts, R5 for an incorrect relation or body and R6 for lost presentation. Repeat independent R7
on changed inputs. The focused trace supplements review of all required evidence.

This research checklist adapts Simon Brown's [C4 model](https://c4model.com/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The research stages, examples and presentation defaults
are specific to Locus. Optional sources include [common problems](https://c4model.com/introduction#common-diagramming-problems),
[AI](https://c4model.com/ai), [notation](https://c4model.com/diagrams/notation),
[review checklist](https://c4model.com/diagrams/checklist), [Code](https://c4model.com/diagrams/code)
and [Dynamic](https://c4model.com/diagrams/dynamic).

## Build the accepted meaning, then correct measured presentation

After R7 acceptance, use one canonical `.mjs` author. The existing builder compiles semantics before layout;
the layout callback must not change declarations. Preserve accepted reader tasks and thresholds before the
first build. Use the current composition API, official renderer, bundle save/reopen and saved-versus-fresh checks.
Do not edit generated JSON, scenes or exports to conceal an author-source defect.

Inspect the actual labels, guards and path directions when measurement fails. Adjust supported row/column
composition, alignment and spacing to the observed failure. Revisit abstraction and text without losing the
accepted question; do not split the explanation into more views. Do not remove meaning, relax thresholds after seeing a failure, or patch hand coordinates,
corridors or waypoints. A changed view plan or claim returns to research; geometry returns to placement.

In Pi, `authorBuild` checks only its assigned reports and PNGs. Opening belongs to a separate reader.
Outside Pi inspect the delivered canvas, cards, transitions and images at Fit and reading scale (or at the explicitly
requested fixed size). Fit alone is not readability. On branching or decision views, trace each problematic fork
by both its label and its line, verify every outgoing and return direction on the real rendered output, and do
not excuse an unnecessary zigzag because crossings are zero. Check that title, question, arrow convention and key reach each requested delivery surface, and that
each included item of the request is visible there, not only the IDs the projection selected.
If the current exporter omits context, retain it in the supported viewer or a companion note and disclose
the export limitation. A companion note does not satisfy a requested standalone-image requirement; leave that
requirement unmet unless the supported output actually meets it. Do not introduce a second renderer.

## Check what the reader can reconstruct

At S9 give an independent reader the delivered map and the declared access to cards and images, without the
author's tour or private answer key. Ask them to reconstruct the main path and explain what changes when a
material condition changes. On branching or decision views, verify on the real delivered output at Fit and
reading scale (or the explicitly requested fixed size) that the reader traces each problematic fork by both
label and line and follows every outgoing and return direction; zero crossings cannot excuse an unnecessary
zigzag. Preserve the first answers before hints; record available sources, tools and help.
Compare those answers with the private key afterwards. Report source review, deterministic checks, official
browser output, reader results and human acceptance separately.

Return a failed check to its cause:

- Wrong fact, missing premise, direction or guard: its research owner, then independent R7 review.
- Lost scope, unclear distinction or missing explanatory link: R0 or R6 and the affected downstream stages.
- Correct meaning obscured by placement: S5, followed by measurement and visual checks.
- Answer available only after a hint: record the assistance; it is not success of the original explanation.

Use the existing correction budget and report unresolved findings when it is exhausted. Do not mask an
unknown fact by consulting a general method; inspect the missing source or state the smallest open decision.
Stop adding text once the reader can reconstruct the required mechanism.

For an explicitly requested comparison, hold question, sources, audience, assistance and viewing conditions
constant; state whether claims, expression, example or help changed. Separate useful improvement from its
time and effort. A model reader establishes only that model's result. Human comprehension, speed, learning
or transfer require their own observations. An owner's preference selects a method for their use; it does
not prove that the method is universally better.

## Provenance, not an execution dependency

This is a local adaptation, extended from the accepted Locus Map overview procedure: preserve the whole
question, establish the mechanism, accept its narrative, project it into one view or a linked `overview → child` chain, correct measured
presentation, then check independent reconstruction. It does not copy the external corpus or require it.

Original framework: Anatoly Levenchuk, Explanation Design Principles Framework in the FPF Library,
repository revision `22984da9ba607842cd2bb4ec8e5201d4f225b69f`, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original publication](https://github.com/ailev/FPF/blob/22984da9ba607842cd2bb4ec8e5201d4f225b69f/DPFs/EXPLANATION-DESIGN-PRINCIPLES-FRAMEWORK.md).
Adapted ideas: EXD.Reference:3 (grounded mechanism), EXD.1 (question and distinction), EXD.2 (bounded example),
EXD.3 (coherent expressions), EXD.6 (benefit and effort), and C.37/C.39 (task-sufficient representation and
reader reconstruction). Earlier local guidance also drew on C.2.8 and C.11.CRC. The operational rules above
contain their relevant contribution; these references are attribution and optional background only.

## Concrete explanation of a transfer

A short `relation.action` becomes the arrow label; an optional `relation.body` becomes `edge.body`.
Research the content at R4, form the explanation at R5, preserve it exactly in R6, and independently review it at R7.
The text is accepted by `src/contract/relationshipBody.js`: paragraphs, `## ` headings, `- ` items,
fenced blocks labeled `text` (tree/structure) and `sh` (a copyable command only).
Other formatting, including inline Markdown, is not interpreted. HTML is forbidden, and so is anything shaped like a tag, even inside a fenced block:
never write a placeholder such as `<id>` or `<out-dir>`; write `DIAGRAM_ID` or `OUT_DIR`.
The limit is 16384 characters, with no empty value. All evidence goes into the relation's ordinary `sourceIds`.
For coverage on a card, use a whole visible paragraph, item, or block, not a single sentence inside it.
On the canvas the body is not shown and does not create coverage. Relations without a body are not filled automatically.
`docs/MODEL-CONTRACT.md` (Relation explanation) owns this format.

Start with the result, then show the path and the consumer: what the source creates, where it lies,
how the address is chosen by configuration, and what the next participant reads. Short items explain the actions;
a `text` tree shows the composition only where something is saved; `sh` shows the exact separate command.
Use the accepted `relation.body`, not a second record of the story in the UI. The sources of the whole story go into `sourceIds`.

For raw Parquet, the tree must distinguish the directory with the .parquet suffix, manifest.json, and the part files.
The default path when DATA_DIR is unset is a configuration template, not an observation of files on disk.
If clean requires a separately prepared reference table, this material constraint is visible next to the read.
Two runs remain two commands, and a connecting arrow does not prove an automatic launch of the second stage.
This is an example of choosing the answer's form, not mandatory fields or subject terms for every relation.

## Projection coverage and independent review

Read before R6 projection or R7 review. The executable `stages.json` owns record shapes and admission;
this reference explains the visible coverage and review obligations. It adds no phase or report.

### R6 coverage

Before producing R6, record the requested notation, reference profile, role shapes, card field order, and
project-specific geometry (such as rounded boundaries or connector bends) in `visualContract` when applicable.
Record the layout and its reason in `placementIntent`. For a roadmap, show the complete outline from
the sources before placement. Include substeps, outputs, dependencies, alternatives, independent work,
gaps and exclusions. The number of slots in a design sample cannot constrain this coverage.
Check eligibility against the delivery route before R6. Standard C4 uses `c4-reference-v1`; `compact-b-structure-v1`
is retired (`PROFILE_RETIRED`) and must never be chosen as a fallback for C4 or non-C4 requests. If a chosen Draw
profile is source-only (for example `draw-scene-v1`, `editorial-v5`, or `c4-modern-v2`), report a route/profile
conflict naming both the profile and the route instead of silently substituting another profile. Label any `--source`
mockup explicitly as an unverified preview outside verified research output.

R6 returns a single `projection` with `coverage` and `dispositions`, as the contract lists.
Each researched object gets a decision with a reason: `include` shows it on the root view's canvas;
`disclose` hides it from the root canvas and reveals it in an available card or reachable child drill-down view;
`exclude` leaves it in the research without publication. A card does not cover a static image.
A fact needs its atomic text on the specified surface: the whole label/responsibility of a node on the canvas,
a separate actually shown card paragraph, or the whole action/condition of a relation. After whitespace normalization
the text must match fully: a substring inside a negation, another word, or a longer phrase is not accepted.
An explanation is added as a separate paragraph. An ID match is not enough; there is no standalone
visual element for a claim, so the selected claim must be text on its node/edge subject.
A body paragraph equal to the responsibility is hidden by the card when other paragraphs exist and does not count as coverage.
R6 chooses names and explanations; rephrasing a material fact requires a return to research and a new R7.
A selected relation is preserved in full, including `action` and `sourceIds`. All published nodes match
the canonical profile of the root view; do not mix incompatible scenario/C4/ArchiMate profiles.
Default to one `projection.views` entry with empty `links` when one readable view answers the question.
When a dense subsystem would exceed overview readability and `delivery` permits multi-view access (`delivery.navigation: true`
or `static-images`), decompose one canonical model into an acyclic reachable `overview → child` view chain (`1–32` views,
`links: [{fromViewId, trigger, toViewId}]`) instead of packing everything onto one unreadable canvas. Do not invent extra
views merely per reader question or phase, and do not silently narrow the question: a material narrowing still requires a
user decision. `docs/VIEW-CHAIN.md` (Sufficient set of views) owns the technical limits and the rules of the scenario
profile `compact-b-scenario-candidate-v1`. Respect a smaller `maxNodes`; technical size admission does not prove readability.
Thresholds and the closed exception list are fixed before placement. Unrepresentable meaning becomes an explicit gap.

### R7 review

R7 reopens the same sources and checks the facts, the original question, and the sufficiency of the projection.
For [C4 and sequences](#review-c4-and-sequence-views), verify the proposed scope and follow a critical exchange back to its sources.
For a service overview, check the projection and exclusions against the in-scope entry points and effects.
Start from the verbatim request, declared scope and reader tasks, not the projection inventory: required
dimensions must be on the declared delivery surface. Before any build or render, compare the proposed
composition in `placementIntent` — grouping, reading order, decision stems and returns, chronology, adjacency,
and canvas/page boundaries — with the original text or sketch as well as content coverage. R7 checks the plan.
At S8 compare the exported image and available restore evidence with the recorded visual contract (actor silhouette, Data Store cylinder, dashed boundary, 4-slot C4 card
anatomy without leaked module paths in `technology`, and requested corner/connector treatment). At S9, record what a
reader can infer from the whole overview image separately from answers that required zoom or Inspector. Geometry success
cannot accept a lost spatial or visual requirement.
A missing item or a merged distinction returns to R6 when another supported form
or composition would keep it; otherwise the narrowing is the user's decision.
The reviewer differs from the authors. A finding contains an ID, objects, obligation, significance, the fix owner,
the required change, and the closure basis. A required open finding forbids acceptance; closure is confirmed
by the current independent reviewer on the current revision. A change to significant inputs makes the previous
decision inapplicable.
