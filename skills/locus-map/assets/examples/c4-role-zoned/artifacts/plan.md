# Diagram Plan: Forecast Runner · C4 · Application Components

- **Topic / ID:** `c4-role-zoned`
- **Plan revision:** `rev 1`
- **Source repository & revision:** `locus-map (invented neutral example)`
- **Route & format:** `draw-scene-v1` (`.mjs`)
- **Reading mode:** `interactive` (default zoomable/pannable)
- **Plan review status:** `self-reviewed (autonomous)`

## 1. Reader question & boundaries

- **Reader question:** Which components inside `forecast-runner` turn shared input snapshots into published model packages and backtest ledgers, and how do external libraries, live serving, and persistent stores connect to them?
- **Audience & language:** Backend and ML engineers onboarding onto the application (`en`).
- **Inside boundary:** `«container» forecast-runner · Python` — CLI/Hydra entrypoints, series preparation, model training orchestrator, feature/inference engine, rule calibration, position/account simulation, and atomic artifact publishing.
- **Outside / excluded:** Human analyst (`Top`), editable external `Signal Core SDK` (`Left`), external `Live Scoring Gateway` (`Right`), persistent input snapshots and output run registry (`Bottom`). Live broker execution and cluster scheduling are outside this view.

## 2. Inventory (exact technical names)

| ID | Zone / Role | Display name | Exact technical name | Responsibility (6-12 words) | Sources |
| --- | --- | --- | --- | --- | --- |
| `analyst` | Top · Actor | Analyst | `[CLI · Hydra · Notebooks]` | Launches snapshot checks, training, rule calibration, and backtests. | `docs/runbooks/launch.md:1-32` |
| `entrypoints` | Center · Entrypoint | CLI & Config Entrypoints | `[runner.cli · runner.config]` | Validates config schemas, disk quotas, and dispatches workflow runs. | `src/runner/cli.py:18-94` |
| `market_prep` | Center · Component | Series & Calendar Prep | `[data.bars · data.calendar]` | Aligns intraday bars, holiday calendars, and point-in-time cohorts. | `src/runner/data/bars.py:12-88` |
| `training` | Center · Component | Model Training | `[workflows.train · oof]` | Runs rolling time folds, OOF scoring, and final model packaging. | `src/runner/workflows/train.py:24-140` |
| `inference` | Center · Component | Features & Inference | `[features · predictor]` | Builds feature matrices and serves Predictor.score() from packages. | `src/runner/inference/predictor.py:15-76` |
| `rules_calib` | Center · Component | Rule Calibration | `[rules.calibrate · splits]` | Tunes deterministic rule parameters on separated selection windows. | `src/runner/rules/calibrate.py:10-92` |
| `portfolio_sim` | Center · Component | Position & Account Sim | `[policy · event_account]` | Converts signals to target weights and simulates cash, lots, and fees. | `src/runner/sim/event_account.py:20-118` |
| `artifact_pub` | Center · Component | Artifact Publisher | `[artifacts.writer · reports]` | Atomically seals manifests, model packages, and run summaries. | `src/runner/artifacts/writer.py:14-105` |
| `signal_sdk` | Left · External library | Signal Core SDK | `[signal-core · rules-api]` | Shared market loaders and canonical deterministic signal formulas. | `packages/signal-core/README.md:1-45` |
| `serving_gw` | Right · External consumer | Live Scoring Gateway | `[scoring-gw · serve]` | Loads sealed packages and invokes Predictor.score() at runtime. | `services/scoring-gw/adapter.py:1-58` |
| `input_snapshots` | Bottom · Input store | Shared Snapshot Export | `[data/snapshots/{id}/ · Parquet]` | Immutable bar and label snapshots with shared cutoff timestamp. | `src/runner/data/export.py:1-64` |
| `run_artifacts` | Bottom · Output store | Runs & Model Registry | `[outputs/runs · packages/v2]` | Immutable run manifests, OOF tables, backtest ledgers, and packages. | `src/runner/artifacts/manifest.py:1-72` |

## 3. Directed relations & citations

