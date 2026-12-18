import React, { useState } from 'react';

const labels = {
  condition: 'Condition',
  from: 'From',
  to: 'To',
  title: 'Title',
  body: 'Description',
  direction: 'Direction',
  nodeIds: 'Nodes',
  edgeIds: 'Relations',
  rootViewId: 'Root view',
  strokeColor: 'Stroke color',
  backgroundColor: 'Fill color',
  points: 'Route',
  seed: 'Stroke seed',
  width: 'Width',
  height: 'Height',
  angle: 'Angle',
  layout: 'Layout',
};
const count = (row) => row.added.length + row.removed.length + row.changed.length;
const text = (value) =>
  value === undefined ? 'Absent' : typeof value === 'string' ? value : JSON.stringify(value);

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
            <span>Previous: {text(row.previous)}</span>
            <span>Candidate: {text(row.candidate)}</span>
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
      summary={`${title}: +${changes.added.length}, −${changes.removed.length}, changed ${changes.changed.length}`}
    >
      {() => (
        <ul>
          {changes.added.map((id) => (
            <li key={'add:' + id}>
              Added: <code>{id}</code>
            </li>
          ))}
          {changes.removed.map((id) => (
            <li key={'remove:' + id}>
              Removed: <code>{id}</code>
            </li>
          ))}
          {changes.changed.map((row) => (
            <li key={row.id}>
              <code>{row.id}</code>
              <FieldChanges fields={row.fields ?? []} />
              {row.bytesChanged && <p>Asset contents changed.</p>}
            </li>
          ))}
        </ul>
      )}
    </Expandable>
  );
}

/** Comparison of saved versions; it is not an acceptance decision. */
export function RegenerationComparison({ comparison, candidatePath }) {
  const [expanded, setExpanded] = useState(true);
  if (!comparison) return null;
  const report = comparison.report;
  return (
    <details
      className="lm-regeneration"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>New candidate vs. previous version</summary>
      <p>
        Candidate: <code>{candidatePath}</code>. Comparison is against the latest saved candidate version.
      </p>
      {comparison.previous?.path && (
        <p>
          Previous version: <code>{comparison.previous.path}</code>
        </p>
      )}
      {comparison.status === 'unavailable' ? (
        <p role="status">
          {typeof comparison.message === 'string'
            ? comparison.message
            : 'Comparison is unavailable. Open it again.'}
        </p>
      ) : (
        <>
          <p>
            <strong>{report.semantic.equal ? 'No semantic changes.' : 'Semantic changes found.'}</strong>{' '}
            Previous layout, styling, and annotations were not transferred automatically. The origin of
            differences is not established.
          </p>
          <div className="lm-comparison-groups">
            <Expandable summary="Semantic differences">
              {() => (
                <>
                  <FieldChanges fields={report.semantic.model.fields} />
                  <FieldChanges fields={report.semantic.model.catalogueOrder} />
                  <ChangeGroup title="Nodes" changes={report.semantic.model.nodes} />
                  <ChangeGroup title="Relations" changes={report.semantic.model.edges} />
                  <FieldChanges fields={report.semantic.chain.fields} />
                  <ChangeGroup title="Views" changes={report.semantic.chain.views} />
                  <ChangeGroup title="Links" changes={report.semantic.chain.links} />
                  <ChangeGroup title="Assets" changes={report.semantic.assets} />
                  {report.semantic.equal && (
                    <p>No semantic changes were found between these saved documents.</p>
                  )}
                </>
              )}
            </Expandable>
            {report.presentation.status === 'unverified' ? (
              <p role="status">
                Presentation not compared:{' '}
                {report.presentation.reason === 'different-model-identity'
                  ? 'the documents have different model identities.'
                  : 'the previous document display version is not supported.'}
              </p>
            ) : (
              <Expandable
                summary={
                  report.presentation.equal
                    ? 'No presentation differences found'
                    : 'Saved presentation differences'
                }
              >
                {() => (
                  <>
                    {report.presentation.views.added.map((id) => (
                      <p key={id}>
                        Added view: <code>{id}</code>
                      </p>
                    ))}
                    {report.presentation.views.removed.map((id) => (
                      <p key={id}>
                        Previous view not carried over: <code>{id}</code>
                      </p>
                    ))}
                    {report.presentation.viewOrder && <p>View order changed.</p>}
                    {report.presentation.views.changed.map((view) => (
                      <Expandable key={view.id} summary={`View ${view.id}`}>
                        {() => (
                          <>
                            <FieldChanges fields={view.fields} />
                            <FieldChanges fields={view.layout} />
                            {view.order && <p>Presentation element order changed.</p>}
                            <ChangeGroup title="Presentation elements" changes={view.elements} />
                          </>
                        )}
                      </Expandable>
                    ))}
                  </>
                )}
              </Expandable>
            )}
            {report.untransferred.elements && (
              <Expandable summary="Previous presentation saved separately">
                {() => (
                  <ul>
                    {report.untransferred.elements.map((view) => (
                      <li key={view.viewId}>
                        View <code>{view.viewId}</code>: {view.elementIds.length} elements, including{' '}
                        {view.unmappedElementIds.length} annotations and explanatory elements. Not transferred
                        automatically.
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
            Open previous version — read-only
          </a>
        )}
        <button type="button" onClick={() => setExpanded(false)}>
          Continue with candidate
        </button>
      </div>
    </details>
  );
}
