import React, { useEffect, useState } from 'react';
import { PathActionButtons, defaultFileManagerName, projectRelativePath } from './PathActions.jsx';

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
  onStatus,
  className,
}) {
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
    />
  </span>;
}

export function ProjectLocation({
  workspace,
  library,
  showProject = true,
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

  // A shared workspace exposes portable paths only, even when the host knows an absolute path.
  const filePath = (relative, absolute) => {
    if (!hideHostActions && absolute) return absolute;
    if (!relative) return '';
    if (!hideHostActions && library?.path) return `${library.path.replace(/[\\/]+$/u, '')}/${relative}`;
    return projectRelativePath({ libraryFolder: library?.folder ?? '.locus-map', relativePath: relative });
  };
  const savedPath = filePath(relativePath, documentPath);
  const authorPath = filePath(sourcePath);
  const hasDocument = Boolean(savedPath || folder);
  const projectLabel = workspace.sourceDeclared ? 'Open source project in Zed' : 'Open project in Zed';
  const projectUnavailable = !workspace.projectAvailable && 'Project directory unavailable.';
  const docUnavailable = !documentPath && 'No registered document.';

  if (!showProject && !hasDocument && !sourcePath) return null;
  return <div className="lm-project-location" role="group" aria-label={showProject ? 'Project location' : 'Page files'}>
    {showProject && <LocationItem
      action="project"
      className="lm-location-project-item"
      text={library?.standalone ? workspace.name : library?.name ?? workspace.name}
      fullPath={hideHostActions ? undefined : workspace.projectPath}
      copyValue={hideHostActions ? undefined : workspace.projectPath}
      kind="directory"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Open in ${manager}`}
      revealUnavailable={fileManagerUnavailable || projectUnavailable || (!onRevealProject && `${manager} is unavailable.`)}
      onReveal={onRevealProject}
      zedLabel={projectLabel}
      zedUnavailable={editorUnavailable || projectUnavailable}
      onOpenZed={onOpenProject}
      onStatus={setStatusMessage}
    />}
    {hasDocument && <LocationItem
      action="document"
      className="lm-location-document-item"
      text={savedPath || folder}
      isCode
      badge={isDraft ? 'DRAFT' : null}
      copyValue={savedPath || undefined}
      kind="file"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Reveal in ${manager}`}
      revealUnavailable={fileManagerUnavailable || docUnavailable || (!onRevealDocument && `${manager} is unavailable.`)}
      onReveal={onRevealDocument}
      zedLabel={documentLabel}
      zedUnavailable={editorUnavailable || docUnavailable}
      onOpenZed={onOpenDocument}
      onStatus={setStatusMessage}
    />}
    {sourcePath && (hideHostActions || onOpenSource || onRevealSource) && <LocationItem
      action="source"
      className="lm-location-source-item"
      text={`Source · ${sourcePath.split('/').at(-1)}`}
      fullPath={authorPath}
      copyValue={authorPath || undefined}
      kind="file"
      fileManagerName={manager}
      hideHostActions={hideHostActions}
      revealLabel={`Reveal source in ${manager}`}
      revealUnavailable={fileManagerUnavailable || (!onRevealSource && `${manager} is unavailable.`)}
      onReveal={onRevealSource}
      zedLabel="Open source in Zed"
      zedUnavailable={editorUnavailable}
      onOpenZed={onOpenSource}
      onStatus={setStatusMessage}
    />}
    {statusMessage && <span className="lm-location-status" role="status">{statusMessage}</span>}
  </div>;
}
