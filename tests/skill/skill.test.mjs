import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, realpath, stat, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { intake } from '../../skills/locus-map-primitives/assets/batch/sources.mjs';
import { cases as researchExamples } from '../../skills/locus-map-research/assets/examples/cases.mjs';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { createSceneSkeleton as createSceneSkeletonRaw, createScene } from '../../src/adapter/index.js';
import { layoutEngines } from '../setup.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { inspectDiagramLayout } from '../../src/authoring/diagramLayoutChecks.js';
import { buildProjectCatalogSnapshot } from '../../scripts/lib/project-catalog.mjs';
import { parsePlantumlSource, printPlantumlSource } from '@locus-forge/locus-draw/source';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const root = fileURLToPath(new URL('../../', import.meta.url));
const skillRoot = path.join(root, 'skills/locus-map');
const mainPath = path.join(skillRoot, 'SKILL.md');
const examplePath = path.join(root, 'tests/fixtures/contract/semantic.json');
const drawSkill = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
const read = (file) => readFile(file, 'utf8');

async function filesBelow(directory) {
  const results = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...await filesBelow(file));
    else if (entry.isFile()) results.push(file);
    else assert.fail(`Unexpected non-regular skill resource: ${file}`);
  }
  return results;
}

for (const name of ['locus-map', 'locus-map-draft', 'locus-map-primitives']) {
  const skillRoot = path.join(root, 'skills', name);
  const mainPath = path.join(skillRoot, 'SKILL.md');
  test(name + ' follows the compact two-field Locus profile', async () => {
    const source = await read(mainPath);
    assert.ok(source.endsWith('\n'));
    assert.ok(!source.includes('\r'));
    assert.ok((source.match(/\n/g) ?? []).length <= 120);
    assert.ok([...source].length <= 8000);
    const match = /^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: ("[^\n]+")\n---\n([\s\S]+)$/.exec(source);
    assert.ok(match, 'Expected exactly the supported name and description metadata');
    assert.equal(match[1], path.basename(skillRoot));
    const description = JSON.parse(match[2]);
    assert.ok(description.trim().length > 0 && [...description].length <= 300);
    assert.ok(match[3].split('\n').every(line => [...line].length <= 200));
    assert.equal((match[3].match(/^```/gm) ?? []).length % 2, 0);
  });

  test(name + ' resolves links and reaches its supporting resources', async () => {
    const files = await filesBelow(skillRoot);
    const outgoing = new Map();
    for (const file of files.filter(file => file.endsWith('.md'))) {
      const source = await read(file);
      const targets = [];
      for (const [, href] of source.matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
        if (/^https:\/\//.test(href)) {
          const url = new URL(href);
          assert.equal(url.username + url.password, '');
          continue;
        }
        const target = path.resolve(path.dirname(file), href.split('#')[0]);
        assert.ok(target.startsWith(`${skillRoot}${path.sep}`), `Escaping link: ${href}`);
        assert.ok((await stat(target)).isFile(), `Missing link: ${href}`);
        targets.push(target);
      }
      outgoing.set(file, targets);
    }
    const reached = new Set([mainPath]);
    const pending = [mainPath];
    while (pending.length) {
      for (const target of outgoing.get(pending.pop()) ?? []) {
        if (!reached.has(target)) { reached.add(target); pending.push(target); }
      }
    }
    for (const file of files) assert.ok(reached.has(file), `Orphan skill resource: ${file}`);
    const main = await read(mainPath);
    for (const [, file] of main.matchAll(/`((?:docs|src)\/[^`]+\.(?:md|js))`/g)) {
      assert.ok((await stat(path.join(root, file))).isFile(), `Missing product reference: ${file}`);
    }
  });
}

test('contract fixture carries an explicit proposal and evidence gap', async () => {
  const model = parseAndValidate(await read(examplePath));
  assert.equal(model.nodes.length, 2);
  assert.equal(model.edges.length, 1);
  assert.ok([...model.nodes, ...model.edges].every(item => item.status === 'proposed'));
  for (const item of [...model.nodes, ...model.edges]) {
    assert.ok(item.evidence.length > 0);
    for (const id of item.evidence) assert.equal(model.evidence[id].state, 'missing');
  }
  assert.deepEqual(model.assets, {});
  const skeleton = createSceneSkeleton(model);
  assert.ok(Array.isArray(skeleton) && skeleton.length > 0);
  // This test deliberately does not promote a skeleton to a renderer result.
  await assert.rejects(createScene(model), error =>
    error.name === 'SceneAdapterError' && error.diagnostics.some(item => item.code === 'BROWSER_REQUIRED'));
});

test('standard skill and handoff require one shared reader-communication contract', async () => {
  const main = await read(mainPath);
  const handoff = await read(path.join(skillRoot, 'assets/artifact-handoff.md'));
  const pi = await read(path.join(skillRoot, 'references/04-author/pi-handoff.md'));
  const guide = await read(path.join(root, 'docs/DIAGRAM-COMMUNICATION.md'));
  for (const text of [main, handoff, pi]) {
    assert.match(text, /docs\/DIAGRAM-COMMUNICATION\.md/);
    assert.match(text, /outputLanguage/);
    assert.match(text, /audience/);
    assert.match(text, /reader-question/);
  }
  assert.match(guide, /one trusted `\.mjs` file is the authored semantic source/);
  assert.match(guide, /generated `model\.json` is the canonical persisted/);
  assert.match(guide, /That editor is deferred/);
  assert.match(guide, /Role fills do not encode\nclaim status/);
  assert.match(guide, /language the\s+user asked for; without an explicit choice, use the language of the request/);
  assert.match(guide, /Never enumerate arbitrary metadata/);
  assert.match(guide, /A private handler name is not a public API/);
  assert.match(guide, /what each main component owns, delegates and cannot do/);
  assert.match(guide, /technical\.presentation: "explained-v4"/);
  assert.match(guide, /marker roster is a contract error/);
  assert.match(guide, /Native Pi execution remains separately blocked/);
  assert.match(guide, /https:\/\/c4model\.com\/diagrams\/checklist/);
  assert.match(guide, /Archify 3\.0\.1: its authoring defaults preserve relationship\/condition\/boundary/);
});

const documentedCommands = [...(await read(mainPath)).matchAll(/```sh\n([^`]+)```/g)].map(match => match[1].trim());
const builds = ['mjs', 'puml'].map((extension, index) => ({ extension, command: documentedCommands[index] }));

test('the skill builds a namesake module first and offers PlantUML as an alternative', () => {
  assert.equal(documentedCommands.length, 3);
  for (const { extension, command } of builds) {
    assert.equal(command, `"$MAP_BIN" build --source .locus-map/intake/intake.${extension} --out-dir .locus-map/intake/artifacts/builds/1`);
  }
  assert.match(documentedCommands[2], /^"\$MAP_BIN" view(?: \S+)?$/);
});

for (const { extension, command } of builds) test(`documented ${extension} command builds the intake example`, {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 240_000,
}, async t => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'locus-map-command-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const topic = path.join(cwd, '.locus-map/intake');
  await mkdir(path.join(topic, 'artifacts/builds'), { recursive: true });
  const source = extension === 'mjs' ? `export default ${JSON.stringify(intake)};\n`
    : await read(path.join(root, 'skills/locus-map-primitives/assets/batch/intake.puml'));
  await writeFile(path.join(topic, 'intake.' + extension), source);
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/locus-map.mjs'), ...command.split(' ').slice(1)],
    { cwd, encoding: 'utf8', timeout: 210_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const output = path.join(topic, 'artifacts/builds/1');
  const check = JSON.parse(await read(path.join(output, 'check.json')));
  assert.equal(check.claims, 'unverified');
  assert.equal(check.render, 'passed');
  assert.ok((await stat(path.join(output, check.outputs.png))).size > 0);
  const bundle = await loadChainBundle(await read(path.join(output, check.outputs.bundle)));
  assert.deepEqual(bundle.model.edges.map(edge => edge.id).sort(), ['accept', 'receive-check']);
  if (extension === 'mjs') {
    assert.equal(JSON.parse(result.stdout).publication, 'published');
    assert.deepEqual(await loadChainBundle(await read(path.join(topic, 'intake.locus-map.json'))), bundle);
  }
});

test('invalid source is refused without output', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'locus-map-skill-'));
  try {
    const invalid = path.join(temporary, 'invalid.map.json');
    const invalidBytes = '{"schemaVersion":1,"id":"x","title":"T","question":"Q","profile":"c4-reference-v1","nodes":[],"layout":{"mode":"grid","cells":{}}}\n';
    await writeFile(invalid, invalidBytes);
    const out = path.join(temporary, 'out');
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/locus-map.mjs'), 'build', '--source', invalid, '--out-dir', out, '--chromium', path.join(temporary, 'missing-chromium')], {
      cwd: temporary, encoding: 'utf8', timeout: 10000,
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /\/nodes/);
    await assert.rejects(stat(out));
    assert.equal(await read(invalid), invalidBytes);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('Map authors through the installed Draw skill and checks which Draw examples are admitted', async () => {
  const guide = await read(path.join(skillRoot, 'references/02-choice/draw-skill.md'));
  assert.match(guide, /import\.meta\.resolve\("@locus-forge\/locus-draw\/skill"\)/);
  assert.match(await read(drawSkill), /^name: locus-draw$/m);
  for (const reference of ['references/index.md', 'references/legacy/plantuml-macros.md',
    'references/legacy/source-schema.md', 'references/composition-types/index.md',
    'references/diagrams-js/authoring.md', 'references/diagrams-js/layout.md',
    'references/diagrams-plantuml/authoring.md', 'assets/locus-map.puml']) {
    assert.ok((await stat(new URL(reference, drawSkill))).isFile(), `Missing Draw reference: ${reference}`);
  }
  for (const name of ['c4', 'editorial', 'minimal']) {
    const text = await read(new URL(`assets/examples/${name}.puml`, drawSkill));
    const imported = parsePlantumlSource(text);
    assert.deepEqual(imported.diagnostics, [], name);
    if (name === 'editorial') {
      assert.throws(() => validateDiagramSource(imported.source), e => e.diagnostics?.some(row => row.code === 'PROFILE_RETIRED'));
      continue;
    }
    const source = validateDiagramSource(imported.source);
    assert.deepEqual(parsePlantumlSource(printPlantumlSource(source)).source, source, name);
    const compiled = compileDiagramSource(source);
    if (name === 'minimal') {
      assert.equal(compiled.model.nodes.length, 2);
      assert.equal(compiled.model.edges.length, 1);
    } else {
      const legacy = parseDiagramSourceText(await read(path.join(root, `tests/fixtures/authoring/skill-${name}.map.json`)));
      assert.deepEqual(compiled, compileDiagramSource(legacy), name);
      assert.ok(compiled.model.nodes.length >= 5 && compiled.model.edges.length >= 4, name);
      assert.equal(source.areas.length, 1, name);
    }
  }
});

test('shipped library research examples request English and keep Russian text out of the diagram and its source', async t => {
  const cwd = await realpath(await mkdtemp(path.join(os.tmpdir(), 'map-research-examples-')));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const prepare = path.join(root, 'skills/locus-map-research/assets/examples/prepare.mjs');
  for (const name of Object.keys(researchExamples)) {
    const input = path.join(cwd, name);
    const result = spawnSync(process.execPath, [prepare, name, input], { cwd, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const packet = JSON.parse(await read(path.join(input, 'packet.json')));
    assert.equal(packet.request.language, 'English', name);
    assert.doesNotMatch(JSON.stringify(packet.projection), /\p{Script=Cyrillic}/u, name);
    assert.doesNotMatch(await read(path.join(input, 'story.txt')), /\p{Script=Cyrillic}/u, name);
  }
});

test('the Library C4 example keeps type, interface and technology distinct and shows who reads the input', async t => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'map-library-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const input = path.join(cwd, 'input');
  const prepare = path.join(skillRoot, 'assets/examples/prepare.mjs');
  const result = spawnSync(process.execPath, [prepare, 'library-c4', input], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const { source, diagnostics } = parsePlantumlSource(await read(path.join(input, 'library-c4.puml')));
  assert.deepEqual(diagnostics, []);
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const [view] = chain.views;
  assert.equal(view.title, 'Library · C4 · Lending API components');
  assert.equal(model.title, view.title);
  assert.match(view.question, /\?$/);
  assert.equal(source.mainPath, undefined);

  const contractText = await read(path.join(input, 'loan-contract.json'));
  const contract = JSON.parse(contractText);
  const intake = model.nodes.find(node => node.id === 'intake');
  assert.equal(intake.technical.tag, '«component»');
  assert.equal(intake.label, contract.ledger.writer);
  assert.equal(intake.technical.technology, contract.components[intake.label].language);
  assert.equal(intake.technical.responsibility, 'Checks reader and copy IDs to register a loan');
  assert.notEqual(intake.body, intake.technical.responsibility);

  const { positions, areas } = view.layout;
  assert.deepEqual(areas[0].nodeIds, ['intake', 'lookup']);
  assert.ok(positions.librarian.y < positions.intake.y);
  assert.ok(positions.membership.x < positions.intake.x && positions.lookup.x < positions.portal.x);
  assert.ok(positions.catalog.y > positions.intake.y && positions.records.y > positions.lookup.y);
  assert.ok(model.edges.some(edge => edge.from === 'portal' && edge.to === 'lookup' && edge.label === 'GET /loans'));
  const readCatalog = model.edges.find(edge => edge.from === 'intake' && edge.to === 'catalog');
  assert.equal(readCatalog.label, `reads ${contract.catalog.file}`);
  const [file, line] = readCatalog.sources[0].split(':');
  assert.equal(file, 'loan-contract.json');
  assert.ok(contractText.split('\n')[Number(line) - 1].includes(contract.catalog.file));
});

test('Forecast Runner keeps the two stores below the boundary and the actual calls clear', async () => {
  const filePath = path.join(skillRoot, 'assets/examples/c4-role-zoned/c4-role-zoned.mjs');
  const contract = JSON.parse(await read(path.join(path.dirname(filePath), 'forecast-runner-contract.json')));
  const cards = await read(path.join(root, 'skills/locus-map-primitives/references/card-presentation.md'));
  const training = contract.components.training;
  for (const field of [training.name, training.technology, training.responsibility]) {
    assert.ok(cards.includes(field), 'The authoring reference must illustrate the shipped training component');
  }
  const executed = await runMjsDiagramSource({ filePath, bytes: await readFile(filePath) });
  const { model, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
  assert.equal(model.presentationProfile, 'draw-scene-v1');
  assert.equal(model.nodes.length, 12);
  assert.equal(model.edges.length, 14);
  for (const item of [...model.nodes, ...model.edges]) {
    assert.ok(item.body?.trim() && item.sources?.length, item.id);
  }
  const edgeEndpoints = new Map(model.edges.map(edge => [edge.id, [edge.from, edge.to]]));
  const layout = inspectDiagramLayout(scene, { edgeEndpoints });
  assert.ok(layout.complete);
  for (const key of ['nodeOverlaps', 'edgeNodeIntersections', 'edgeTextIntersections', 'labelNodeOverlaps',
    'labelLabelOverlaps', 'labelEdgeOverlaps', 'edgeCrossings']) {
    assert.equal(layout.counts[key] ?? layout.readerCounts[key], 0, key);
  }
  const boundary = scene.elements.find(el => el.type === 'rectangle' && el.strokeStyle === 'dashed');
  assert.ok(boundary);
  const anchors = new Map();
  for (const el of scene.elements) {
    const ref = el.customData?.locusMap;
    if (ref?.kind === 'node' && ref.role === 'shape') anchors.set(ref.semanticId, el);
  }
  const actor = anchors.get('analyst'), service = anchors.get('signal_service');
  assert.ok(actor.y + actor.height < boundary.y);
  assert.ok(service.x + service.width < boundary.x);
  assert.ok(anchors.get('serving_gw').x > boundary.x + boundary.width);
  for (const id of ['input_snapshots', 'run_artifacts']) assert.ok(anchors.get(id).y > boundary.y + boundary.height, id);
  for (const id of ['entrypoints', 'market_prep', 'training', 'inference', 'rules_calib', 'portfolio_sim', 'artifact_pub']) {
    const box = anchors.get(id);
    assert.ok(box.x >= boundary.x && box.x + box.width <= boundary.x + boundary.width, id);
    assert.ok(box.y >= boundary.y && box.y + box.height <= boundary.y + boundary.height, id);
  }
});

test('a saved plan and working files stay outside the series in Contents', async t => {
  const library = await realpath(await mkdtemp(path.join(os.tmpdir(), 'map-series-')));
  t.after(() => rm(library, { recursive: true, force: true }));
  const artifacts = path.join(library, 'loans', 'artifacts');
  await mkdir(path.join(artifacts, 'trial'), { recursive: true });
  await mkdir(path.join(library, 'loans', 'issue'));
  for (const file of ['loans/loans.mjs', 'loans/issue/issue.mjs', 'loans/artifacts/trial/trial.mjs']) {
    await writeFile(path.join(library, file), 'export default {};');
  }
  await writeFile(path.join(artifacts, 'handoff.md'), await read(path.join(skillRoot, 'assets/artifact-handoff.md')));
  await writeFile(path.join(artifacts, 'plan.md'), await read(path.join(skillRoot, 'assets/examples/c4-role-zoned/artifacts/plan.md')));
  const { topics } = await buildProjectCatalogSnapshot(library, { name: 'Library', folder: library });
  assert.deepEqual(topics.map(topic => topic.slug), ['loans']);
  assert.deepEqual(topics[0].children.map(topic => topic.slug), ['loans/issue']);
});

test('the four documented layout fixtures validate while missing semantic order/guards fail', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = JSON.parse(await read(path.join(root, `tests/fixtures/layouts/${family}.json`)));
    assert.equal(model.layout.family, family);
    assert.equal(validateModel(model).valid, true, family);
    if (family === 'sequence') {
      delete model.edges[0].order;
      assert.equal(validateModel(model).valid, false, 'Missing order must not be inferred from array order');
    }
    if (family === 'decision') {
      delete model.edges.find(edge => edge.kind === 'decision').condition;
      assert.equal(validateModel(model).valid, false, 'Decision guards must be explicit');
    }
  }
});

test('workflow card slot guidance matches Draw plain-text MARKUP validation and canonical C4 rules', async () => {
  const cardPresentation = await read(path.join(root, 'skills/locus-map-primitives/references/card-presentation.md'));
  const checkpoint = await read(path.join(skillRoot, 'references/03-preview/component-checkpoint.md'));
  const selection = await read(path.join(skillRoot, 'references/02-choice/selection.md'));

  const authoring = await read(path.join(skillRoot, 'SKILL.md'));
  const drawRoute = await read(path.join(skillRoot, 'references/02-choice/draw-skill.md'));
  for (const doc of [authoring, cardPresentation, checkpoint, selection, drawRoute]) {
    assert.match(doc, /Ordinary workflow cards/);
    assert.doesNotMatch(doc, /Code: :module → File :: fn|3-slot workflow card pattern/);
  }
  assert.ok(checkpoint.includes('skills/locus-map-primitives/references/card-presentation.md'),
    'Specimens use the same plain-text and reading guide rules as the final source');
  assert.match(cardPresentation, /• /);
  assert.match(cardPresentation, /\\u2022 /);
  assert.match(cardPresentation, /TEXT_ESCAPE_UNSUPPORTED/);
  assert.match(cardPresentation, /MARKUP/);
  assert.match(cardPresentation, /src\/source\/diagramSource\.ts/);
  assert.match(cardPresentation, /INVALID_TEXT/);
  assert.match(cardPresentation, /LAYOUT_COVERAGE/);
  assert.match(cardPresentation, /GRID_CELL_CONFLICT/);
  assert.match(cardPresentation, /page\.footer/);
  assert.match(cardPresentation, /page\.notes/);
  assert.match(cardPresentation, /CARD_TEXT_OVERFLOW/);
  assert.match(cardPresentation, /TEXT_PREVIEW_DIFFERS/);
  for (const doc of [cardPresentation, selection]) {
    assert.match(doc, /PROFILE_KIND/);
  }
  for (const doc of [cardPresentation, checkpoint, selection]) {
    assert.match(doc, /c4-reference-v1/);
    assert.match(doc, /pastel color overrides/i);
  }

  const baseWorkflow = {
    schemaVersion: 1,
    id: 'workflow-slots-check',
    title: 'Workflow slots check',
    profile: 'editorial-v5',
    nodes: [
      {
        id: 'step_1',
        label: 'Step 1 · Validate submission',
        technology: 'Code: :quiz-api → SubmitUseCase :: execute()',
        body: '\u2022 Checks active attempt and deadline\n\u2022 Rejects duplicate answers with 409',
      },
      {
        id: 'step_2',
        label: 'Step 2 · Persist score',
        technology: 'Code: :quiz-store → AttemptRepo :: save()',
        body: '\u2022 Writes scored row atomically',
      },
    ],
    relations: [{ id: 'r1', from: 'step_1', to: 'step_2', label: 'valid payload' }],
    page: {
      notes: [
        {
          id: 'card_anatomy',
          text: 'Card anatomy (how to read slots)\n\u2022 Line 1: Step title\n\u2022 Line 2: Code anchor\n\u2022 Line 3+: Key details',
          cell: [0, 0],
        },
      ],
    },
    // cell is [row, column]: column 0 contains step_1 at [1, 0], so note cell [0, 0] is valid.
    layout: { mode: 'grid', cells: { step_1: [1, 0], step_2: [1, 1] } },
  };

  const admitted = validateDiagramSource(baseWorkflow);
  const pumlRoundTrip = parsePlantumlSource(printPlantumlSource(admitted));
  assert.deepEqual(
    compileDiagramSource(validateDiagramSource(pumlRoundTrip.source)),
    compileDiagramSource(admitted)
  );
  assert.deepEqual(
    pumlRoundTrip.source.nodes.map(({ id, label, technology, body }) => ({ id, label, technology, body })),
    admitted.nodes
  );
  assert.deepEqual(pumlRoundTrip.source.page.notes, admitted.page.notes);
  assert.ok(
    pumlRoundTrip.diagnostics.some(item => item.code === 'TEXT_PREVIEW_DIFFERS') &&
      pumlRoundTrip.diagnostics.every(item => item.code === 'TEXT_PREVIEW_DIFFERS'),
    `Expected only benign TEXT_PREVIEW_DIFFERS diagnostics on fn() round-trip: ${JSON.stringify(pumlRoundTrip.diagnostics)}`
  );

  const dashBody = structuredClone(baseWorkflow);
  dashBody.nodes[0].body = '- Checks active attempt and deadline\n- Rejects duplicate answers with 409';
  assert.throws(
    () => validateDiagramSource(dashBody),
    error => error.diagnostics?.some(item => item.code === 'INVALID_TEXT' && item.path === '/nodes/0/body'),
    'Leading "- " in node body must trigger Draw MARKUP INVALID_TEXT'
  );

  const dashNote = structuredClone(baseWorkflow);
  dashNote.page.notes[0].text = 'Card anatomy\n- Line 1: Step title';
  assert.throws(
    () => validateDiagramSource(dashNote),
    error => error.diagnostics?.some(item => item.code === 'INVALID_TEXT' && item.path === '/page/notes/0/text'),
    'Leading "- " in page.notes must trigger Draw MARKUP INVALID_TEXT'
  );

  const pumlWithUnicodeEscape = printPlantumlSource(admitted).replace('\u2022', '\\u2022');
  assert.throws(
    () => parsePlantumlSource(pumlWithUnicodeEscape),
    error => error.diagnostics?.some(item => item.code === 'TEXT_ESCAPE_UNSUPPORTED'),
    '\\u2022 escape in .puml must fail with TEXT_ESCAPE_UNSUPPORTED'
  );

  const emptyNoteColumn = structuredClone(baseWorkflow);
  emptyNoteColumn.layout = { mode: 'grid', cells: { step_1: [0, 1], step_2: [0, 2] } };
  assert.throws(
    () => validateDiagramSource(emptyNoteColumn),
    error => error.diagnostics?.some(item => item.code === 'LAYOUT_COVERAGE'),
    'Note cell in an empty dedicated column must fail with LAYOUT_COVERAGE'
  );

  const noteCellInAuto = structuredClone(baseWorkflow);
  noteCellInAuto.layout = { mode: 'auto' };
  assert.throws(
    () => validateDiagramSource(noteCellInAuto),
    error => error.diagnostics?.some(item => item.code === 'GRID_CELL_CONFLICT'),
    'Note cell in auto layout must fail with GRID_CELL_CONFLICT'
  );

  const c4WithOverrides = {
    schemaVersion: 1,
    id: 'c4-overrides-check',
    title: 'C4 overrides check',
    profile: 'c4-reference-v1',
    nodes: [{ id: 'api', label: 'Quiz API', tone: 'positive', badge: 'NEW' }],
    layout: { mode: 'auto' },
  };
  assert.throws(
    () => validateDiagramSource(c4WithOverrides),
    error => error.diagnostics?.some(item => item.code === 'PROFILE_KIND'),
    'c4-reference-v1 must reject tone/badge overrides with PROFILE_KIND'
  );
});

test('locus-map-draft exposes package/doctor paths, avoids markup-shaped placeholders, and respects canonical C4 defaults', async () => {
  const pkg = JSON.parse(await read(path.join(root, 'package.json')));
  assert.equal(pkg.exports['./draft-skill'], './skills/locus-map-draft/SKILL.md');

  const doctorRun = spawnSync(process.execPath, [path.join(root, 'scripts/locus-map.mjs'), 'doctor', '--json'], {
    cwd: root, encoding: 'utf8', timeout: 10000,
  });
  assert.ifError(doctorRun.error);
  const doctor = JSON.parse(doctorRun.stdout);
  assert.equal(doctor.draftSkillPath, path.join(root, 'skills/locus-map-draft/SKILL.md'));
  assert.equal(doctor.drawSkillPath, drawSkill.href);

  const draftFiles = await filesBelow(path.join(root, 'skills/locus-map-draft'));
  for (const file of draftFiles.filter(entry => entry.endsWith('.md'))) {
    const content = await read(file);
    assert.doesNotMatch(content, /<[A-Za-z][^>\n]*>/u, `Avoid angle-bracket markup placeholders in ${path.relative(root, file)}`);
  }

  const divergence = await read(path.join(root, 'skills/locus-map-draft/references/divergence-and-formats.md'));
  assert.match(divergence, /c4-reference-v1/);
  assert.match(divergence, /c4-modern-v2`?\s+opt-in only/i);
  assert.match(divergence, /open-leaf/);
  assert.match(divergence, /wbsTree/);
  assert.match(divergence, /calloutRail/);
  assert.match(divergence, /insetPanel/);

  const draftMain = await read(path.join(root, 'skills/locus-map-draft/SKILL.md'));
  assert.match(draftMain, /references\/composition-types\/compare-variants\.md/);
  assert.match(draftMain, /no-data-loss/i);

  const visualComp = await read(path.join(root, 'skills/locus-map/references/02-choice/visual-composition.md'));
  assert.match(visualComp, /Default tracks/i);
  assert.match(visualComp, /No-data-loss contract/i);

  const cardPresentation = await read(path.join(root, 'skills/locus-map-primitives/references/card-presentation.md'));
  assert.match(cardPresentation, /no_candidate/);
  assert.match(cardPresentation, /CARD_SLOT_OVERLOAD_WARNING/);
  assert.match(cardPresentation, /Clear engineering naming/i);
});

