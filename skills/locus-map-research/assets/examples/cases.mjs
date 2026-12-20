// Constructed cases only: their generated source and R7 are not independent research evidence.
const node = (id, label, kind, type, responsibility, notation) => ({
  id, label, kind, body: responsibility, status: 'current', sourceIds: ['story'],
  technical: { presentation: 'explained-v4', type, responsibility },
  ...(notation ? { notation } : {}),
});
const edge = (id, from, to, action, kind, extra = {}) => ({
  id, from, to, action, kind, status: 'current', sourceIds: ['story'], ...extra,
});
const step = (id, kind, label, body) => ({
  id, label, kind, body, status: 'current', sourceIds: ['story'],
  technical: { presentation: 'scenario-candidate-v1', language: 'en', responsibility: body },
});
const branch = (id, from, to, action, condition) => edge(id, from, to, action, 'decision', { condition });

export const cases = {
  component: {
    family: 'component', title: 'Library components', question: 'Which components belong to the library?',
    nodes: [
      node('reader', 'Reader', 'actor', 'Person', 'Requests a book from the library.'),
      node('library', 'Library', 'component', 'Component', 'Contains the Catalog and Loans components.'),
      node('catalog', 'Catalog', 'component', 'Component', 'Stores book information.'),
      node('loans', 'Loans', 'component', 'Component', 'Records book loans.'),
    ],
    edges: [edge('request', 'reader', 'library', 'requests a book', 'call'),
      edge('owns-catalog', 'library', 'catalog', 'contains', 'contains'),
      edge('owns-loans', 'library', 'loans', 'contains', 'contains')],
  },
  sequence: {
    family: 'sequence', title: 'Library checkout messages', question: 'In what order are the three messages sent?',
    nodes: [
      node('reader', 'Reader', 'actor', 'Person', 'Requests a book.'),
      node('desk', 'Loans', 'component', 'Component', 'Checks book availability.'),
      node('catalog', 'Catalog', 'component', 'Component', 'Reports book availability.'),
    ],
    edges: [edge('request', 'reader', 'desk', 'book request', 'sequence', { order: 1 }),
      edge('check', 'desk', 'catalog', 'availability check', 'sequence', { order: 2 }),
      edge('reply', 'catalog', 'desk', 'book is available', 'sequence', { order: 3 })],
  },
  decision: {
    family: 'decision', profile: 'compact-b-scenario-candidate-v1',
    title: 'Library checkout', question: 'What stops a loan and where can the reader collect the book?',
    nodes: [
      step('request', 'action', 'Book request', 'The reader chooses a copy.'),
      step('member', 'decision', 'Library card', 'Is the membership active?'),
      step('renew', 'outcome', 'Renew membership', 'Ask the reader to renew before borrowing.'),
      step('check', 'decision', 'Availability', 'Is the copy on the shelf?'),
      step('decline', 'outcome', 'Offer a hold', 'Notify the reader when the copy returns.'),
      step('reservation', 'decision', 'Reservation', 'Is the copy held for another reader?'),
      step('other', 'outcome', 'Keep the reservation', 'Suggest a different copy.'),
      step('limit', 'decision', 'Loan limit', 'Can the reader borrow another book?'),
      step('return', 'outcome', 'Return a book', 'Free a loan slot before checkout.'),
      step('pickup', 'decision', 'Pickup method', 'Where will the reader collect the book?'),
      step('desk', 'outcome', 'Service desk', 'Keep the copy at the desk under the reader’s name.'),
      step('locker', 'outcome', 'Pickup locker', 'Send the reader a locker code.'),
    ],
    edges: [
      edge('inspect', 'request', 'member', 'Check eligibility', 'flow'),
      branch('expired', 'member', 'renew', 'Renew', 'Expired'),
      branch('active', 'member', 'check', 'Find copy', 'Active'),
      branch('missing', 'check', 'decline', 'Offer hold', 'On loan'),
      branch('available', 'check', 'reservation', 'Check holds', 'On shelf'),
      branch('held', 'reservation', 'other', 'Keep hold', 'Reserved'),
      branch('free', 'reservation', 'limit', 'Check limit', 'Free'),
      branch('full', 'limit', 'return', 'Free a slot', 'Limit reached'),
      branch('eligible', 'limit', 'pickup', 'Choose pickup', 'Slot available'),
      branch('staffed', 'pickup', 'desk', 'Use desk', 'In person'),
      branch('self', 'pickup', 'locker', 'Use code', 'Self-service'),
    ],
  },
  archimate: {
    family: 'semantic', profile: 'archimate-application-v1', title: 'Recording a book loan',
    question: 'How does a book request become a loan record in this ArchiMate subset?',
    nodes: [
      node('request', 'Request intake', 'component', 'Component', 'Forwards the loan request.', { type: 'application-process' }),
      node('loans', 'Loans', 'component', 'Component', 'Records book loans.', { type: 'application-component' }),
      node('record', 'Loan record', 'artifact', 'Artifact', 'Stores the details of the loan.', { type: 'data-object' }),
    ],
    edges: [edge('transfer', 'request', 'loans', 'forward request', 'flow', { notation: { type: 'flow' } }),
      edge('write', 'loans', 'record', 'record loan', 'data', { notation: { type: 'access', mode: 'write', owner: 'loans' } })],
  },
};
