import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { LAYOUT_FAMILIES, isPortablePath, parseAndValidate } from '../../src/contract/index.js';
import { compileCanvasSourceFile } from '../../src/authoring/canvasSource.mjs';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const registry = JSON.parse(read('docs/capabilities.json'));
const stages = JSON.parse(read('skills/locus-map-research/references/stages.json'));
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: fileURLToPath(root), encoding: 'utf8' }).split('\0'));
const sorted = values => [...values].sort();
const levels = ['nodeTests', 'browser', 'nativeRun', 'readerTrial'];
const removedSkillPrefixes = ['skills/locus-map-draft/', 'skills/locus-map-primitives/'];

function sourceFormatFor(path) {
  if (path.endsWith('.mjs')) return 'mjs';
  if (path.endsWith('.puml')) return 'puml';
  if (path.endsWith('.map.json')) return 'map-json';
  assert.fail(`Unsupported source example extension: ${path}`);
}

function assertRegistry(value) {
  assert.equal(value.schemaVersion, 1);
  assert.equal(value.pathBase, 'product-root');
  const ids = value.families.map(family => family.id);
  assert.deepEqual(sorted(ids), sorted(LAYOUT_FAMILIES), 'families must match model admission');
  assert.deepEqual(sorted(ids), sorted(stages.supportedAuthoringFamilies), 'families must match research admission');
  const routes = new Map(value.routes.map(route => [route.id, route]));
  assert.equal(routes.size, value.routes.length, 'route identities must be unique');
  for (const route of value.routes) {
    assert.deepEqual(sorted(route.families), sorted(value.families.filter(family => family.routes.includes(route.id)).map(family => family.id)),
      `route ${route.id} must match family availability`);
  }
  for (const family of value.families) {
    assert.ok(['supported', 'limited', 'unsupported'].includes(family.status), `${family.id}: factual status required`);
    assert.ok(family.routes.length > 0 && family.routes.every(id => routes.has(id)), `${family.id}: known routes required`);
    assert.ok(family.summary && family.limits.length && family.docs.length && family.implementation.length, `${family.id}: scope and owners required`);
    assert.deepEqual(sorted(Object.keys(family.evidence)), sorted(levels), `${family.id}: separate evidence levels required`);
    for (const level of levels) assert.ok(Array.isArray(family.evidence[level]), `${family.id}: ${level} must be a list`);
    if (family.status === 'supported') assert.ok(family.evidence.nodeTests.length, `${family.id}: supported requires deterministic evidence`);
    for (const record of [...family.evidence.nodeTests, ...family.evidence.browser]) {
      assert.match(record.path, /^tests\/.*\.test\.(?:m?js)$/u, 'test evidence must name an executable test file');
      assert.ok(record.cases.length && record.cases.every(name => typeof name === 'string' && name.trim()), 'test cases required');
      assert.ok(record.proves?.trim(), 'coverage scope required');
      assert.equal(record.execution, 'not-recorded', 'coverage references must not claim observed execution');
    }
    const model = parseAndValidate(read(family.contractFixture.path));
    assert.equal(model.layout.family, family.id, 'contract fixture must exercise its declared family');
  }
  for (const entry of value.unsupported) {
    assert.equal(entry.status, 'unsupported');
    assert.equal(entry.alternative.status, 'limited');
    assert.ok(entry.alternative.families.length && entry.alternative.families.every(id => ids.includes(id)), 'alternative must name existing families');
    assert.ok(entry.alternative.content && entry.alternative.loss, 'explanatory content and lost guarantees must stay separate');
  }
  function checkReferences(item) {
    if (!item || typeof item !== 'object') return;
    if (Object.hasOwn(item, 'path')) {
      assert.ok(isPortablePath(item.path), `nonportable reference: ${item.path}`);
      assert.ok(!removedSkillPrefixes.some(prefix => item.path.startsWith(prefix)), `removed skill reference: ${item.path}`);
      assert.ok(tracked.has(item.path), `reference is not tracked: ${item.path}`);
      assert.ok(statSync(new URL(item.path, root)).isFile(), `reference is not a file: ${item.path}`);
      if (Object.hasOwn(item, 'line')) {
        assert.ok(Number.isInteger(item.line) && item.line > 0 && item.line <= read(item.path).split('\n').length, `invalid source line: ${item.path}`);
      }
    }
    Object.values(item).forEach(checkReferences);
  }
  checkReferences(value);
}

test('capabilities registry matches both family owners, applicable fixtures and portable references', () => {
  assertRegistry(registry);
});

test('declared source examples reach exactly the registered source families through the real compiler', async () => {
  const route = registry.routes.find(route => route.id === 'source');
  const observed = new Set();
  for (const example of route.examples) {
    const fileUrl = new URL(example.path, root);
    const { model, chain } = await compileCanvasSourceFile({
      filePath: fileURLToPath(fileUrl),
      bytes: readFileSync(fileUrl),
      sourceFormat: sourceFormatFor(example.path),
    });
    observed.add(model.layout.family);
    assert.ok(chain.views.every(view => view.family === model.layout.family));
    assert.equal(chain.views.length, 1);
    assert.equal(model.edges.some(edge => edge.kind === 'contains' || edge.kind === 'sequence' || Object.hasOwn(edge, 'order')), false,
      'source vocabulary and reading areas must not imply canonical containment or sequence semantics');
  }
  assert.deepEqual(sorted(observed), sorted(route.families));
});

test('registry checks reject family drift, missing or removed-skill references, unsupported claims and merged evidence levels', () => {
  const mutate = change => { const value = structuredClone(registry); change(value); return value; };
  assert.throws(() => assertRegistry(mutate(value => { value.families[0].id = 'invented-family'; })), /families must match model admission/u);
  assert.throws(() => assertRegistry(mutate(value => { value.families[0].docs[0].path = 'docs/missing-capability-reference.md'; })), /reference is not tracked/u);
  assert.throws(() => assertRegistry(mutate(value => { value.families[0].docs[0].path = 'skills/locus-map-primitives/SKILL.md'; })), /removed skill reference/u);
  assert.throws(() => assertRegistry(mutate(value => { value.families[0].evidence.nodeTests = []; })), /supported requires deterministic evidence/u);
  assert.throws(() => assertRegistry(mutate(value => { delete value.families[0].evidence.readerTrial; })), /separate evidence levels required/u);
});
