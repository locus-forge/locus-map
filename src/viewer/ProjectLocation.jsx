import React, { useEffect, useState } from 'react';
import { PathActionButtons, copyableLocationPath, defaultFileManagerName, projectRelativePath } from './PathActions.jsx';

export function updateLocationHint(prev, action, kindKey, label, text, reason, options) {
  if (options?.ifCurrent && (prev?.action !== action || prev?.kind !== kindKey)) return prev;
  return {
    action,
    kind: kindKey,
    label: label.replace(` — ${text}`, ''),
    reason,
  };
}

function LocationItem({
  action,
  text,
  isCode = false,
  badge,
  fullPath,
  copyValue,
  kind = 'file',
  fileManagerName,
  hideHostActions = false,
  revealLabel,
  revealUnavailable,
  onReveal,
  zedLabel,
  zedUnavailable,
  onOpenZed,
  activeHint,
  onHoverAction,
  onStatus,
  className,
}) {
  const hintMatches = activeHint && activeHint.action === action;
  const hintText = hintMatches
    ? [activeHint.label, text, fullPath, activeHint.reason].filter((part, index, list) => part && list.indexOf(part) === index).join('\n')
    : '';
  const manager = fileManagerName || defaultFileManagerName();
  const effectiveRevealLabel = revealLabel || (kind === 'directory' ? `Open in ${manager}` : `Reveal in ${manager}`);

  return <span className={className ? `lm-location-item ${className}` : 'lm-location-item'} data-editor-action={action}>
    {isCode
      ? <code className="lm-location-name lm-location-path" title={fullPath || text}>{text}</code>
      : <span className="lm-location-name" title={fullPath || text}>{text}</span>}
    {badge && <span className="lm-draft-pill">{badge}</span>}
    <PathActionButtons
      copyValue={copyValue}
      copyLabel={`Copy path — ${text}`}
      kind={kind}
      fileManagerName={manager}
      revealLabel={`${effectiveRevealLabel} — ${text}`}
      revealDisabled={hideHostActions ? false : Boolean(revealUnavailable)}
      revealReason={hideHostActions ? undefined : (revealUnavailable || undefined)}
      onReveal={hideHostActions ? undefined : onReveal}
      zedLabel={`${zedLabel} — ${text}`}
      zedDisabled={hideHostActions ? false : Boolean(zedUnavailable)}
      zedReason={hideHostActions ? undefined : (zedUnavailable || undefined)}
      onOpenZed={hideHostActions ? undefined : onOpenZed}
      showTooltips={false}
      onStatus={onStatus}
      onActionHover={(kindKey, label, reason, options) => onHoverAction(prev =>
        updateLocationHint(prev, action, kindKey, label, text, reason, options))}
    />
    {hintMatches && <span className="lm-editor-hint" aria-hidden="true">{hintText}</span>}
  </span>;
}

