import { supportsNodeAppearance } from '@locus-forge/locus-draw/source';
import { loadIconFile } from '@locus-forge/locus-draw/assets/browser';
import React, { useEffect, useId, useState } from 'react';
import { EditorialKey } from './EditorialKey.jsx';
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
  return <svg className="lm-key-arrow" viewBox="0 0 32 24" aria-hidden="true" focusable="false"><path d="M1 12 H29" fill="none" stroke={relation.stroke} strokeWidth={relation.strokeWidth ?? 1.75} strokeDasharray={relation.strokeStyle === 'dashed' ? '5 3' : relation.strokeStyle === 'dotted' ? '1 3' : undefined} /><path d="M22 7 L29 12 L22 17" fill="none" stroke={relation.stroke} strokeWidth={relation.strokeWidth ?? 1.75} />{relation.arrowhead === 'triangle' && <path d="M21 6 L30 12 L21 18 Z" fill={relation.stroke} />}</svg>;
}

/** Reading context is always model-backed, never copied from editable canvas text. */
export function DiagramGuide({ model, elements, relationKeys, sourceDescription, template: selectedTemplate }) {
  const [open, setOpen] = useState(false);
  const editorial = supportsNodeAppearance(model?.presentationProfile) && elements;
  const template = contextualCardTemplate(model, cardTemplate({ template: selectedTemplate }));
  if (!model?.nodes?.length || typeof model.title !== 'string') return null;
  const guide = diagramGuide(model, { template, sourceDescription });
  const language = diagramLanguage(model), labels = presentationLabels(language, model.presentationProfile);
  return <details className="lm-diagram-guide" aria-label={labels.about} lang={language} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{model.presentationProfile === ARCHIMATE_PROFILE ? 'Legend / About' : editorial ? (language === 'ru' ? 'Условные обозначения' : 'Diagram key') : labels.about}{' '}<span>{guide.title}</span>{template.hideComponentType && <strong>{' · '}{language === 'ru' ? 'Компоненты' : 'Components'}</strong>}</summary>
    <div className="lm-diagram-guide-content">
      <h2>{guide.title}</h2>
      {guide.scope && <p className="lm-diagram-scope">{guide.scope}</p>}
      {editorial ? open && <EditorialKey relationKeys={guide.relationKeys} RoleSample={RoleSample} template={template} ArrowSample={ArrowSample} model={model} elements={elements} language={language} /> : <div className="lm-diagram-key" aria-label={labels.keyAria}>
        <span>{guide.fillLabel}</span>
        {guide.roles.map(role => <span className="lm-diagram-role" key={role.id}><RoleSample role={role} template={template} />{role.label}</span>)}
        {(relationKeys ?? guide.relationKeys)?.map(relation => <span className="lm-diagram-role" key={relation.id}><ArrowSample relation={relation} />{relation.label}</span>)}
      </div>}
      <h3>{labels.howTo}</h3>
      <p className="lm-diagram-claims">{guide.orderHint}</p>
      {relationKeys === undefined && <p className="lm-diagram-claims">{guide.claims}</p>}
      <p className="lm-diagram-claims">{labels.selection}</p>
    </div>
  </details>;
}
