import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateDiagramSource } from '@locus-forge/locus-draw/source';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { parseCommonMarkBody, commonMarkVisibleText } from '@locus-forge/locus-draw/markdown';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { toDrawInput } from '../../src/adapter/drawProjection.js';
import { projectView } from '../../src/adapter/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { saveBundle, loadBundle, saveChainBundle, loadChainBundle, loadChainBundleForRebuild } from '../../src/bundle/index.js';
import { compareMapDocuments } from '../../src/authoring/sceneComparison.mjs';
import { collectMapAuthoring } from '../../src/authoring/mapAuthoring.js';
import { validateAcceptedResearchPacket } from '../../src/research/contract.js';
import { buildAcceptedPacket, fixtureRevision } from '../research/fixtures.mjs';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';

const body = '\n\tcode with a tab  \r\n\n# Heading\n\n7. **item**\n   - *nested*\n\n```xml\n<node/>\n```\n\n<script>never()</script>\n';
function compiled(details = body) {
  const source = parsePlantumlSource('@startuml markdown\n!include <C4/C4_Component>\n!include artifacts/locus-map.puml\n'
    + 'title Markdown\nComponent(api, "API", $descr="Receives input")\nComponent(db, "Store")\nRel(api, db, "writes")\n'
    + 'LM_Details(api) <<md\n' + details + '\nmd\nLM_Details("api-db") <<md\n' + details + '\nmd\n@enduml').source;
  return { source, ...compileDiagramSource(source) };
}
function document(details) {
  const { model, chain } = compiled(details);
  return { model, chain, scenes: { markdown: sceneFor(projectView(model, chain, 'markdown')) }, assets: {} };
}

test('raw source and both model bodies retain literal text and format through their real compiler and visual projection', () => {
  const { source, model, chain } = compiled();
  assert.equal(source.nodes[0].details, body);
  for (const item of [model.nodes[0], model.edges[0]]) {
    assert.equal(item.body, body);
    assert.equal(item.bodyFormat, 'commonmark-v1');
  }
  assert.equal(Object.hasOwn(model.nodes[1], 'bodyFormat'), false);
  assert.deepEqual(parseAndValidate(JSON.stringify(model)), model);
  assert.equal(projectView(model, chain, 'markdown').nodes[0].bodyFormat, 'commonmark-v1');
  assert.doesNotMatch(JSON.stringify(toDrawInput(model)), /bodyFormat|never\(\)|<node/);
  assert.match(commonMarkVisibleText(parseCommonMarkBody(model.nodes[0].body).nodes), /nested/);
  assert.equal(validateDiagramSource({ ...source, nodes: [{ ...source.nodes[0], details: 'x'.repeat(16_384) }, source.nodes[1]] }).nodes[0].details.length, 16_384);
});

test('model admission distinguishes explicit CommonMark, legacy, empty nodes and invalid formats', () => {
  const model = structuredClone(compiled().model);
  const empty = structuredClone(model); empty.nodes[0].body = '';
  assert.equal(validateModel(empty).valid, true);
  assert.deepEqual(parseCommonMarkBody(''), { nodes: [], error: null });
  for (const change of [
    value => { delete value.nodes[0].bodyFormat; },
    value => { value.nodes[0].bodyFormat = null; },
    value => { value.edges[0].bodyFormat = 'future'; },
    value => { delete value.edges[0].body; },
    value => { value.edges[0].body = ''; },
    value => { value.nodes[0].body += '\0'; },
    value => { value.nodes[0].body = 'before\u0085after'; },
    value => { value.edges[0].body = 'before\u009fafter'; },
    value => { value.nodes[0].body = 'x'.repeat(16_385); },
  ]) {
    const candidate = structuredClone(model); change(candidate);
    assert.equal(validateModel(candidate).valid, false);
  }
  const legacy = structuredClone(model);
  for (const item of [...legacy.nodes, ...legacy.edges]) {
    delete item.bodyFormat;
    item.body = 'Plain *emphasis* and [literal link](https://example.test).';
  }
  assert.equal(validateModel(legacy).valid, true);
  assert.ok(parseAndValidate(legacy).nodes.every(node => !Object.hasOwn(node, 'bodyFormat')));
});

