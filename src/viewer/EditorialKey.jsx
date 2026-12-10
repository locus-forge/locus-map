import { mappingVersionForView } from '../contract/documentVersions.js';
import { relationPresentation } from '../contract/diagramPresentation.js';
import { areaElementId } from '../adapter/areas.js';
import { resolveNativePresentation, roleLegendLabel } from '../adapter/nativePresentation.js';
import React from 'react';

const stripAreaPrefix = value => (typeof value === 'string' && value.startsWith('area:') ? value.slice(5) : value);

export function hasDeclaredLegendItems(model) {
  return model?.page?.legend?.mode === 'declared'
    && Array.isArray(model.page.legend.items)
    && model.page.legend.items.length > 0;
}

export function legendSampleReferenceKey(sample) {
  if (!sample || typeof sample !== 'object') return null;
  if (typeof sample.node === 'string') return `node:${sample.node}`;
  if (typeof sample.relation === 'string') return `relation:${sample.relation}`;
  if (typeof sample.area === 'string') return `area:${stripAreaPrefix(sample.area)}`;
  return null;
}

function resolveRoleSampleForElement(model, node, part, resolved, extended, nodeParts) {
  if (!resolved) return null;
  if (extended) {
    return {
      ...resolved,
      ...resolved.palette,
      fill: part.backgroundColor,
      stroke: part.strokeColor,
      fillStyle: part.fillStyle,
      strokeStyle: part.strokeStyle,
      strokeWidth: part.strokeWidth,
      roundness: part.roundness,
    };
  }
  const hasCylinder = resolved.body === 'cylinder' || nodeParts?.has('card-cap');
  const hasDocument = resolved.body === 'document' || nodeParts?.has('card-fold');
  const hasHexagon = resolved.body === 'hexagon';
  const isDiamond = part.type === 'diamond' || resolved.shape === 'diamond';
  const hasPersonGlyph = model.presentationProfile === 'c4-reference-v1' && resolved.glyph === 'person';
  const hasIcon = Boolean(resolved.iconId);
  if (!hasCylinder && !hasDocument && !hasHexagon && !isDiamond && !hasPersonGlyph && !hasIcon) return null;
  return {
    ...resolved,
    ...resolved.palette,
    shape: isDiamond ? 'diamond' : 'rectangle',
    body: hasCylinder ? 'cylinder' : hasDocument ? 'document' : hasHexagon ? 'hexagon' : resolved.body,
    glyph: hasPersonGlyph ? 'person' : null,
    fill: part.backgroundColor,
    stroke: part.strokeColor,
    fillStyle: part.fillStyle,
    strokeStyle: part.strokeStyle,
    strokeWidth: part.strokeWidth,
    roundness: part.roundness,
  };
}

