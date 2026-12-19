# Diagram plan and review template

Persist one `plan.md` in `<target-project>/.locus-map/<diagram>/artifacts/plan.md` **before** writing or revising `<diagram>.mjs` (or `.puml` / `.map.json`). The library scanner excludes `artifacts/`, so `plan.md` never appears in **Contents**. Add a matching sync header comment near the top of `<diagram>.mjs`:

```js
// Plan: artifacts/plan.md (rev 1, status: approved | reviewed | self-reviewed)
```

Copy and complete this structure:

```markdown
# Diagram Plan: TOPIC_TITLE

- **Topic / ID:** `TOPIC_ID`
- **Plan revision:** `rev 1`
- **Source repository & revision:** `REPO_NAME @ COMMIT_SHA`
- **Route & format:** `draw-scene-v1` (`.mjs`) | `c4-reference-v1` | `editorial-v5` | other
- **Reading mode:** `interactive` (default zoomable/pannable) | `single-screen` (fixed 1600x1000 deliverable)
- **Plan review status:** `pending` | `approved (user)` | `reviewed (independent)` | `self-reviewed (autonomous)`

## 1. Reader question & boundaries

- **Reader question:** One concrete question this canvas answers with Inspector closed.
- **Audience & language:** Target reader and `outputLanguage`.
- **Inside boundary:** System or container name and runtime/ownership scope enclosed by the dashed boundary.
- **Outside / excluded:** External actors, libraries, consumers, persistent stores, and out-of-scope details.

## 2. Inventory (exact technical names)

| ID | Zone / Role | Display name | Exact technical name (module / package / CLI / contract) | Responsibility (6-12 words) | Sources |
| --- | --- | --- | --- | --- | --- |
| `actor_id` | Top · Actor | ... | `[CLI / UI / entrypoint]` | ... | `path:lines` |
| `entry_id` | Center · Entrypoint | ... | `[pkg.cli · entrypoint]` | ... | `path:lines` |
| `comp_id` | Center · Component | ... | `[namespace.module]` | ... | `path:lines` |
| `ext_lib` | Left · External library | ... | `[package-name]` | ... | `path:lines` |
| `ext_consumer` | Right · External consumer | ... | `[service · adapter]` | ... | `path:lines` |
| `input_store` | Bottom · Input store | ... | `[path/or/table · format]` | ... | `path:lines` |
| `output_store` | Bottom · Output store | ... | `[path/or/table · format]` | ... | `path:lines` |

## 3. Directed relations & citations

| ID | From -> To | Visible label (action + object) | Guard / condition | Inspector detail summary | Sources |
| --- | --- | --- | --- | --- | --- |
| `rel_1` | `actor_id -> entry_id` | `Runs CLI command` | none | Invocation, parameters, and validation boundary. | `path:lines` |

## 4. Role-based spatial zoning & layout sketch

- **Top (actors / initiators):** `actor_id`
- **Center (inside dashed boundary — arranged by dependency topology and cohesion, no forced N×M grid):** `entry_id`, `comp_id`, ...
- **Left outside boundary (external libraries / upstream providers near their callers):** `ext_lib`
- **Right outside boundary (external consumers / downstream systems near their providers):** `ext_consumer`
- **Bottom (persistence layer — ALL persistent input & output stores, databases, exports/snapshots, logs, artifact stores):** `input_store`, `output_store`

```text
                       [ Top: Actor / Initiator ]
                                   |
    +--- dashed boundary: Container / System ----------------------+
    |                      [ Entrypoint ]                          |
    |                      /            \                          |
    |         [ Component A ] --------> [ Component B ] ---------> | [ Right: External Consumer ]
    |          /         \                     |                   |
 [ Left:  ] <-            -> [ Component C ] -> [ Artifacts ]      |
 [ Ext Lib ]                                        |              |
    +-----------------------------------------------+--------------+
          |                                         v
  (( Bottom: Input Store ))               (( Bottom: Output Store ))
```

## 5. Scale, density & zoomability intent

- **Canvas scale:** Interactive zoomable/pannable canvas (no artificial width/column/row cap).
- **Card density orientation:** ~5 cards across at working reading zoom (avoid giant 4-across cards squeezed to 1600x1000).
- **Typography & corridors:** Readable type at 100% (titles ~21-22, body ~17-18, metadata ~14-15, captions ~16-17); generous corridors so edge labels sit cleanly on their arrows without crowding.
- **Coordinate aid (optional):** Free topology coordinates (any helper alignment grid is only a fine snap aid, never a coarse slot matrix dictating role placement).

## 6. Canvas vs Inspector & drill-down links

- **Visible with Inspector closed:** Reader question, role zones, exact component names/technologies, directed action+object edge labels, and decisive guards.
- **Inspector details & materials:** Per-node and per-edge behavioral contracts, limits, invariants, primary `materials` links, and grounded `sources`.
- **Outgoing `↘` links (`locus-map.toml`):** List target map/view/node and what the reader learns on drill-down (or `none`).

## 7. Plan Review gate (complete BEFORE writing or updating .mjs)

- [ ] **Component completeness:** Every `Must show` item, boundary, actor, internal module, external dependency, and data store is listed with zero silent omissions.
- [ ] **Technical accuracy & card fields:** Every card has an explicit role/type, verifiable technical name, real technology/module/contract, concise responsibility, concrete action+object edge labels (no vague "uses"), and grounded citations.
- [ ] **C4 role-based spatial placement (no forced grid):** Actors/initiators at top; internal components inside the dashed boundary arranged by real dependency topology and cohesion (no rigid N×M grid forcing awkward slots); external libraries/consumers on the sides near their partners; **both input and output stores/logs/artifacts in the bottom persistence layer** (no input store shoved into the top actor row).
- [ ] **Scale, density & zoomability:** Zoomable interactive canvas by default (or explicit `--single-screen` justification), no artificial width cap, balanced ~5-cards-across visual density, clear label corridors, readable type at 100%.
- [ ] **Inspector & link richness:** Every interactive node and arrow has meaningful `details`, `sources`, and applicable `materials` / `↘` links planned.

- **Reviewer:** `user` | `independent reviewer` | `self-review (autonomous)`
- **Verdict:** `approved` | `revise`
- **Review notes & fixes applied:** ...
```

Update `plan.md` to a new revision (`rev N+1`) and re-run Section 7 **before** making structural, component, relation, or layout changes to `<diagram>.mjs`. See [diagram plan and review](../references/04-author/diagram-plan.md).
