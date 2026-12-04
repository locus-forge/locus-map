// Synthetic vocabulary fixture for contract/browser checks, not architecture
// evidence for a real system or acceptance of an endpoint-free System Boundary.
export function personFixture() {
  const node = (id, label, kind, category, type, responsibility, external = false) => ({ id, label, kind, category, status: 'current', body: '', evidence: ['fixture'],
    technical: { presentation: 'explained-v4', type, responsibility, ...(external ? { external: true } : {}) } });
  return { schemaVersion: 1, id: 'native-person-fixture', title: 'Person and native role vocabulary',
    description: 'Synthetic visual contract fixture. System Boundary semantics are outside this check.',
    layout: { family: 'semantic', direction: 'LR', positions: {
      operator: { x: 0, y: 0 }, app: { x: 650, y: 0 }, artifact: { x: 650, y: 300 }, external: { x: 0, y: 300 },
      system: { x: 1300, y: 0 }, component: { x: 1300, y: 300 }, store: { x: 1300, y: 600 },
    } },
    nodes: [node('operator', 'Publication operator', 'actor', 'other', 'Person', 'Publishes a saved run and starts serving.', true),
      node('app', 'Web application', 'application', 'internal-software', 'Container', 'Handles requests and publishes runs.'),
      node('artifact', 'Saved run', 'artifact', 'artifact-data', 'Artifact', 'Stores a versioned run for publication.'),
      node('external', 'Tracking service', 'external-system', 'external-system', 'Software System', 'Retains execution history and evidence.', true),
      node('system', 'Notification system', 'system', 'internal-software', 'Software System', 'Owns notification delivery responsibilities.'),
      node('component', 'Delivery component', 'module', 'internal-software', 'Component', 'Performs one delivery responsibility.'),
      node('store', 'Delivery store', 'database', 'artifact-data', 'Data Store', 'Persists delivery attempts and receipts.')],
    edges: [
      { id: 'publish', from: 'operator', to: 'app', kind: 'call', label: 'publishes a run', status: 'current', evidence: ['fixture'] },
      { id: 'persist', from: 'app', to: 'artifact', kind: 'data', label: 'stores a saved run', status: 'current', evidence: ['fixture'] },
    ],
    evidence: { fixture: { state: 'missing', reason: 'Synthetic test fixture; no source-backed architecture claim.' } }, assets: {} };
}
