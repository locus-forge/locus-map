import React, { useState } from 'react';
import { archimateTypeLabel, archimateRelationMeaning } from '../../adapter/archimatePresentation.js';
import { isDiagramPresentationProfile } from '../../contract/diagramPresentation.js';
import { isDrawSceneProfile } from '../../contract/presentationProfile.js';
import { parseRelationshipBody } from '../../contract/relationshipBody.js';
import { BodyBlocks, InlineText } from './RelationshipBody.jsx';
import { RelationshipPhrase, relationshipParts } from './PhraseAndCondition.jsx';
import { NoteMarkdownBody } from './ReadingMarkdown.jsx';

const textField = value => typeof value === 'string' ? value.trim() : '';

function PublicInterface({ value }) {
  const entries = (Array.isArray(value) ? value : [value]).map(textField).filter(Boolean);
  if (!entries.length) return null;
  return <details className="lm-public-interface lm-content-details"><summary>Public interface · {entries.length} {entries.length === 1 ? 'entry' : 'entries'}</summary>{entries.map((entry, index) => <p key={index}>{entry}</p>)}</details>;
}

function AssetImage({ assetId, indexes, assetUrls }) {
  const asset = indexes.assetsById.get(assetId), supplied = assetUrls instanceof Map ? assetUrls.get(assetId) : undefined;
  const src = typeof supplied === 'string' && supplied.startsWith('blob:') ? supplied : null;
  const [failed, setFailed] = useState(false);
  if (!asset || !src || failed) return <p className="lm-image-error" role="alert">Image unavailable: {asset?.path || assetId}. The local image is missing or could not be decoded.</p>;
  return <figure className="lm-image"><img src={src} alt={asset.alt} onError={() => setFailed(true)} />{asset.caption && <figcaption>{asset.caption}</figcaption>}</figure>;
}

export function nodeRelations(model, nodeId) {
  const edges = model.edges.filter(edge => edge.from === nodeId || edge.to === nodeId);
  if (model.layout?.family !== 'sequence') return edges;
  return edges.map((edge, index) => ({ edge, index })).sort((left, right) => (left.edge.order ?? Number.MAX_SAFE_INTEGER) - (right.edge.order ?? Number.MAX_SAFE_INTEGER) || left.index - right.index).map(({ edge }) => edge);
}

function Relations({ nodeId, edges, indexes, onChoose }) {
  if (!edges.length) return <p className="lm-muted">No direct relations in this view.</p>;
  return <ul className="lm-relations">{edges.map(edge => {
    const { source, action, target } = relationshipParts(edge, indexes);
    const direction = edge.from === edge.to ? 'Self' : edge.from === nodeId ? 'Outgoing' : 'Incoming';
    const notationId = edge.notation ? `lm-relation-notation-${nodeId}-${edge.id}` : undefined;
    const conditionId = textField(edge.condition) ? `lm-relation-condition-${nodeId}-${edge.id}` : undefined;
    return <li key={edge.id}><button type="button" aria-label={`${direction}: ${source} — ${action} → ${target}`} aria-describedby={[notationId, conditionId].filter(Boolean).join(' ') || undefined} onClick={event => onChoose({ kind: 'edge', id: edge.id }, event.currentTarget)}>
      <span className="lm-relation-direction">{direction}</span>
      <RelationshipPhrase source={source} action={action} target={target} />
      {notationId && <span id={notationId} className="lm-relation-when">{archimateRelationMeaning(edge, id => indexes.nodesById.get(id)?.label ?? id)}</span>}
      {conditionId && <span id={conditionId} className="lm-relation-when"><strong>When:</strong> {edge.condition}</span>}
    </button></li>;
  })}</ul>;
}


/** Diagram-profile node details in the shared grammar; text it rejects stays plain paragraphs. */
export function NodeNoteBody({ item, model }) {
  if (item.bodyFormat === 'commonmark-v1') return <NoteMarkdownBody body={item.body} />;
  const paragraphs = textField(item.body).split(/\n\s*\n/u).map(text => text.trim()).filter(Boolean);
  if (isDiagramPresentationProfile(model.presentationProfile) || isDrawSceneProfile(model.presentationProfile)) {
    const { blocks, error } = parseRelationshipBody(item.body);
    return <div className="lm-body lm-body-paragraphs"><BodyBlocks blocks={error ? paragraphs.map(text => ({ type: 'paragraph', text })) : blocks} /></div>;
  }
  return <div className="lm-body">{paragraphs.map((text, i) => <p key={i}><InlineText text={text} /></p>)}</div>;
}

export function MeaningFirst({ item, model, indexes, assetUrls, onChoose, detailsAction }) {
  const responsibility = textField(item.technical?.responsibility);
  const showResponsibility = responsibility && !item.body.split(/\n\s*\n/u).some(text => text.trim() === responsibility);
  const technicalContext = [item.technical?.type, item.technical?.technology].map(textField).filter(Boolean).join(' · ');
  const relations = nodeRelations(model, item.id);
  return <>
    {(showResponsibility || technicalContext || item.notation || item.imageRef || item.technical?.interface) &&
      <details className="lm-content-details" data-card-section="description"><summary>Diagram details</summary>
        {showResponsibility && <p className="lm-responsibility">{responsibility}</p>}
        {!item.notation && technicalContext && <p>{technicalContext}</p>}
        {item.notation && <p>{archimateTypeLabel(item.notation.type)} · Status: {item.status}{textField(item.technical?.type) && <> · Technical context: {item.technical.type}</>}</p>}
        {item.imageRef && <AssetImage key={`${item.imageRef}:${assetUrls?.get?.(item.imageRef) || ''}`} assetId={item.imageRef} indexes={indexes} assetUrls={assetUrls} />}
        <PublicInterface value={item.technical?.interface} />
      </details>}
    <details className="lm-card-section lm-connections" data-card-section="connections">
      <summary>Connections in this diagram · {relations.length}</summary>
      <Relations nodeId={item.id} edges={relations} indexes={indexes} onChoose={onChoose} />
    </details>
    {detailsAction}
  </>;
}
