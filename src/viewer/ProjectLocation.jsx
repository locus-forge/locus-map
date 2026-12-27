import React, { useEffect, useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';
import { PathActionButtons, defaultFileManagerName, projectRelativePath } from './PathActions.jsx';

export function LocationPath({ text, source = false }) {
  if (!text) return null;
  const fileStart = text.lastIndexOf('/') + 1;
  return <>
    <ControlIcon name={source ? 'source' : 'files'} />
    <code className="lm-location-name lm-location-path" title={text}>
      <bdi dir="ltr">{text.slice(0, fileStart)}<span className="lm-location-filename">{text.slice(fileStart)}</span></bdi>
    </code>
  </>;
}

function LocationItem({
  action,
  text,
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
    {kind === 'directory'
      ? <span className="lm-location-name" title={fullPath || text}>{text}</span>
      : <LocationPath text={text} source={action === 'source'} />}
    <PathActionButtons
      copyValue={copyValue}
      copyLabel={`${kind === 'file' && copyValue !== text ? 'Copy full path' : 'Copy path'} — ${text}`}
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
    const libraryPath = hideHostActions ? undefined : library?.path;
    const localPath = hideHostActions ? undefined : absolute;
    const text = projectRelativePath({
      projectPath: hideHostActions ? undefined : workspace.projectPath,
      libraryFolder: library?.folder ?? (libraryPath ? undefined : '.locus-map'),
      libraryPath, relativePath: relative, documentPath: localPath,
    });
    const copyValue = localPath || (libraryPath && relative
      ? `${libraryPath.replace(/[\\/]+$/u, '')}/${relative}` : text);
    return { text, copyValue };
  };
  const saved = filePath(relativePath, documentPath);
  const source = filePath(sourcePath);
  const hasDocument = Boolean(saved.text || folder);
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
      text={saved.text || folder}
      copyValue={saved.copyValue || undefined}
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
    {source.text && <LocationItem
      action="source"
      className="lm-location-source-item"
      text={source.text}
      copyValue={source.copyValue}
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
    {statusMessage && <span className="lm-sr-only" role="status">{statusMessage}</span>}
  </div>;
}
