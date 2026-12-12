import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { PathActionButtons } from './PathActions.jsx';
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
  onBuild,
  busy,
}) {
  const headingId = useId();
  const panelRef = useRef(null);
  const installedRef = useRef(false);
  const inFlight = useRef(false);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState('');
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
    setBuildError('');
    setCopyStatus('');
    setPathCopyStatus('');
  }, [doc?.id, doc?.sourcePath, doc?.buildVersion]);

  const title = doc?.title?.trim() || doc?.id || 'Unbuilt topic';
  const displaySourcePath = unbuiltSourceDisplayPath(doc, catalog);
  const fullSourcePath = doc?.sourcePath && catalog?.library?.path
    ? `${catalog.library.path.replace(/\/+$/u, '')}/${doc.sourcePath}`
    : displaySourcePath;
  const buildCommand = unbuiltBuildCommand(doc, catalog);
  const isShared = Boolean(catalog?.workspace?.shared);
  const zedAvailable = Boolean(catalog?.workspace?.zedAvailable);
  const canOpenSource = Boolean(!isShared && doc?.sourcePath && onOpenSource && zedAvailable);
  const unsupported = doc?.diagnostic?.code === 'TOPIC_UNSUPPORTED';
  const canBuild = !isShared && !unsupported && doc?.status === 'unbuilt' && Boolean(onBuild);
  const builtAvailable = doc?.status === 'available' && Boolean(doc?.views?.length);
  const showLocation = Boolean(location || compactHeader);
  const returnLabel = returnTo && `Return to ${returnTo.title}`;
  const sourceBack = returnTo && <button type="button" className="lm-return-source lm-return-pill"
    title={returnLabel} aria-label={returnLabel} onClick={returnTo.onReturn}>
    <ControlIcon name="back" /><span className="lm-return-label">{returnTo.title}</span>
  </button>;

  async function build() {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setBuilding(true);
    setBuildError('');
    try {
      await onBuild();
    } catch (error) {
      setBuildError(error?.code && error.code !== 'INVALID_RESPONSE'
        ? error.message : 'Could not confirm the build. Refresh the library before trying again.');
    } finally {
      inFlight.current = false;
      setBuilding(false);
    }
  }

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
              {!builtAvailable && <span className="lm-draft-pill lm-unbuilt-pill">UNBUILT</span>}
              {isDraft && <span className="lm-draft-pill">DRAFT</span>}
            </div>
            {builtAvailable ? <div className="lm-unbuilt-ready">
              <p>This topic now has a built map in the library.</p>
              <button type="button" className="lm-unbuilt-primary"
                onClick={() => onOpenBuilt?.(doc.views[0].id)}>Open built map</button>
            </div> : <>
              <p className="lm-unbuilt-summary">
                {unsupported ? doc.diagnostic.message : 'This topic has no saved map yet.'}
                {!unsupported && !canBuild && ' Local builds require a writable operator session in a registered library.'}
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
              {canBuild && <div className="lm-unbuilt-ready">
                <p>{doc.sourcePath.endsWith('.mjs')
                  ? 'Build only if you trust this module and its imports. They run with your local permissions.'
                  : 'Build this PlantUML source and open the saved map.'}</p>
                <button type="button" className="lm-unbuilt-primary" disabled={building || busy}
                  onClick={build}>Build locally</button>
                {building && <p role="status">Building and checking the map…</p>}
                {buildError && <p className="lm-unbuilt-error" role="alert">{buildError}</p>}
              </div>}
              {!isShared && doc?.existingOutputs?.length > 0 && <div className="lm-unbuilt-section">
                <h2>Existing files</h2>
                {doc.existingOutputs.map(file => <div className="lm-unbuilt-code-row" key={file}>
                  <code>{file}</code>
                  <PathActionButtons copyLabel={`Copy path to ${file}`} copyValue={`${catalog.library.path}/${file}`} />
                </div>)}
                <p className="lm-unbuilt-hint">Copy a path to open the file outside this viewer.</p>
              </div>}
              {buildCommand && <div className="lm-unbuilt-section">
                <h2>{canBuild ? 'Terminal alternative' : 'Build command'}</h2>
                <div className="lm-unbuilt-code-row">
                  <pre><code>{buildCommand}</code></pre>
                  <button type="button" className="lm-unbuilt-action"
                    onClick={() => copyText(buildCommand, setCopyStatus)}>Copy command</button>
                  {copyStatus && <span className="lm-unbuilt-copy-status" role="status">{copyStatus}</span>}
                </div>
                <p className="lm-unbuilt-hint">After a terminal build, select <strong>Refresh library</strong>, then <strong>Open built map</strong>.</p>
              </div>}
            </>}
          </div>
        </section>
      </div>
    </div>
  </article>;
}
