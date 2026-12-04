// Source documents for locus-map build --source. The CLI owns generated viewer files.
export const intake = {
  schemaVersion: 1, id: 'intake', title: 'Batch intake', question: 'Which rows reach storage?',
  profile: 'c4-reference-v1',
  nodes: [
    { id: 'receive', kind: 'component', label: 'Incoming batch', sources: ['validation/run-batch.mjs'] },
    { id: 'check', kind: 'component', label: 'Validate batch',
      details: 'A missing date does not reserve the row ID.', sources: ['validation/accept-batch.mjs'] },
    { id: 'store', kind: 'component', label: 'Store unique rows', sources: ['validation/run-batch.mjs'] },
  ],
  relations: [
    { id: 'receive-check', from: 'receive', to: 'check', label: 'submits rows', sources: ['validation/run-batch.mjs'] },
    { id: 'accept', from: 'check', to: 'store', label: 'accepts batch',
      details: 'Storage receives eligible rows in input order, once per ID.', sources: ['validation/accept-batch.mjs'] },
  ],
  mainPath: ['receive', 'check', 'store'],
  layout: { mode: 'auto', direction: 'TB' },
};

export const rules = {
  schemaVersion: 1, id: 'rules', title: 'Validation rules', question: 'How is eligibility decided?',
  profile: 'c4-reference-v1',
  nodes: [
    { id: 'context', kind: 'component', label: 'Checks used by batch intake',
      body: 'Open Batch intake to return to the validation step.' },
    { id: 'dates', kind: 'component', label: 'Date check' },
    { id: 'dated', kind: 'component', label: 'Sample date supplied' },
    { id: 'keys', kind: 'component', label: 'Identity checks' },
    { id: 'unique', kind: 'component', label: 'First eligible row per ID' },
  ],
  relations: [
    { id: 'check-dates', from: 'context', to: 'dates', label: 'requires' },
    { id: 'date-present', from: 'dates', to: 'dated', label: 'tests' },
    { id: 'check-keys', from: 'context', to: 'keys', label: 'requires' },
    { id: 'unique-key', from: 'keys', to: 'unique', label: 'retains' },
  ],
  layout: { mode: 'auto', direction: 'LR' },
  readingTree: { rootId: 'context', edgeIds: ['check-dates', 'date-present', 'check-keys', 'unique-key'] },
};
