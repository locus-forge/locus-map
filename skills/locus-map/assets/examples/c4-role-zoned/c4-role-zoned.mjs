// Purpose: Show which components produce forecasts and publish backtest results.
// Output format: Interactive Locus Map document.
// Composition: C4 component view with two callers and separate input and output stores.
// Authored with: Locus Draw 0.9.4
import { Scene, SCENE_EPOCH, textBox } from '@locus-forge/locus-draw';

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
const CONTRACT = 'forecast-runner-contract.json';

export default ({ cardText }) => {
  const scene = new Scene({ style: 'default', seed: 20261219, now: SCENE_EPOCH });
  const nodes = [];
  const relations = [];

  const box = (x, y, text, width, size, color, extra = {}) =>
    textBox(scene, x, y, text, { width, size, family: 2, metrics: 'helvetica', color, ...extra }).element;

  const titleText = 'Forecast Runner · C4 · Application Components';
  const questionText = 'How do forecast-runner components turn shared input snapshots into model packages and backtest ledgers?';

  scene.group([
    box(32, 18, 'Example   /   Forecast Runner   /   C4 · Application Components', 860, 15, TEAL),
    box(32, 50, titleText, 860, 32, INK),
    box(32, 102, questionText, 840, 17, MUTED, { maxLines: 3 }),
  ]);

  function addC4Rows(elements, { x, top, w, bottomLimit, type, name, tech, body, typeColor, nameColor = INK, techColor = TEAL, bodyColor = BODY }) {
    let cursor = top;
    const rows = [
      [type, cardText.metadata, typeColor, 4],
      [name, cardText.title, nameColor, 4],
      [`[${tech}]`, cardText.metadata, techColor, 8],
      [body, cardText.body, bodyColor, 0],
    ];
    for (const [text, size, color, gap] of rows) {
      const label = box(x + 18, cursor, text, w - 36, size, color, { align: 'center', maxLines: 3, minSize: size });
      elements.push(label);
      cursor += label.height + gap;
    }
    if (cursor > bottomLimit) throw new Error(`${name} needs ${Math.ceil(cursor - bottomLimit)}px more height`);
  }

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

  function actorCard({ x, y, w, h, name, tech, body }) {
    const frame = scene.rect(x, y, w, h, {
      color: BLUE_STROKE,
      backgroundColor: BLUE_STROKE,
      fillStyle: 'solid',
      strokeWidth: 2,
      cornerRadius: 16,
      roughness: 0,
    });
    const icon = { color: '#e1f4f8', backgroundColor: '#e1f4f8', fillStyle: 'solid', strokeWidth: 1.6, roughness: 0 };
    const elements = [
      frame,
      scene.ellipse(x + 30, y + 20, 22, 22, icon),
      scene.rect(x + 18, y + 46, 46, 16, { ...icon, cornerRadius: 6 }),
    ];
    let cursor = y + 12;
    for (const [text, size, color, gap] of [
      ['«person»', cardText.metadata, '#cef0f4', 3],
      [name, cardText.title, '#ffffff', 3],
      [`[${tech}]`, cardText.metadata, '#cef0f4', 10],
    ]) {
      const row = box(x + 84, cursor, text, w - 104, size, color, { minSize: size });
      elements.push(row);
      cursor += row.height + gap;
    }
    const desc = box(x + 20, cursor, body, w - 40, cardText.body, '#ffffff', { maxLines: 2, minSize: cardText.body });
    elements.push(desc);
    if (cursor + desc.height > y + h - 8) throw new Error(`${name} needs more height`);
    scene.group(elements);
    return { label: name, elements, anchorId: frame.id };
  }

  function boxCard({ x, y, w, h, type, name, tech, body, highlight = false, entry = false }, external = false) {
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
    addC4Rows(elements, { x, top: y + 18, w, bottomLimit: y + h - 8, type, name, tech, body, typeColor: stroke });
    scene.group(elements);
    return { label: name, elements, anchorId: frame.id };
  }

  function cylinderStore({ x, y, w, h, name, tech, body, highlight = false }) {
    const stroke = highlight ? TEAL : '#3d6f7c';
    const fill = highlight ? '#eef9f6' : '#f4f8fa';
    const rim = highlight ? '#d2eee8' : '#ddeaf0';
    const capH = 18;
    const strokeWidth = highlight ? 2.1 : 1.8;
    const wall = { color: stroke, strokeWidth, roughness: 0 };
    const anchor = scene.rect(x, y, w, h, { color: 'transparent', backgroundColor: 'transparent', strokeWidth: 1, roughness: 0 });
    const elements = [
      anchor,
      scene.ellipse(x, y + h - capH, w, capH, { ...wall, backgroundColor: fill, fillStyle: 'solid' }),
      scene.rect(x + 1, y + capH / 2, w - 2, h - capH, { color: fill, backgroundColor: fill, fillStyle: 'solid', strokeWidth: 1, roughness: 0 }),
      scene.line([[x, y + capH / 2], [x, y + h - capH / 2]], wall),
      scene.line([[x + w, y + capH / 2], [x + w, y + h - capH / 2]], wall),
      scene.ellipse(x, y, w, capH, { ...wall, backgroundColor: rim, fillStyle: 'solid' }),
    ];
    addC4Rows(elements, {
      x, top: y + capH + 16, w, bottomLimit: y + h - capH - 4,
      type: '«data store»', name, tech, body, typeColor: TEAL,
    });
    scene.group(elements);
    return { label: name, elements, anchorId: anchor.id };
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

  function addNode(id, kind, visual, details, lines) {
    nodes.push({ id, kind, ...visual, details, sources: [`${CONTRACT}:${lines}`] });
    return visual;
  }

  function addEdge(id, from, to, points, label, details, lines) {
    const arrow = scene.arrow(points, {
      color: ARROW,
      strokeWidth: 2.4,
      endArrowhead: 'triangle',
      roughness: 0,
      roundness: null,
    });
    const caption = scene.text(...points[0], label, { family: 2, size: cardText.caption, color: CAPTION });
    relations.push({
      id,
      from,
      to,
      elements: [arrow, caption],
      label: label.replaceAll('\n', ' '),
      details,
      sources: [`${CONTRACT}:${lines}`],
    });
  }

  // Dashed container boundary enclosing internal components arranged by dependency topology.
  boundary(580, 268, 1700, 1068, '«container»  forecast-runner · Python');

  // Top zone: human initiator.
  const analyst = addNode('analyst', 'actor', actorCard({
    x: 1120, y: 20, w: 460, h: 158,
    name: 'Analyst',
    tech: 'CLI · Hydra · Jupyter',
    body: 'Launches snapshot checks, model training, rule calibration, and backtests.',
  }), 'Human operator running `forecast-runner` commands (`train`, `calibrate`, `backtest`) via CLI, Hydra sweeps, or Jupyter before promoting packages to live scoring.', '7-14');

  // Center zone: internal components arranged organically by topology and cohesion.
  const entrypoints = addNode('entrypoints', 'component', boxCard({
    x: 1090, y: 316, w: 520, h: 162,
    type: '«component»',
    name: 'runner.cli',
    tech: 'Python · Hydra',
    body: 'Validates config schemas and disk quotas, then dispatches workflow runs.',
    entry: true,
  }), 'CLI router and Hydra configuration loader. Rejects invalid schemas, mismatched cutoffs, or low disk budget before starting compute.', '16-22');

  const marketPrep = addNode('market_prep', 'component', boxCard({
    x: 628, y: 522, w: 380, h: 180,
    type: '«component»',
    name: 'runner.data',
    tech: 'Python',
    body: 'Aligns intraday bars, holiday calendars, and point-in-time cohorts.',
  }), 'Owns canonical bar frames, trading session calendars, and point-in-time universe alignment. Reads manifest-checked snapshots without importing training modules.', '23-29');

  const training = addNode('training', 'component', boxCard({
    x: 1168, y: 588, w: 388, h: 180,
    type: '«component»',
    name: 'runner.workflows.train',
    tech: 'Python',
    body: 'Checks forecasts on held-out dates and packages the final model.',
    highlight: true,
  }), 'Coordinates temporal walk-forward folds, out-of-fold prediction tables, final model fit, and parity verification before handing packages to the publisher.', '30-37');

  const inference = addNode('inference', 'component', boxCard({
    x: 1844, y: 588, w: 384, h: 180,
    type: '«component»',
    name: 'runner.inference',
    tech: 'Python',
    body: 'Builds feature matrices and serves Predictor.score() from sealed packages.',
  }), 'Owns `FeaturePipeline` and `Predictor.score()`. Keeps serving dependencies isolated from training orchestrators and account simulation code.', '38-43');

  const rulesCalib = addNode('rules_calib', 'component', boxCard({
    x: 744, y: 830, w: 368, h: 180,
    type: '«component»',
    name: 'runner.rules.calibrate',
    tech: 'Python',
    body: 'Tunes deterministic rule parameters on separated selection windows.',
  }), 'Evaluates and calibrates deterministic trading rules on strictly separated selection and evaluation splits without training statistical models.', '44-50');

  const portfolioSim = addNode('portfolio_sim', 'component', boxCard({
    x: 1188, y: 1060, w: 432, h: 180,
    type: '«component»',
    name: 'runner.sim',
    tech: 'Python',
    body: 'Converts signals to target weights and simulates cash, lots, and fees.',
  }), 'Converts both model forecasts and calibrated rule signals into target position weights, simulating cash, lot sizes, execution delay, and fee tiers.', '51-56');

  const artifactPub = addNode('artifact_pub', 'component', boxCard({
    x: 1844, y: 980, w: 384, h: 180,
    type: '«component»',
    name: 'runner.artifacts.writer',
    tech: 'Python',
    body: 'Atomically seals run manifests, model packages, and backtest reports.',
  }), 'Stages run manifests, `package/v2` bundles, and backtest reports under an exclusive lock and publishes atomically without overwriting prior runs.', '57-62');

  // Left outside boundary: external dependency beside its caller.
  const signalService = addNode('signal_service', 'external', boxCard({
    x: 188, y: 830, w: 348, h: 180,
    type: '«external system»',
    name: 'signal-core',
    tech: 'Python · HTTPS',
    body: 'Serves versioned signal formulas over HTTPS.',
  }, true), 'The rule service supplies the formula version selected for the run. The forecast process evaluates that formula against its own input data.', '65-69');

  // Right outside boundary: external consumer beside its provider.
  const servingGw = addNode('serving_gw', 'external', boxCard({
    x: 2420, y: 334, w: 400, h: 180,
    type: '«external system»',
    name: 'scoring-gw',
    tech: 'Python · HTTP',
    body: 'Invokes Predictor.score() on closed bars using sealed model packages.',
  }, true), 'The gateway calls the scoring endpoint over HTTP after a bar closes. The request supplies a model package and the bar window.', '70-75');

  // Bottom persistence layer: both input and output stores sit at the bottom.
  const inputSnapshots = addNode('input_snapshots', 'store', cylinderStore({
    x: 32, y: 1412, w: 660, h: 178,
    name: 'Shared Snapshot Export',
    tech: 'Parquet',
    body: 'Immutable bar and label snapshots pinned to a shared UTC cutoff.',
  }), 'Read-only Parquet snapshot export paired with a manifest pinning a shared UTC cutoff across both ML and deterministic rule workflows.', '78-82');

  const runArtifacts = addNode('run_artifacts', 'store', cylinderStore({
    x: 1676, y: 1412, w: 660, h: 178,
    name: 'Runs & Model Registry',
    tech: 'Parquet · JSON',
    body: 'Stores run manifests, forecasts, backtest ledgers and model packages.',
    highlight: true,
  }), 'Immutable output store holding sealed JSON run manifests, out-of-fold prediction tables, backtest ledgers, and versioned `package/v2` model bundles.', '83-87');

  // Directed connections routed along clean corridors with action + object labels.
  addEdge('analyst-entrypoints', 'analyst', 'entrypoints', [ports(analyst).bottom(), [1350, 224], ports(entrypoints).top()],
    'Runs CLI / Hydra', 'Operator invokes `train`, `calibrate`, or `backtest` with explicit config overrides and snapshot ID.', '12-13');
  addEdge('entrypoints-market_prep', 'entrypoints', 'market_prep', [ports(entrypoints).left(), [818, 397], ports(marketPrep).top()],
    'Validates\nsnapshots', 'Checks the snapshot cutoff and required fields via `runner.data` before processing.', '20');
  addEdge('entrypoints-training', 'entrypoints', 'training', [ports(entrypoints).bottom(1362), ports(training).top()],
    'Starts training', 'Passes validated training config, feature spec, and disk budget to `runner.workflows.train`.', '21');
  addEdge('training-inference', 'training', 'inference', [ports(training).right(), ports(inference).left()],
    'Builds features\n& checks parity', 'Delegates fold feature computation to `FeaturePipeline` and checks packaged `Predictor` parity against training scores.', '34');
  addEdge('serving_gw-inference', 'serving_gw', 'inference', [ports(servingGw).bottom(), [2620, 678], ports(inference).right()],
    'Calls score()\n[HTTP]', 'Live gateway passes a sealed package ID and closed bar window to `Predictor.score()` over the serving adapter.', '74');
  addEdge('market_prep-rules_calib', 'market_prep', 'rules_calib', [ports(marketPrep).bottom(900), ports(rulesCalib).top(900)],
    'Supplies selection\n& eval windows', 'Supplies strictly separated selection and evaluation windows plus session calendar alignment.', '28');
  addEdge('rules_calib-signal_service', 'rules_calib', 'signal_service', [ports(rulesCalib).left(), [662, 920], ports(signalService).right()],
    'Loads signal\nformulas\n[HTTPS]', 'Requests the selected rule definitions from `signal-core` over HTTPS.', '48');
  addEdge('rules_calib-portfolio_sim', 'rules_calib', 'portfolio_sim', [ports(rulesCalib).right(), [1252, 920], ports(portfolioSim).top(1252)],
    'Sends rule\nsignals', 'Transfers calibrated rule signals into the shared position-policy and account simulator.', '49');
  addEdge('training-portfolio_sim', 'training', 'portfolio_sim', [ports(training).bottom(1400), ports(portfolioSim).top(1400)],
    'Sends\nforecasts', 'Supplies out-of-sample forecast tables with fold provenance for economic account evaluation.', '35');
  addEdge('training-artifact_pub', 'training', 'artifact_pub', [ports(training).bottom(1510), [1510, 856], [1920, 856], ports(artifactPub).top(1920)],
    'Writes package v2', 'Stages fold metadata, out-of-fold prediction tables, parity reports, and sealed `package/v2` through `runner.artifacts.writer`.', '36');
  addEdge('inference-artifact_pub', 'inference', 'artifact_pub', [ports(inference).bottom(2080), ports(artifactPub).top(2080)],
    'Loads\npackage v2', 'Reads and validates `package/v2` feature schemas and checksums before deserializing model weights.', '42');
  addEdge('portfolio_sim-artifact_pub', 'portfolio_sim', 'artifact_pub', [ports(portfolioSim).right(1110), ports(artifactPub).left(1110)],
    'Writes backtest\nledger', 'Persists causal trade ledgers, order risk decisions, and fee-sensitivity summaries.', '55');
  addEdge('market_prep-input_snapshots', 'market_prep', 'input_snapshots', [ports(marketPrep).left(), [108, 612], ports(inputSnapshots).top(108)],
    'Reads\nsnapshot v3', 'Reads manifest-verified Parquet partitions from the shared input snapshot without mutating snapshot bytes.', '27');
  addEdge('artifact_pub-run_artifacts', 'artifact_pub', 'run_artifacts', [ports(artifactPub).bottom(2036), [2036, 1266], ports(runArtifacts).top(2036)],
    'Publishes runs\natomically', 'Acquires a directory lock and atomically renames completed staging directories into the registry.', '61');

  return {
    schemaVersion: 1,
    profile: 'draw-scene-v1',
    id: 'c4-role-zoned',
    title: titleText,
    question: questionText,
    scene,
    nodes,
    relations,
  };
};
