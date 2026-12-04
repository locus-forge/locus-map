import assert from 'node:assert/strict';
import test from 'node:test';
import { compileLayoutHints, validateLayoutHints } from '../../src/contract/layoutHints.js';

const validate = (hints, family = 'semantic', nodeIds = ['a', 'b', 'c', 'd']) => {
  const diagnostics = [];
  const result = validateLayoutHints({ hints, family, nodeIds, path: '/layout/hints',
    report: (code, path, message) => diagnostics.push({ code, path, message }) });
  return { result, diagnostics };
};
const has = (diagnostics, code, path) => diagnostics.some(item => item.code === code && (!path || item.path === path));

test('layout hint vocabulary v1 compiles rows, placement, below and rightOf', () => {
  const hints = [
    { row: ['a', 'b'] }, { node: 'a', place: 'top' },
    { node: 'c', below: 'a' }, { node: 'd', rightOf: 'c' },
  ];
  assert.deepEqual(validate(hints).diagnostics, []);
  const compiled = compileLayoutHints({
    nodes: ['a', 'b', 'c', 'd'].map(id => ({ id })), layout: { family: 'semantic', hints },
  });
  assert.deepEqual(compiled.orderedGroups.get(compiled.rows.find('a')), ['a', 'b']);
  assert.deepEqual(compiled.orderedGroups.get(compiled.rows.find('c')), ['c', 'd']);
  assert.equal(compiled.belowEdges.length, 1);
});

test('layout hints fail closed on shape, keys, references, family and budget', () => {
  assert.ok(has(validate([{ node: 'a', place: 'top', extra: true }]).diagnostics, 'HINT_UNKNOWN_FIELD', '/layout/hints/0/extra'));
  assert.ok(has(validate([{ node: 'a', row: ['a', 'b'] }]).diagnostics, 'HINT_CONFLICT', '/layout/hints/0'));
  assert.ok(has(validate([{ node: 'missing', place: 'top' }]).diagnostics, 'UNKNOWN_HINT_NODE', '/layout/hints/0/node'));
  assert.ok(has(validate([{ row: ['a'] }]).diagnostics, 'INVALID_HINT', '/layout/hints/0/row'));
  assert.ok(has(validate([{ row: ['a', 'b'] }], 'component').diagnostics, 'HINT_UNSUPPORTED_FOR_FAMILY', '/layout/hints'));
  assert.ok(has(validate(Array.from({ length: 5 }, () => ({ node: 'a', place: 'top' })), 'semantic', ['a']).diagnostics, 'HINT_LIMIT', '/layout/hints'));
});

test('layout hints merge connected rows and reject duplicate placement and order/rank cycles', () => {
  assert.ok(has(validate([{ node: 'a', place: 'top' }, { node: 'a', place: 'bottom' }]).diagnostics, 'HINT_CONFLICT'));
  const merged = validate([{ row: ['a', 'b'] }, { row: ['b', 'c'] }]);
  assert.deepEqual(merged.diagnostics, []);
  assert.deepEqual(merged.result.alignments[0].ids, ['a', 'b', 'c']);
  assert.ok(has(validate([{ row: ['a', 'b'] }, { node: 'a', rightOf: 'b' }]).diagnostics, 'HINT_CONFLICT'));
  assert.ok(has(validate([{ node: 'b', below: 'a' }, { node: 'a', below: 'b' }]).diagnostics, 'HINT_CONFLICT'));
  assert.ok(has(validate([{ node: 'a', place: 'top' }, { node: 'a', below: 'b' }]).diagnostics, 'HINT_CONFLICT'));
});

test('layout hints reject below constraints that displace contracted extreme rows', () => {
  const cases = [
    [
      [{ node: 'a', place: 'bottom' }, { node: 'b', below: 'a' }],
      '/layout/hints/1',
    ],
    [
      [{ node: 'a', place: 'top' }, { node: 'b', place: 'top' }, { node: 'b', below: 'a' }],
      '/layout/hints/2',
    ],
    [
      [{ node: 'c', place: 'top' }, { node: 'b', below: 'a' }, { row: ['b', 'c'] }],
      '/layout/hints/1',
    ],
    [
      [{ node: 'c', place: 'top' }, { node: 'b', below: 'a' }, { node: 'c', below: 'b' }],
      '/layout/hints/2',
    ],
    [
      [{ node: 'a', place: 'bottom' }, { node: 'b', below: 'c' }, { row: ['a', 'c'] }],
      '/layout/hints/1',
    ],
  ];
  for (const [hints, path] of cases) {
    const { diagnostics } = validate(hints);
    assert.ok(has(diagnostics, 'HINT_CONFLICT', path), JSON.stringify({ hints, diagnostics }));
  }
});

test('side columns admit both sides and reject conflicting row and relative hints', () => {
  assert.deepEqual(validate([{ node: 'a', place: 'left' }, { node: 'b', place: 'right' }]).diagnostics, []);
  for (const hint of [{ row: ['a', 'b'] }, { node: 'a', below: 'b' },
    { node: 'b', below: 'a' }, { node: 'a', rightOf: 'b' }, { node: 'b', rightOf: 'a' }]) {
    const { diagnostics } = validate([{ node: 'a', place: 'left' }, hint]);
    assert.ok(has(diagnostics, 'HINT_CONFLICT', '/layout/hints/1'), JSON.stringify(hint));
  }
  assert.ok(has(validate([{ node: 'a', place: 'left' }, { node: 'b', place: 'right' },
    { row: ['a', 'b'] }]).diagnostics, 'HINT_CONFLICT', '/layout/hints/2'));
});