export function EditorialKey({ model, elements, language, ArrowSample, RoleSample, template, relationKeys, declaredOnly = false, keyAria }) {
  const ru = language === 'ru';
  const accent = model.layout?.presentation?.accent;
  const extended = mappingVersionForView(model) === 2;
  const owners = new Map(), samples = new Map();
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const unmappedAreas = new Map((model.layout?.areas ?? []).map(area => [areaElementId(model, area.id, 'shape'), area.id]));
  const labels = ru
    ? { negative: 'Отрицательный исход', caution: 'Требует внимания', positive: 'Положительный исход', standard: 'Обычная карточка', accent: 'Акцент автора', area: 'Область', solid: 'Сплошная связь', dashed: 'Штриховая связь', dotted: 'Пунктирная связь' }
    : { negative: 'Negative outcome', caution: 'Caution', positive: 'Positive outcome', standard: 'Standard card', accent: 'Author’s emphasis', area: 'Area', solid: 'Solid relation', dashed: 'Dashed relation', dotted: 'Dotted relation' };
  const outlines = new Map();
  const nodeRolesById = new Map();
  for (const part of elements) {
    if (part.isDeleted) continue;
    const mark = part.customData?.locusMap;
    if (mark?.kind === 'node') {
      if (!nodeRolesById.has(mark.semanticId)) nodeRolesById.set(mark.semanticId, new Set());
      nodeRolesById.get(mark.semanticId).add(mark.role);
      if (mark.role === 'card-outline') outlines.set(mark.semanticId, part);
    }
  }
  for (const owner of elements) {
    if (owner.isDeleted) continue;
    const mark = owner.customData?.locusMap;
    let kind = null, refId = null;
    if (mark?.kind === 'node' && mark.role === 'shape') {
      kind = 'node';
      refId = mark.semanticId;
    } else if (mark?.kind === 'edge' && mark.role === 'arrow') {
      kind = 'relation';
      refId = mark.semanticId;
    } else if (mark?.kind === 'page' && mark.role === 'area-shape') {
      kind = 'area';
      refId = stripAreaPrefix(mark.semanticId);
    } else if (!mark && unmappedAreas.has(owner.id)) {
      kind = 'area';
      refId = unmappedAreas.get(owner.id);
    }
    if (!kind || refId === null || (kind === 'node' && !nodes.has(refId))) continue;
    const part = kind === 'node' ? outlines.get(refId) ?? owner : owner;
    const card = kind === 'node', arrow = kind === 'relation', emphasis = card && refId === accent;
    const node = card ? nodes.get(refId) : null;
    const resolved = card ? resolveNativePresentation(node, { template }) : null;
    const roleSample = card ? resolveRoleSampleForElement(model, node, part, resolved, extended, nodeRolesById.get(refId)) : null;

    let label = labels.area;
    if (extended && card) label = roleLegendLabel(node, template, resolved, language);
    else if (card) {
      const tones = model.layout?.presentation?.nodeTones;
      const tone = tones && Object.hasOwn(tones, refId) && tones[refId];
      label = emphasis ? `${labels.accent} · ${nodes.get(accent)?.label}` : labels[tone] ?? labels.standard;
    }
    if (arrow) {
      const choice = relationPresentation(model, refId);
      const sample = relationKeys?.find(relation => relation.id === choice.line + '-' + choice.colour);
      label = sample?.label ?? labels[part.strokeStyle];
    }
    const treatment = JSON.stringify([kind, label, roleSample?.glyph, roleSample?.body, roleSample?.iconId, part.type, part.strokeWidth,
      part.backgroundColor, part.fillStyle, part.strokeColor, part.strokeStyle, part.endArrowhead, part.roundness?.type ?? null]);
    const row = { part, card, roleSample, arrow, label, treatment, key: part.id };
    owners.set(`${kind}:${refId}`, row);
    if (!samples.has(treatment)) samples.set(treatment, row);
  }

  const declared = hasDeclaredLegendItems(model) ? model.page.legend.items : [];
  const rows = [];
  if (declared.length > 0) {
    for (const item of declared) {
      const key = legendSampleReferenceKey(item.sample);
      const row = key ? owners.get(key) : null;
      if (!row) continue;
      rows.push({ ...row, key: `declared:${item.id}`, label: item.label });
    }
  }
  if (!declaredOnly && !declared.length) rows.push(...samples.values());
  if (!rows.length) return null;

  const hatched = rows.some(({ card, part }) => card && part.fillStyle === 'hachure');
  const legendTitle = declared.length > 0 && typeof model.page?.legend?.title === 'string' && model.page.legend.title.trim()
    ? model.page.legend.title.trim() : null;
  return <>
    {legendTitle && <p className="lm-diagram-key-title">{legendTitle}</p>}
    <div className="lm-diagram-key" aria-label={keyAria}>
      {rows.map(({ part, roleSample, arrow, key, label }) => <div key={key} className="lm-diagram-role">
        <span className="lm-diagram-swatch" aria-hidden="true">
          {roleSample
            ? <RoleSample template={template} role={roleSample} />
            : !arrow
              ? <i style={{
                borderColor: part.strokeColor,
                borderStyle: part.strokeStyle ?? 'solid',
                borderWidth: Math.max(1, Math.min(2.5, part.strokeWidth ?? 1.5)),
                borderRadius: part.roundness === null ? 0 : 3,
                background: part.fillStyle === 'hachure'
                  ? `repeating-linear-gradient(135deg, white 0 2px, ${part.backgroundColor} 2px 4px)`
                  : part.backgroundColor,
              }} />
              : <ArrowSample relation={{
                stroke: part.strokeColor,
                strokeStyle: part.strokeStyle,
                strokeWidth: part.strokeWidth,
                arrowhead: part.endArrowhead,
                startArrowhead: part.startArrowhead,
                curved: part.roundness?.type === 2,
              }} />}
        </span>
        <span className="lm-diagram-role-label">{label}</span>
      </div>)}
    </div>
    {hatched && <p className="lm-diagram-claims">{ru
      ? 'Диагональная штриховка — оформление заливки карточки. Тип линии связи показан отдельно на образце стрелки.'
      : 'Diagonal hatching is the card fill. The arrow sample shows the separate relationship line style.'}</p>}
  </>;
}
