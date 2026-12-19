// Purpose: Illustrate a role-zoned C4 Component architecture without forced grids or single-screen squeezing.
// Output format: Interactive zoomable Locus Map page (draw-scene-v1).
// Composition: C4 components with actor on top, organic topology inside a dashed boundary, externals on left/right, and input + output stores at the bottom.
// Authored with: Locus Draw 0.9.4
// Plan: artifacts/plan.md (rev 1, status: self-reviewed)
import { Scene, SCENE_EPOCH, textBox } from '@locus-forge/locus-draw';

const scene = new Scene({ style: 'default', seed: 20261219, now: SCENE_EPOCH });

const INK = '#0f2738';
const BODY = '#243c4d';
const MUTED = '#526b7c';
const TEAL = '#1b6d6c';
const BLUE_STROKE = '#1f4f6b';
const BLUE_FILL = '#edf4f9';
const SLATE_STROKE = '#4f6a7d';
const SLATE_FILL = '#eef3f7';
const ARROW = '#315368';
const CAPTION = '#17384c';

function box(x, y, text, width, size, color, extra = {}) {
  return textBox(scene, x, y, text, {
    width,
    size,
    family: 2,
    metrics: 'helvetica',
    color,
    ...extra,
  }).element;
}

const titleText = 'Forecast Runner · C4 · Application Components';
const summaryText = 'Role-based C4 component view of forecast-runner. Actors sit at top, externals flank the dashed boundary, and both input and output stores sit in the bottom persistence layer.';

const header = [
  box(32, 18, 'Example   /   Forecast Runner   /   C4 · Application Components', 860, 16, TEAL),
  box(32, 52, titleText, 860, 32, INK),
  box(32, 104, summaryText, 820, 17, MUTED, { maxLines: 3 }),
];
scene.group(header);

function boundary(x, y, w, h, title) {
  scene.rect(x, y, w, h, {
    color: '#608098',
    backgroundColor: '#f8fbfd',
    fillStyle: 'solid',
    strokeWidth: 2,
    dashed: true,
    cornerRadius: 20,
    roughness: 0,
  });
  box(x + 26, y + 16, title, w - 52, 18, MUTED);
}

function actorCard({ x, y, w, h, title, tech, body }) {
  const frame = scene.rect(x, y, w, h, {
    color: BLUE_STROKE,
    backgroundColor: BLUE_STROKE,
    fillStyle: 'solid',
    strokeWidth: 2,
    cornerRadius: 16,
    roughness: 0,
  });
  const icon = { color: '#e1f4f8', backgroundColor: '#e1f4f8', fillStyle: 'solid', strokeWidth: 1.6, roughness: 0 };
  const head = scene.ellipse(x + 34, y + 18, 22, 22, icon);
  const shoulders = scene.rect(x + 22, y + 44, 46, 16, { ...icon, cornerRadius: 6 });
  const elements = [
    frame,
    head,
    shoulders,
    box(x + 86, y + 14, title, w - 106, 23, '#ffffff'),
    box(x + 86, y + 46, tech, w - 106, 15, '#cef0f4'),
    box(x + 20, y + 82, body, w - 40, 17, '#ffffff', { maxLines: 2 }),
  ];
  scene.group(elements);
  return { label: title, elements, anchorId: frame.id };
}

function componentOrExternal({ x, y, w, h, roleLabel, title, tech, body, highlight = false, entry = false }, external = false) {
  const stroke = external ? SLATE_STROKE : entry ? BLUE_STROKE : TEAL;
  const fill = external ? SLATE_FILL : entry ? BLUE_FILL : highlight ? '#e1f5ee' : '#f0f9f8';
  const frame = scene.rect(x, y, w, h, {
    color: stroke,
    backgroundColor: fill,
    fillStyle: 'solid',
    strokeWidth: highlight || entry ? 2.4 : 1.8,
    cornerRadius: 12,
    roughness: 0,
  });
  const elements = [frame];
  let top = y + 14;
  function row(value, size, color, gap) {
    const label = box(x + 18, top, value, w - 36, size, color, { align: 'center', maxLines: 3, minSize: size });
    elements.push(label);
    top += label.height + gap;
  }
  row(roleLabel, 15, stroke, 5);
  row(title, 21, INK, 5);
  row(tech, 15, TEAL, 10);
  row(body, 17, BODY, 0);
  if (top > y + h - 8) throw new Error(`${title} needs at least ${Math.ceil(top - y + 12)}px height`);
  scene.group(elements);
  return { label: title, elements, anchorId: frame.id };
}

