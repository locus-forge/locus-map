import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePlantumlSource } from '@locus-forge/locus-draw/source';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { intake, rules } from '../../skills/locus-map-primitives/assets/batch/sources.mjs';
import { acceptBatch } from '../../skills/locus-map-primitives/assets/batch/accept-batch.mjs';

test('the installed authoring examples explain the same labels, notes and handoffs', async () => {
  const text = await readFile(new URL('../../skills/locus-map-primitives/assets/batch/intake.puml', import.meta.url), 'utf8');
  const puml = parsePlantumlSource(text);
  assert.deepEqual(puml.diagnostics, []);
  const meaning = source => {
    const { model } = compileDiagramSource(validateDiagramSource(source));
    return [...model.nodes, ...model.edges].map(({ id, from, to, label, body, sources }) =>
      ({ id, from, to, label, body, sources }));
  };
  assert.deepEqual(meaning(puml.source), meaning(intake));
  const rows = [{ id: 'A', date: 'March 1' }, { id: 'A', date: 'March 2' }, { id: 'B' }, { id: 'B', date: 'March 3' }];
  const writes = [];
  acceptBatch(rows, accepted => writes.push(accepted));
  assert.deepEqual(writes, [[rows[0], rows[3]]]);
});

test('a shared child keeps both dependencies on an ordinary canvas', () => {
  const shared = structuredClone(rules);
  const extra = { id: 'additional-parent', from: 'dates', to: 'unique', label: 'also checks' };
  shared.relations.push(extra);
  shared.readingTree.edgeIds.push(extra.id);
  assert.throws(() => compileDiagramSource(validateDiagramSource(shared)),
    error => error.diagnostics?.some(diagnostic => diagnostic.code === 'INVALID_READING_TREE'));
  delete shared.readingTree;
  const { model } = compileDiagramSource(validateDiagramSource(shared));
  assert.deepEqual(model.edges.filter(edge => edge.to === 'unique').map(edge => edge.from), ['keys', 'dates']);
});
