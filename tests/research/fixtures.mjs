import { admitResearchStage, createResearchPacket, researchStageInputs } from '../../src/research/contract.js';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Cite the repository's own root commit: it is always local in a full clone and never changes.
export const fixtureRevision = execFileSync('git', ['rev-list', '--max-parents=0', 'HEAD'], {
  cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8',
}).trim().split('\n').at(-1);

const source = revision => ({
  id: 'dsl-source', type: 'repository', repository: 'https://github.com/locus-forge/locus-map', revision,
  path: 'src/authoring/excalidrawDsl.js', lines: { start: 1, end: 74 },
});

const components = [
  {
    id: 'reader', label: 'Map reader', body: 'Asks the original project question and follows named transitions.', kind: 'actor', status: 'current', sourceIds: ['dsl-source'],
    technical: { presentation: 'explained-v4', type: 'Person', responsibility: 'Asks the original project question and follows named transitions.' },
  },
  {
    id: 'research', label: 'Research admission', body: 'Admits source-backed R0-R7 packets before authoring.', kind: 'validator', status: 'current', sourceIds: ['dsl-source'],
    technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Admits source-backed R0-R7 packets before authoring.' },
  },
  {
    id: 'author', label: 'Map author', body: 'Declares model semantics, views, links, and deferred Locus Draw layout.', kind: 'component', status: 'current', sourceIds: ['dsl-source'],
    technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Declares model semantics, views, links, and deferred Locus Draw layout.' },
  },
  {
    id: 'bundle', label: 'Portable map', body: 'Carries the canonical model, linked views, official scenes, and sources as bundle v3.', kind: 'artifact', status: 'current', sourceIds: ['dsl-source'],
    technical: { presentation: 'explained-v4', type: 'Artifact', responsibility: 'Carries the canonical model, linked views, official scenes, and sources as bundle v3.' },
  },
];

const relations = [
  { id: 'reader-asks', from: 'reader', to: 'research', action: 'asks the original question', kind: 'call', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'research-admits', from: 'research', to: 'author', action: 'hands off accepted facts', kind: 'call', condition: 'only after independent R7 acceptance', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'author-builds', from: 'author', to: 'bundle', action: 'builds one portable map', kind: 'flow', condition: 'after semantic admission and begin-build', status: 'current', sourceIds: ['dsl-source'] },
];

const claims = [
  { id: 'claim-reader', subjectId: 'reader', predicate: 'role', statement: 'The reader question remains the authoring frame.', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'claim-research', subjectId: 'research', predicate: 'admission', statement: 'Research admission precedes authoring and layout.', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'claim-author', subjectId: 'author', predicate: 'source', statement: 'One .mjs file declares model and view semantics.', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'claim-bundle', subjectId: 'bundle', predicate: 'format', statement: 'The final portable result is bundle v3.', status: 'current', sourceIds: ['dsl-source'] },
  { id: 'claim-handoff', subjectId: 'research-admits', predicate: 'guard', statement: 'The handoff requires independent R7 acceptance.', status: 'current', sourceIds: ['dsl-source'] },
];

const presentedComponents = rows => rows.map(row => ({ ...row, body: [row.body, ...claims.filter(claim => claim.subjectId === row.id).map(claim => claim.statement)].join('\n\n') }));

function stageResult(packet, stageId, payload, attempt = 1) {
  return { schemaVersion: 2, contractVersion: 2, stageId, attempt, inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] };
}