const componentCard = options => componentOrExternal(options, false);
const externalCard = options => componentOrExternal(options, true);

function cylinderStore({ x, y, w, h, roleLabel, title, tech, body, highlight = false }) {
  const stroke = highlight ? TEAL : '#3d6f7c';
  const fill = highlight ? '#eef9f6' : '#f4f8fa';
  const rim = highlight ? '#d2eee8' : '#ddeaf0';
  const capH = 18;
  const anchor = scene.rect(x, y, w, h, {
    color: 'transparent',
    backgroundColor: 'transparent',
    strokeWidth: 1,
    roughness: 0,
  });
  const bottomCap = scene.ellipse(x, y + h - capH, w, capH, {
    color: stroke,
    backgroundColor: fill,
    fillStyle: 'solid',
    strokeWidth: highlight ? 2.1 : 1.8,
    roughness: 0,
  });
  const bodyFill = scene.rect(x + 1, y + capH / 2, w - 2, h - capH, {
    color: fill,
    backgroundColor: fill,
    fillStyle: 'solid',
    strokeWidth: 1,
    roughness: 0,
  });
  const leftWall = scene.line([[x, y + capH / 2], [x, y + h - capH / 2]], {
    color: stroke,
    strokeWidth: highlight ? 2.1 : 1.8,
    roughness: 0,
  });
  const rightWall = scene.line([[x + w, y + capH / 2], [x + w, y + h - capH / 2]], {
    color: stroke,
    strokeWidth: highlight ? 2.1 : 1.8,
    roughness: 0,
  });
  const topCap = scene.ellipse(x, y, w, capH, {
    color: stroke,
    backgroundColor: rim,
    fillStyle: 'solid',
    strokeWidth: highlight ? 2.1 : 1.8,
    roughness: 0,
  });
  const elements = [
    anchor,
    bottomCap,
    bodyFill,
    leftWall,
    rightWall,
    topCap,
    box(x + 18, y + 25, roleLabel, w - 36, 15, TEAL, { align: 'center' }),
    box(x + 18, y + 50, title, w - 36, 21, INK, { align: 'center' }),
    box(x + 18, y + 83, tech, w - 36, 15, TEAL, { align: 'center' }),
    box(x + 20, y + 112, body, w - 40, 17, BODY, { align: 'center', maxLines: 2 }),
  ];
  scene.group(elements);
  return { label: title, elements, anchorId: anchor.id };
}

function ports(visual) {
  const { x, y, width, height } = visual.elements.find(element => element.id === visual.anchorId);
  return {
    left: (at = y + height / 2) => [x - 3, at],
    right: (at = y + height / 2) => [x + width + 3, at],
    top: (at = x + width / 2) => [at, y - 3],
    bottom: (at = x + width / 2) => [at, y + height + 3],
  };
}

function edge(points, label) {
  const arrow = scene.arrow(points, {
    color: ARROW,
    strokeWidth: 2.4,
    endArrowhead: 'triangle',
    roughness: 0,
    roundness: null,
  });
  const caption = scene.text(...points[0], label, { family: 2, size: 17, color: CAPTION });
  return { elements: [arrow, caption], label: label.replaceAll('\n', ' ') };
}

// Dashed container boundary enclosing internal components arranged by topology (not a forced grid).
boundary(580, 268, 1700, 1068, '«container»  forecast-runner · Python');

// Top zone: human initiator.
const analyst = actorCard({
  x: 1120, y: 24, w: 460, h: 148,
  title: 'Analyst',
  tech: '[CLI · Hydra · Notebooks]',
  body: 'Launches snapshot checks, model training, rule calibration, and backtests.',
});

// Center zone: internal components arranged organically by dependency topology and cohesion.
const entrypoints = componentCard({
  x: 1090, y: 316, w: 520, h: 158,
  roleLabel: '«entrypoint · CLI»',
  title: 'CLI & Config Entrypoints',
  tech: '[runner.cli · runner.config]',
  body: 'Validates config schemas, disk quotas, and dispatches workflow runs.',
  entry: true,
});

const marketPrep = componentCard({
  x: 628, y: 522, w: 380, h: 174,
  roleLabel: '«component · runner.data»',
  title: 'Series & Calendar Prep',
  tech: '[data.bars · data.calendar]',
  body: 'Aligns intraday bars, holiday calendars, and point-in-time cohorts.',
});

