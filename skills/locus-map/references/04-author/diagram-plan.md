# Persist and review the Diagram Plan before editing `.mjs`

Do not jump straight from a high-level outline or handoff into writing `.mjs` coordinates. Before authoring a new `<topic>/<topic>.mjs` (or `.puml` / `.map.json`) — and before revising components, boundaries, relations, or layout in an existing source — write or update `<topic>/artifacts/plan.md` using [artifact-plan.md](../../assets/artifact-plan.md) and complete its **Plan Review** gate.

Because `artifacts/` is a reserved directory excluded before library recursion (`docs/LOCAL-DOCUMENT.md`), `artifacts/plan.md` stays beside `artifacts/handoff.md`, `artifacts/facts.md`, and `artifacts/builds/` without appearing in **Contents**. Record the matching plan revision in a sync header comment at the top of `<topic>.mjs` right below Draw's four-line source record:

```js
// Plan: artifacts/plan.md (rev 1, status: approved | reviewed | self-reviewed)
```

For a complete worked example, see the [role-zoned C4 plan](../../assets/examples/c4-role-zoned/artifacts/plan.md) and its [C4 `draw-scene-v1` source](../../assets/examples/c4-role-zoned/c4-role-zoned.mjs).

## 1. Classical C4 role-based spatial zoning (no forced grids)

Follow `docs/C4-AUTO-LAYOUT.md` (`#role-based-spatial-zoning-for-c4`) as the default spatial structure for C4 Context, Container, and Component diagrams unless the user explicitly specifies a different spatial model:

- **Top:** human actors, initiators, and user entry points.
- **Center (dashed system or container boundary):** internal components positioned by actual dependency topology, data/control flow, and cohesion — never forced into uniform equal-width N×M grid rows or columns merely to balance a rectangle.
- **Sides (left and right outside the boundary):** external libraries, editable packages, upstream providers, and downstream external consumers placed close to the internal components they interact with.
- **Bottom (persistence layer):** persistent data stores, databases, exports/snapshots, logs, and artifact stores. Place **both** input stores (shared datasets, exports, snapshots read by the system) and output stores (runs, artifacts, deliveries, logs) in the bottom persistence tier — never shove an input store into the top actor row just to occupy an empty grid column.

Do **not** force a rigid 4×2 or 4×4 slot matrix onto C4 diagrams, and do **not** collapse a multi-flow C4 architecture map into a single straight `LM_MainPath` (structural C4 views omit `MAIN_PATH_MISSING` unless a main path is explicitly declared; see `docs/DIAGRAM-SOURCE.md`). If a custom `draw-scene-v1` module uses a helper coordinate grid, use it strictly as a fine alignment/snapping aid with generous corridors — never as a coarse slot matrix that dictates where roles sit.

## 2. Zoomable canvas scale and density

Standard interactive Locus Map diagrams are **zoomable and pannable by default** (`docs/DIAGRAM-SOURCE.md`). Do not squeeze cards into a single unzoomed `1600×1000` screen:

- **No artificial width, column, or row caps:** let topology, edge corridors, and label clearance determine canvas extent in both directions.
- **~5 cards across visual baseline:** orient card proportions around roughly **five cards across** at desktop working zoom (not a hard limit — avoid oversized 4-across cards that dominate the whole screen).
- **Readable type at 100%:** size titles (~21–22), body copy (~17–18), role/technology metadata (~14–15), and arrow captions (~16–17) for comfortable reading at 100% zoom (`cardText` in `docs/DIAGRAM-SOURCE.md`). Reserve `--single-screen` strictly for fixed single-screen static exports (slides or handouts) where unzoomed `1600×1000` legibility is an explicit requirement.

## 3. Technical naming and Inspector richness

Carry verified engineering facts from `artifacts/facts.md` into `artifacts/plan.md` before writing code:

- **Every technical card:** specify its explicit C4 role/type, verifiable technical display name, real technology/package/module/CLI/entrypoint/format identifier, and a concise 6–12 word responsibility (see `skills/locus-map-primitives/references/card-presentation.md`).
- **Every directed relation:** use a concrete **action + object** visible label (for example, `Reads export v3`, `Calls score()`, `Publishes package v6` — never vague `Uses` or `Data`) and keep decisive guards visible on the arrow.
- **Every interactive element:** plan grounded Inspector `details` (behavior, limits, contracts), cited `sources`, relevant inline `materials`, and any outgoing `↘` links (`[[links]]`) in the plan before authoring `.mjs`.

## 4. Mandatory Plan Review gate (before writing or updating `.mjs`)

Complete Section 7 of `artifacts/plan.md` **before** creating or editing `<topic>.mjs`:

1. **Component completeness:** check every `Must show` item, boundary, actor, internal module, external dependency, and data store against `artifacts/handoff.md` and `artifacts/facts.md`.
2. **Technical accuracy & card fields:** confirm exact package/module/CLI/contract names, real technology fields, action+object edge labels, visible guards, and grounded citations.
3. **Role-based spatial placement:** verify actors at top, internal components arranged by topology inside the dashed boundary (no forced N×M grid), external libraries/consumers on the sides near their partners, and **both input and output stores** in the bottom persistence layer.
4. **Scale & zoomability:** verify no artificial width/column squeeze, ~5-wide card proportions, spacious label corridors, readable 100% typography, and matching `readingMode` (`interactive` default vs explicit `single-screen`).
5. **Inspector & link coverage:** verify every interactive node and relation has substantive `details`, `sources`, and intended `materials` / `↘` targets.

### How the Plan Review runs

- **Interactive session (with user):** present a concise summary of `artifacts/plan.md` (inventory highlights, ASCII zone sketch, scale/zoomability intent, and any trade-offs) and wait for the user's explicit approval or adjustments before writing `<topic>.mjs` — especially for a new architecture diagram, a multi-canvas set, or a major role/layout reorganization. When the [component checkpoint](../03-preview/component-checkpoint.md) also applies, present `artifacts/plan.md` together with the Step 1 specimen so the user reviews both in one gate without double-waiting. For a minor targeted revision where the user already specified the exact change, update `artifacts/plan.md`, run the checklist, and proceed unless a structural conflict arises.
- **Autonomous or delegated execution (cannot pause for user input):** still persist/update `artifacts/plan.md` **before** editing `<topic>.mjs`, then perform an explicit Plan Review pass — using an authorized independent reviewer when available, or a strict self-review against all five checklist gates — and record the reviewer, verdict (`approved` / `revise`), and any corrections made in Section 7 of `artifacts/plan.md` before writing `.mjs`. Record `Diagram plan: artifacts/plan.md (rev N — <status>)` in `artifacts/handoff.md`.

When revising an existing map later, increment the plan revision (`rev N+1`), update the affected sections and ASCII sketch, re-run the Plan Review gate, and keep `// Plan:` at the top of `<topic>.mjs` in sync.
