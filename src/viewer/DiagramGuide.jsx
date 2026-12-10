import { supportsNodeAppearance } from '@locus-forge/locus-draw/source';
import { loadIconFile } from '@locus-forge/locus-draw/assets/browser';
import React, { useEffect, useId, useState } from 'react';
import { EditorialKey, hasDeclaredLegendItems } from './EditorialKey.jsx';
import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { diagramGuide, glyphParts } from '../adapter/presentation.js';
import { cardTemplate, contextualCardTemplate } from '../adapter/cards/template.js';
import { diagramLanguage, presentationLabels } from '../adapter/cards/labels.js';
import './diagramGuide.css';

function GlyphPart({ role, part }) {
  const fill = part.paint === 'ink' ? role.ink : part.paint === 'panel' ? role.panel : 'none';
  const style = { fill, stroke: role.ink, strokeWidth: 2.5 };
  if (part.type === 'rectangle') return <rect {...style} x={part.x} y={part.y} width={part.width} height={part.height} />;
  if (part.type === 'ellipse') return <ellipse {...style} cx={part.x + part.width / 2} cy={part.y + part.height / 2} rx={part.width / 2} ry={part.height / 2} />;
  return <polyline {...style} transform={`translate(${part.x} ${part.y})`} points={part.points.map(point => point.join(',')).join(' ')} />;
}

function CatalogGlyph({ id, ink }) {
  const [file, setFile] = useState(null);
  useEffect(() => {
    let active = true;
    loadIconFile(id, ink).then(value => { if (active) setFile(value); }, () => { if (active) setFile(null); });
    return () => { active = false; };
  }, [id, ink]);
  return file && <image x="4" y="3" width="20" height="20" href={file.dataURL} />;
}

function RoleSample({ role, template }) {
  const hatchId = useId();
  const hatch = role.fillStyle === 'hachure';
  if (!role.shape) return <i aria-hidden="true" style={{ backgroundColor: role.fill }} />;
  return <svg className="lm-key-sample" viewBox="-1 -1 30 28" aria-hidden="true" focusable="false">
    {hatch && <defs><pattern id={hatchId} width="5" height="5" patternUnits="userSpaceOnUse">
      <rect width="5" height="5" fill="white" /><path d="M-1 1L1 -1 M0 5L5 0 M4 6L6 4" stroke={role.fill} strokeWidth="2" />
    </pattern></defs>}
    <g fill={hatch ? `url(#${hatchId})` : role.fill} stroke={role.stroke} strokeWidth={role.strokeWidth ?? 1.5} strokeDasharray={role.strokeStyle === 'dashed' ? '5 3' : role.strokeStyle === 'dotted' ? '1 3' : undefined}>
      {role.body === 'cylinder' ? <><path d="M0 5 V21 C0 28 28 28 28 21 V5" /><ellipse cx="14" cy="5" rx="14" ry="5" /></> : role.body === 'document' ? <><path d="M0 0 H20 L28 8 V26 H0 Z" /><path d="M20 0 V8 H28" fill="none" /></> : role.body === 'hexagon' ? <path d="M4 0 H24 L28 13 L24 26 H4 L0 13 Z" /> : role.shape === 'diamond' ? <path d="M14 0 L28 13 L14 26 L0 13 Z" /> : <rect width="28" height="26" rx={role.roundness === null ? 0 : 4} />}
      <g transform="translate(4 3)" strokeDasharray="none">{!role.iconId && glyphParts(role.glyph, 20, { legacy: template?.id === undefined, template }).map(part => <GlyphPart key={part.role} role={role} part={part} />)}</g>
      {role.iconId && <CatalogGlyph key={role.iconId} id={role.iconId} ink={role.ink} />}
    </g>
  </svg>;
}

