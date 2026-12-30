import scenario from './scenario.json' with { type: 'json' };

export function candidateModel({ legacy = false } = {}) {
  const model = structuredClone(scenario);
  if (legacy) {
    model.presentationProfile = 'c4-2b';
    for (const node of model.nodes) {
      node.technical.presentation = 'explained-v4';
      if (node.kind !== 'decision') node.technical.type = node.kind === 'action' ? 'Component' : 'Artifact';
    }
  }
  return model;
}
export const scenarioModel = candidateModel();
export const scenarioChain = {
  schemaVersion: 3, rootViewId: 'overview', question: 'How does the condition select an outcome?',
  views: [
    { id: 'overview', title: 'Minimal scenario contract', question: 'How does the input reach an outcome?', family: 'semantic', nodeIds: ['input','gate','yes','no'], edgeIds: ['input-gate','gate-yes','gate-no'], maxNodes: 4 },
    { id: 'branch', title: 'Conditional outcomes', question: 'How do the outcomes differ?', family: 'decision', nodeIds: ['gate','yes','no'], edgeIds: ['gate-yes','gate-no'], maxNodes: 3 },
  ].map(view => ({ ...view, presentationProfile: scenarioModel.presentationProfile })),
  links: [{ fromViewId: 'overview', trigger: 'gate', toViewId: 'branch' }],
};

export function compactFixture(name) {
  const nodes = ['module-a','module-b','module-c','external-system'].map((id,index) => ({
    id, kind: index === 3 ? 'external-system' : 'component', label: `Item ${index + 1}`,
    body: 'Additional detail for the card contract.', status: 'current', evidence: [],
    technical: { presentation: 'explained-v4', language: 'en', type: index === 3 ? 'Software System' : 'Component',
      responsibility: 'Preserves the assigned responsibility.', ...(index === 3 ? { external: true } : {}) },
  }));
  const model = { schemaVersion: 2, id: 'profile-contract', title: 'Profile contract', presentationProfile: 'compact-b-structure-v1',
    nodes, edges: [{ id: 'calls', from: 'module-a', to: 'module-b', kind: 'call', label: 'calls', status: 'current', evidence: [] }], layout: { family: 'semantic' }, evidence: {}, assets: {} };
  const chain = { schemaVersion: 3, rootViewId: 'compact', question: 'How does the profile show roles?',
    views: ['compact','original','context'].map(id => ({ id, title: id, question: 'Which rows are visible?', family: 'semantic',
      presentationProfile: id === 'original' ? 'c4-2b' : model.presentationProfile,
      nodeIds: nodes.slice(0,id === 'context' ? 4 : 3).map(n=>n.id), edgeIds: ['calls'], maxNodes: 4 })),
    links: [{ fromViewId:'compact',trigger:'module-a',toViewId:'original' },{ fromViewId:'compact',trigger:'module-b',toViewId:'context' }] };
  return name === 'model' ? model : chain;
}