test('actual v3 and retained v1 persistence preserve both markers and exact text without a scene copy', async () => {
  const input = document(), first = await saveChainBundle(input), reopened = await loadChainBundle(first);
  assert.equal(await saveChainBundle(reopened), first);
  assert.equal(reopened.model.nodes[0].body, body);
  assert.equal(reopened.model.edges[0].body, body);
  assert.equal(reopened.model.edges[0].bodyFormat, 'commonmark-v1');
  assert.doesNotMatch(JSON.stringify(reopened.scenes), /bodyFormat|<script>/);
  const old = await loadBundle(await saveBundle({ model: projectView(input.model, input.chain, 'markdown'), scene: input.scenes.markdown, assets: {} }));
  assert.equal(old.model.nodes[0].bodyFormat, 'commonmark-v1');
  assert.equal(old.model.edges[0].body, body);
  const unsupported = JSON.parse(first); unsupported.manifest.semanticMappingVersion = 999;
  const rebuild = await loadChainBundleForRebuild(JSON.stringify(unsupported));
  assert.equal(rebuild.model.nodes[0].body, body);
});

test('changing only bodyFormat is a semantic document change and unmarked save/open adds no marker', async () => {
  const input = document('Simple *emphasis*'), previous = structuredClone(input);
  for (const item of [...previous.model.nodes, ...previous.model.edges]) delete item.bodyFormat;
  const before = await loadChainBundle(await saveChainBundle(previous));
  const after = await loadChainBundle(await saveChainBundle(input));
  const comparison = compareMapDocuments({ previous: before, candidate: after });
  assert.equal(comparison.semantic.equal, false);
  assert.ok(comparison.semantic.model.nodes.changed[0].fields.some(row => row.field === 'bodyFormat'));
  assert.equal(comparison.presentation.equal, true);
  assert.ok(before.model.nodes.every(node => !Object.hasOwn(node, 'bodyFormat')));
  assert.ok(before.model.edges.every(edge => !Object.hasOwn(edge, 'bodyFormat')));
});

test('the actual local document owner saves and reopens marked text while changing only scene style', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'map-commonmark-document-')));
  const filePath = join(directory, 'markdown.locus-map.json');
  let owner;
  try {
    const input = document();
    await writeFile(filePath, await saveChainBundle(input));
    owner = await openLocalDocument({ filePath });
    const { revision } = await owner.read();
    const shape = input.scenes.markdown.elements.find(element => element.type === 'rectangle' && element.customData?.locusMap?.kind === 'node');
    shape.strokeColor = '#ff0000';
    const saved = await owner.save({ revision, text: await saveChainBundle(input) });
    assert.equal(saved.outcome, 'confirmed');
    await owner.close(); owner = await openLocalDocument({ filePath, readOnly: true });
    const reopened = await owner.read();
    for (const item of [reopened.bundle.model.nodes[0], reopened.bundle.model.edges[0]]) {
      assert.equal(item.body, body);
      assert.equal(item.bodyFormat, 'commonmark-v1');
    }
    assert.equal(JSON.parse(await readFile(filePath, 'utf8')).model.nodes[0].body, body);
  } finally { await owner?.close(); await rm(directory, { recursive: true, force: true }); }
});

test('accepted research/fromPacket stays legacy and refuses the new marker rather than promising CommonMark', async () => {
  const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url)));
  const packet = buildAcceptedPacket(contract, fixtureRevision, { singleDiagram: true });
  const author = api => api.fromPacket({ diagram: { id: 'research', title: 'Research' }, arrange() {} });
  const declared = collectMapAuthoring(author, { packet, contract });
  assert.ok(declared.nodes.every(node => !Object.hasOwn(node, 'bodyFormat')));
  assert.ok(declared.edges.every(edge => !Object.hasOwn(edge, 'bodyFormat')));
  assert.equal(declared.nodes[0].body, packet.projection.components[0].body);
  for (const field of ['components', 'relations']) {
    const candidate = structuredClone(packet);
    candidate.projection[field][0].bodyFormat = 'commonmark-v1';
    assert.equal(validateAcceptedResearchPacket(contract, candidate).valid, false);
    assert.throws(() => collectMapAuthoring(author, { packet: candidate, contract }));
  }
});
