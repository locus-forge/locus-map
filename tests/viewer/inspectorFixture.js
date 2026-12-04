export function prepareInspectorHarnessInput(source) {
  const input = structuredClone(source);
  delete input.nodes.find(node => node.id === 'api').imageRef;
  input.evidence['api-source'].url = 'https://example.com/fixture/source';
  return input;
}

export function createInspectorNavigationInput(input) {
  const navigationInput = structuredClone(input);
  const navigationNode = navigationInput.nodes.find(node => node.id === 'api');
  navigationNode.technical = {
    ...navigationNode.technical,
    type: 'Component',
    technology: 'Node.js',
    responsibility: 'Validates messages before queueing delivery.',
    interface: ['Accepts a submitted message.', 'Returns the queued delivery identity.'],
  };
  navigationNode.body = 'Full intake behavior remains reachable. '.repeat(80);
  navigationInput.edges.find(edge => edge.id === 'queues-work').condition = 'The message must be accepted before delivery is queued. '.repeat(20);
  return navigationInput;
}
