import React, { useCallback, useEffect, useRef, useState } from 'react';
import { editorHeaders } from '../bundle/localDocumentClient.js';
import { setLinkedDiagramPreviews, useLinkedDiagramPreviews } from './linkedDiagramPreviews.js';
import { useEditor } from './EditorPreference.jsx';
import { useHeaderMenu } from './useHeaderMenu.js';
import { buildCaption } from '../contract/provenance.js';
import { projectBookmark } from './SavedDiagramLink.jsx';
import { ControlIcon } from './ControlIcon.jsx';
import { PathActionButtons } from './PathActions.jsx';
import { LOCUS_MAP_VERSION } from './version.js';

const launchLabels = {
  workspace: 'Workspace',
  'local-library': 'Local library (--local)',
  topic: 'Topic directory',
  'single-document': 'Single document',
};

const configLabels = {
  'home-toml': 'User registry (~/.locus-map/projects.toml)',
  'explicit-file': 'Explicit registry file',
  'env-override': 'Override (LOCUS_MAP_PROJECTS_FILE)',
  defaults: 'Built-in defaults (no projects.toml found)',
  'cli-target': 'CLI target (no registry)',
};

const statusLabels = {
  available: 'Available',
  creatable: 'Create on save',
  missing: 'Missing',
  inaccessible: 'Inaccessible',
  replaced: 'Changed on disk',
};

function shortenHome(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/u, '~');
}

function accessExplanation(info, canWrite) {
  if (!info) return '';
  if (info.serverReadOnly) return 'Server started with --read-only — disk writes are disabled for all tabs.';
  if (info.sessionWritable || canWrite) return 'Operator launch session (#write active) — saves write directly to disk.';
  return 'Read-only tab. Open the original writable launch address to save changes.';
}

const runtimeCache = new Map();
function runtimeCacheKey(credential) {
  return `${globalThis.location?.origin ?? ''}\0${credential ?? ''}`;
}

