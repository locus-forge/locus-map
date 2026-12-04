import test from 'node:test';
import assert from 'node:assert/strict';
import { gardenSource } from '../../examples/compact-tree/map.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { prepareReadingTree } from '../../src/viewer/readingTree.js';

test('the ordered reading tree belongs to its view and excludes ambiguous graphs', () => {
  const source = gardenSource(), { model, chain } = compileDiagramSource(source);
  assert.deepEqual(chain.views[0].readingTree, source.readingTree);
  assert.equal(model.readingTree, undefined);
  const other = structuredClone(chain);
  other.views[0].readingTree.edgeIds.reverse();
  assert.deepEqual(parseAndValidateChain(other, model).views[0].readingTree.edgeIds, other.views[0].readingTree.edgeIds);
  other.views[0].readingTree.rootId = 'herbs';
  assert.throws(() => parseAndValidateChain(other, model), /parent|root/iu);
  source.relations.push({id: 'second-parent', from: 'water', to: 'herbs'});
  assert.throws(() => compileDiagramSource(source), /cross-links/);
  delete source.readingTree;
  assert.equal(compileDiagramSource(source).chain.views[0].readingTree, undefined);
});

test('folding preserves nested choices, the anchor path and the admitted input', () => {
  const source = gardenSource();
  const pot = {id: 'pot', label: 'Mint pot', kind: 'component'};
  source.nodes.push(pot);
  source.relations.push({id:'herbs-pot', from:'herbs', to:'pot', label:'Isolate mint'});
  source.readingTree.edgeIds.push('herbs-pot');
  const {model} = compileDiagramSource(source);
  const part = (kind, semanticId, role, fields) => ({id: kind + ':' + semanticId + ':' + role,
    x: 0, y: 0, width: 320, height: 130,
    customData: {locusMap: {kind, semanticId, role}}, ...fields});
  const elements = [...model.nodes.flatMap(n => [
    part('node',n.id,'shape',{type:'rectangle'}),
    part('node',n.id,'name',{type:'text',text:n.label,originalText:n.label,fontSize:20,fontFamily:2,lineHeight:1.25}),
  ]), ...model.edges.map(e => part('edge', e.id, 'arrow', {type:'arrow'}))];
  const original = structuredClone(elements);
  const tree = prepareReadingTree(model, source.readingTree, elements);
  const full = tree.project(), herbsClosed = tree.toggle(full, 'herbs'), bedsClosed = tree.toggle(herbsClosed, 'beds');
  assert.equal(bedsClosed.boxes.has('herbs'), false);
  assert.deepEqual(bedsClosed.boxes.get('garden'), herbsClosed.boxes.get('garden'));
  assert.deepEqual(bedsClosed.boxes.get('beds'), herbsClosed.boxes.get('beds'));
  const opened = tree.toggle(bedsClosed, 'beds');
  assert.equal(opened.boxes.has('herbs'), true);
  assert.equal(opened.boxes.has('pot'), false);
  assert.deepEqual(opened.boxes, herbsClosed.boxes);
  assert.deepEqual(tree.toggle(herbsClosed,'herbs').boxes, full.boxes);
  assert.deepEqual(elements, original);
  assert.equal(prepareReadingTree(model, undefined, elements), null);
  assert.equal(prepareReadingTree(model, source.readingTree, [...elements,{type:'freedraw'}]), null);
});