function ArrowSample({ relation }) {
  const strokeWidth = relation.strokeWidth ?? 1.75;
  const strokeDasharray = relation.strokeStyle === 'dashed' ? '5 3' : relation.strokeStyle === 'dotted' ? '1.5 3' : undefined;
  const path = relation.curved ? 'M1 14 Q15 6 29 12' : 'M1 12 H29';
  const head = relation.arrowhead === undefined ? 'arrow' : relation.arrowhead;
  return <svg className="lm-key-arrow" viewBox="0 0 32 24" aria-hidden="true" focusable="false">
    <path d={path} fill="none" stroke={relation.stroke} strokeWidth={strokeWidth} strokeDasharray={strokeDasharray} />
    {head === 'arrow' && <path d="M22 7 L29 12 L22 17" fill="none" stroke={relation.stroke} strokeWidth={strokeWidth} />}
    {head === 'triangle' && <path d="M21 6 L30 12 L21 18 Z" fill={relation.stroke} />}
    {head === 'dot' && <circle cx="27" cy="12" r="3" fill={relation.stroke} />}
    {head === 'bar' && <path d="M28 6 V18" fill="none" stroke={relation.stroke} strokeWidth={strokeWidth} />}
  </svg>;
}

export function diagramGuideTriggerLabel(model) {
  if (!model?.nodes?.length || typeof model.title !== 'string') return null;
  if (model.presentationProfile === ARCHIMATE_PROFILE) return 'Legend / About';
  const language = diagramLanguage(model);
  if (hasDeclaredLegendItems(model) || supportsNodeAppearance(model.presentationProfile)) {
    return language === 'ru' ? 'Условные обозначения' : 'Diagram key';
  }
  return presentationLabels(language, model.presentationProfile).about;
}

/** Reading context is always model-backed, never copied from editable canvas text. */
export function DiagramGuide({ model, elements, relationKeys, sourceDescription, template: selectedTemplate, onClose, id }) {
  if (!model?.nodes?.length || typeof model.title !== 'string') return null;
  const template = contextualCardTemplate(model, cardTemplate({ template: selectedTemplate }));
  const guide = diagramGuide(model, { template, sourceDescription });
  const language = diagramLanguage(model), labels = presentationLabels(language, model.presentationProfile);
  const declared = hasDeclaredLegendItems(model) && Boolean(elements?.length);
  const editorial = !declared && supportsNodeAppearance(model?.presentationProfile) && Boolean(elements?.length) && relationKeys === undefined;
  const closeLabel = language === 'ru' ? 'Закрыть условные обозначения' : 'Close legend';
  return <section id={id} className="lm-diagram-guide" aria-label={labels.about} lang={language}>
    <header className="lm-diagram-guide-header">
      <div className="lm-diagram-guide-heading">
        <h2>{guide.title}</h2>
        {template.hideComponentType && <strong className="lm-diagram-guide-badge">{language === 'ru' ? 'Компоненты' : 'Components'}</strong>}
      </div>
      {onClose && <button type="button" className="lm-diagram-guide-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>×</button>}
    </header>
    <div className="lm-diagram-guide-content">
      {guide.scope && <p className="lm-diagram-scope">{guide.scope}</p>}
      {(declared || editorial)
        ? <EditorialKey
            relationKeys={relationKeys ?? guide.relationKeys}
            RoleSample={RoleSample}
            template={template}
            ArrowSample={ArrowSample}
            model={model}
            elements={elements}
            language={language}
            declaredOnly={declared}
            keyAria={labels.keyAria}
          />
        : <>
            {guide.fillLabel && <p className="lm-diagram-key-title">{guide.fillLabel}</p>}
            <div className="lm-diagram-key" aria-label={labels.keyAria}>
              {guide.roles.map(role => <div className="lm-diagram-role" key={role.id}>
                <span className="lm-diagram-swatch" aria-hidden="true"><RoleSample role={role} template={template} /></span>
                <span className="lm-diagram-role-label">{role.label}</span>
              </div>)}
              {(relationKeys ?? guide.relationKeys)?.map(relation => <div className="lm-diagram-role" key={relation.id}>
                <span className="lm-diagram-swatch" aria-hidden="true"><ArrowSample relation={relation} /></span>
                <span className="lm-diagram-role-label">{relation.label}</span>
              </div>)}
            </div>
          </>}
      <h3>{labels.howTo}</h3>
      <p className="lm-diagram-claims">{guide.orderHint}</p>
      {relationKeys === undefined && <p className="lm-diagram-claims">{guide.claims}</p>}
      <p className="lm-diagram-claims">{labels.selection}</p>
    </div>
  </section>;
}
