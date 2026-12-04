// Constructed cases only: their generated source and R7 are not independent research evidence.
const node = (id, label, kind, type, responsibility, notation) => ({
  id, label, kind, body: responsibility, status: 'current', sourceIds: ['story'],
  technical: { presentation: 'explained-v4', type, responsibility },
  ...(notation ? { notation } : {}),
});
const edge = (id, from, to, action, kind, extra = {}) => ({
  id, from, to, action, kind, status: 'current', sourceIds: ['story'], ...extra,
});
export const cases = {
  component: {
    family: 'component', title: 'Состав библиотеки', question: 'Какие части принадлежат библиотеке?',
    nodes: [
      node('reader', 'Читатель', 'actor', 'Person', 'Обращается к библиотеке.'),
      node('library', 'Библиотека', 'component', 'Component', 'Владеет каталогом и выдачей.'),
      node('catalog', 'Каталог', 'component', 'Component', 'Хранит сведения о книгах.'),
      node('loans', 'Выдача', 'component', 'Component', 'Регистрирует выдачу книг.'),
    ],
    edges: [edge('request', 'reader', 'library', 'запрашивает книгу', 'call'),
      edge('owns-catalog', 'library', 'catalog', 'владеет каталогом', 'contains'),
      edge('owns-loans', 'library', 'loans', 'владеет выдачей', 'contains')],
  },
  sequence: {
    family: 'sequence', title: 'Сообщения при выдаче', question: 'В каком порядке проходят три сообщения?',
    nodes: [
      node('reader', 'Читатель', 'actor', 'Person', 'Запрашивает книгу.'),
      node('desk', 'Выдача', 'component', 'Component', 'Проверяет наличие книги.'),
      node('catalog', 'Каталог', 'component', 'Component', 'Сообщает о наличии книги.'),
    ],
    edges: [edge('request', 'reader', 'desk', 'запрос книги', 'sequence', { order: 1 }),
      edge('check', 'desk', 'catalog', 'проверка наличия', 'sequence', { order: 2 }),
      edge('reply', 'catalog', 'desk', 'книга доступна', 'sequence', { order: 3 })],
  },
  decision: {
    family: 'decision', title: 'Решение о выдаче', question: 'Что меняется при отсутствии книги?',
    nodes: [
      node('request', 'Запрос книги', 'component', 'Component', 'Поступает на проверку.'),
      node('check', 'Проверка', 'component', 'Component', 'Различает наличие и отсутствие книги.'),
      node('issue', 'Выдать книгу', 'artifact', 'Artifact', 'Завершает запрос выдачей.'),
      node('decline', 'Отказать', 'artifact', 'Artifact', 'Завершает запрос отказом.'),
    ],
    edges: [edge('inspect', 'request', 'check', 'проверить наличие', 'flow'),
      edge('available', 'check', 'issue', 'выдать книгу', 'decision', { condition: 'книга есть' }),
      edge('missing', 'check', 'decline', 'отказать', 'decision', { condition: 'книги нет' })],
  },
  archimate: {
    family: 'semantic', profile: 'archimate-application-v1', title: 'Учёт выдачи',
    question: 'Как запрос приводит к записи выдачи в ограниченном профиле ArchiMate?',
    nodes: [
      node('request', 'Приём запроса', 'component', 'Component', 'Передаёт запрос на выдачу.', { type: 'application-process' }),
      node('loans', 'Выдача', 'component', 'Component', 'Регистрирует выдачу книги.', { type: 'application-component' }),
      node('record', 'Запись выдачи', 'artifact', 'Artifact', 'Хранит результат выдачи.', { type: 'data-object' }),
    ],
    edges: [edge('transfer', 'request', 'loans', 'передать запрос', 'flow', { notation: { type: 'flow' } }),
      edge('write', 'loans', 'record', 'записать выдачу', 'data', { notation: { type: 'access', mode: 'write', owner: 'loans' } })],
  },
};
