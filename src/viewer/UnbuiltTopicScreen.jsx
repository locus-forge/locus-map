import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';
import { unbuiltBuildCommand, unbuiltSourceDisplayPath } from './projectNavigation.js';

export { unbuiltBuildCommand, unbuiltSourceDisplayPath };

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function UnbuiltTopicScreen({
  doc,
  catalog,
  active = true,
  onInstalled,
  controls,
  openFile,
  fileMessage,
  compactHeader = false,
  returnTo,
  canBack = false,
  onBack,
  viewerSettings,
  railToggle,
  side,
  location,
  isDraft = false,
  onOpenSource,
  onOpenBuilt,
}) {
  const headingId = useId();
  const panelRef = useRef(null);
  const installedRef = useRef(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [pathCopyStatus, setPathCopyStatus] = useState('');

  useBrowserLayoutEffect(() => {
    if (installedRef.current) return;
    installedRef.current = true;
    onInstalled?.({
      focus: () => panelRef.current?.focus({ preventScroll: true }),
      flush: async () => true,
      capture: () => true,
      lastError: () => null,
      cameraForVisit: () => null,
      api: null,
    });
  }, [onInstalled]);

  useEffect(() => {
    setCopyStatus('');
    setPathCopyStatus('');
  }, [doc?.id, doc?.sourcePath]);

  const title = doc?.title?.trim() || doc?.id || 'Unbuilt topic';
  const displaySourcePath = unbuiltSourceDisplayPath(doc, catalog);
  const fullSourcePath = doc?.sourcePath && catalog?.library?.path
    ? `${catalog.library.path.replace(/\/+$/u, '')}/${doc.sourcePath}`
    : displaySourcePath;
  const buildCommand = unbuiltBuildCommand(doc, catalog);
  const isShared = Boolean(catalog?.workspace?.shared);
  const zedAvailable = Boolean(catalog?.workspace?.zedAvailable);
  const canOpenSource = Boolean(!isShared && doc?.sourcePath && onOpenSource && zedAvailable);
  const builtAvailable = doc?.status === 'available' && Boolean(doc?.views?.length);
  const showLocation = Boolean(location || compactHeader);
  const returnLabel = returnTo && `Return to ${returnTo.title}`;
  const sourceBack = returnTo && <button type="button" className="lm-return-source lm-return-pill"
    title={returnLabel} aria-label={returnLabel} onClick={returnTo.onReturn}>
    <ControlIcon name="back" /><span className="lm-return-label">{returnTo.title}</span>
  </button>;

  async function copyText(text, setStatus) {
    if (!text) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setStatus('Copied');
    } catch {
      setStatus('Select and copy manually');
    }
  }

  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label="Document title">
      {!showLocation && sourceBack}
      <span aria-current="page" title={title}>{title}</span>
    </nav>
    <div className="lm-chain-actions" role="group" aria-label="Topic actions">
      {canBack && <button className="lm-chain-back lm-icon-button" type="button"
        title="Back to previous diagram" aria-label="Back to previous diagram" onClick={onBack}>
        <ControlIcon name="back" />
      </button>}
      <button className="lm-icon-button" type="button" aria-label="Open chain file" title="Open chain file" onClick={openFile}>
        <ControlIcon name="open" />
      </button>
    </div>
  </>;

  return <article className="lm-view-chain lm-unbuilt-screen" data-map-id={doc?.id} data-view-id="unbuilt" data-unbuilt-topic={doc?.id}>
    <header className="lm-chain-header">
      {controls}
      {!compactHeader && documentControls}
      {viewerSettings}
    </header>
    {!showLocation && fileMessage}
    <div className={showLocation ? 'lm-chain-current lm-current-with-location' : 'lm-chain-current'}>
      {showLocation && <div className="lm-document-location">{sourceBack}{location}</div>}
      {railToggle}
      {showLocation && (compactHeader || fileMessage) && <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {fileMessage}
      </div>}
      {side}
      <div className="lm-chain-layout">
        <section ref={panelRef} tabIndex={-1} className="lm-unbuilt-panel" aria-labelledby={headingId}
          aria-hidden={!active || undefined}>
          <div className="lm-unbuilt-card">
            <div className="lm-unbuilt-heading">
              <h1 id={headingId}>{title}</h1>
              <span className="lm-draft-pill lm-unbuilt-pill">UNBUILT</span>
              {isDraft && <span className="lm-draft-pill">DRAFT</span>}
            </div>
            {builtAvailable ? <div className="lm-unbuilt-ready">
              <p>This topic now has a built map in the library.</p>
              <button type="button" className="lm-unbuilt-primary"
                onClick={() => onOpenBuilt?.(doc.views[0].id)}>Open built map</button>
            </div> : <>
              <p className="lm-unbuilt-summary">
                This topic source has not been built into a <code>.locus-map.json</code> map yet.
                The viewer never executes <code>.mjs</code> sources automatically.
              </p>
              {displaySourcePath && <div className="lm-unbuilt-section">
                <h2>Source file</h2>
                <div className="lm-unbuilt-code-row">
                  <code title={fullSourcePath || displaySourcePath}>{displaySourcePath}</code>
                  {!isShared && <button type="button" className="lm-unbuilt-action"
                    disabled={!canOpenSource}
                    title={canOpenSource ? `Open ${fullSourcePath || displaySourcePath} in Zed` : 'Zed is unavailable on the viewer host.'}
                    onClick={() => onOpenSource?.()}>Open source in Zed</button>}
                  <button type="button" className="lm-unbuilt-action"
                    onClick={() => copyText(fullSourcePath || displaySourcePath, setPathCopyStatus)}>Copy path</button>
                  {pathCopyStatus && <span className="lm-unbuilt-copy-status" role="status">{pathCopyStatus}</span>}
                </div>
              </div>}
              {buildCommand && <div className="lm-unbuilt-section">
                <h2>Build command</h2>
                <div className="lm-unbuilt-code-row">
                  <pre><code>{buildCommand}</code></pre>
                  <button type="button" className="lm-unbuilt-action"
                    onClick={() => copyText(buildCommand, setCopyStatus)}>Copy command</button>
                  {copyStatus && <span className="lm-unbuilt-copy-status" role="status">{copyStatus}</span>}
                </div>
                <p className="lm-unbuilt-hint">Run the build command in your terminal, then select <strong>Refresh library</strong> to open the built map.</p>
              </div>}
            </>}
          </div>
        </section>
      </div>
    </div>
  </article>;
}
