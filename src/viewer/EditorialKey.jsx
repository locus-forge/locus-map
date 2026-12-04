import { mappingVersionForView } from '../contract/documentVersions.js';
import { relationPresentation } from '../contract/diagramPresentation.js';
import { resolveNativePresentation, roleLegendLabel } from '../adapter/nativePresentation.js';
import React from 'react';

export function EditorialKey({ model, elements, language, ArrowSample, RoleSample, template, relationKeys }) {
  const ru = language === 'ru';
  const accent = model.layout?.presentation?.accent;
  const extended = mappingVersionForView(model) === 2;
  const owners = new Map(), samples = new Map();
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const labels = ru
    ? { negative: 'Отрицательный исход', caution: 'Требует внимания', positive: 'Положительный исход', standard: 'Обычная карточка', accent: 'Акцент автора', area: 'Область', solid: 'Сплошная связь', dashed: 'Штриховая связь', dotted: 'Пунктирная связь' }
    : { negative: 'Negative outcome', caution: 'Caution', positive: 'Positive outcome', standard: 'Standard card', accent: 'Author’s emphasis', area: 'Area', solid: 'Solid relation', dashed: 'Dashed relation', dotted: 'Dotted relation' };
  const outlines = new Map(elements.filter(part => !part.isDeleted && part.customData?.locusMap?.role === 'card-outline')
    .map(part => [part.customData.locusMap.semanticId, part]));
  for (const owner of elements) {
    if (owner.isDeleted) continue;
    const mark = owner.customData?.locusMap;
    const part = mark?.role === 'shape' ? outlines.get(mark.semanticId) ?? owner : owner;
    const kind = { shape: 'node', arrow: 'relation', 'area-shape': 'area' }[mark?.role];
    if (!kind || kind === 'node' && !nodes.has(mark.semanticId)) continue;
    const card = kind === 'node', arrow = kind === 'relation', emphasis = card && mark.semanticId === accent;
    const resolved = extended && card && resolveNativePresentation(nodes.get(mark.semanticId), { template });

    let label = labels.area;
    if (extended && card) label = roleLegendLabel(nodes.get(mark.semanticId), template, resolved, language);
    else if (card) {
      const tones = model.layout?.presentation?.nodeTones;
      const tone = tones && Object.hasOwn(tones, mark.semanticId) && tones[mark.semanticId];
      label = emphasis ? `${labels.accent} · ${nodes.get(accent)?.label}` : labels[tone] ?? labels.standard;
    }
    if (arrow) {
      const choice = relationPresentation(model, mark.semanticId);
      const sample = relationKeys?.find(relation => relation.id === choice.line + '-' + choice.colour);
      label = sample?.label ?? labels[part.strokeStyle];
    }
    const treatment = JSON.stringify([kind, label, resolved?.glyph, resolved?.body, resolved?.iconId, part.strokeWidth,
      part.backgroundColor, part.fillStyle, part.strokeColor, part.strokeStyle, part.endArrowhead]);
    const row = { part, card, resolved, arrow, label, treatment, key: part.id };
    owners.set(kind === 'area' ? mark.semanticId : kind + ':' + mark.semanticId, row);
    if (!samples.has(treatment)) samples.set(treatment, row);
  }
  const rows = [];
  for (const item of model.page?.legend?.items ?? []) {
    const row = owners.get(Object.entries(item.sample)[0].join(':'));
    if (!row) continue;
    rows.push({ ...row, key: 'declared:' + item.id, label: item.label });
    samples.delete(row.treatment);
  }
  rows.push(...samples.values());
  const hatched = rows.some(({ card, part }) => card && part.fillStyle === 'hachure');
  return <>
    <div className="lm-diagram-key">
      {rows.map(({ part, resolved, arrow, key, label }) => <span key={key} className="lm-diagram-role">
        {extended && resolved
          ? <RoleSample template={template} role={{ ...resolved, ...resolved.palette, fill: part.backgroundColor, stroke: part.strokeColor,
            fillStyle: part.fillStyle, strokeStyle: part.strokeStyle, strokeWidth: part.strokeWidth }} />
          : !arrow ? <i aria-hidden="true" style={{ borderColor: part.strokeColor, borderStyle: part.strokeStyle,
          background: part.fillStyle === 'hachure' ? `repeating-linear-gradient(135deg, white 0 2px, ${part.backgroundColor} 2px 4px)` : part.backgroundColor }} />
          : <ArrowSample relation={{ stroke: part.strokeColor, strokeStyle: part.strokeStyle, strokeWidth: part.strokeWidth, arrowhead: part.endArrowhead }} />}
        {label}
      </span>)}
    </div>
    {hatched && <p className="lm-diagram-claims">{ru
      ? 'Диагональная штриховка — оформление заливки карточки. Тип линии связи показан отдельно на образце стрелки.'
      : 'Diagonal hatching is the card fill. The arrow sample shows the separate relationship line style.'}</p>}
  </>;
}