| ID | From -> To | Visible label (action + object) | Guard / condition | Inspector detail summary | Sources |
| --- | --- | --- | --- | --- | --- |
| `analyst-entrypoints` | `analyst -> entrypoints` | `Runs CLI / Hydra` | none | Invokes `forecast-runner` subcommands with explicit config overrides. | `src/runner/cli.py:18-45` |
| `entrypoints-market_prep` | `entrypoints -> market_prep` | `Validates snapshots` | none | Verifies snapshot manifest integrity and cutoff alignment before compute. | `src/runner/cli.py:50-72` |
| `entrypoints-training` | `entrypoints -> training` | `Starts training` | none | Dispatches validated `TrainConfig` and disk budget to `workflows.train`. | `src/runner/workflows/train.py:24-48` |
| `training-inference` | `training -> inference` | `Builds features & checks parity` | none | Calls `FeaturePipeline` for fold features and `Predictor` for parity checks. | `src/runner/workflows/train.py:60-112` |
| `serving_gw-inference` | `serving_gw -> inference` | `Calls score()` | none | Loads sealed package metadata and calls `Predictor.score()` on closed bars. | `services/scoring-gw/adapter.py:22-54` |
| `market_prep-rules_calib` | `market_prep -> rules_calib` | `Supplies selection & eval windows` | none | Supplies separate selection and evaluation Parquet roles to rule search. | `src/runner/rules/calibrate.py:18-44` |
| `rules_calib-signal_sdk` | `rules_calib -> signal_sdk` | `Loads signal formulas` | none | Calls installed `signal-core` formulas instead of duplicating rule code. | `packages/signal-core/README.md:18-40` |
| `rules_calib-portfolio_sim` | `rules_calib -> portfolio_sim` | `Sends rule signals` | none | Passes calibrated rule `SignalFrame` slices to position policy sizing. | `src/runner/sim/event_account.py:25-48` |
| `training-portfolio_sim` | `training -> portfolio_sim` | `Feeds OOF forecasts` | none | Feeds out-of-sample forecast tables with model provenance into sizing. | `src/runner/sim/event_account.py:49-76` |
| `training-artifact_pub` | `training -> artifact_pub` | `Writes package v2` | none | Stages folds, OOF tables, parity checks, and `package/v2` through writer. | `src/runner/artifacts/writer.py:30-68` |
| `inference-artifact_pub` | `inference -> artifact_pub` | `Loads package v2` | none | Reads sealed feature manifest and model weights via `artifacts.writer`. | `src/runner/inference/predictor.py:28-52` |
| `portfolio_sim-artifact_pub` | `portfolio_sim -> artifact_pub` | `Writes backtest ledger` | none | Persists causal trades, fee sensitivity, and account summary reports. | `src/runner/artifacts/writer.py:69-98` |
| `market_prep-input_snapshots` | `market_prep -> input_snapshots` | `Reads snapshot v3` | none | Loads manifest-verified Parquet partitions along the left outer corridor. | `src/runner/data/export.py:20-58` |
| `artifact_pub-run_artifacts` | `artifact_pub -> run_artifacts` | `Publishes runs atomically` | none | Acquires directory lock and renames completed staging dir atomically. | `src/runner/artifacts/writer.py:80-105` |

## 4. Role-based spatial zoning & layout sketch

- **Top (actors / initiators):** `analyst`
- **Center (inside dashed boundary — arranged by dependency topology and cohesion, no forced N×M grid):** `entrypoints` (top-center), `market_prep` (upper-left), `training` (center, staggered lower), `inference` (center-right), `rules_calib` (lower-left, shifted right of `market_prep`), `portfolio_sim` (bottom-center), `artifact_pub` (lower-right, staggered above `portfolio_sim`)
- **Left outside boundary (external libraries):** `signal_sdk` beside `rules_calib`
- **Right outside boundary (external consumers):** `serving_gw` beside `inference`
- **Bottom (persistence layer — BOTH input and output stores):** `input_snapshots` (bottom-left cylinder) and `run_artifacts` (bottom-right cylinder)

```text
                                   [ Top: Analyst ]
                                          |
    +--- dashed boundary: «container» forecast-runner · Python -----------+
    |                            [ CLI & Entrypoints ]                    |
    |                             /                 \                     |  [ Right: Live ]
    |      [ Series & Calendar ] -         [ Model Training ] -> [ Features & Inf ] <- [ Scoring GW ]
    |        /        |                     |         \               |   |
 [ Left: ]  /    [ Rule Calib ]             |          \              |   |
 [ Signal ]<----/       \                   v           \             v   |
 [ SDK   ]  |            --> [ Position & Account Sim ] -> [ Artifact Pub ]
    +-------+-------------------------------------------------------+-----+
            |                                                       v
  (( Bottom: Shared Snapshot Export ))             (( Bottom: Runs & Model Registry ))
```

## 5. Scale, density & zoomability intent

- **Canvas scale:** Interactive zoomable/pannable canvas (~2788 × 1572 scene units, ~5.5 card widths across; no artificial width/column/row cap).
- **Card density orientation:** ~5 cards across at working reading zoom (`cardWidth ~368-432` for components, generous 170–280 px label corridors).
- **Typography:** Helvetica (`family: 2`) at readable 100% sizes (`title: 22`, `body: 17`, `role/tech: 15`, `edge caption: 17`).
- **Coordinate aid:** Free topology coordinates; no coarse N×M slot matrix.

## 6. Canvas vs Inspector & drill-down links

- **Visible with Inspector closed:** Role zones, exact namespace/module/format identifiers, action+object arrows, and clear input vs output persistence separation at the bottom.
- **Inspector details & materials:** Per-node behavioral contracts, import-boundary limits, and illustrative source paths in `sources`.
- **Outgoing `↘` links:** None (standalone example).

## 7. Plan Review gate (completed BEFORE writing `c4-role-zoned.mjs`)

- [x] **Component completeness:** Actor, 7 internal components, left external SDK, right external consumer, and both input/output stores are listed and connected.
- [x] **Technical accuracy & card fields:** Every card has role/type, verifiable display name, real technical slot, concise responsibility, action+object edge labels, and citations.
- [x] **C4 role-based spatial placement (no forced grid):** Actor at top; internal components follow organic dependency topology inside dashed boundary (staggered rows and columns, no forced N×M grid); external library on left and external consumer on right near their partners; **both** `input_snapshots` and `run_artifacts` sit in the bottom persistence layer.
- [x] **Scale, density & zoomability:** Zoomable interactive canvas (~2788 × 1572, ~5–6 cards wide), readable 100% typography, spacious corridors, zero crossings.
- [x] **Inspector & link richness:** Every semantic node and relation carries concrete `details` and `sources`.

- **Reviewer:** `self-review (autonomous)`
- **Verdict:** `approved`
- **Review notes & fixes applied:** Verified left outer corridor (`x = 114`) clears `signal_sdk` (`x = 204`) by 90 px so `market_prep -> input_snapshots` reaches the bottom persistence tier without crossing any card or arrow, and kept boundary-crossing captions off the dashed container stroke.