export function buildAcceptedPacket(contract, revision, { overview = true, presentationProfile, family, singleDiagram = false, relationshipBody, sourceDefinition = source(revision), verbatim } = {}) {
  let packet = createResearchPacket(contract);
  const selectedComponents = presentedComponents(overview ? components : components.filter(component => ['research', 'author'].includes(component.id)));
  const selectedRelations = (overview ? relations : relations.filter(relation => relation.id === 'research-admits')).map((relation, index) => {
    if (family === 'sequence') return { ...relation, kind: 'sequence', order: [3, 1, 2][index] };
    if (family === 'component') return { ...relation, kind: index < 2 ? 'contains' : 'data' };
    return relation;
  });
  if (relationshipBody !== undefined) selectedRelations[0] = { ...selectedRelations[0], body: relationshipBody };
  const selectedClaims = overview ? claims : claims.filter(claim => ['claim-research', 'claim-author', 'claim-handoff'].includes(claim.id));
  const publishedClaims = selectedClaims.filter(claim => selectedComponents.some(row => row.id === claim.subjectId));
  const tasks = overview ? [
    { id: 'main-trace', kind: 'trace', question: 'How does the original question become a portable map?' },
    { id: 'admission-distinction', kind: 'distinction', question: 'What separates structurally valid research from independently accepted research?' },
    { id: 'source-distinction', kind: 'distinction', question: 'Which artifact is authored and which artifacts are generated?' },
  ] : [
    { id: 'main-trace', kind: 'trace', question: 'How does accepted research reach the map author?' },
    { id: 'admission-distinction', kind: 'distinction', question: 'What separates structural admission from independent acceptance?' },
    { id: 'source-distinction', kind: 'distinction', question: 'Which admitted facts cross the author boundary?' },
  ];
  const accept = (stageId, payload) => {
    const admitted = admitResearchStage(contract, packet, stageResult(packet, stageId, payload));
    if (!admitted.accepted) throw new Error(JSON.stringify(admitted.diagnostics));
    packet = admitted.packet;
  };
  accept('R0', { request: {
    verbatim: verbatim ?? (overview ? 'Explain the complete staged map authoring path.' : 'Where is research admission enforced?'),
    audience: 'A developer evaluating Locus Map authoring.', decision: overview ? 'Understand the complete handoff.' : 'Locate the admission boundary.',
    scopeIn: overview ? ['research', 'authoring', 'portable output'] : ['research admission'], scopeOut: ['Pi native runtime implementation'], language: 'English', sourceAccess: ['local Git checkout'], delivery: { surfaces: ['interactive-bundle'], viewport: { width: 1440, height: 900 }, cards: true, navigation: true, assistance: 'none' }, sourceScope: [{ type: sourceDefinition.type, identity: sourceDefinition.type === 'repository' ? sourceDefinition.repository : sourceDefinition.path, revision: sourceDefinition.revision, path: '' }],
  }, readerTasks: tasks });
  accept('R1', { project: {
    purpose: 'Locus Map builds source-backed linked Excalidraw maps.', repositoryType: 'single product repository',
    entrypoints: ['skills/locus-map-research/SKILL.md', 'src/authoring/excalidrawDsl.js'], tests: ['tests/authoring'], configuration: ['package.json'], exclusions: ['reports', 'generated output'],
  }, sources: [sourceDefinition] });
  accept('R2', { components: selectedComponents.map(row => ({ id: row.id, kind: row.kind, description: row.body, status: row.status, sourceIds: row.sourceIds })) });
  accept('R3', {
    questions: overview ? [
      { id: 'q-admission', question: 'How is research admitted?', why: 'Authoring must not narrow the original question.', stopWhen: 'The accepted packet and refusal owner are identified.', componentIds: ['research'] },
      { id: 'q-output', question: 'How is the portable map produced?', why: 'Generated artifacts must share one semantic source.', stopWhen: 'The author and bundle boundary are identified.', componentIds: ['author', 'bundle'] },
    ] : [
      { id: 'q-admission', question: 'Where is research admission enforced?', why: 'The author boundary must be explicit.', stopWhen: 'The accepted handoff and refusal owner are identified.', componentIds: ['research', 'author'] },
    ],
    depth: selectedComponents.map(component => ({ componentId: component.id, decision: component.id === 'research' || overview ? 'expand' : 'keep', reason: 'Needed to answer the accepted reader tasks.', stopWhen: 'Its responsibility and material handoff are source-backed.' })),
  });
  accept('R4', {
    sources: [], facts: selectedComponents.map((component, index) => ({ id: `fact-${component.id}`, claim: component.technical.responsibility, sourceIds: component.sourceIds, componentIds: [component.id], order: index + 1 })),
    gaps: [],
  });
  accept('R5', { relations: selectedRelations, claims: selectedClaims, answerKey: [
    { taskId: 'main-trace', answer: overview ? 'The reader asks; research is admitted; the author builds bundle v3.' : 'Independent R7 acceptance hands source-backed facts to the map author.', sourceIds: ['dsl-source'] },
    { taskId: 'admission-distinction', answer: 'R7 acceptance is a separate judgment after structural admission.', sourceIds: ['dsl-source'] },
    { taskId: 'source-distinction', answer: overview ? 'The .mjs is authored; model, chain, scenes, and bundle are generated.' : 'The author receives accepted facts; layout remains deferred.', sourceIds: ['dsl-source'] },
  ].map(row => ({ ...row, factIds: packet.facts.map(fact => fact.id), relationIds: selectedRelations.map(relation => relation.id), dangerousInferences: ['A file dependency automatically runs the preceding stage.'] })) });
  const root = {
    id: 'authoring-path', title: 'Staged map authoring', question: 'How does the original question become a portable map?', family: family ?? 'semantic',
    nodeIds: selectedComponents.map(component => component.id), edgeIds: selectedRelations.map(relation => relation.id), claimIds: publishedClaims.map(claim => claim.id),
    readerTaskIds: tasks.map(task => task.id), maxNodes: selectedComponents.length, level: 'overview', readingOrder: 'left to right', placementIntent: overview ? 'Reader, admission, author, and bundle form one row.' : 'Research admission precedes the author.',
  };
  const detail = {
    id: 'admission-detail', title: 'Research admission', question: 'What gates the author?', family: family ?? 'decision',
    nodeIds: ['research', 'author'], edgeIds: ['research-admits'], claimIds: ['claim-research', 'claim-author'],
    readerTaskIds: ['admission-distinction'], maxNodes: 2, level: 'detail', readingOrder: 'left to right', placementIntent: 'Admission precedes the author.',
  };
  if (presentationProfile !== undefined) { root.presentationProfile = presentationProfile; detail.presentationProfile = presentationProfile; }
  const completedTasks = [
    { ...tasks[0], views: ['authoring-path'], edges: selectedRelations.map(relation => relation.id) },
    tasks[1], tasks[2],
  ];
  accept('R6', { projection: {
    revision: packet.revision, components: selectedComponents, relations: selectedRelations, claims: publishedClaims, answerKey: packet.answerKey,
    coverage: tasks.map(task => ({ taskId: task.id, factIds: packet.facts.map(row => row.id), relationIds: selectedRelations.map(row => row.id), surfaces: selectedComponents.map(row => ({ viewId: root.id, kind: 'node', id: row.id, access: 'canvas' })).concat(selectedRelations.map(row => ({ viewId: root.id, kind: 'edge', id: row.id, access: 'canvas' }))) })),
    dispositions: packet.components.map(row => ({ kind: 'component', id: row.id })).concat(packet.facts.map(row => ({ kind: 'fact', id: row.id })), selectedRelations.map(row => ({ kind: 'relation', id: row.id })), selectedClaims.map(row => ({ kind: 'claim', id: row.id }))).map(row => ({ ...row, decision: row.kind === 'claim' ? (publishedClaims.some(claim => claim.id === row.id) ? 'disclose' : 'exclude') : 'include', reason: row.id === 'claim-handoff' ? 'The required guard is already preserved in the relation condition.' : 'The root shows the mechanism; node cards disclose additional accepted statements.' })),
    views: singleDiagram ? [root] : overview ? [root, detail] : [{ ...root, question: 'Where is research admission enforced?' }, detail],
    links: singleDiagram ? [] : [{ fromViewId: 'authoring-path', trigger: 'research', toViewId: 'admission-detail' }],
    readerTasks: completedTasks,
    thresholds: { schemaVersion: 1, views: {
      'authoring-path': { crossingPairs: 20, forks: 20, 'trace.main-trace.crossings': 20 },
      ...(singleDiagram ? {} : { 'admission-detail': { crossingPairs: 20, forks: 20 } }),
    }, exceptions: [] },
  } });
  accept('R7', { review: {
    reviewerId: 'independent-reviewer', authorIds: ['researcher', 'map-planner'], truthAccepted: true, frameAccepted: true,
    sketchAccepted: true, status: 'accepted', findings: [], checkedSourceIds: packet.sources.map(row => row.id),
  } });
  return packet;
}

