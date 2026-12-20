import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => readFile(path.join(root, file), 'utf8');
const registry = JSON.parse(await read('docs/capabilities.json'));
const table = JSON.parse(await read('tests/skill/routing-cases.json'));

// Follow the actual skill resources, including product-root references in code spans.
async function instructionFiles(overrides = new Map()) {
  const files = new Map();
  const pending = ['skills/locus-map/SKILL.md', 'skills/locus-map-research/SKILL.md'];
  while (pending.length) {
    const file = pending.pop();
    if (files.has(file)) continue;
    const source = overrides.get(file) ?? await read(file);
    files.set(file, source);
    const targets = [...source.matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\n]+)\)/g)]
      .map(([, href]) => href).filter(href => !/^https:\/\//.test(href))
      .map(href => path.relative(root, path.resolve(root, path.dirname(file), href.split('#')[0])));
    targets.push(...[...source.matchAll(/`((?:(?:docs|src|scripts)\/|skills\/locus-map(?:-research|-primitives|-draft)?\/)[^`\s]+\.(?:md|json|mjs|js))`/g)]
      .map(([, target]) => target));
    const required = file === 'skills/locus-map/SKILL.md'
      ? ['docs/capabilities.json', 'skills/locus-map/references/02-choice/selection.md']
      : file === 'skills/locus-map-research/SKILL.md' ? ['docs/capabilities.json'] : [];
    for (const target of required) {
      assert.ok(targets.includes(target), `Missing owner selection reference: ${file} -> ${target}`);
    }
    for (const target of targets) {
      assert.ok(!target.startsWith('..') && !path.isAbsolute(target), `Non-portable reference: ${target}`);
      assert.ok((await stat(path.join(root, target))).isFile(), `Missing instruction reference: ${target}`);
      if (target.startsWith('skills/') && target.endsWith('.md')) pending.push(target);
    }
  }
  return files;
}

function checkCases(catalog, documents) {
  const ids = new Set();
  for (const row of table.cases) {
    assert.ok(!ids.has(row.id), `Duplicate case: ${row.id}`);
    ids.add(row.id);
    assert.ok(row.request.trim() && row.reason.trim(), row.id);
    const unsupported = row.expected.unsupported
      ? catalog.unsupported.find(item => item.id === row.expected.unsupported) : null;
    if (row.expected.unsupported) {
      assert.equal(unsupported?.status, 'unsupported', `${row.id}: unsupported ID`);
      assert.ok(['ask-substitution', 'unmet'].includes(row.expected.action), row.id);
      assert.equal(Boolean(row.expected.alternative), row.expected.action === 'ask-substitution', row.id);
    }
    const choice = unsupported ? row.expected.alternative : row.expected;
    const owners = [...(unsupported?.docs ?? [])];
    if (choice) {
      const family = catalog.families.find(item => item.id === choice.family);
      const route = catalog.routes.find(item => item.id === choice.route);
      assert.equal(family?.status, 'supported', `${row.id}: family`);
      assert.ok(family.routes.includes(choice.route), `${row.id}: family does not admit route`);
      assert.ok(route?.families.includes(choice.family), `${row.id}: route does not admit family`);
      assert.equal(`${route.entry.path} ${route.entry.arguments?.split(/\s+/)[0]}`, choice.entry, `${row.id}: entry`);
      if (unsupported) {
        assert.equal(unsupported.alternative.status, 'limited', row.id);
        assert.ok(unsupported.alternative.families.includes(choice.family), `${row.id}: alternative family`);
        assert.ok(unsupported.alternative.loss.trim(), `${row.id}: missing lost guarantee`);
      }
      owners.push(...family.docs, ...route.docs);
    }
    owners.push(...catalog.sharedLimits.flatMap(item => item.docs));
    for (const doc of row.documents) {
      assert.ok(owners.some(item => item.path === doc), `${row.id}: unrelated owner doc ${doc}`);
      assert.ok(documents.has(doc), `${row.id}: missing document ${doc}`);
    }
  }
}

test('request decisions use admitted registry families, entries and alternatives, with reachable owner docs', async () => {
  assert.equal(table.schemaVersion, 1);
  const instructions = await instructionFiles();
  const references = new Set([...instructions.values()].flatMap(source =>
    [...source.matchAll(/`(docs\/[^`\s]+\.(?:md|json))`/g)].map(([, file]) => file)));
  assert.ok(references.has('docs/capabilities.json'), 'No reachable registry resource');
  const documents = new Set();
  for (const row of table.cases) for (const doc of row.documents) {
    assert.ok(references.has(doc), `Owner document not reachable from instructions: ${doc}`);
    assert.ok((await stat(path.join(root, doc))).isFile(), doc);
    documents.add(doc);
  }
  checkCases(registry, documents);
  for (const route of registry.routes.filter(item => ['source', 'research'].includes(item.id))) {
    assert.ok((await stat(path.join(root, route.entry.path))).isFile(), `Missing route entry: ${route.id}`);
  }
});

