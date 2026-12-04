import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { createSceneSkeleton as createSceneSkeletonRaw, createScene } from '../../src/adapter/index.js';
import { layoutEngines } from '../setup.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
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

for (const name of ['locus-map', 'locus-map-primitives']) {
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
  const pi = await read(path.join(skillRoot, 'references/pi-handoff.md'));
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

test('documented commands are the public source build and viewer, and refuse invalid input without output', async () => {
  const source = await read(mainPath);
  const commands = [...source.matchAll(/```sh\n([^`]+)```/g)].map(match => match[1].trim());
  assert.equal(commands.length, 2, 'The build and open commands are expected');
  assert.match(commands[0], /^"\$MAP_BIN" build --source \S+ --out-dir \S+$/);
  assert.match(commands[1], /^"\$MAP_BIN" view \S+$/);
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

test('Map authors through the installed Draw skill and preserves legacy example compilation', async () => {
  const guide = await read(path.join(skillRoot, 'references/draw-skill.md'));
  assert.match(guide, /import\.meta\.resolve\("@locus-forge\/locus-draw\/skill"\)/);
  assert.match(await read(drawSkill), /^name: locus-draw$/m);
  assert.ok((await stat(new URL('references/plantuml.md', drawSkill))).isFile());
  assert.ok((await stat(new URL('references/source-schema.md', drawSkill))).isFile());
  for (const name of ['c4', 'editorial', 'minimal']) {
    const text = await read(new URL(`assets/examples/${name}.puml`, drawSkill));
    const imported = parsePlantumlSource(text);
    assert.deepEqual(imported.diagnostics, [], name);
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