test('Map starts from Draw composition and reserves the active style table for explicit requests', async () => {
  const main = await read(mainPath);
  const named = await read(path.join(skillRoot, 'references/02-choice/named-styles.md'));
  const composition = await read(path.join(skillRoot, 'references/02-choice/visual-composition.md'));
  const checks = await read(path.join(skillRoot, 'references/05-check/checks.md'));
  const draft = await read(path.join(root, 'skills/locus-map-draft/SKILL.md'));
  for (const entry of [main, draft]) {
    const index = entry.indexOf('references/explanations/index.md');
    const typesIndex = entry.indexOf('references/composition-types/index.md');
    assert.ok(index >= 0 && typesIndex > index,
      'Start with the Draw explanation guide before the composition-types index');
  }
  assert.match(main, /references\/02-choice\/named-styles\.md/);
  assert.doesNotMatch(main, /editorial-v\d|c4-reference-v\d|c4-modern-v\d/i);
  assert.match(named, /c4-reference-v1/);
  assert.match(named, /editorial-v5/);
  assert.doesNotMatch(named, /editorial-v[1-4]/);
  assert.doesNotMatch(named, /references\/profiles\//);
  const cardProfilesGuide = 'references/legacy/card-profiles.md';
  assert.ok(named.includes(cardProfilesGuide));
  const cardProfiles = await read(new URL(cardProfilesGuide, drawSkill));
  for (const profile of ['c4-reference-v1', 'editorial-v5']) assert.ok(cardProfiles.includes(profile));

  for (const tree of ['indentedTaskTree', 'wbsTree', 'horizontalTree']) assert.ok(composition.includes(tree));
  assert.match(composition, /priority is known/i);
  assert.match(checks, /without zoom or scrolling/);
  assert.match(checks, /after reopening/);
});

test('Map and draft guides resolve Draw references from its installed skill URL', async () => {
  for (const name of ['locus-map', 'locus-map-draft']) {
    const files = await filesBelow(path.join(root, 'skills', name));
    for (const file of files.filter(file => file.endsWith('.md'))) {
      // Relative Markdown links stay in Map. These code spans belong to Draw.
      const content = await read(file);
      for (const [, ref] of content.matchAll(/`((?:\.\/)?references\/[\w./-]+\.md)`/g)) {
        assert.ok((await stat(new URL(ref, drawSkill))).isFile(), `${file} references missing Draw file ${ref}`);
      }
    }
  }
});

test('the documented preflight checks build readiness independently of the viewer', {
  skip: process.platform === 'win32',
}, async t => {
  const guide = await read(path.join(skillRoot, 'references/05-check/build-environment.md'));
  const [wrapper, preflight] = [...guide.matchAll(/```sh\n([^`]+)```/g)].map(match => match[1]);
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'map preflight '));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const cli = path.join(cwd, 'map cli');
  // No network or browser. Observe the exact arguments received by both command forms.
  await writeFile(cli, `#!/bin/sh
case "$1" in
  doctor) test "$2" = --json || exit 1; echo "$REPORT"; exit "$STATUS" ;;
  build) printf '%s\\n' "$@" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  const report = { buildReady: true, viewReady: false, drawSkillPath: drawSkill.href, reasons: ['Missing viewer'] };
  const run = (data, status, setup = '') => spawnSync('sh', ['-eu', '-c', setup + preflight], {
    cwd, encoding: 'utf8', env: {
      ...process.env, TMPDIR: cwd, MAP_BIN: cli, REPORT: JSON.stringify(data), STATUS: String(status),
    },
  });
  const viaNpx = `npx() { test "$1" = @locus-forge/locus-map || exit 1; shift; "./map cli" "$@"; }\n${wrapper}`;
  for (const setup of ['', viaNpx]) {
    const result = run(report, 2, setup);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /Missing viewer/);
    const args = result.stdout.trim().split('\n');
    assert.deepEqual(args.slice(0, 4), ['build', '--source', fileURLToPath(new URL('assets/examples/minimal.puml', drawSkill)), '--out-dir']);
    assert.equal(path.basename(args[4]), 'preflight');
  }
  for (const [data, status] of [[{ ...report, buildReady: false }, 2], [{ ...report, drawSkillPath: null }, 2], [report, 1]]) {
    const result = run(data, status);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
  }
});

