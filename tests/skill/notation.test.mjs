import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { captureCompactMethods, compactMethodForRead } from '../../scripts/lib/workflow/compact-methods.mjs';
import { links } from '../docs/markdown-links.mjs';
import { buildAcceptedPacket, fixtureRevision } from '../research/fixtures.mjs';

const productRoot = resolve(import.meta.dirname, '../..');
const researchEntry = fileURLToPath(import.meta.resolve('@locus-forge/locus-map/research-skill'));
const targets = text => new Set(links(text).map(link => link.target));

function checkAttribution(text) {
  const sources = targets(text);
  for (const path of [
    'introduction#common-diagramming-problems', 'ai', 'diagrams/notation',
    'diagrams/checklist', 'diagrams/code', 'diagrams/dynamic',
  ]) {
    assert.ok(sources.has('https://c4model.com/' + path), path);
  }
  assert.ok(sources.has('https://creativecommons.org/licenses/by/4.0/'));
  assert.match(text, /Simon Brown/u);
}

test('ordinary Map reaches the local notation guide on intake and returns to it at delivery', async () => {
  const entry = fileURLToPath(import.meta.resolve('@locus-forge/locus-map/skill'));
  const [, intake, , , handover] = (await readFile(entry, 'utf8')).split(/^\d+\. \*\*/mu);
  const guide = 'references/notation-and-review.md';
  assert.ok(targets(intake.split('**Next**')[0]).has(guide), 'read-only audits stop at intake');
  assert.ok(targets(handover.split('**Result**')[0]).has(guide + '#check-the-delivery'));
  checkAttribution(await readFile(join(dirname(entry), guide), 'utf8'));
});

test('the research profile example reaches R6 with the documented node marker', async () => {
  const entry = await readFile(researchEntry, 'utf8');
  const profile = entry.match(/`presentationProfile: "([^"]+)"`/u)?.[1];
  const marker = entry.match(/`technical\.presentation: "([^"]+)"`/u)?.[1];
  assert.ok(profile && marker, 'Expected a profile and node marker example');
  const contract = JSON.parse(await readFile(join(dirname(researchEntry), 'references/stages.json'), 'utf8'));
  const build = presentationProfile => buildAcceptedPacket(contract, fixtureRevision, { presentationProfile, singleDiagram: true });
  const { projection } = build(profile);
  assert.equal(projection.views[0].presentationProfile, profile);
  assert.ok(projection.components.every(node => node.technical.presentation === marker));
  assert.throws(() => build(marker), /PRESENTATION_PROFILE/u);
});

test('Pi supplies the local checks to design, independent review and build while keeping cold reading blind', async () => {
  const input = { schemaVersion: 5, productRoot, ...await captureCompactMethods({ productRoot }) };
  const entry = await readFile(researchEntry, 'utf8');
  const guide = 'references/explanation-design.md';
  const path = join(dirname(researchEntry), guide);
  const [research] = entry.split(/^#{2,3} S4/mu);
  const [, design, review] = research.split(/^#{2,3} R[67] /mu);
  for (const stage of [design, review]) assert.ok(targets(stage).has(guide + '#review-c4-and-sequence-views'));
  const build = compactMethodForRead(input, 'authorBuild', join(dirname(researchEntry), 'references/build-and-reading.md'));
  assert.ok(build);
  assert.ok(targets(build.text).has('explanation-design.md#review-c4-and-sequence-views'));
  for (const duty of ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild']) {
    const method = compactMethodForRead(input, duty, path);
    assert.ok(method, duty);
    checkAttribution(method.text);
    const designGuide = method.text.split('## Design the whole explanation')[1].split('## Build the accepted meaning')[0];
    for (const [, doc] of (research + designGuide).matchAll(/`(docs\/[^\s`]+\.md)`/gu)) {
      assert.ok(compactMethodForRead(input, duty, join(productRoot, doc)), `${duty} cannot read ${doc}`);
    }
  }
  assert.equal(compactMethodForRead(input, 'reader', path), null);
});
