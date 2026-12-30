import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { cases as researchExamples } from '../../skills/locus-map-research/assets/examples/cases.mjs';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { createScene, createSceneSkeleton as createSceneSkeletonRaw } from '../../src/adapter/index.js';
import { layoutEngines } from '../setup.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { inspectDiagramLayout } from '../../src/authoring/diagramLayoutChecks.js';
import { buildProjectCatalogSnapshot } from '../../scripts/lib/project-catalog.mjs';
import { parsePlantumlSource, printPlantumlSource } from '@locus-forge/locus-draw-legacy/source';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const root = fileURLToPath(new URL('../../', import.meta.url));
const skillRoot = path.join(root, 'skills/locus-map');
const drawSkill = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
const read = file => readFile(file, 'utf8');
const stripFencedBlocks = text => text.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, '');

function extractFencedBlocks(markdown, languages) {
  const re = new RegExp(`^([ \\t]*)\`\`\`(?:${languages.join('|')})\\n([\\s\\S]*?)^\\1\`\`\`[ \\t]*$`, 'gm');
  return [...markdown.matchAll(re)].map(([, indent, body]) =>
    body.split('\n').map(line => (line.startsWith(indent) ? line.slice(indent.length) : line)).join('\n'),
  );
}

const expectedReferences = [
  'draft-variants.md',
  'inspector-and-materials.md',
  'library-and-series.md',
  'notation-and-review.md',
  'scene-and-profiles.md',
];

const retiredOrdinarySkillTokens = [
  'capabilities.json',
  'artifact-handoff.md',
  'chosen-direction.md',
  'authoring-order.md',
  'handoff.jsonl',
  'locus-map-draft',
  'locus-map-primitives',
  '.puml',
  '.map.json',
  '--details-files',
];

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

async function isRegularFile(candidate) {
  try {
    return (await stat(candidate)).isFile();
  } catch {
    return false;
  }
}

const shippedSkills = ['locus-map', 'locus-map-research', 'risk-storming'];

test('skills directory ships the active skills without retired formats or ordinary authoring gates', async () => {
  const entries = (await readdir(path.join(root, 'skills'))).sort();
  assert.deepEqual(entries, ['README.md', ...shippedSkills]);

  const allFiles = await filesBelow(path.join(root, 'skills'));
  for (const file of allFiles) {
    const rel = path.relative(root, file).replaceAll(path.sep, '/');
    assert.ok(!rel.endsWith('.puml'), `PlantUML file must not live in skills/: ${rel}`);
    assert.ok(!rel.endsWith('.map.json'), `Legacy .map.json file must not live in skills/: ${rel}`);
    assert.ok(!rel.endsWith('/artifact-handoff.md'), `Legacy handoff template must be absent: ${rel}`);
    assert.ok(!rel.endsWith('/chosen-direction.md'), `Legacy sketch handoff template must be absent: ${rel}`);
    assert.ok(!rel.includes('c4-role-zoned/artifacts/'), `Mandatory example plan artifact must be absent: ${rel}`);
  }

  const refEntries = (await readdir(path.join(skillRoot, 'references'))).sort();
  assert.deepEqual(refEntries, expectedReferences);

  const ordinaryDocs = (await filesBelow(skillRoot)).filter(file => file.endsWith('.md'));
  for (const file of ordinaryDocs) {
    const content = await read(file);
    const rel = path.relative(root, file);
    for (const token of retiredOrdinarySkillTokens) {
      assert.equal(content.includes(token), false, `${rel} must not depend on retired artifact or format ${token}`);
    }
  }
});