const training = componentCard({
  x: 1168, y: 588, w: 388, h: 174,
  roleLabel: '«component · training»',
  title: 'Model Training',
  tech: '[workflows.train · oof]',
  body: 'Runs rolling time folds, OOF scoring, and final model packaging.',
  highlight: true,
});

const inference = componentCard({
  x: 1844, y: 588, w: 384, h: 174,
  roleLabel: '«component · runner.ml»',
  title: 'Features & Inference',
  tech: '[features · predictor]',
  body: 'Builds feature matrices and serves Predictor.score() from packages.',
});

const rulesCalib = componentCard({
  x: 744, y: 830, w: 368, h: 174,
  roleLabel: '«component · runner.rules»',
  title: 'Rule Calibration',
  tech: '[rules.calibrate · splits]',
  body: 'Tunes deterministic rule parameters on separated selection windows.',
});

const portfolioSim = componentCard({
  x: 1188, y: 1060, w: 432, h: 174,
  roleLabel: '«component · runner.sim»',
  title: 'Position & Account Sim',
  tech: '[policy · event_account]',
  body: 'Converts signals to target weights and simulates cash, lots, and fees.',
});

const artifactPub = componentCard({
  x: 1844, y: 980, w: 384, h: 174,
  roleLabel: '«component · runner.io»',
  title: 'Artifact Publisher',
  tech: '[artifacts.writer · reports]',
  body: 'Atomically seals manifests, model packages, and run summaries.',
});

// Left outside boundary: external package/library near its caller.
const signalSdk = externalCard({
  x: 204, y: 830, w: 332, h: 174,
  roleLabel: '«external library · package»',
  title: 'Signal Core SDK',
  tech: '[signal-core · rules-api]',
  body: 'Shared market loaders and canonical deterministic signal formulas.',
});

// Right outside boundary: external consumer near its provider.
const servingGw = externalCard({
  x: 2420, y: 334, w: 400, h: 174,
  roleLabel: '«external consumer»',
  title: 'Live Scoring Gateway',
  tech: '[scoring-gw · serve]',
  body: 'Loads sealed packages and invokes Predictor.score() at runtime.',
});

// Bottom persistence layer: BOTH input store and output store stay at the bottom.
const inputSnapshots = cylinderStore({
  x: 32, y: 1412, w: 660, h: 178,
  roleLabel: '«data store · input»',
  title: 'Shared Snapshot Export',
  tech: '[data/snapshots/{id}/ · Parquet]',
  body: 'Immutable bar and label snapshots with shared cutoff timestamp.',
});

const runArtifacts = cylinderStore({
  x: 1676, y: 1412, w: 660, h: 178,
  roleLabel: '«data store · output»',
  title: 'Runs & Model Registry',
  tech: '[outputs/runs · packages/v2]',
  body: 'Immutable run manifests, OOF tables, backtest ledgers, and packages.',
  highlight: true,
});

// Directed connections routed cleanly with action + object captions.
const relAnalystEntry = edge([ports(analyst).bottom(), [1350, 224], ports(entrypoints).top()], 'Runs CLI / Hydra');
const relEntryMarket = edge([ports(entrypoints).left(), [818, 395], ports(marketPrep).top()], 'Validates\nsnapshots');
const relEntryTraining = edge([ports(entrypoints).bottom(1362), ports(training).top()], 'Starts training');
const relTrainingInference = edge([ports(training).right(), ports(inference).left()], 'Builds features\n& checks parity');
const relServingInference = edge([ports(servingGw).bottom(), [2620, 675], ports(inference).right()], 'Calls score()');
const relMarketRules = edge([ports(marketPrep).bottom(900), ports(rulesCalib).top(900)], 'Supplies selection\n& eval windows');
const relRulesSdk = edge([ports(rulesCalib).left(), [662, 917], ports(signalSdk).right()], 'Loads signal\nformulas');
const relRulesSim = edge([ports(rulesCalib).right(), [1252, 917], ports(portfolioSim).top(1252)], 'Sends rule\nsignals');
const relTrainingSim = edge([ports(training).bottom(1400), ports(portfolioSim).top(1400)], 'Feeds OOF\nforecasts');
const relTrainingArtifacts = edge([ports(training).bottom(1510), [1510, 856], [1920, 856], ports(artifactPub).top(1920)], 'Writes package v2');
const relInferenceArtifacts = edge([ports(inference).bottom(2080), ports(artifactPub).top(2080)], 'Loads\npackage v2');
const relSimArtifacts = edge([ports(portfolioSim).right(1110), ports(artifactPub).left(1110)], 'Writes backtest\nledger');
const relMarketInput = edge([ports(marketPrep).left(), [114, 609], ports(inputSnapshots).top(114)], 'Reads\nsnapshot v3');
const relArtifactsRuns = edge([ports(artifactPub).bottom(2036), [2036, 1266], ports(runArtifacts).top(2036)], 'Publishes runs\natomically');