test('a side column accepts four nodes and refuses the fifth at its hint path', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  for (const side of ['left', 'right']) {
    const hints = ids.map(node => ({ node, place: side }));
    assert.deepEqual(validate(hints.slice(0, 4), 'semantic', ids).diagnostics, []);
    assert.ok(has(validate(hints, 'semantic', ids).diagnostics, 'HINT_LIMIT', '/layout/hints/4'));
  }
});

test('Map admission keeps view paths and diagnostic order across the shared constraint boundary', () => {
  const diagnostics = [];
  validateLayoutHints({ nodeIds: ['a', 'b', 'c', 'd', 'e'], family: 'semantic', path: '/views/3/layout/hints',
    hints: ['a', 'b', 'c', 'd', 'e'].map(node => ({ node, place: 'left' })).concat([
      { node: 'a', place: 'right' }, { row: ['a', 'b'] },
    ]), report: (code, path, message) => diagnostics.push({ code, path, message }) });
  assert.deepEqual(diagnostics.map(({ code, path }) => ({ code, path })), [
    { code: 'HINT_CONFLICT', path: '/views/3/layout/hints/5' },
    { code: 'HINT_LIMIT', path: '/views/3/layout/hints/4' },
    { code: 'HINT_CONFLICT', path: '/views/3/layout/hints/6' },
  ]);
});

test('malformed node domains do not turn Map admission diagnostics into compiler exceptions', () => {
  for (const nodeIds of [['a', 'a', ''], ['a', undefined, null], []]) {
    assert.doesNotThrow(() => validate([], 'semantic', nodeIds));
  }
  const { diagnostics } = validate([{ node: '', place: 'left' }], 'semantic', ['a', '']);
  assert.ok(has(diagnostics, 'UNKNOWN_HINT_NODE', '/layout/hints/0/node'));
});

test('diagram profiles admit independent screen orders and preserve cycle source paths in TB and LR', () => {
  const hints = [{ node: 'b', rightOf: 'a' }, { node: 'c', rightOf: 'a' }, { node: 'c', below: 'b' }];
  for (const presentationProfile of ['c4-reference-v1', 'editorial-v1']) for (const direction of ['TB', 'LR']) {
    const diagnostics = [], nodeIds = ['a', 'b', 'c'];
    const result = validateLayoutHints({ hints, nodeIds, family: 'semantic', direction, presentationProfile,
      report: (code, path) => diagnostics.push({ code, path }) });
    assert.equal(result.valid, true); assert.deepEqual(diagnostics, []);
    const compiled = compileLayoutHints({ nodes: nodeIds.map(id => ({ id })), presentationProfile,
      layout: { family: 'semantic', direction, hints } });
    assert.deepEqual(compiled.forms, result.forms);
    validateLayoutHints({ hints: [...hints, { node: 'a', rightOf: 'b' }], nodeIds, family: 'semantic',
      direction, presentationProfile, path: '/views/2/layout/hints', report: (code, path) => diagnostics.push({ code, path }) });
    assert(diagnostics.some(row => row.code === 'HINT_CONFLICT' && row.path.startsWith('/views/2/layout/hints/')));
  }
  assert.equal(validate(hints).result.valid, false);
});

test('a main-path hint aligns along the reading direction and fails closed', () => {
  const screen = (hints, direction = 'LR') => {
    const diagnostics = [];
    const result = validateLayoutHints({ hints, nodeIds: ['a', 'b', 'c'], family: 'semantic', direction,
      presentationProfile: 'editorial-v1', path: '/layout/hints', report: (code, path, message) => diagnostics.push({ code, path, message }) });
    return { result, diagnostics };
  };
  assert.deepEqual(screen([{ mainPath: ['a', 'b', 'c'] }]).diagnostics, []);
  assert.deepEqual(screen([{ mainPath: ['a', 'b'] }, { node: 'c', place: 'top' }]).diagnostics, []);
  const cases = [
    [[{ mainPath: ['a'] }], 'INVALID_HINT'],
    [[{ mainPath: ['a', 'missing'] }], 'UNKNOWN_HINT_NODE'],
    [[{ mainPath: ['a', 'b'] }, { mainPath: ['b', 'c'] }], 'HINT_CONFLICT'],
    [[{ mainPath: ['a', 'b'] }, { column: ['a', 'b'] }], 'HINT_CONFLICT'],
    [[{ mainPath: ['a', 'b'], row: ['a', 'b'] }], 'HINT_CONFLICT'],
  ];
  for (const [hints, code] of cases) {
    const { result, diagnostics } = screen(hints);
    assert.equal(result.valid, false, JSON.stringify(hints));
    assert.ok(has(diagnostics, code), JSON.stringify({ hints, diagnostics }));
  }
  const repeated = screen([{ mainPath: ['a', 'b', 'a'] }]);
  assert.equal(repeated.result.valid, false);
  assert.ok(repeated.diagnostics.length > 0);
  const topDown = screen([{ mainPath: ['a', 'b'] }, { row: ['a', 'b'] }], 'TB');
  assert.equal(topDown.result.valid, false);
  assert.ok(has(topDown.diagnostics, 'HINT_CONFLICT'));
});
