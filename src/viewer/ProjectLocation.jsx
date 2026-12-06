import React, { useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';

function EditorAction({ action, text, label, path, badge, className, unavailable, onOpen, activeHint, children }) {
  const description = [path, unavailable].filter(Boolean).join('\n');
  return <button type="button" className={className ? `lm-editor-action ${className}` : 'lm-editor-action'} data-editor-action={action}
    aria-label={[label, text].filter(Boolean).join(' — ')} aria-description={description}
    aria-disabled={Boolean(unavailable)} onClick={() => { if (!unavailable) onOpen(); }}>
    {text && <span className="lm-location-name">{text}</span>}
    {badge && <span className="lm-draft-pill">{badge}</span>}
    {children}
    {activeHint === action && <span className="lm-editor-hint" aria-hidden="true">{[label, text, description].filter(Boolean).join('\n')}</span>}
  </button>;
}

export function ProjectLocation({
  workspace,
  documentPath,
  folder,
  breadcrumb,
  isDraft = false,
  sourcePath,
  documentLabel = 'Open active JSON in Zed',
  onOpenProject,
  onOpenDocument,
  onOpenSource,
}) {
  const [activeHint, setActiveHint] = useState(null);
  const actionAt = element => element?.closest('[data-editor-action]')?.dataset.editorAction;
  const pointerHint = event => setActiveHint(actionAt(event.target) ?? actionAt(event.currentTarget.querySelector(':focus')));
  const editorUnavailable = !workspace.zedAvailable && 'Zed is unavailable on the viewer host.';
  const displayLocation = breadcrumb || folder;
  return <div className="lm-project-location" role="group" aria-label="Project and map location"
    onFocus={event => setActiveHint(actionAt(event.target))}
    onBlur={event => setActiveHint(actionAt(event.currentTarget.querySelector('button:hover')))}
    onMouseOver={pointerHint} onMouseMove={pointerHint}
    onMouseLeave={event => setActiveHint(actionAt(event.currentTarget.querySelector(':focus')))}
    onKeyDown={event => { if (event.key === 'Escape') setActiveHint(null); }}>
    <EditorAction action="project" activeHint={activeHint} text={workspace.name} label={workspace.sourceDeclared ? 'Open source project in Zed' : 'Open project in Zed'}
      path={workspace.projectPath} unavailable={editorUnavailable || (!workspace.projectAvailable && 'Project directory unavailable.')} onOpen={onOpenProject}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3z" /></svg>
    </EditorAction>
    <EditorAction action="document" activeHint={activeHint} text={displayLocation} badge={isDraft ? 'DRAFT' : null} label={documentLabel} path={documentPath}
      unavailable={editorUnavailable || (!documentPath && 'No registered document.')} onOpen={onOpenDocument}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v5h4M10 11l-2 3 2 3m4-6 2 3-2 3" /></svg>
    </EditorAction>
    {sourcePath && onOpenSource && <EditorAction action="source" className="lm-editor-action-source" activeHint={activeHint} text="Source" label="Open source in Zed"
      path={sourcePath} unavailable={editorUnavailable} onOpen={onOpenSource}>
      <ControlIcon name="source" />
    </EditorAction>}
  </div>;
}
