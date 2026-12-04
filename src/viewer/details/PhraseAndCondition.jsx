import { archimateTypeLabel, archimateRelationMeaning } from '../../adapter/archimatePresentation.js';
import React from 'react';

const relationNames = { flow: 'Work handoff', data: 'Data transfer', call: 'Call', dependency: 'Dependency', decision: 'Decision branch', sequence: 'Message', contains: 'Ownership' };
export const relationName = edge => edge.notation ? `${archimateTypeLabel(edge.notation.type)}${edge.notation.mode ? ` ${edge.notation.mode}` : ''}` : relationNames[edge.kind] ?? edge.kind;
export function relationshipParts(edge, indexes) {
  return {
    source: indexes.nodesById.get(edge.from)?.label ?? edge.from,
    action: edge.label?.trim() || edge.technology?.trim() || relationName(edge),
    target: indexes.nodesById.get(edge.to)?.label ?? edge.to,
  };
}
export function RelationshipPhrase({ source, action, target }) {
  return <span className="lm-relation-phrase"><strong>{source}</strong> — <span className="lm-relation-action">{action}</span> → <strong>{target}</strong></span>;
}
export function PhraseAndCondition({ item, model, indexes, onChoose, detailsAction }) {
  const from = indexes.nodesById.get(item.from), to = indexes.nodesById.get(item.to);
  const alternatives = item.kind === 'decision' ? model.edges.filter(edge => edge.from === item.from && edge.id !== item.id) : [];
  return <>
    {item.condition && <section className="lm-card-section lm-condition" data-card-section="condition"><h3>Only when</h3><p>{item.condition}</p></section>}
    <section className="lm-card-section lm-endpoints" data-card-section="endpoints"><div>
      <button type="button" aria-label={`Open from endpoint: ${from?.label ?? 'Unknown source'}`} title={from?.label} onClick={event => onChoose({ kind: 'node', id: item.from }, event.currentTarget)}>{from?.label ?? 'Unknown source'} ↗</button>
      <span aria-hidden="true">→</span>
      <button type="button" aria-label={`Open to endpoint: ${to?.label ?? 'Unknown destination'}`} title={to?.label} onClick={event => onChoose({ kind: 'node', id: item.to }, event.currentTarget)}>{to?.label ?? 'Unknown destination'} ↗</button>
    </div></section>
    {alternatives.length > 0 && <section className="lm-card-section"><h3>Other outcomes</h3><ul className="lm-relations">{alternatives.map(edge => <li key={edge.id}><button type="button" onClick={event => onChoose({ kind: 'edge', id: edge.id }, event.currentTarget)}><RelationshipPhrase {...relationshipParts(edge, indexes)} />{edge.condition && <span className="lm-relation-when">When: {edge.condition}</span>}</button></li>)}</ul></section>}
    {(item.notation || item.technology || item.order) && <details className="lm-content-details" data-card-section="notation">
      <summary>Diagram details</summary>
      <p>{[relationName(item), item.technology, item.order && `Message ${item.order}`].filter(Boolean).join(' · ')}</p>
      {item.notation && <p>{archimateRelationMeaning(item, id => indexes.nodesById.get(id)?.label ?? id)}</p>}
    </details>}
    {detailsAction}
  </>;
}
