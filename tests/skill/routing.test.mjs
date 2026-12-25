import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => readFile(path.join(root, file), 'utf8');
const registry = JSON.parse(await read('docs/capabilities.json'));
const table = JSON.parse(await read('tests/skill/routing-cases.json'));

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

test('request routing table uses admitted registry families, entries and alternatives with real owner docs', async () => {
  assert.equal(table.schemaVersion, 1);
  const documents = new Set();
  for (const row of table.cases) {
    for (const doc of row.documents) {
      assert.ok((await stat(path.join(root, doc))).isFile(), doc);
      documents.add(doc);
    }
  }
  checkCases(registry, documents);
  for (const route of registry.routes.filter(item => ['source', 'research'].includes(item.id))) {
    assert.ok((await stat(path.join(root, route.entry.path))).isFile(), `Missing route entry: ${route.id}`);
  }
});

test('routing consistency check rejects lost capability, wrong entry, invalid alternative and missing doc', () => {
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
