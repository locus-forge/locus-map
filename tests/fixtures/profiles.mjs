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
  schemaVersion: 3, rootViewId: 'overview', question: 'Как условие выбирает исход?',
  views: [
    { id: 'overview', title: 'Малый сценарный договор', question: 'Как вход достигает исхода?', family: 'semantic', nodeIds: ['input','gate','yes','no'], edgeIds: ['input-gate','gate-yes','gate-no'], maxNodes: 4 },
    { id: 'branch', title: 'Условные исходы', question: 'Чем различаются исходы?', family: 'decision', nodeIds: ['gate','yes','no'], edgeIds: ['gate-yes','gate-no'], maxNodes: 3 },
  ].map(view => ({ ...view, presentationProfile: scenarioModel.presentationProfile })),
  links: [{ fromViewId: 'overview', trigger: 'gate', toViewId: 'branch' }],
};

export function compactFixture(name) {
  const nodes = ['module-a','module-b','module-c','external-system'].map((id,index) => ({
    id, kind: index === 3 ? 'external-system' : 'component', label: `Элемент ${index + 1}`,
    body: 'Дополнительное объяснение для договора карточки.', status: 'current', evidence: [],
    technical: { presentation: 'explained-v4', language: 'ru', type: index === 3 ? 'Software System' : 'Component',
      responsibility: 'Сохраняет заданную ответственность.', ...(index === 3 ? { external: true } : {}) },
  }));
  const model = { schemaVersion: 2, id: 'profile-contract', title: 'Договор профиля', presentationProfile: 'compact-b-structure-v1',
    nodes, edges: [{ id: 'calls', from: 'module-a', to: 'module-b', kind: 'call', label: 'вызывает', status: 'current', evidence: [] }], layout: { family: 'semantic' }, evidence: {}, assets: {} };
  const chain = { schemaVersion: 3, rootViewId: 'compact', question: 'Как профиль показывает роли?',
    views: ['compact','original','context'].map(id => ({ id, title: id, question: 'Какие строки видны?', family: 'semantic',
      presentationProfile: id === 'original' ? 'c4-2b' : model.presentationProfile,
      nodeIds: nodes.slice(0,id === 'context' ? 4 : 3).map(n=>n.id), edgeIds: ['calls'], maxNodes: 4 })),
    links: [{ fromViewId:'compact',trigger:'module-a',toViewId:'original' },{ fromViewId:'compact',trigger:'module-b',toViewId:'context' }] };
  return name === 'model' ? model : chain;
}
