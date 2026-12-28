import assert from 'node:assert/strict';
import test from 'node:test';
import * as draw from '@locus-forge/locus-draw/source';
import * as legacy from '@locus-forge/locus-draw-legacy/source';
import { parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { MapAuthoringError } from '../../src/authoring/mapAuthoring.js';
import { citationDiagnostics } from '../../src/contract/citations.js';
import { parseRelationshipBody } from '../../src/contract/relationshipBody.js';
import { copyJson, isPlainText, isPortablePath, isSafeUrl } from '../../src/contract/safety.js';

test('Map source adapters preserve its error class and every installed-owner diagnostic', () => {
  assert.notEqual(legacy.DrawSourceError, draw.DrawSourceError);
  const cases = [
    [draw, parseDiagramSourceText, draw.parseDiagramSourceText, '{"id":1,"id":2}'],
    [draw, validateDiagramSource, draw.validateDiagramSource, null],
    [legacy, parsePlantumlSource, legacy.parsePlantumlSource, '@startuml sample\n!include /tmp/secret\n@enduml'],
    [legacy, printPlantumlSource, legacy.printPlantumlSource, null],
  ];
  for (const [provider, map, standalone, input] of cases) {
    let expected;
    assert.throws(() => standalone(input), error => {
      assert.ok(error instanceof provider.DrawSourceError);
      expected = error.diagnostics;
      return true;
    });
    assert.throws(() => map(input), error => {
      assert.ok(error instanceof MapAuthoringError);
      assert.equal(error.name, 'MapAuthoringError');
      assert.equal(error.code, 'MAP_AUTHORING_FAILED');
      assert.equal(error.message, `Map authoring failed: ${expected[0].message}`);
      assert.deepEqual(error.diagnostics, expected);
      return true;
    });
  }
});

test('model and workflow admission use the same installed citation, body and JSON primitives', () => {
  assert.equal(citationDiagnostics, draw.citationDiagnostics);
  assert.equal(parseRelationshipBody, draw.parseRelationshipBody);
  assert.equal(isPlainText, draw.isPlainText);
  assert.equal(copyJson, draw.copyJson);
  assert.equal(isPortablePath('src/api.js'), true);
  assert.equal(isPortablePath('src/api.js', { asset: true }), false);
  assert.equal(isPortablePath('assets/icon.svg', { asset: true }), true);
  assert.equal(isPortablePath('assets/../secret.svg', { asset: true }), false);
  assert.equal(isSafeUrl('https://example.test/path'), true);
  assert.equal(isSafeUrl('https://name:password@example.test/path'), false);
});
