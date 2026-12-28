---
updated: "2026-12-28T01:20:13Z"
source_commit: "83bd4e539026"
update_event: "user_request"
context: "changes=L files=25"
---

# View-chain contract: versions 1, 2 and 3

A chain selects linked views of one canonical model without adding semantic
facts. `src/chain/validation.js` owns admission, `src/chain/projection.js` owns
projection, and `src/adapter/chain.js` passes admitted projections to the existing
official scene adapter. IDs, families and navigation come from data.

| Chain version | Model | Views / links | Node budget and presentation |
| --- | --- | --- | --- |
| 1 | v1 | 1–4 / up to 32 | No `maxNodes` or `areas` fields |
| 2 | v1 | 1–32 / up to 64 | Explicit `maxNodes` 1–500 for each view; full node/relation coverage; optional reading areas |
| 3 | v2 | 1–32 / up to 64 | The same contract and an explicit supported `presentationProfile` for each view; the root profile matches the model |

Portable chain files use [bundle v3 or v4](BUNDLE-FORMAT.md) according to the model and view features. Opening an older chain retains its saved scenes. A format version is independent of the
version of the placement-hint vocabulary.

## Sufficient set of views

One substantive view with `links: []` is admissible in chain v1/v2/v3 and its feature-selected bundle.
The shape and format number are kept; an old reader that requires two views rejects it explicitly.
For the first single-view result, the handoff states the actual commit of the new
reader. The current validator uses a minimum of one view for every supported chain version.

The technical limits are 500 nodes and 2000 model relations, 32 views and 64 transitions.
Each view keeps its own `maxNodes`: a budget of 8 still rejects 18 nodes.
The 500 limit does not mean readability; readability is checked against the selected viewport, questions, and
available surfaces. There is no special exception just for an 18-node root.

The scenario profile `compact-b-scenario-candidate-v1` uses the marker
`scenario-candidate-v1`, the action/artifact/store/service/decision/outcome roles, and
the semantic/decision families. Its roles and conditions go through the ordinary R6 and `.mjs`.
C4 `type`/`external` are not admitted for scenario roles. The
`technical.executionRole` field is not part of the authoring contract: keep the source
material and express the meaning through the supported kind/body/condition, or name
the unsupported capability before placement.

The number of views is determined by the question. Technical checks use small graphs; subject-matter acceptance applies to new results from real sources.

## Shape and presentation

The root is `{schemaVersion, question, rootViewId, views, links}`. A v1 view is
`{id, title, question, family, nodeIds, edgeIds, layout?}`; structured versions add
`maxNodes`, and v3 adds `presentationProfile`. A link is
`{fromViewId, trigger, toViewId}`. View IDs cannot collide with node or edge IDs.

`chain.question` and `view.question` keep the complete nonempty plain text with
no separate character limit. Authoring keeps the whole `request.verbatim` and does
not shorten it for the chain. The overall document limits still apply. A view
projection copies the question unchanged into `model.description`. A view with `page` also
draws its question on the page, so its `view.question` keeps the page limit of 4,096 characters.

Optional `view.layout` is presentation data. `direction`, `nodeHints`, `hints`,
`positions` and `routes` use the projected model's existing contract; v2/v3 also
allow `areas`. `family` stays on the view and is not repeated inside `layout`.
Unknown fields, foreign IDs, invalid coordinates and unsupported family geometry
are refused. Layout cannot introduce nodes, relations, guards, evidence or
arbitrary engine settings. Reading areas can nest through explicit membership;
they never create semantic `contains` relations.

For full `.mjs` authoring, `view.layout` is excluded only from the exact R6 view
comparison. It remains inside closed chain/model admission and the phase
snapshot. See [authoring diagnostics](DSL-AUTHORING.md) for `arrange` and refusal
paths; the persisted schema is not tightened by new authoring policy.

## Placement hints

`layout.hints` is available only to semantic/decision views. Supported forms are
`{node, place:'top'|'bottom'|'left'|'right'}`, `{row:[id,...]}` (2–6 IDs in left-to-right
order), `{node, below:id}` and `{node, rightOf:id}`. The limit is four times the
view's node count. Unknown keys/IDs, mixed forms, repeated placement/rows,
ordering cycles and a top row constrained below a non-top row fail with the
exact `/views/<i>/layout/hints/<j>` path. Component/sequence reject this vocabulary;
they use their existing hierarchy and lane/order inputs instead.

`left` and `right` create exterior side columns with up to four cards each,
ordered by their main-area partners' median height. A side card cannot also
participate in `row`, `below` or `rightOf`, even as an anchor (`HINT_CONFLICT`).
Exceeding four gives `HINT_LIMIT`. Older builds reject the newer left/right values.
A reversed relation is routed backward without reversing its semantic endpoints.

Hints are checked against final geometry. `PLACEMENT_HINT_UNMET` is an error for
automatic layout, or a warning when any explicit positions exist. Automatic LR
views with nonempty hints emit `LAYOUT_DIRECTION_IGNORED` because hard rows use
screen order from top to bottom; semantic/decision node hints emit
`NODE_HINTS_IGNORED`. Complete positions bypass Graphviz and those two automatic
layout warnings, but do not establish a verified Fit comparison.

Persisted rank and explicit sequence direction remain readable. They emit
`NODE_RANK_IGNORED` and `SEQUENCE_DIRECTION_IGNORED` warnings through the existing
layout callback; new authors receive refusals with exact view paths. Component
and sequence lane/order remain effective; participant order never replaces
semantic `edge.order`. Diagnostics follow the selected view and stay out of
saved scene/model data. The viewer exposes them in its diagnostics panel.
`PLACEMENT_FIT_UNVERIFIED` remains visible for pinned coordinates; removing side
hints without moving anything does not prove a better Fit.

## Admission, projection and navigation

Each view is unique and has a valid family projection. Both endpoints of every
selected edge must be selected nodes. Every view must be reachable from the
root; links are acyclic and use a trigger present in their source view. Each
`(fromViewId, trigger)` has at most one destination. Every conditioned canonical
edge must appear in a view; structured chains additionally cover every canonical
node and edge. A detail cannot hide an alternative by dropping its guard.

`projectView(model, chain, viewId)` retains selected nodes/edges, their cited
evidence and referenced assets. The view title/question become the projection's
title/description. The projection passes the ordinary model validator again.
Selection and camera state remain outside the model and chain.

Back uses the actual navigation stack and restores the previous view camera.
The header path and sidebar use the declared hierarchy: shortest path from root,
with equal paths resolved in link order. Clicking an ancestor is an ordinary
navigation step. Use the [link marker](VIEWER.md#links-on-cards-2026-12-26) on the drawing to follow a card link.
Hover over the marker or focus it to identify the target. Selecting the
card body opens the current item's reading material.

There is no built-in default chain. An actual document opens from the [result file address](LOCAL-DOCUMENT.md).
Save/Open preserves every admitted scene, including manual presentation moves;
it does not derive semantic edits from the canvas. A changed canonical model
requires explicit reviewed regeneration. See [bundle admission](BUNDLE-FORMAT.md)
and the [official adapter](SCENE-ADAPTER.md).

### Application-subset views

For `archimate-application-v1`, chain schema v3 is required and every view retains the canonical
profile and semantic family. Projection keeps explicit node/edge notation; mixing this profile
with C4/structure views is refused. Other existing profile behavior is unchanged. The closed
notation definitions belong to [MODEL-CONTRACT.md](MODEL-CONTRACT.md#archimate-application-subset-v1).