export function ProjectLocation({
  workspace,
  library,
  documentPath,
  relativePath,
  folder,
  isDraft = false,
  sourcePath,
  documentLabel = 'Open active JSON in Zed',
  onOpenProject,
  onRevealProject,
  onOpenDocument,
  onRevealDocument,
  onOpenSource,
  onRevealSource,
}) {
  const [activeHint, setActiveHint] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  useEffect(() => {
    if (!statusMessage) return;
    const timer = setTimeout(() => setStatusMessage(''), 2400);
    return () => clearTimeout(timer);
  }, [statusMessage]);

  const hideHostActions = Boolean(
    workspace.shared || (!workspace.projectPath && !workspace.zedAvailable && !workspace.fileManagerAvailable),
  );
  const manager = workspace.fileManagerName || defaultFileManagerName();
  const editorUnavailable = !workspace.zedAvailable && 'Zed is unavailable on the viewer host.';
  const fileManagerUnavailable = workspace.fileManagerAvailable === false && `${manager} is unavailable on the viewer host.`;

  const displayDocumentPath = projectRelativePath({
    projectPath: workspace.projectPath,
    documentPath,
    libraryPath: library?.path,
    libraryFolder: library?.folder ?? '.locus-map',
    relativePath,
  }) || folder || '';

  const documentCopyValue = (documentPath || relativePath)
    ? copyableLocationPath({
      projectPath: workspace.projectPath,
      documentPath,
      libraryPath: library?.path,
      libraryFolder: library?.folder ?? '.locus-map',
      relativePath,
    })
    : undefined;

  const displaySourcePath = sourcePath
    ? projectRelativePath({
      projectPath: workspace.projectPath,
      libraryPath: library?.path,
      libraryFolder: library?.folder ?? '.locus-map',
      relativePath: sourcePath,
    })
    : '';
  const sourceCopyValue = sourcePath
    ? copyableLocationPath({
      projectPath: workspace.projectPath,
      libraryPath: library?.path,
      libraryFolder: library?.folder ?? '.locus-map',
      relativePath: sourcePath,
    })
    : undefined;
  const fullSourcePath = sourcePath && library?.path
    ? `${library.path.replace(/[\\/]+$/u, '')}/${sourcePath}`
    : displaySourcePath;

  const hasDocument = Boolean(displayDocumentPath || documentPath);
  const projectLabel = workspace.sourceDeclared ? 'Open source project in Zed' : 'Open project in Zed';
  const projectUnavailable = !workspace.projectAvailable && 'Project directory unavailable.';
  const docUnavailable = !documentPath && 'No registered document.';

  const clearIfUnfocused = event => {
    if (!event.currentTarget.contains(document.activeElement)) setActiveHint(null);
  };

  return <div className="lm-project-location" role="group" aria-label="Project and map location"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.querySelector('button:hover')) {
        setActiveHint(null);
      }
    }}
    onMouseLeave={clearIfUnfocused}
    onKeyDown={event => { if (event.key === 'Escape') setActiveHint(null); }}>
    <LocationItem
      action="project"
      className="lm-location-project-item"
      text={library?.standalone ? workspace.name : library?.name ?? workspace.name}
      fullPath={workspace.projectPath}
      copyValue={workspace.projectPath}
      kind="directory"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Open in ${manager}`}
      revealUnavailable={fileManagerUnavailable || projectUnavailable || (!onRevealProject && `${manager} is unavailable.`)}
      onReveal={onRevealProject}
      zedLabel={projectLabel}
      zedUnavailable={editorUnavailable || projectUnavailable}
      onOpenZed={onOpenProject}
      activeHint={activeHint}
      onHoverAction={setActiveHint}
      onStatus={setStatusMessage}
    />
    {hasDocument && <LocationItem
      action="document"
      className="lm-location-document-item"
      text={displayDocumentPath}
      isCode
      badge={isDraft ? 'DRAFT' : null}
      fullPath={documentPath}
      copyValue={documentCopyValue || undefined}
      kind="file"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Reveal in ${manager}`}
      revealUnavailable={fileManagerUnavailable || docUnavailable || (!onRevealDocument && `${manager} is unavailable.`)}
      onReveal={onRevealDocument}
      zedLabel={documentLabel}
      zedUnavailable={editorUnavailable || docUnavailable}
      onOpenZed={onOpenDocument}
      activeHint={activeHint}
      onHoverAction={setActiveHint}
      onStatus={setStatusMessage}
    />}
    {sourcePath && (hideHostActions || onOpenSource || onRevealSource) && <LocationItem
      action="source"
      className="lm-location-source-item"
      text="Source"
      fullPath={fullSourcePath}
      copyValue={sourceCopyValue || undefined}
      kind="file"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Reveal source in ${manager}`}
      revealUnavailable={fileManagerUnavailable || (!onRevealSource && `${manager} is unavailable.`)}
      onReveal={onRevealSource}
      zedLabel="Open source in Zed"
      zedUnavailable={editorUnavailable}
      onOpenZed={onOpenSource}
      activeHint={activeHint}
      onHoverAction={setActiveHint}
      onStatus={setStatusMessage}
    />}
    {statusMessage && <span className="lm-sr-only" role="status">{statusMessage}</span>}
  </div>;
}