test('the composition choice reaches both source planning and the decision author', async () => {
  const reference = 'visual-composition.md#sequential-chains-and-decision-branches';
  for (const file of ['02-choice/selection.md', '04-author/diagram-plan.md', 'authoring-order.md', '05-check/checks.md']) {
    assert.ok((await read(path.join(skillRoot, 'references', file))).includes(reference), file);
  }
  const choice = await read(path.join(skillRoot, 'references/02-choice/visual-composition.md'));
  assert.match(choice, /snake only for a single\s+ordered path with no forks, merges or cycles/i);
  assert.match(choice, /step-count threshold/);
  const order = await read(path.join(skillRoot, 'references/authoring-order.md'));
  assert.match(order, /### S5\. Placement[\s\S]*?layout\.directBranch\(edgeId\)/);
});

test('workflow custom draw-scene-v1 route enforces pre-code Draw reads, instance separation and 100% reading checks', async () => {
  const drawAuthoring = await read(new URL('references/diagrams-js/authoring.md', drawSkill));
  assert.match(drawAuthoring, /^## Measured cards and text$/m);
  assert.match(drawAuthoring, /^## Separate data, rendering, and HTML chrome$/m);

  const main = await read(mainPath);
  const plan = await read(path.join(skillRoot, 'references/04-author/diagram-plan.md'));
  const revise = await read(path.join(skillRoot, 'references/01-context/revise.md'));
  const composition = await read(path.join(skillRoot, 'references/02-choice/visual-composition.md'));
  const checks = await read(path.join(skillRoot, 'references/05-check/checks.md'));

  for (const [label, doc] of [['SKILL.md', main], ['diagram-plan.md', plan], ['revise.md', revise]]) {
    assert.ok(doc.includes('visual-composition.md#sequential-chains-and-decision-branches'), label);
  }
  for (const doc of [main, composition]) {
    assert.ok(doc.includes('references/diagrams-js/authoring.md'));
    assert.ok(doc.includes('Measured cards and text'));
    assert.ok(doc.includes('Separate data, rendering, and HTML chrome'));
  }
  assert.match(main, /## 5\. Build and check the result[\s\S]*?Before writing or revising a custom `draw-scene-v1` workflow\/pipeline `\.mjs`[\s\S]*?visual-composition\.md#sequential-chains-and-decision-branches/);
  assert.match(plan, /single-screen grid/i);
  assert.match(revise, /single-screen grid/i);

  assert.match(composition, /#measured-cards-and-text/);
  assert.match(composition, /#separate-data-rendering-and-html-chrome/);
  assert.match(composition, /size each card strictly to its own measured content/i);
  assert.match(composition, /open canvas/i);
  assert.match(composition, /real decision points/i);
  assert.match(composition, /muted style/i);
  assert.match(composition, /visible text alongside color/i);
  assert.match(composition, /never infer or require completion/i);
  assert.match(composition, /\.locus-map\/[\s\S]*?helpers\/[\s\S]*?-spec\.mjs[\s\S]*?-renderer\.mjs/);
  assert.match(composition, /<instance>\/[\s\S]*?<instance>\.mjs[\s\S]*?data\/[\s\S]*?state\.json/);
  assert.ok(composition.includes('LOCAL-DOCUMENT.md#shared-workflows-and-run-data'));

  assert.match(checks, /without emitting `FIT_ZOOM_MIN`, `FIT_ZOOM_WARNING` or `RENDERED_TEXT_MIN`/);
  assert.doesNotMatch(checks, /`FIT_ZOOM_MIN`, `RENDERED_TEXT_MIN` \(interactive\)/);
  assert.match(checks, /`FIT_ZOOM_WARNING` \(single-screen\)/);
  assert.match(checks, /`TEXT_AT_100_PERCENT_MIN`[\s\S]*?9 px/);
  assert.match(checks, /--reading-png/);
  assert.match(checks, /<id>\.reading\.png/);
  assert.match(checks, /outputs\.readingPng/);
  assert.match(checks, /readingPngPath/);
  assert.match(checks, /not with `--single-screen`/);
  assert.match(checks, /--tasks-dir/);
});
