import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';
import { PathActionButtons } from './PathActions.jsx';
import { LOCUS_MAP_VERSION } from './version.js';

const launchLabels = {
  workspace: 'Workspace',
  'local-library': 'Local library (--local)',
  topic: 'Topic directory',
  'single-document': 'Single document',
  shared: 'Shared link',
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
  if (info.launchMode === 'shared') return 'Shared read-only diagram link — disk writes and workspace controls are disabled.';
  return 'Read-only tab (opened via /?cwd=, shared link, or page reload). Server allows writes on the original launch URL.';
}

const runtimeCache = new Map();
function runtimeCacheKey(credential) {
  return `${globalThis.location?.origin ?? ''}\0${credential ?? ''}`;
}

export function ViewerSettings({ workspace, selectedProjectId, canWrite, onSelectProject }) {
  const cacheKey = runtimeCacheKey(workspace?.credential);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState(() => runtimeCache.get(cacheKey) ?? null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState('');
  const [zedMessage, setZedMessage] = useState('');
  const container = useRef(null);

  useEffect(() => {
    setInfo(runtimeCache.get(cacheKey) ?? null);
  }, [cacheKey]);

  const loadRuntime = useCallback(async (signal) => {
    try {
      const headers = {};
      if (workspace?.credential) headers['X-Locus-Workspace'] = workspace.credential;
      const response = await fetch('/api/runtime', { headers, cache: 'no-store', redirect: 'error', signal });
      if (!response.ok) return;
      const data = await response.json();
      if (data?.version === 1) {
        runtimeCache.set(cacheKey, data);
        setInfo(data);
        setError(null);
      }
    } catch (failure) {
      if (failure?.name !== 'AbortError') setError('Runtime details are unavailable.');
    }
  }, [cacheKey, workspace?.credential]);

  useEffect(() => {
    const controller = new AbortController();
    loadRuntime(controller.signal);
    return () => controller.abort();
  }, [loadRuntime]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    loadRuntime(controller.signal);
    const onKeyDown = event => { if (event.key === 'Escape') setOpen(false); };
    const onPointerDown = event => {
      if (container.current && !container.current.contains(event.target)) setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      controller.abort();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, loadRuntime]);

  // Wait for runtime metadata before rendering so shared single-diagram links never flash operator controls.
  if ((!info && !error) || info?.launchMode === 'shared') return null;

  const isNonDefaultPort = Boolean(info && (info.launchMode !== 'workspace' || info.port !== 8181));
  const isEnvOverride = info?.config?.source === 'env-override';
  const hasUnavailableProject = Boolean(info?.projects?.some(item => !item.available));
  const showWarningDot = isEnvOverride || hasUnavailableProject;
  const triggerLabel = isNonDefaultPort ? `:${info.port}` : '';

  async function openConfigInZed() {
    setZedMessage('');
    try {
      const headers = { 'X-Locus-Action': 'open-in-zed' };
      if (workspace?.credential) headers['X-Locus-Workspace'] = workspace.credential;
      const response = await fetch('/api/runtime/zed', { method: 'POST', headers, cache: 'no-store', redirect: 'error' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setZedMessage(body.message || 'Could not open configuration in Zed.');
    } catch {
      setZedMessage('Could not open configuration in Zed.');
    }
  }

  async function revealConfigInFileManager() {
    setZedMessage('');
    try {
      const headers = { 'X-Locus-Action': 'open-in-file-manager' };
      if (workspace?.credential) headers['X-Locus-Workspace'] = workspace.credential;
      const response = await fetch('/api/runtime/reveal', { method: 'POST', headers, cache: 'no-store', redirect: 'error' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setZedMessage(body.message || 'Could not open configuration folder.');
    } catch {
      setZedMessage('Could not open configuration folder.');
    }
  }

  const isWritable = Boolean(info?.sessionWritable || (canWrite && !info?.serverReadOnly));

  return <div ref={container} className="lm-viewer-settings">
    <button
      type="button"
      className={triggerLabel ? 'lm-viewer-settings-trigger lm-viewer-settings-pill' : 'lm-icon-button lm-viewer-settings-trigger'}
      aria-label="Viewer settings"
      title={info ? `Viewer settings (${info.host}:${info.port} · ${isWritable ? 'Writable' : 'Read-only'})` : 'Viewer settings'}
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => { setOpen(value => !value); setCopied(''); setZedMessage(''); }}
    >
      {triggerLabel && <span className="lm-viewer-settings-port">{triggerLabel}</span>}
      <ControlIcon name="settings" />
      {showWarningDot && <span className="lm-viewer-settings-dot" aria-hidden="true" />}
    </button>
    {open && <div className="lm-viewer-settings-panel" role="dialog" aria-label="Viewer settings">
      <div className="lm-vs-head">
        <h3>Viewer settings</h3>
        {info && <span className={isWritable ? 'lm-vs-badge lm-vs-badge-write' : 'lm-vs-badge lm-vs-badge-ro'}>
          {isWritable ? 'Writable' : 'Read-only'}
        </span>}
      </div>
      {error && <p className="lm-vs-error" role="status">{error}</p>}
      {info && <>
        <section className="lm-vs-section" aria-label="Runtime and access">
          <h4>Runtime &amp; Access</h4>
          <dl className="lm-vs-grid">
            {(info.appVersion || LOCUS_MAP_VERSION) && <>
              <dt>Version</dt>
              <dd><code>v{info.appVersion || LOCUS_MAP_VERSION}</code></dd>
            </>}
            <dt>Server</dt>
            <dd><code>{info.host}:{info.port}</code> <span className="lm-vs-muted">PID {info.pid}</span></dd>
            <dt>Launch</dt>
            <dd>{launchLabels[info.launchMode] ?? info.launchMode}</dd>
            <dt>Server mode</dt>
            <dd>{info.serverReadOnly ? 'Read-only (--read-only)' : 'Writable'}</dd>
            <dt>This tab</dt>
            <dd>{accessExplanation(info, canWrite)}</dd>
          </dl>
        </section>

        <section className="lm-vs-section" aria-label="Configuration source">
          <h4>Configuration</h4>
          <div className="lm-vs-config-source">
            <span>{configLabels[info.config?.source] ?? info.config?.source}</span>
            {isEnvOverride && <span className="lm-vs-badge lm-vs-badge-warn">Override</span>}
          </div>
          {info.config?.path && <div className="lm-vs-path-row">
            <code title={info.config.path}>{shortenHome(info.config.path)}{!info.config.exists ? ' (not created)' : ''}</code>
            <PathActionButtons
              copyValue={info.config.path}
              fileManagerName={info.fileManagerName}
              onReveal={info.config.exists && info.fileManagerAvailable ? revealConfigInFileManager : undefined}
              revealDisabled={!info.config.exists || !info.fileManagerAvailable}
              revealReason={!info.config.exists ? 'Configuration file not created yet.' : (!info.fileManagerAvailable ? 'File manager unavailable.' : undefined)}
              onOpenZed={info.config.exists && info.zedAvailable ? openConfigInZed : undefined}
              zedDisabled={!info.config.exists || !info.zedAvailable}
              zedReason={!info.config.exists ? 'Configuration file not created yet.' : (!info.zedAvailable ? 'Zed unavailable.' : undefined)}
              onStatus={msg => setCopied(msg === 'Path copied.' ? 'Copied' : msg)}
            />
          </div>}
          {info.target && <div className="lm-vs-path-row">
            <code title={info.target}>{shortenHome(info.target)}</code>
            <PathActionButtons copyValue={info.target} onStatus={msg => setCopied(msg === 'Path copied.' ? 'Copied' : msg)} />
          </div>}
          {info.sourceRoot && <div className="lm-vs-path-row">
            <span className="lm-vs-note">Source root:</span>
            <code title={info.sourceRoot}>{shortenHome(info.sourceRoot)}</code>
            <PathActionButtons copyValue={info.sourceRoot} onStatus={msg => setCopied(msg === 'Path copied.' ? 'Copied' : msg)} />
          </div>}
          {copied && copied !== 'Copied' && <p className="lm-vs-note" role="status">{copied}</p>}
          {zedMessage && <p className="lm-vs-error" role="status">{zedMessage}</p>}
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
                    ? <button type="button" className="lm-vs-project-switch" onClick={() => { onSelectProject(item.id); setOpen(false); }}>{item.name}</button>
                    : <strong>{item.name}</strong>}
                  {current && <span className="lm-vs-current-tag">Current</span>}
                  <span className={`lm-vs-status lm-vs-status-${item.available ? 'ok' : 'bad'}`}>{statusText}</span>
                </div>
                <div className="lm-vs-project-paths">
                  <span className="lm-vs-project-path" title={item.folder}>folder: <code>{shortenHome(item.folder)}</code> <PathActionButtons copyValue={item.folder} onStatus={msg => setCopied(msg === 'Path copied.' ? 'Copied' : msg)} /></span>
                  {item.sourceRoot && <span className="lm-vs-project-path" title={item.sourceRoot}>source: <code>{shortenHome(item.sourceRoot)}</code> <PathActionButtons copyValue={item.sourceRoot} onStatus={msg => setCopied(msg === 'Path copied.' ? 'Copied' : msg)} /></span>}
                </div>
              </li>;
            })}
          </ul>
        </section>}
      </>}
    </div>}
  </div>;
}
