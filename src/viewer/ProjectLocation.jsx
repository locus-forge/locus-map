import React, { useState } from 'react';

function EditorAction({ action, text, label, path, unavailable, onOpen, activeHint, children }) {
  const description = [path, unavailable].filter(Boolean).join('\n');
  return <button type="button" className="lm-editor-action" data-editor-action={action}
    aria-label={[label, text].filter(Boolean).join(' — ')} aria-description={description}
    aria-disabled={Boolean(unavailable)} onClick={() => { if (!unavailable) onOpen(); }}>
    {text && <span className="lm-location-name">{text}</span>}
    <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
    {activeHint === action && <span className="lm-editor-hint" aria-hidden="true">{[label, text, description].filter(Boolean).join('\n')}</span>}
  </button>;
}

export function ProjectLocation({ workspace, documentPath, folder, documentLabel = 'Open active JSON in Zed', onOpenProject, onOpenDocument }) {
  const [activeHint, setActiveHint] = useState(null);
  const actionAt = element => element?.closest('[data-editor-action]')?.dataset.editorAction;
  const pointerHint = event => setActiveHint(actionAt(event.target) ?? actionAt(event.currentTarget.querySelector(':focus')));
  const editorUnavailable = !workspace.zedAvailable && 'Zed is unavailable on the viewer host.';
  return <div className="lm-project-location" role="group" aria-label="Project and map location"
    onFocus={event => setActiveHint(actionAt(event.target))}
    onBlur={event => setActiveHint(actionAt(event.currentTarget.querySelector('button:hover')))}
    onMouseOver={pointerHint} onMouseMove={pointerHint}
    onMouseLeave={event => setActiveHint(actionAt(event.currentTarget.querySelector(':focus')))}
    onKeyDown={event => { if (event.key === 'Escape') setActiveHint(null); }}>
    <EditorAction action="project" activeHint={activeHint} text={workspace.name} label={workspace.sourceDeclared ? 'Open source project in Zed' : 'Open project in Zed'}
      path={workspace.projectPath} unavailable={editorUnavailable || (!workspace.projectAvailable && 'Project directory unavailable.')} onOpen={onOpenProject}>
      <path d="M3 7V5h6l2 2h10v12H3z"/>
    </EditorAction>
    <EditorAction action="document" activeHint={activeHint} text={folder} label={documentLabel} path={documentPath}
      unavailable={editorUnavailable || (!documentPath && 'No registered document.')} onOpen={onOpenDocument}>
      <path d="M6 3h8l4 4v14H6zM14 3v5h4M10 11l-2 3 2 3m4-6 2 3-2 3"/>
    </EditorAction>
  </div>;
}