export default {
  schemaVersion: 1,
  profile: 'draw-scene-v1',
  id: 'c4-role-zoned',
  title: titleText,
  question: summaryText,
  scene,
  nodes: [
    {
      id: 'analyst',
      ...analyst,
      kind: 'actor',
      details: 'Human operator running `forecast-runner` commands via CLI, Hydra parameter sweeps, or Jupyter notebooks before promoting models to live scoring.',
      sources: ['docs/runbooks/launch.md:1-32'],
    },
    {
      id: 'entrypoints',
      ...entrypoints,
      kind: 'component',
      details: 'Command router (`runner.cli`) and configuration loader (`runner.config`). Validates schema types, cutoff bounds, and disk budget before invoking workflows.',
      sources: ['src/runner/cli.py:18-94'],
    },
    {
      id: 'market_prep',
      ...marketPrep,
      kind: 'component',
      details: 'Owns canonical intraday bar frames, trading session calendars, and point-in-time universe alignment. Reads manifest-checked input snapshots without importing training modules.',
      sources: ['src/runner/data/bars.py:12-88'],
    },
    {
      id: 'training',
      ...training,
      kind: 'component',
      details: 'Coordinates temporal walk-forward folds, out-of-sample (OOF) prediction tables, final model fit, and inference parity verification before artifact publication.',
      sources: ['src/runner/workflows/train.py:24-140'],
    },
    {
      id: 'inference',
      ...inference,
      kind: 'component',
      details: 'Domain owner of `FeaturePipeline` and `Predictor`. Import boundaries ensure `runner.ml` never imports training orchestrators or simulation code.',
      sources: ['src/runner/inference/predictor.py:15-76'],
    },
    {
      id: 'rules_calib',
      ...rulesCalib,
      kind: 'component',
      details: 'Evaluates and calibrates deterministic trading rules on strictly separated selection and evaluation splits without training statistical models.',
      sources: ['src/runner/rules/calibrate.py:10-92'],
    },
    {
      id: 'portfolio_sim',
      ...portfolioSim,
      kind: 'component',
      details: 'Converts both ML OOF forecasts and calibrated rule signals into target position weights and simulates cash, lot sizes, execution delay, and fee tiers.',
      sources: ['src/runner/sim/event_account.py:20-118'],
    },
    {
      id: 'artifact_pub',
      ...artifactPub,
      kind: 'component',
      details: 'Writes run manifests, `package/v2` bundles, and backtest reports into a locked staging directory and publishes atomically without overwriting prior runs.',
      sources: ['src/runner/artifacts/writer.py:14-105'],
    },
    {
      id: 'signal_sdk',
      ...signalSdk,
      kind: 'external',
      details: 'External editable library (`signal-core`) supplying canonical rule formulas and market data loaders. Local formula forks inside `forecast-runner` are prohibited.',
      sources: ['packages/signal-core/README.md:1-45'],
    },
    {
      id: 'serving_gw',
      ...servingGw,
      kind: 'external',
      details: 'External live serving service (`scoring-gw`) that installs `forecast-runner` as a dependency, validates a sealed `package/v2`, and invokes `Predictor.score()` on closed bars.',
      sources: ['services/scoring-gw/adapter.py:1-58'],
    },
    {
      id: 'input_snapshots',
      ...inputSnapshots,
      kind: 'store',
      details: 'Persistent input directory `data/snapshots/{id}/` containing Parquet partitions and `manifest.json` pinning a shared `cutoff_utc` timestamp across ML and rule branches.',
      sources: ['src/runner/data/export.py:1-64'],
    },
    {
      id: 'run_artifacts',
      ...runArtifacts,
      kind: 'store',
      details: 'Immutable persistent output storage (`outputs/runs/` and `packages/v2/`) holding sealed manifests, OOF Parquet predictions, model packages, and backtest ledgers.',
      sources: ['src/runner/artifacts/manifest.py:1-72'],
    },
  ],
  relations: [
    {
      id: 'analyst-entrypoints',
      from: 'analyst',
      to: 'entrypoints',
      ...relAnalystEntry,
      details: 'Operator invokes `forecast-runner train|calibrate|backtest` with explicit config overrides and snapshot selection.',
      sources: ['src/runner/cli.py:18-45'],
    },
    {
      id: 'entrypoints-market_prep',
      from: 'entrypoints',
      to: 'market_prep',
      ...relEntryMarket,
      details: 'Entrypoints verify snapshot manifest hashes and cutoff compatibility via `data.bars` before starting compute.',
      sources: ['src/runner/cli.py:50-72'],
    },
    {
      id: 'entrypoints-training',
      from: 'entrypoints',
      to: 'training',
      ...relEntryTraining,
      details: 'Passes validated `TrainConfig`, feature specification, and disk budget to `workflows.train`.',
      sources: ['src/runner/workflows/train.py:24-48'],
    },
    {
      id: 'training-inference',
      from: 'training',
      to: 'inference',
      ...relTrainingInference,
      details: 'Delegates fold feature computation to `FeaturePipeline` and runs packaged `Predictor` parity checks against training outputs.',
      sources: ['src/runner/workflows/train.py:60-112'],
    },
    {
      id: 'serving_gw-inference',
      from: 'serving_gw',
      to: 'inference',
      ...relServingInference,
      details: 'Live gateway instantiates `Predictor.from_package()` and calls `score()` on closed bars without loading training dependencies.',
      sources: ['services/scoring-gw/adapter.py:22-54'],
    },
    {
      id: 'market_prep-rules_calib',
      from: 'market_prep',
      to: 'rules_calib',
      ...relMarketRules,
      details: 'Provides separate `selection` and `evaluation` Parquet windows plus trading calendar alignment.',
      sources: ['src/runner/rules/calibrate.py:18-44'],
    },
    {
      id: 'rules_calib-signal_sdk',
      from: 'rules_calib',
      to: 'signal_sdk',
      ...relRulesSdk,
      details: 'Imports canonical rule definitions from installed `signal-core` and pins the package version in run metadata.',
      sources: ['packages/signal-core/README.md:18-40'],
    },
    {
      id: 'rules_calib-portfolio_sim',
      from: 'rules_calib',
      to: 'portfolio_sim',
      ...relRulesSim,
      details: 'Transfers calibrated rule `SignalFrame` streams into the shared position-policy and account simulator.',
      sources: ['src/runner/sim/event_account.py:25-48'],
    },
    {
      id: 'training-portfolio_sim',
      from: 'training',
      to: 'portfolio_sim',
      ...relTrainingSim,
      details: 'Supplies out-of-sample forecast tables with fold provenance for economic account evaluation.',
      sources: ['src/runner/sim/event_account.py:49-76'],
    },
    {
      id: 'training-artifact_pub',
      from: 'training',
      to: 'artifact_pub',
      ...relTrainingArtifacts,
      details: 'Writes fold metadata, OOF predictions, parity reports, and sealed `package/v2` through `artifacts.writer`.',
      sources: ['src/runner/artifacts/writer.py:30-68'],
    },
    {
      id: 'inference-artifact_pub',
      from: 'inference',
      to: 'artifact_pub',
      ...relInferenceArtifacts,
      details: 'Loads and validates `package/v2` feature schemas and checksums before deserializing model weights.',
      sources: ['src/runner/inference/predictor.py:28-52'],
    },
    {
      id: 'portfolio_sim-artifact_pub',
      from: 'portfolio_sim',
      to: 'artifact_pub',
      ...relSimArtifacts,
      details: 'Persists causal trade ledgers, order risk decisions, and 1x/1.5x/2x fee sensitivity summaries.',
      sources: ['src/runner/artifacts/writer.py:69-98'],
    },
    {
      id: 'market_prep-input_snapshots',
      from: 'market_prep',
      to: 'input_snapshots',
      ...relMarketInput,
      details: 'Reads manifest-verified Parquet partitions from `data/snapshots/{id}/` without mutating snapshot bytes.',
      sources: ['src/runner/data/export.py:20-58'],
    },
    {
      id: 'artifact_pub-run_artifacts',
      from: 'artifact_pub',
      to: 'run_artifacts',
      ...relArtifactsRuns,
      details: 'Publishes completed staging directories into `outputs/runs/` and `packages/v2/` via exclusive lock and atomic rename.',
      sources: ['src/runner/artifacts/writer.py:80-105'],
    },
  ],
};