export function ViewerSettings({ workspace, selectedProjectId, canWrite, onSelectProject, buildTools, buildProvenance, activeViewId, staticOnly = false }) {
  const previewLinks = useLinkedDiagramPreviews();
  const cacheKey = runtimeCacheKey(workspace?.credential);
  const { id: panelId, menu: container, trigger: triggerRef, open, close, toggle } = useHeaderMenu();
  const [info, setInfo] = useState(() => (staticOnly ? null : (runtimeCache.get(cacheKey) ?? null)));
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState('');
  const { editor, choices, select } = useEditor(info);
  const initialPid = useRef(info?.pid);

  useEffect(() => {
    setInfo(staticOnly ? null : (runtimeCache.get(cacheKey) ?? null));
    if (staticOnly) setError(null);
  }, [cacheKey, staticOnly]);

  const loadRuntime = useCallback(async (signal) => {
    if (staticOnly) return;
    try {
      const headers = {};
      if (workspace?.credential) headers['X-Locus-Workspace'] = workspace.credential;
      const response = await fetch('/api/runtime', { headers, cache: 'no-store', redirect: 'error', signal });
      if (!response.ok) return;
      const data = await response.json();
      if (data?.version === 1) {
        initialPid.current ??= data.pid;
        runtimeCache.set(cacheKey, data);
        setInfo(data);
        setError(null);
        return data;
      }
    } catch (failure) {
      if (failure?.name !== 'AbortError') setError('Runtime details are unavailable.');
    }
  }, [cacheKey, staticOnly, workspace?.credential]);

  useEffect(() => {
    if (staticOnly) return;
    const controller = new AbortController();
    loadRuntime(controller.signal);
    return () => controller.abort();
  }, [loadRuntime, staticOnly]);

  useEffect(() => {
    if (!open) return;
    const controller = staticOnly ? null : new AbortController();
    if (controller) loadRuntime(controller.signal);
    return () => controller?.abort();
  }, [open, loadRuntime, staticOnly]);

  const tools = buildProvenance?.tools ?? buildTools;
  const caption = buildCaption(tools);
  const provenanceViews = Array.isArray(buildProvenance?.views) ? buildProvenance.views : null;
  const activeView = provenanceViews?.find(item => item?.viewId === activeViewId) ?? provenanceViews?.[0] ?? null;
  const runningVersion = info?.appVersion || LOCUS_MAP_VERSION;
  if (!info && !error && !runningVersion && !caption) return null;
  const expired = info && initialPid.current !== info.pid;
  const label = 'Viewer settings';
  const isNonDefaultPort = Boolean(info && (info.launchMode !== 'workspace' || info.port !== 8181));
  const isEnvOverride = info?.config?.source === 'env-override';
  const hasUnavailableProject = Boolean(info?.projects?.some(item => !item.available));
  const showWarningDot = isEnvOverride || hasUnavailableProject;
  const triggerLabel = isNonDefaultPort ? `:${info.port}` : '';

  function pathActions(value, unavailable, project, target) {
    const query = project ? '?' + new URLSearchParams({ project, target }) : '';
    async function open(action, id) {
      const headers = action === 'reveal' ? { 'X-Locus-Action': 'open-in-file-manager' } : editorHeaders(id);
      if (workspace?.credential) headers['X-Locus-Workspace'] = workspace.credential;
      const response = await fetch('/api/runtime/' + action + query, { method: 'POST', headers, cache: 'no-store', redirect: 'error' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || 'Could not open the requested location.');
      }
    }
    return <PathActionButtons
      copyValue={value} kind={project ? 'directory' : 'file'} fileManagerName={info.fileManagerName}
      onReveal={!unavailable && info.fileManagerAvailable ? () => open('reveal') : undefined}
      revealReason={unavailable || (!info.fileManagerAvailable ? 'File manager unavailable.' : undefined)}
      editor={editor}
      onOpenEditor={!unavailable && editor ? id => open('editor', id) : undefined}
      editorReason={unavailable || (!editor ? 'No editor found.' : undefined)}
      onStatus={setCopied}
    />;
  }

  const isWritable = !expired && Boolean(info?.sessionWritable || (canWrite && !info?.serverReadOnly));

  return <div ref={container} className="lm-viewer-settings">
    <button
      ref={triggerRef}
      type="button"
      className={triggerLabel ? 'lm-viewer-settings-trigger lm-viewer-settings-pill' : 'lm-icon-button lm-viewer-settings-trigger'}
      aria-label={label}
      title={info ? `Viewer settings (${info.host}:${info.port} · ${isWritable ? 'Writable' : 'Read-only'})` : 'Viewer settings'}
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      aria-haspopup="dialog"
      onClick={() => { toggle(); setCopied(''); }}
    >
      {triggerLabel && <span className="lm-viewer-settings-port">{triggerLabel}</span>}
      <ControlIcon name="settings" />
      {showWarningDot && <span className="lm-viewer-settings-dot" aria-hidden="true" />}
    </button>
    {open && <div id={panelId} className="lm-viewer-settings-panel" role="dialog" aria-label={label}>
      <div className="lm-vs-head">
        <h3>Viewer settings</h3>
        {info && <span className={isWritable ? 'lm-vs-badge lm-vs-badge-write' : 'lm-vs-badge lm-vs-badge-ro'}>
          {isWritable ? 'Writable' : 'Read-only'}
        </span>}
      </div>
      {expired && <p role="status">The viewer restarted. <a href="/">Open the current workspace</a> or reopen your bookmark.</p>}
      {error && <p className="lm-vs-error" role="status">{error}</p>}
      {info ? (
        <section className="lm-vs-section" aria-label="Runtime and access">
          <h4>Runtime &amp; Access</h4>
          <dl className="lm-vs-grid">
            {runningVersion && <>
              <dt>Version</dt>
              <dd><code className="lm-viewer-version">v{runningVersion}</code></dd>
            </>}
            {info.editors && select && <>
              <dt><label htmlFor={panelId + '-editor'}>Open in</label></dt>
              <dd>
                <select id={panelId + '-editor'} className="lm-vs-editor" value={editor?.id ?? ''}
                  disabled={!editor || expired} onChange={event => select(event.target.value)}>
                  {!editor && <option value="">No editor found</option>}
                  {choices.map(item => <option key={item.id} value={item.id} disabled={!item.available}>
                    {item.name}{!item.available && ' (not found)'}
                  </option>)}
                </select>
                {!editor && <div className="lm-vs-note">Install an editor or add its launcher to PATH, then restart the viewer.</div>}
              </dd>
            </>}
            <dt>Server</dt>
            <dd><code>{info.host}:{info.port}</code> <span className="lm-vs-muted">PID {info.pid}</span></dd>
            <dt>Launch</dt>
            <dd>{launchLabels[info.launchMode] ?? info.launchMode}</dd>
            <dt>Server mode</dt>
            <dd>{info.serverReadOnly ? 'Read-only (--read-only)' : 'Writable'}</dd>
            <dt>This tab</dt>
            <dd>{accessExplanation(info, isWritable)}</dd>
          </dl>
        </section>
      ) : runningVersion && (
        <section className="lm-vs-section" aria-label="Viewer version">
          <h4>Viewer</h4>
          <dl className="lm-vs-grid">
            <dt>Version</dt>
            <dd><code className="lm-viewer-version">v{runningVersion}</code></dd>
          </dl>
        </section>
      )}
      <div className="lm-vs-section">
        <label className="lm-vs-preview-links">
          <input type="checkbox" checked={previewLinks} onChange={event => setLinkedDiagramPreviews(event.target.checked)} />
          Preview linked diagrams
        </label>
        <div className="lm-vs-note">On cards without attachments, show the linked diagram on click.</div>
      </div>
      {caption && <section className="lm-vs-section lm-build-provenance" aria-label="Document build versions">
        <h4>Document build versions</h4>
        <dl className="lm-vs-grid">
          <dt>Locus Map</dt>
          <dd><code>{tools.locusMap}</code></dd>
          <dt>Locus Draw</dt>
          <dd><code>{tools.locusDraw}</code></dd>
          {activeView?.diagramType && <>
            <dt>Diagram type</dt>
            <dd><code>{activeView.diagramType}</code></dd>
          </>}
          {activeView?.requestedProfile && activeView.requestedProfile !== activeView.presentationProfile && <>
            <dt>Profile</dt>
            <dd>{activeView.presentationProfile
              ? <><code>{activeView.presentationProfile}</code> <span className="lm-vs-muted">(requested <code>{activeView.requestedProfile}</code>)</span></>
              : <code>{activeView.requestedProfile}</code>}</dd>
          </>}
          {activeView?.style && <>
            <dt>Style</dt>
            <dd><code>{activeView.style}{activeView.handwrittenCardFill ? ` (${activeView.handwrittenCardFill})` : ''}</code></dd>
          </>}
        </dl>
      </section>}
      {info && <>
        <section className="lm-vs-section" aria-label="Configuration source">
          <h4>Configuration</h4>
          <div className="lm-vs-config-source">
            <span>{configLabels[info.config?.source] ?? info.config?.source}</span>
            {isEnvOverride && <span className="lm-vs-badge lm-vs-badge-warn">Override</span>}
          </div>
          {info.config?.path && <div className="lm-vs-path-row">
            <code title={info.config.path}>{shortenHome(info.config.path)}{!info.config.exists ? ' (not created)' : ''}</code>
            {pathActions(info.config.path, !info.config.exists && 'Configuration file not created yet.')}
          </div>}
          {info.target && <div className="lm-vs-path-row">
            <code title={info.target}>{shortenHome(info.target)}</code>
            <PathActionButtons copyValue={info.target} onStatus={setCopied} />
          </div>}
          {info.sourceRoot && <div className="lm-vs-path-row">
            <span className="lm-vs-note">Source root:</span>
            <code title={info.sourceRoot}>{shortenHome(info.sourceRoot)}</code>
            <PathActionButtons copyValue={info.sourceRoot} onStatus={setCopied} />
          </div>}
          {copied && <p className="lm-vs-note" role="status">{copied}</p>}
          {info.launchMode === 'workspace' && <p className="lm-vs-note">Restart the viewer after editing <code>projects.toml</code>. Use Refresh library for new maps or drafts.</p>}
        </section>

        {info.projects.length > 0 && <section className="lm-vs-section" aria-label="Registered projects">
          <h4>Registered projects ({info.projects.length})</h4>
          <ul className="lm-vs-projects">
            {info.projects.map(item => {
              const current = item.id === selectedProjectId;
              const statusText = statusLabels[item.folderStatus] ?? (item.available ? 'Available' : 'Unavailable');
              return <li key={item.id} className={current ? 'lm-vs-project lm-vs-project-current' : 'lm-vs-project'}>
                <div className="lm-vs-project-head">
                  {onSelectProject && !current
                    ? <button type="button" className="lm-vs-project-switch" onClick={() => { onSelectProject(item.id); close(); }}>{item.name}</button>
                    : <strong>{item.name}</strong>}
                  {current && <span className="lm-vs-current-tag">Current</span>}
                  {item.tab && <PathActionButtons copyValue={projectBookmark(window.location.origin, item.tab).href}
                    copyLabel={`Copy project link for ${item.name}`}
                    onStatus={msg => setCopied(msg === 'Path copied.' ? 'Project link copied.' : msg)} />}
                  <span className={`lm-vs-status lm-vs-status-${item.available ? 'ok' : 'bad'}`}>{statusText}</span>
                </div>
                <div className="lm-vs-project-paths">
                  <span className="lm-vs-project-path" title={item.folder}>
                    folder: <code>{shortenHome(item.folder)}</code>
                    {pathActions(item.folder, item.folderStatus !== 'available' && statusText, item.id, 'folder')}
                  </span>
                  {item.sourceRoot && <span className="lm-vs-project-path" title={item.sourceRoot}>
                    source_root: <code>{shortenHome(item.sourceRoot)}</code>
                    {pathActions(item.sourceRoot, item.sourceStatus !== 'available' && (statusLabels[item.sourceStatus] || 'Unavailable'), item.id, 'source')}
                  </span>}
                </div>
              </li>;
            })}
          </ul>
        </section>}
      </>}
    </div>}
  </div>;
}
