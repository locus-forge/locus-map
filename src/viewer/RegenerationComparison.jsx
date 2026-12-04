import React, { useState } from 'react';

const labels = {
  condition: 'Условие',
  from: 'Откуда',
  to: 'Куда',
  title: 'Название',
  body: 'Описание',
  direction: 'Направление',
  nodeIds: 'Состав узлов',
  edgeIds: 'Состав связей',
  rootViewId: 'Начальный вид',
  strokeColor: 'Цвет штриха',
  backgroundColor: 'Цвет заливки',
  points: 'Маршрут',
  seed: 'Рисунок штрихов',
  width: 'Ширина',
  height: 'Высота',
  angle: 'Угол',
  layout: 'Размещение',
};
const count = (row) => row.added.length + row.removed.length + row.changed.length;
const text = (value) =>
  value === undefined ? 'Отсутствует' : typeof value === 'string' ? value : JSON.stringify(value);

function Expandable({ summary, children }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {expanded && children()}
    </details>
  );
}

function FieldChanges({ fields }) {
  return fields.length ? (
    <dl className="lm-comparison-fields">
      {fields.map((row) => (
        <React.Fragment key={row.field}>
          <dt>{labels[row.field] ?? row.field}</dt>
          <dd>
            <span>Прежняя: {text(row.previous)}</span>
            <span>Кандидат: {text(row.candidate)}</span>
          </dd>
        </React.Fragment>
      ))}
    </dl>
  ) : null;
}

function ChangeGroup({ title, changes }) {
  if (!count(changes)) return null;
  return (
    <Expandable
      summary={`${title}: +${changes.added.length}, −${changes.removed.length}, изменено ${changes.changed.length}`}
    >
      {() => (
        <ul>
          {changes.added.map((id) => (
            <li key={'add:' + id}>
              Добавлено: <code>{id}</code>
            </li>
          ))}
          {changes.removed.map((id) => (
            <li key={'remove:' + id}>
              Удалено: <code>{id}</code>
            </li>
          ))}
          {changes.changed.map((row) => (
            <li key={row.id}>
              <code>{row.id}</code>
              <FieldChanges fields={row.fields ?? []} />
              {row.bytesChanged && <p>Изменилось содержимое ресурса.</p>}
            </li>
          ))}
        </ul>
      )}
    </Expandable>
  );
}

/** Comparison of saved versions; it is not an acceptance decision. */
export function RegenerationComparison({ comparison, dirty, candidatePath }) {
  const [expanded, setExpanded] = useState(true);
  if (!comparison) return null;
  const report = comparison.report;
  return (
    <details
      className="lm-regeneration"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Новый кандидат и прежняя версия</summary>
      <p>
        Кандидат: <code>{candidatePath}</code>
      </p>
      {comparison.previous?.path && (
        <p>
          Прежняя версия: <code>{comparison.previous.path}</code>
        </p>
      )}
      {dirty && (
        <p role="status">
          Есть несохранённые правки. Сопоставление относится к последней сохранённой версии кандидата.
        </p>
      )}
      {comparison.status === 'unavailable' ? (
        <p role="status">
          {typeof comparison.message === 'string'
            ? comparison.message
            : 'Сравнение недоступно. Откройте его заново.'}
        </p>
      ) : (
        <>
          <p>
            <strong>{report.semantic.equal ? 'Смысл не изменился.' : 'Есть смысловые изменения.'}</strong>{' '}
            Расположение, стиль и аннотации прежней версии автоматически не переносились. Происхождение
            различий не установлено.
          </p>
          <div className="lm-comparison-groups">
            <Expandable summary="Смысловые различия">
              {() => (
                <>
                  <FieldChanges fields={report.semantic.model.fields} />
                  <FieldChanges fields={report.semantic.model.catalogueOrder} />
                  <ChangeGroup title="Узлы" changes={report.semantic.model.nodes} />
                  <ChangeGroup title="Связи" changes={report.semantic.model.edges} />
                  <FieldChanges fields={report.semantic.chain.fields} />
                  <ChangeGroup title="Виды" changes={report.semantic.chain.views} />
                  <ChangeGroup title="Переходы" changes={report.semantic.chain.links} />
                  <ChangeGroup title="Ресурсы" changes={report.semantic.assets} />
                  {report.semantic.equal && (
                    <p>Изменений смысла между этими сохранёнными документами не найдено.</p>
                  )}
                </>
              )}
            </Expandable>
            {report.presentation.status === 'unverified' ? (
              <p role="status">
                Представление не сопоставлено:{' '}
                {report.presentation.reason === 'different-model-identity'
                  ? 'документы имеют разные идентичности модели.'
                  : 'версия отображения прежнего документа не поддержана.'}
              </p>
            ) : (
              <Expandable
                summary={
                  report.presentation.equal
                    ? 'Различий представления не найдено'
                    : 'Различия сохранённого представления'
                }
              >
                {() => (
                  <>
                    {report.presentation.views.added.map((id) => (
                      <p key={id}>
                        Добавлен вид: <code>{id}</code>
                      </p>
                    ))}
                    {report.presentation.views.removed.map((id) => (
                      <p key={id}>
                        Прежний вид не перенесён: <code>{id}</code>
                      </p>
                    ))}
                    {report.presentation.viewOrder && <p>Изменился порядок видов.</p>}
                    {report.presentation.views.changed.map((view) => (
                      <Expandable key={view.id} summary={`Вид ${view.id}`}>
                        {() => (
                          <>
                            <FieldChanges fields={view.fields} />
                            <FieldChanges fields={view.layout} />
                            {view.order && <p>Изменился порядок элементов представления.</p>}
                            <ChangeGroup title="Элементы представления" changes={view.elements} />
                          </>
                        )}
                      </Expandable>
                    ))}
                  </>
                )}
              </Expandable>
            )}
            {report.untransferred.elements && (
              <Expandable summary="Прежнее представление сохранено отдельно">
                {() => (
                  <ul>
                    {report.untransferred.elements.map((view) => (
                      <li key={view.viewId}>
                        Вид <code>{view.viewId}</code>: {view.elementIds.length} элементов, в том числе{' '}
                        {view.unmappedElementIds.length} аннотаций и элементов пояснения. Автоматического
                        переноса нет.
                      </li>
                    ))}
                  </ul>
                )}
              </Expandable>
            )}
          </div>
        </>
      )}
      <div className="lm-comparison-actions">
        {comparison.previous?.url && (
          <a href={comparison.previous.url} target="_blank" rel="noopener noreferrer">
            Открыть прежнюю версию — только чтение
          </a>
        )}
        <button type="button" onClick={() => setExpanded(false)}>
          Продолжить с кандидатом
        </button>
      </div>
    </details>
  );
}