export function overviewAuthor(map, { singleDiagram = false } = {}) {
  map.diagram({ id: 'staged-map-authoring', title: 'Staged map authoring', description: 'Research admission through portable bundle v3.', rootViewId: 'authoring-path' });
  for (const component of presentedComponents(components)) {
    const { sourceIds, ...fields } = component;
    map.node({ ...fields, evidence: sourceIds });
  }
  for (const relation of relations) {
    const { action, sourceIds, alternative, owner, data, ...fields } = relation;
    map.edge({ ...fields, label: action, evidence: sourceIds });
  }
  for (const claim of claims.filter(claim => components.some(row => row.id === claim.subjectId))) map.claim(claim);
  map.view({
    id: 'authoring-path', title: 'Staged map authoring', question: 'How does the original question become a portable map?', family: 'semantic',
    nodeIds: components.map(component => component.id), edgeIds: relations.map(relation => relation.id), claimIds: claims.filter(claim => components.some(row => row.id === claim.subjectId)).map(claim => claim.id),
    readerTaskIds: ['main-trace', 'admission-distinction', 'source-distinction'], maxNodes: 4,
    arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 220 }),
  });
  if (!singleDiagram) map.view({
    id: 'admission-detail', title: 'Research admission', question: 'What gates the author?', family: 'decision',
    nodeIds: ['research', 'author'], edgeIds: ['research-admits'], claimIds: ['claim-research', 'claim-author'],
    readerTaskIds: ['admission-distinction'], maxNodes: 2,
    arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 260 }),
  });
  if (!singleDiagram) map.link({ fromViewId: 'authoring-path', trigger: 'research', toViewId: 'admission-detail' });
}

export function researchPayload(packet, stage) {
  if (stage === 'R0') return { request: packet.request, readerTasks: packet.readerTasks };
  if (stage === 'R1') return { project: packet.project, sources: packet.sources };
  if (stage === 'R2') return { components: packet.components };
  if (stage === 'R3') return { questions: packet.questions, depth: packet.depth };
  if (stage === 'R4') return { sources: [], facts: packet.facts, gaps: packet.gaps };
  if (stage === 'R5') return { relations: packet.relations, claims: packet.claims, answerKey: packet.answerKey };
  if (stage === 'R6') return { projection: packet.projection };
  const { revision, inputs, ...review } = packet.review;
  return { review };
}
export function beforeResearchStage(contract, revision, target) {
  const full = buildAcceptedPacket(contract, revision);
  let packet = createResearchPacket(contract);
  for (const { id } of contract.stages) {
    if (id === target) return packet;
    const result = admitResearchStage(contract, packet, stageResult(packet, id, researchPayload(full, id)));
    if (!result.accepted) throw new Error(JSON.stringify(result.diagnostics));
    packet = result.packet;
  }
  return packet;
}