for (const name of shippedSkills) {
  const dir = path.join(root, 'skills', name);
  const entryPath = path.join(dir, 'SKILL.md');

  test(`${name} follows compact 8000-char frontmatter and resolves its Markdown and code-span references`, async () => {
    const source = await read(entryPath);
    assert.ok(source.endsWith('\n'));
    assert.ok(!source.includes('\r'));
    assert.ok((source.match(/\n/g) ?? []).length <= 120);
    assert.ok([...source].length <= 8000);
    const match = /^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: ("[^\n]+")\n---\n([\s\S]+)$/.exec(source);
    assert.ok(match, 'Expected exact name and description frontmatter');
    assert.equal(match[1], name);
    const description = JSON.parse(match[2]);
    assert.ok(description.trim().length > 0 && [...description].length <= 300);
    assert.equal((match[3].match(/^[ \t]*```/gm) ?? []).length % 2, 0);

    if (name === 'locus-map') {
      const prose = stripFencedBlocks(match[3]);
      const stepNumbers = [...prose.matchAll(/^(\d+)\. \*\*/gm)].map(([, n]) => Number(n));
      assert.deepEqual(stepNumbers, [1, 2, 3, 4], 'locus-map SKILL.md must keep 4 top-level steps');
      for (const ref of expectedReferences) {
        assert.ok(prose.includes(`(references/${ref})`), `SKILL.md must link references/${ref}`);
      }
    }

    const mdFiles = (await filesBelow(dir)).filter(file => file.endsWith('.md'));
    for (const file of mdFiles) {
      const content = await read(file);
      assert.equal((content.match(/^[ \t]*```/gm) ?? []).length % 2, 0, `Unbalanced code fence in ${path.relative(root, file)}`);
      for (const [, href] of content.matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
        if (/^https:\/\//.test(href)) {
          const url = new URL(href);
          assert.equal(url.username + url.password, '');
          continue;
        }
        const [resource, fragment] = href.split('#');
        const target = resource ? path.resolve(path.dirname(file), resource) : file;
        assert.ok(target.startsWith(`${dir}${path.sep}`), `Escaping link in ${path.relative(root, file)}: ${href}`);
        assert.ok(await isRegularFile(target), `Missing link in ${path.relative(root, file)}: ${href}`);
        if (fragment && target.endsWith('.md')) {
          const page = target === file ? content : await read(target);
          const anchors = [...stripFencedBlocks(page).matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) =>
            heading.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-'));
          assert.ok(anchors.includes(fragment) || page.includes(`id="${fragment}"`), `Missing anchor in ${path.relative(root, file)}: ${href}`);
        }
      }

      const prose = stripFencedBlocks(content);
      for (const [, repoFile] of prose.matchAll(/`((?:docs|src|scripts)\/[\w./-]+\.(?:md|json|mjs|js))`/g)) {
        assert.ok(await isRegularFile(path.join(root, repoFile)), `Missing product path in ${path.relative(root, file)}: ${repoFile}`);
      }
      for (const [, assetFile] of prose.matchAll(/`(assets\/[\w./-]+\.(?:md|json|mjs|js))`/g)) {
        assert.ok(await isRegularFile(path.join(dir, assetFile)), `Missing skill asset in ${path.relative(root, file)}: ${assetFile}`);
      }
      for (const [, refFile] of prose.matchAll(/`((?:\.\/)?references\/[\w./-]+\.md)`/g)) {
        const inSkill = await isRegularFile(path.join(dir, refFile));
        const inDraw = await isRegularFile(fileURLToPath(new URL(refFile, drawSkill)));
        assert.ok(inSkill || inDraw, `Missing skill/Draw reference in ${path.relative(root, file)}: ${refFile}`);
      }
    }
  });
}

