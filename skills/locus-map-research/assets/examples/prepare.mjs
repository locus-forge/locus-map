import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createResearchPacket, admitResearchStage, researchStageInputs, validateAcceptedResearchPacket } from '../../../../src/research/contract.js';
import { inspectDocumentSnapshots, materializeDocumentSnapshots } from '../../../../src/authoring/sourceEvidence.mjs';
import { cases } from './cases.mjs';

const [name, directory] = process.argv.slice(2), data = cases[name];
if (!Object.hasOwn(cases, name) || !directory) throw new Error('Usage: node prepare.mjs component|sequence|decision|archimate NEW-DIRECTORY');
const out = resolve(directory), contract = JSON.parse(await readFile(new URL('../../references/stages.json', import.meta.url), 'utf8'));
await mkdir(out); // Never overwrite a previous example or its accepted source copy.
const write = (name, value) => writeFile(resolve(out, name), JSON.stringify(value, null, 2) + '\n');
const story = ['Constructed library example; generated source, not independent source research.',
  data.question, ...data.nodes.map(n => `${n.id}: ${n.label}. ${n.body}`),
  ...data.edges.map(e => `${e.id}: ${e.from} -> ${e.to}: ${e.action}${e.condition ? `; ${e.condition}` : ''}${e.order ? `; order ${e.order}` : ''}`)].join('\n') + '\n';
await writeFile(resolve(out, 'story.txt'), story);
// Existing runtime snapshot API freezes this generated input; it does not authenticate the story.
const sources = await materializeDocumentSnapshots(await inspectDocumentSnapshots([
  { id: 'story', type: 'document', path: 'story.txt', revision: 'snapshot', lines: { start: 1, end: story.trimEnd().split('\n').length }, root: out },
], resolve(out, 'snapshots')));
const bindings = { documents: Object.fromEntries(sources.map(s => [s.path,
  { root: s.root, path: s.path, revision: s.revision, origin: { root: s.originRoot, path: s.originPath } }])) };
let packet = createResearchPacket(contract);
const accept = (stageId, payload) => {
  const result = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId,
    attempt: 1, inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] });
  assert.equal(result.accepted, true, JSON.stringify(result.diagnostics));
  packet = result.packet;
};
const ids = data.nodes.map(n => n.id), edges = data.edges.map(e => e.id);
const tasks = [{ id: 'explain', kind: 'distinction', question: data.question }];
const view = { id: name, title: data.title, question: data.question, family: data.family,
  ...(data.profile ? { presentationProfile: data.profile } : {}), nodeIds: ids, edgeIds: edges, claimIds: [],
  readerTaskIds: ['explain'], maxNodes: ids.length, level: 'overview', readingOrder: 'Follow named relations.',
  placementIntent: data.family === 'decision'
    ? 'Read down to pickup. Alternate stops to either side of their checks. Show both pickup options at equal depth.'
    : 'Use the selected family to preserve the declared distinction. This is a constructed example.' };
accept('R0', { request: { verbatim: data.question, audience: 'Example reader', decision: 'Reproduce one family.',
  scopeIn: ['constructed library'], scopeOut: ['real source claims'], language: data.family === 'decision' ? 'English' : 'Russian', sourceAccess: ['generated local document'],
  delivery: { surfaces: ['static-images'], viewport: { width: 1600, height: 1000 }, cards: false, navigation: false, assistance: 'none' },
  sourceScope: sources.map(s => ({ type: 'document', identity: s.path, revision: s.revision, path: '' })) }, readerTasks: tasks });
accept('R1', { project: { purpose: 'Constructed family example', repositoryType: 'document', entrypoints: ['story.txt'],
  tests: ['admission'], configuration: ['cases.mjs'], exclusions: ['real systems'] },
  sources: sources.map(({ root, originRoot, originPath, ...s }) => s) });