test('a series reaches planning, evidence, preview, build and recovery from the author entry', async () => {
  const files = await instructionFiles();
  const main = files.get('skills/locus-map/SKILL.md');
  const steps = new Map([...main.matchAll(/^## (\d+)\. [^\n]+\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)]
    .map(([, number, body]) => [Number(number), body]));
  assert.deepEqual([...steps.keys()], [1, 2, 3, 4, 5, 6, 7]);
  for (const [step, target] of [
    [1, 'references/01-context/series.md'],
    [2, 'references/03-preview/component-checkpoint.md'],
    [2, 'skills/locus-map-draft/SKILL.md'],
    [3, 'references/04-author/grounding.md'],
    [3, 'references/authoring-order.md'],
    [4, 'references/04-author/diagram-plan.md'],
    [5, 'references/05-check/checks.md'],
    [6, 'references/01-context/series.md#continue-after-a-page'],
    [7, 'references/05-check/checks.md#verify-space-and-hierarchy-in-contents'],
  ]) assert.ok(steps.get(step).includes(target), 'Step ' + step + ' must reach ' + target);

  const series = files.get('skills/locus-map/references/01-context/series.md');
  const plan = files.get('skills/locus-map/references/04-author/diagram-plan.md');
  for (const guide of [series, plan]) assert.ok(guide.includes('assets/artifact-handoff.md'));
  assert.ok(series.includes('(revise.md)'));
  assert.ok(files.get('skills/locus-map/references/01-context/revise.md').includes('series.md#continue-after-a-page'));
  assert.ok(steps.get(3).includes('R7') && steps.get(3).includes('chosen-direction.md'));
});

test('new maps, revisions and the Draw handoff lead to the same architecture example', async () => {
  const files = await instructionFiles();
  const guide = '04-author/connected-diagram.md';
  for (const entry of ['SKILL.md', 'references/01-context/revise.md', 'references/02-choice/draw-skill.md']) {
    const source = files.get(`skills/locus-map/${entry}`);
    assert.ok(source.includes(`${guide}#technical-architecture-maps)`), entry);
  }
  const architecture = files.get(`skills/locus-map/references/${guide}`);
  assert.ok(architecture.includes('(../../assets/examples/library-c4.puml)'));
  const cards = 'skills/locus-map-primitives/references/card-presentation.md';
  for (const step of [architecture, files.get('skills/locus-map/references/05-check/checks.md')]) {
    assert.ok(step.includes(cards), 'Use the same C4 field guidance for authoring and inspection');
  }
  const omitNestedPrefix = /(?:not repeat|omit|free of|without repeating)[^\n]*system prefix/i;
  for (const [label, text] of [
    ['connected-diagram', architecture],
    ['folder', files.get('skills/locus-map/references/01-context/folder.md')],
    ['series', files.get('skills/locus-map/references/01-context/series.md')],
    ['checks', files.get('skills/locus-map/references/05-check/checks.md')],
    ['explanation-design', files.get('skills/locus-map-research/references/explanation-design.md')],
    ['primitives', files.get('skills/locus-map-primitives/SKILL.md')],
  ]) {
    assert.match(text, omitNestedPrefix, `${label} must instruct nested Contents rows to omit repeated parent system prefixes`);
  }
  assert.match(architecture, /\[topics\."\.\.\."\]\.title/);
  assert.match(architecture, /different system/i);
});

test('draft and research instructions lead to the same investigation section', async () => {
  const files = await instructionFiles();
  const method = 'skills/locus-map-research/references/explanation-design.md';
  const section = 'Investigate message order and outcome conditions';
  assert.ok(files.get(method).includes(`### ${section}\n`));
  for (const path of ['02-choice/selection.md', '04-author/grounding.md']) {
    const guide = files.get(`skills/locus-map/references/${path}`);
    assert.ok(guide.includes(section) && guide.includes(`\`${method}\``), path);
  }
  const anchor = section.toLowerCase().replaceAll(' ', '-');
  assert.ok(files.get('skills/locus-map-research/SKILL.md').includes(`(references/explanation-design.md#${anchor})`));
});

test('the same consistency check rejects lost capability, wrong entry, invalid alternative and missing doc', () => {
  const documents = new Set(table.cases.flatMap(row => row.documents));
  for (const mutate of [
    catalog => { catalog.families = catalog.families.filter(item => item.id !== 'component'); },
    catalog => { catalog.families.find(item => item.id === 'sequence').routes = []; },
    catalog => { catalog.routes.find(item => item.id === 'source').families = []; },
    catalog => { catalog.routes.find(item => item.id === 'research').entry.arguments = '--source wrong'; },
    catalog => { catalog.routes.find(item => item.id === 'source').entry.path = 'scripts/nonexistent.mjs'; },
    catalog => { catalog.unsupported.find(item => item.id === 'bpmn').alternative.families = []; },
  ]) {
    const catalog = structuredClone(registry);
    mutate(catalog);
    assert.throws(() => checkCases(catalog, documents), { name: 'AssertionError' });
  }
  const missingDoc = new Set(documents);
  missingDoc.delete('docs/MODEL-CONTRACT.md');
  assert.throws(() => checkCases(registry, missingDoc), /missing document/);
});

test('another skill cannot mask a missing registry or selection link at the intake owner', async () => {
  const file = 'skills/locus-map/SKILL.md';
  const source = await read(file);
  for (const [from, to] of [
    ['`docs/capabilities.json`', '`docs/MODEL-CONTRACT.md`'],
    ['(references/02-choice/selection.md)', '(references/05-check/checks.md)'],
  ]) {
    const changed = source.replace(from, to);
    assert.notEqual(changed, source, `Missing mutation target: ${from}`);
    await assert.rejects(instructionFiles(new Map([[file, changed]])), /Missing owner selection reference/);
  }
});
