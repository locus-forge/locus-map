import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { openProjectLibrary } from '../../scripts/lib/project-catalog.mjs';
import { projectView, resolveSavedSemanticSelection } from '../../src/adapter/index.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { resolveHit } from '../../src/viewer/interaction.js';
import { isolateStateDir } from '../helpers/local-state.mjs';

const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
const run = promisify(execFile);
const options = { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' || !process.env.LOCUS_PUML_CLI, timeout: 180_000 };
const read = file => readFile(file, 'utf8');

async function project(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'map-puml-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await isolateStateDir(t);
  await writeFile(join(root, 'projects.toml'), '[[projects]]\nname = "Examples"\nfolder = ".locus-map"\nsource_root = "."\n');
  const build = async (topic, out, record = false, sourceRoot = '.') => {
    const { stdout } = await run(process.execPath, [cli, 'build', '--source', '.locus-map/' + topic + '/' + topic + '.mjs',
      '--source-root', sourceRoot, '--out-dir', out, ...(record ? ['--record-for', topic + '/' + topic + '.locus-map.json'] : [])],
    { cwd: root, env: { ...process.env, LOCUS_MAP_PROJECTS_FILE: join(root, 'projects.toml') } });
    return JSON.parse(stdout);
  };
  return { root, build };
}

function hits({ model, chain, scenes }) {
  const view = projectView(model, chain, model.id);
  const elements = scenes[model.id].elements;
  return elements.filter(e => e.customData?.locusMap && ['text', 'arrow'].includes(e.type)).map(e => {
    const hit = resolveHit(view, elements, { x: e.x + e.width / 2, y: e.y + e.height / 2 }, 1, resolveSavedSemanticSelection);
    const { semanticId, kind } = e.customData.locusMap;
    assert.deepEqual(hit.focus, { kind, id: semanticId });
    return [e.text ?? e.type, semanticId];
  });
}

test('real Draw PUML builds the guide, tracks a local include and protects a saved edit on rebuild', options, async t => {
  const { root, build } = await project(t);
  const guide = await read(new URL('../../docs/PLANTUML-BINDINGS.md', import.meta.url));
  const snippet = lang => guide.split('```' + lang + '\n')[1].split('```')[0];
  const topic = join(root, '.locus-map/orders');
  const map = 'orders/orders.locus-map.json';
  const source = join(topic, 'source/orders.puml');
  const material = join(topic, 'materials/api.md');
  const manifest = join(root, '.locus-map/locus-map.toml');
  for (const dir of ['source', 'materials', 'artifacts']) await mkdir(join(topic, dir), { recursive: true });
  await writeFile(join(topic, 'orders.mjs'), snippet('js'));
  await writeFile(source, snippet('plantuml'));
  await writeFile(material, '# Order API\nAccepts an order and returns its receipt.\n');
  await writeFile(manifest, snippet('toml'));
  const built = await build('orders', '.locus-map/orders/artifacts/one', true);
  assert.equal(built.publication, 'published');
  assert.equal(built.claims, 'unverified');
  assert.equal(await read(source), snippet('plantuml'));
  const current = join(root, built.currentBundlePath);
  const doc = await loadChainBundle(await read(current));
  assert.deepEqual(hits(doc).filter(([, id]) => id === 'submit'), [['arrow', 'submit'], ['1', 'submit'], ['Submit', 'submit']]);
  assert.equal(hits(doc).filter(([label, id]) => label === 'Order API' && id === 'api').length, 2);
  assert.equal(doc.model.reading.files[doc.model.reading.items.api[0]].text, await read(material));
  const open = () => openProjectLibrary({ directory: root, sourceRoot: root, sourceRootAuthorized: true });
  const first = await open();
  t.after(() => first.close());
  assert.equal((await first.mapInputs.inspect(map)).status, 'unchanged-since-build');
  await writeFile(material, '# Updated note\n');
  assert.deepEqual((await first.mapInputs.inspect(map)).inputs, ['.locus-map/orders/materials/api.md']);

  const include = join(topic, 'source/actor.iuml');
  await writeFile(source, snippet('plantuml').replace('participant "Order API" as api', '!include actor.iuml'));
  await writeFile(include, 'participant "Orders Service" as api\n');
  await assert.rejects(build('orders', '.locus-map/orders/artifacts/missing', true), error => /mapSources.*actor.iuml/u.test(error.stderr));
  const original = 'external/spec.md';
  await mkdir(join(root, 'external'));
  await writeFile(join(root, 'spec.md'), '# Unrelated');
  await writeFile(join(root, original), '# Expected');
  const withOriginal = path => snippet('js').replace("['materials/api.md']", "['materials/api.md', {sourcePath: '" + path + "'}]");
  await writeFile(join(topic, 'orders.mjs'), withOriginal('spec.md'));
  await writeFile(manifest, snippet('toml').replace('inputs = [', 'inputs = ["external/spec.md", ".locus-map/orders/source/actor.iuml",'));
  const before = await read(current);
  await assert.rejects(build('orders', '.locus-map/orders/artifacts/mismatch', true, 'external'),
    error => /registered source_root/.test(error.stderr));
  assert.equal(await read(current), before);
  await writeFile(join(topic, 'orders.mjs'), withOriginal(original));
  const scenes = structuredClone(doc.scenes);
  scenes.orders.elements.find(e => e.type === 'arrow').strokeColor = '#566677';
  const manual = await saveChainBundle({ model: doc.model, chain: doc.chain, scenes, baselineScenes: doc.scenes });
  await writeFile(current, manual);
  const rebuilt = await build('orders', '.locus-map/orders/artifacts/two', true);
  assert.equal(rebuilt.publication, 'candidate');
  assert.equal(await read(current), manual);
  const candidate = await loadChainBundle(await read(join(root, rebuilt.candidateBundlePath)));
  assert.equal(hits(candidate).filter(([text, id]) => text === 'Orders Service' && id === 'api').length, 2);
  assert.equal(candidate.model.reading.files[candidate.model.reading.items.api[0]].text, await read(material));
  const reader = await originalMaterials(root, undefined, { choices: [] });
  const fileId = candidate.model.reading.items.api[1];
  assert.equal((await reader.readMarkdown({ bundle: candidate }, fileId, original)).text, '# Expected');
  const restarted = await open();
  t.after(() => restarted.close());
  await writeFile(include, 'participant "Orders" as api\n');
  const changed = await restarted.mapInputs.inspect(map);
  assert.deepEqual(changed.inputs, ['.locus-map/orders/source/actor.iuml']);
  assert.match(changed.command, /--source-root=\./u);
});

test('real Draw PUML preserves class members, C4 fields and distinct paths for repeated asynchronous calls', options, async t => {
  const { root, build } = await project(t);
  const cases = [
    ['classes', "/' Old declaration\nclass Order\n'/\nclass Order {\n  - id: String\n  + total(): Money\n}", { objects: { Order: {} } }, 'Order', 3],
    ['containers', '!include <C4/C4_Container>\nSystem_Boundary(shop, "Shop") {\n  Container(api, "Order API", "Node.js", "Accepts orders")\n}',
      { objects: { 'shop.api': { kind: 'container' } } }, 'shop.api', 4],
    ['parallel', [
      'actor "Buyer" as user', 'participant A', 'participant Middle', 'participant B', 'hide footbox', 'user -> A : Submit',
      'alt accepted', 'A -> A : Validate', 'par first', 'A ->> B : Post', 'else second', 'A ->> B : Post', 'end',
      'else rejected', 'A --> user : Invalid', 'end', 'legend', 'Open tip = asynchronous send', 'Dashes = reply', 'endlegend',
    ].join('\n'), { messages: [{ id: 'second', from: 'A', to: 'B', label: 'Post', within: ['accepted', 'second'] }] }, 'second', 2],
  ];
  for (const [topic, body, declaration, id, count] of cases) {
    const folder = join(root, '.locus-map', topic);
    await mkdir(join(folder, 'source'), { recursive: true });
    await writeFile(join(folder, 'source/page.puml'), '@startuml\n' + body + '\n@enduml\n');
    await writeFile(join(folder, topic + '.mjs'), 'export default ' + JSON.stringify({ id: topic, title: topic, plantuml: 'source/page.puml', ...declaration }));
    const result = await build(topic, 'build-' + topic);
    const doc = await loadChainBundle(await read(join(root, result.bundlePath)));
    const { model, chain, scenes } = doc;
    const reopened = await loadChainBundle(await saveChainBundle({ model, chain, scenes, baselineScenes: scenes }));
    assert.equal(hits(reopened).filter(([, target]) => target === id).length, count);
    if (topic === 'classes') {
      for (const [name, diagram] of [
        ['Order', body + '\nclass Order as "Later"'],
        ['shop.Order', 'hide circle\nclass shop.Order\nclass shop.Order\nshipping.Order -- shipping.Logistics'],
        ['Order-ID', "hide circle\nclass \"First\" as Order-ID\n/' new '/ class \"Second\" as Order-ID"],
      ]) {
        const spec = { id: topic, title: topic, plantuml: 'source/page.puml', objects: { [name]: {} } };
        await writeFile(join(folder, 'classes.mjs'), 'export default ' + JSON.stringify(spec));
        await writeFile(join(folder, 'source/page.puml'), '@startuml\n' + diagram + '\n@enduml\n');
        await assert.rejects(build(topic, 'duplicate-' + name), error => /PLANTUML_AMBIGUOUS/.test(error.stderr));
      }
      await writeFile(join(folder, 'classes.mjs'), 'export default {id:"classes",title:"Orders",plantuml:"source/page.puml",objects:{Order:{}}};');
      await writeFile(join(folder, 'source/page.puml'), '@startuml\nhide circle\nOrder -- Item\nnote on link\nclass Order\nend note\n@enduml\n');
      await assert.rejects(build(topic, 'implicit-order'), error => /PLANTUML_MISSING/.test(error.stderr));
    }
    if (topic === 'containers') {
      const repeated = body.replace('Container(api,', 'Container("api", "Other API", "Go")\n  Container("api",');
      await writeFile(join(folder, 'source/page.puml'), '@startuml\n' + repeated + '\n@enduml\n');
      await assert.rejects(build(topic, 'duplicate'), error => /PLANTUML_AMBIGUOUS/.test(error.stderr));
    }
    if (topic === 'parallel') {
      assert.deepEqual(model.plantuml.actors, ['user']);
      assert.equal(model.plantuml.footbox, false);
      assert.ok(hits(reopened).some(([text, target]) => text === 'Buyer' && target === 'user'));
      const arrow = scenes.parallel.elements.find(e => e.customData?.locusMap?.semanticId === 'second' && e.type === 'arrow');
      assert.equal(arrow.endArrowhead, 'arrow');
      const view = projectView(model, chain, model.id);
      const elements = reopened.scenes.parallel.elements;
      const line = elements.find(e => e.id === 'object:Middle/line');
      const calls = model.plantuml.events.map((event, index) => event.label === 'Post' ? index : null).filter(i => i !== null);
      assert.equal(calls.length, 2);
      for (const [i, index] of calls.entries()) {
        const message = elements.find(e => e.id === 'event:' + index + '/arrow');
        for (const zoom of [1, 0.25]) {
          const hit = resolveHit(view, elements, { x: line.x, y: message.y }, zoom, resolveSavedSemanticSelection);
          assert.deepEqual(hit.focus, i === 0 ? null : { kind: 'edge', id: 'second' });
        }
      }
      for (const key of ['object:user/head', 'legend/line:1', arrow.id]) {
        const copy = structuredClone(scenes);
        copy.parallel.elements.find(e => e.id === key).isDeleted = true;
        await assert.rejects(saveChainBundle({ model, chain, scenes: copy }), { code: 'SEMANTIC_DRIFT' });
      }
    }
  }
});