accept('R2', { components: data.nodes.map(n => ({ id: n.id, kind: n.kind, description: n.body, status: n.status, sourceIds: n.sourceIds })) });
accept('R3', { questions: [{ id: 'q', question: data.question, why: 'Keep the declared distinction.', stopWhen: 'All fixture facts are represented.', componentIds: ids }],
  depth: ids.map(componentId => ({ componentId, decision: 'keep', reason: 'Constructed fixture entity.', stopWhen: 'Its declared fact is visible.' })) });
accept('R4', { sources: [], facts: data.nodes.map(n => ({ id: `fact-${n.id}`, claim: n.body, sourceIds: n.sourceIds, componentIds: [n.id] })), gaps: [] });
accept('R5', { relations: data.edges, claims: [], answerKey: [{ taskId: 'explain', answer: 'Use the declared nodes, directions, conditions and order.',
  sourceIds: ['story'], factIds: packet.facts.map(f => f.id), relationIds: edges, dangerousInferences: ['This generated R7 proves independent research.'] }] });
accept('R6', { projection: { revision: packet.revision, components: data.nodes, relations: data.edges, claims: [], answerKey: packet.answerKey,
  coverage: [{ taskId: 'explain', factIds: packet.facts.map(f => f.id), relationIds: edges,
    surfaces: ids.map(id => ({ viewId: name, kind: 'node', id, access: 'canvas' })).concat(edges.map(id => ({ viewId: name, kind: 'edge', id, access: 'canvas' }))) }],
  dispositions: [...packet.components.map(n => ({ kind: 'component', id: n.id })), ...packet.facts.map(f => ({ kind: 'fact', id: f.id })), ...data.edges.map(e => ({ kind: 'relation', id: e.id }))]
    .map(row => ({ ...row, decision: 'include', reason: 'Declared constructed example.' })),
  views: [view], links: [], readerTasks: tasks, thresholds: { schemaVersion: 1, views: { [name]: {} }, exceptions: [] } } });
accept('R7', { review: { reviewerId: 'prepared-example-reviewer', authorIds: ['example-author'], truthAccepted: true,
  frameAccepted: true, sketchAccepted: true, status: 'accepted', findings: [], checkedSourceIds: ['story'] } });
assert.equal(validateAcceptedResearchPacket(contract, packet).valid, true);
if (data.family === 'sequence') assert.deepEqual(packet.projection.relations.map(e => e.order), [1, 2, 3]);
if (data.family === 'decision') assert.ok(packet.projection.relations.every(e => e.kind !== 'decision' || e.condition));
await write('packet.json', packet);
await write('bindings.json', bindings);
function arrangeDecision({ nodes, layout }) {
  const { request, member, check, reservation, limit, pickup } = nodes;
  const gap = 104;
  const spine = layout.column({ request, member, check, reservation, limit, pickup }, { gap, align: 'center' });
  const left = spine.bounds.left - nodes.renew.bounds.width - 240;
  const right = spine.bounds.right + 240;
  function exit(id, card, x, after) {
    layout.directBranch(id);
    return layout.column({ card }, { x, y: after.bounds.bottom + gap });
  }
  return layout.group({
    spine,
    expired: exit('expired', nodes.renew, left, member),
    missing: exit('missing', nodes.decline, right, check),
    held: exit('held', nodes.other, left, reservation),
    full: exit('full', nodes.return, right, limit),
    staffed: exit('staffed', nodes.desk, left, pickup),
    self: exit('self', nodes.locker, right, pickup),
  });
}

const arrange = data.family === 'decision'
  ? `, arrange: ${arrangeDecision}`
  : data.family === 'semantic' ? ', arrange: ({nodes, layout}) => layout.column(nodes, {gap: 120})' : '';
await writeFile(resolve(out, 'author.mjs'), `export default function author(map) {\n  map.fromPacket({diagram: ${JSON.stringify({ id: `library-${name}`, title: data.title })}${arrange}});\n}\n`);
console.log(JSON.stringify({ name, output: out, evidence: 'deterministic-prepared-packet; no actual R7 source review' }));