test('Map names the optional workshop only at its boundary and reaches note guidance during intake', async () => {
  const entry = await read(path.join(skillRoot, 'SKILL.md'));
  const [procedure, boundaries] = entry.split(/^## Boundaries$/m);
  assert.doesNotMatch(procedure, /risk-storming/i);
  assert.ok(boundaries?.includes('`risk-storming`'), 'Refer to the optional skill by name');
  const intake = procedure.split(/^1\. \*\*/m)[1].split('**Result**')[0];
  assert.ok(intake.includes('(references/inspector-and-materials.md)'));
});

test('ordinary authoring reaches view selection before the example and a reader check before delivery', async () => {
  const entry = await read(path.join(skillRoot, 'SKILL.md'));
  const [, intake, choose, build, handover] = entry.split(/^\d+\. \*\*/m);
  assert.match(intake, /\(references\/library-and-series\.md\)/);
  assert.match(choose, /\(references\/scene-and-profiles\.md\)/);
  assert.ok(choose.includes('(references/scene-and-profiles.md#place-the-path)'));
  assert.ok(build.includes('```js'));
  const review = '(references/scene-and-profiles.md#reader-check)';
  assert.ok(handover.includes(review) && handover.indexOf(review) < handover.indexOf('**Result**'));
  const profiles = await read(path.join(skillRoot, 'references/scene-and-profiles.md'));
  const [design, check] = profiles.split('## Reader check');
  assert.ok(design.includes('references/explanations/index.md'));
  assert.ok(design.includes('references/composition-types/view-conventions.md'));
  assert.ok(check.split('\n## ')[0].includes('references/composition-types/reader-checks.md'));
});

test('package exports expose the active skills, c4-scene and mind-map without retired skills', async () => {
  const pkg = JSON.parse(await read(path.join(root, 'package.json')));
  assert.equal(pkg.exports['./skill'], './skills/locus-map/SKILL.md');
  assert.equal(pkg.exports['./research-skill'], './skills/locus-map-research/SKILL.md');
  assert.equal(pkg.exports['./risk-storming-skill'], './skills/risk-storming/SKILL.md');
  assert.equal(pkg.exports['./c4-scene'], './src/authoring/c4ScenePrimitives.js');
  assert.equal(pkg.exports['./mind-map'], './src/authoring/mindMapPrimitive.js');
  assert.equal(pkg.exports['./draft-skill'], undefined);
  assert.equal(pkg.exports['./primitives-skill'], undefined);
});

test('the JS module and temporary --out-dir command in SKILL.md compile cleanly', async t => {
  const skillMarkdown = await read(path.join(skillRoot, 'SKILL.md'));
  const [jsDemo] = extractFencedBlocks(skillMarkdown, ['js', 'javascript']);
  const [shCommand] = extractFencedBlocks(skillMarkdown, ['sh', 'bash']);
  assert.ok(jsDemo, 'Expected a JavaScript module block in SKILL.md');
  assert.ok(shCommand, 'Expected a shell build block in SKILL.md');

  const sourceMatch = /--source\s+(\.locus-map\/([a-z0-9-]+)\/\2\.mjs)\b/.exec(shCommand);
  assert.ok(sourceMatch, `Expected build --source .locus-map/<topic>/<topic>.mjs in SKILL.md shell block, got:\n${shCommand}`);
  const outMatch = /--out-dir\s+("?\$[\w{}]+\/[^"\s]+"?)/.exec(shCommand);
  assert.ok(outMatch && !outMatch[1].includes('.locus-map'), `Expected temporary --out-dir outside .locus-map/ in:\n${shCommand}`);

  const scratch = await mkdtemp(path.join(os.tmpdir(), 'locus-map-skill-extract-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const filePath = path.join(scratch, sourceMatch[1]);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, jsDemo);

  const executed = await runMjsDiagramSource({ filePath, bytes: Buffer.from(jsDemo, 'utf8') });
  const { model, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
  assert.equal(model.presentationProfile, 'draw-scene-v1');
  assert.ok(model.nodes.length >= 2 && model.edges.length >= 1);
  for (const item of [...model.nodes, ...model.edges]) {
    assert.ok(item.body?.trim() && item.sources?.length, item.id);
  }
  assert.ok(scene.elements.some(el => el.customData?.locusMap?.kind === 'node'));
  assert.ok(scene.elements.some(el => el.customData?.locusMap?.kind === 'edge'));
});

test('the standalone sketch Draw resolver snippet in scene-and-profiles.md runs outside the repo without project node_modules', async t => {
  const guide = await read(path.join(skillRoot, 'references/scene-and-profiles.md'));
  const [resolverSnippet] = extractFencedBlocks(guide, ['js', 'javascript']);
  assert.ok(resolverSnippet, 'Expected a JavaScript Draw resolver block in scene-and-profiles.md');

  const outside = await realpath(await mkdtemp(path.join(os.tmpdir(), 'locus-map-sketch-resolve-')));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const scriptPath = path.join(outside, 'board.mjs');
  await writeFile(scriptPath, `${resolverSnippet}\nconsole.log(JSON.stringify({ scene: typeof Scene, layout: typeof layout?.connectRouted, card: typeof nodeCard }));\n`);

  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: outside,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, MAP_ROOT: root },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { scene: 'function', layout: 'function', card: 'function' });
});

test('running the extracted SKILL.md JS block and shell command builds into temporary --out-dir and publishes cleanly', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 240_000,
}, async t => {
  const skillMarkdown = await read(path.join(skillRoot, 'SKILL.md'));
  const [jsDemo] = extractFencedBlocks(skillMarkdown, ['js', 'javascript']);
  const [shCommand] = extractFencedBlocks(skillMarkdown, ['sh', 'bash']);
  const [, sourceRelPath, topicId] = /--source\s+(\.locus-map\/([a-z0-9-]+)\/\2\.mjs)\b/.exec(shCommand);

  const sandbox = await realpath(await mkdtemp(path.join(os.tmpdir(), 'locus-map-skill-build-')));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  const cwd = path.join(sandbox, 'project');
  const homeDir = path.join(sandbox, 'home');
  const stateDir = path.join(sandbox, 'state');
  const tmpDir = path.join(sandbox, 'tmp');
  for (const dir of [cwd, homeDir, stateDir, tmpDir]) await mkdir(dir, { recursive: true });

  const sourcePath = path.join(cwd, sourceRelPath);
  await mkdir(path.dirname(sourcePath), { recursive: true });
  await writeFile(sourcePath, jsDemo);

  const wrappedCommand = 'mktemp() { d="$TEST_MKTEMP_ROOT/mktemp-$$"; mkdir -p "$d"; printf "%s\\n" "$d"; }\n' + shCommand;
  const result = spawnSync('sh', ['-eu', '-c', wrappedCommand], {
    cwd,
    encoding: 'utf8',
    timeout: 210_000,
    env: {
      ...process.env,
      HOME: homeDir,
      LOCUS_MAP_STATE_DIR: stateDir,
      LOCUS_MAP_USER_SETTINGS: '0',
      TMPDIR: tmpDir,
      TEST_MKTEMP_ROOT: tmpDir,
      MAP_BIN: path.join(root, 'scripts/locus-map.mjs'),
    },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).publication, 'published');

  assert.deepEqual(await readdir(homeDir), [], 'Build must not write unexpected files into HOME');
  assert.ok((await filesBelow(stateDir)).length > 0, 'Generated baseline state must redirect to LOCUS_MAP_STATE_DIR');
  const projectFiles = (await filesBelow(cwd)).map(file => path.relative(cwd, file).replaceAll(path.sep, '/')).sort();
  assert.deepEqual(projectFiles, [
    `.locus-map/${topicId}/${topicId}.locus-map.json`,
    `.locus-map/${topicId}/${topicId}.mjs`,
  ]);

  const tmpFiles = await filesBelow(tmpDir);
  const checkPath = tmpFiles.find(file => path.basename(file) === 'check.json');
  assert.ok(checkPath, 'Expected check.json inside temporary --out-dir');
  const outDir = path.dirname(checkPath);
  const check = JSON.parse(await read(checkPath));
  assert.equal(check.status, 'draft');
  assert.equal(check.claims, 'unverified');
  assert.equal(check.render, 'passed');
  assert.equal(check.checks.some(row => !row.passed), false, JSON.stringify(check.checks));
  assert.ok((await stat(path.join(outDir, check.outputs.png))).size > 0);
  if (shCommand.includes('--reading-png')) {
    assert.ok((await stat(path.join(outDir, check.outputs.readingPng))).size > 0);
  }

  const builtBundle = await loadChainBundle(await read(path.join(outDir, check.outputs.bundle)));
  const publishedBundle = await loadChainBundle(await read(path.join(cwd, `.locus-map/${topicId}/${topicId}.locus-map.json`)));
  assert.deepEqual(publishedBundle, builtBundle);
});

test('Forecast Runner C4 JS example keeps stores below the boundary, callers outside, and zero layout defects', async () => {
  const filePath = path.join(skillRoot, 'assets/examples/c4-role-zoned/c4-role-zoned.mjs');
  const contract = JSON.parse(await read(path.join(path.dirname(filePath), 'forecast-runner-contract.json')));
  const executed = await runMjsDiagramSource({ filePath, bytes: await readFile(filePath) });
  const { model, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
  assert.equal(model.presentationProfile, 'draw-scene-v1');
  assert.equal(model.nodes.length, 12);
  assert.equal(model.edges.length, 14);
  assert.equal(model.nodes.find(node => node.id === 'training')?.label, contract.components.training.name);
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

test('invalid .mjs and .map.json sources are refused without creating --out-dir', async t => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'locus-map-refusal-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const homeDir = path.join(temporary, 'home');
  const stateDir = path.join(temporary, 'state');
  await mkdir(homeDir);
  await mkdir(stateDir);
  const cli = path.join(root, 'scripts/locus-map.mjs');

  const cases = [
    [
      'invalid.mjs',
      `import { Scene } from '@locus-forge/locus-draw';
export default () => ({
  profile: 'draw-scene-v1',
  id: 'bad',
  title: 'Bad root field',
  detailsFormat: 'commonmark-v1',
  scene: new Scene(),
  nodes: [],
  relations: [],
});\n`,
      /detailsFormat|UNKNOWN_FIELD|nodes/u,
    ],
    [
      'invalid.map.json',
      '{"schemaVersion":1,"id":"x","title":"T","question":"Q","profile":"c4-reference-v1","nodes":[],"layout":{"mode":"grid","cells":{}}}\n',
      /\/nodes/u,
    ],
  ];

  for (const [name, content, expectedStderr] of cases) {
    const sourcePath = path.join(temporary, name);
    const out = path.join(temporary, `out-${name}`);
    await writeFile(sourcePath, content);
    const result = spawnSync(
      process.execPath,
      [cli, 'build', '--source', sourcePath, '--out-dir', out, '--chromium', path.join(temporary, 'missing-chromium')],
      {
        cwd: temporary,
        encoding: 'utf8',
        timeout: 20_000,
        env: { ...process.env, HOME: homeDir, LOCUS_MAP_STATE_DIR: stateDir, LOCUS_MAP_USER_SETTINGS: '0' },
      },
    );
    assert.ifError(result.error);
    assert.notEqual(result.status, 0, name);
    assert.equal(result.stdout, '', name);
    assert.match(result.stderr, expectedStderr, name);
    await assert.rejects(stat(out), { code: 'ENOENT' }, name);
    assert.equal(await read(sourcePath), content, name);
  }
});

test('excluded folders and draft variants stay out of top-level series topics in Contents', async t => {
  const library = await realpath(await mkdtemp(path.join(os.tmpdir(), 'map-series-')));
  t.after(() => rm(library, { recursive: true, force: true }));
  await mkdir(path.join(library, 'loans/artifacts/trial'), { recursive: true });
  await mkdir(path.join(library, 'loans/drafts/tree'), { recursive: true });
  await mkdir(path.join(library, 'loans/materials'), { recursive: true });
  await mkdir(path.join(library, 'loans/issue'), { recursive: true });
  await mkdir(path.join(library, 'helpers'), { recursive: true });
  for (const file of [
    'loans/loans.mjs',
    'loans/issue/issue.mjs',
    'loans/drafts/tree/tree.mjs',
    'loans/artifacts/trial/trial.mjs',
    'helpers/helpers.mjs',
  ]) {
    await writeFile(path.join(library, file), 'export default {};\n');
  }
  await writeFile(path.join(library, 'loans/materials/notes.md'), '# Notes\n');

  const { topics } = await buildProjectCatalogSnapshot(library, { name: 'Library', folder: library });
  assert.deepEqual(topics.map(topic => topic.slug), ['loans']);
  assert.deepEqual(topics[0].children.map(topic => topic.slug), ['loans/issue']);
});

test('installed Draw skill examples and plain-text / C4 profile guards enforce compiler admissions and refusals', async () => {
  const plantumlSkill = new URL(import.meta.resolve('@locus-forge/locus-draw-legacy/skill'));
  assert.match(await read(drawSkill), /^name: locus-draw$/m);
  for (const reference of [
    'references/index.md',
    'references/composition-types/index.md',
    'references/diagrams-js/authoring.md',
    'references/diagrams-js/layout.md',
  ]) {
    assert.ok(await isRegularFile(fileURLToPath(new URL(reference, drawSkill))), `Missing Draw reference: ${reference}`);
  }
  for (const reference of [
    'references/legacy/plantuml-macros.md',
    'references/legacy/source-schema.md',
    'assets/locus-map.puml',
  ]) {
    assert.ok(await isRegularFile(fileURLToPath(new URL(reference, plantumlSkill))), `Missing PlantUML reference: ${reference}`);
  }

  for (const name of ['c4', 'editorial', 'minimal']) {
    const text = await read(new URL(`assets/examples/${name}.puml`, plantumlSkill));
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
    }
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
          text: 'Card anatomy\n\u2022 Line 1: Step title\n\u2022 Line 2: Code anchor',
          cell: [0, 0],
        },
      ],
    },
    layout: { mode: 'grid', cells: { step_1: [1, 0], step_2: [1, 1] } },
  };

  const admitted = validateDiagramSource(baseWorkflow);
  const pumlRoundTrip = parsePlantumlSource(printPlantumlSource(admitted));
  assert.deepEqual(compileDiagramSource(validateDiagramSource(pumlRoundTrip.source)), compileDiagramSource(admitted));

  const dashBody = structuredClone(baseWorkflow);
  dashBody.nodes[0].body = '- Checks active attempt';
  assert.throws(() => validateDiagramSource(dashBody),
    error => error.diagnostics?.some(item => item.code === 'INVALID_TEXT' && item.path === '/nodes/0/body'));

  const dashNote = structuredClone(baseWorkflow);
  dashNote.page.notes[0].text = 'Card anatomy\n- Line 1: Step title';
  assert.throws(() => validateDiagramSource(dashNote),
    error => error.diagnostics?.some(item => item.code === 'INVALID_TEXT' && item.path === '/page/notes/0/text'));

  const pumlWithUnicodeEscape = printPlantumlSource(admitted).replace('\u2022', '\\u2022');
  assert.throws(() => parsePlantumlSource(pumlWithUnicodeEscape),
    error => error.diagnostics?.some(item => item.code === 'TEXT_ESCAPE_UNSUPPORTED'));

  const emptyNoteColumn = structuredClone(baseWorkflow);
  emptyNoteColumn.layout = { mode: 'grid', cells: { step_1: [0, 1], step_2: [0, 2] } };
  assert.throws(() => validateDiagramSource(emptyNoteColumn),
    error => error.diagnostics?.some(item => item.code === 'LAYOUT_COVERAGE'));

  const noteCellInAuto = structuredClone(baseWorkflow);
  noteCellInAuto.layout = { mode: 'auto' };
  assert.throws(() => validateDiagramSource(noteCellInAuto),
    error => error.diagnostics?.some(item => item.code === 'GRID_CELL_CONFLICT'));

  assert.throws(() => validateDiagramSource({
    schemaVersion: 1,
    id: 'c4-overrides-check',
    title: 'C4 overrides check',
    profile: 'c4-reference-v1',
    nodes: [{ id: 'api', label: 'Quiz API', tone: 'positive', badge: 'NEW' }],
    layout: { mode: 'auto' },
  }), error => error.diagnostics?.some(item => item.code === 'PROFILE_KIND'));
});

test('contract and layout fixtures enforce missing-browser refusal and family semantic invariants', async () => {
  const semanticModel = parseAndValidate(await read(path.join(root, 'tests/fixtures/contract/semantic.json')));
  const skeleton = createSceneSkeleton(semanticModel);
  assert.ok(Array.isArray(skeleton) && skeleton.length > 0);
  await assert.rejects(createScene(semanticModel), error =>
    error.name === 'SceneAdapterError' && error.diagnostics.some(item => item.code === 'BROWSER_REQUIRED'));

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
