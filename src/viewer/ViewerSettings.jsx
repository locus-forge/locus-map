import React, { useCallback, useEffect, useRef, useState } from 'react';
import { projectBookmark } from './SavedDiagramLink.jsx';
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
  return 'Read-only tab. Open the original writable launch address to save changes.';
}

const runtimeCache = new Map();
function runtimeCacheKey(credential) {
  return `${globalThis.location?.origin ?? ''}\0${credential ?? ''}`;
}

function SharedAccess({ recovery, project, route, expired, pid, refresh }) {
  const [copied, setCopied] = useState('');
  const target = new URL('/', window.location.origin);
  if (project && !expired) {
    target.searchParams.set('project', project);
    for (const key of ['map', 'view', 'node']) {
      if (route?.[key]) target.searchParams.set(key, route[key]);
    }
  }
  // URLSearchParams percent-encodes even single quotes. Never use the raw address or fragment.
  const command = url => `locus-map view --resume '${url.href}'`;
  async function copyCommand() {
    const current = await refresh();
    if (current?.workspaceRecovery !== 'available') {
      setCopied('Cannot reach the running workspace. Check the original terminal.');
      return;
    }
    try {
      const liveTarget = current.pid === pid ? target : new URL('/', target.origin);
      await navigator.clipboard.writeText(command(liveTarget));
      setCopied('Command copied.');
    } catch { setCopied('Select the command and copy it manually.'); }
  }
  return <>
    <div className="lm-vs-head">
      <h3>{expired ? 'Workspace session expired' : 'Open all projects'}</h3>
      <span className="lm-vs-badge lm-vs-badge-ro">Read-only</span>
    </div>
    <p>This link opens one project. Open the local workspace to see your project tabs and use Zed.</p>
    {expired && <p>The previous workspace has stopped. Resume at the current workspace entry and choose your project.</p>}
    {recovery !== 'available' && <p>Recovery is unavailable on this host. Open the original private launch address from the terminal.</p>}
    {recovery === 'available' && <>
      <p>Run this command in the terminal on the computer that started Locus Map. Open the private address it prints.</p>
      <div className="lm-vs-path-row">
        <code>{command(target)}</code>
        <button type="button" onClick={copyCommand}>Copy command</button>
      </div>
      {copied && <p role="status">{copied}</p>}
    </>}
    <p className="lm-vs-note">To save changes, open the original writable launch address from the terminal.</p>
  </>;
}

export function ViewerSettings({ workspace, selectedProjectId, resumeProject, route, canWrite, onSelectProject }) {
  const cacheKey = runtimeCacheKey(workspace?.credential);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState(() => runtimeCache.get(cacheKey) ?? null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState('');
  const container = useRef(null);
  const initialPid = useRef(info?.pid);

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
        initialPid.current ??= data.pid;
        runtimeCache.set(cacheKey, data);
        setInfo(data);
        setError(null);
        return data;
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
  const shared = info?.launchMode === 'shared';
  if ((!info && !error) || (shared && !info.workspaceRecovery)) return null;
  const label = shared ? 'All projects' : 'Viewer settings';

  const isNonDefaultPort = Boolean(info && (info.launchMode !== 'workspace' || info.port !== 8181));
  const isEnvOverride = info?.config?.source === 'env-override';
  const hasUnavailableProject = Boolean(info?.projects?.some(item => !item.available));
  const showWarningDot = isEnvOverride || hasUnavailableProject;
  const triggerLabel = shared ? label : isNonDefaultPort ? `:${info.port}` : '';

  function pathActions(value, unavailable, project, target) {
    const query = project ? '?' + new URLSearchParams({ project, target }) : '';
    async function open(action) {
      const headers = { 'X-Locus-Action': action === 'reveal' ? 'open-in-file-manager' : 'open-in-zed' };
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
      onOpenZed={!unavailable && info.zedAvailable ? () => open('zed') : undefined}
      zedReason={unavailable || (!info.zedAvailable ? 'Zed unavailable.' : undefined)}
      onStatus={setCopied}
    />;
  }

  const isWritable = !shared && Boolean(info?.sessionWritable || (canWrite && !info?.serverReadOnly));

  return <div ref={container} className="lm-viewer-settings">
    <button
      type="button"
      className={triggerLabel ? 'lm-viewer-settings-trigger lm-viewer-settings-pill' : 'lm-icon-button lm-viewer-settings-trigger'}
      aria-label={label}
      title={shared ? 'Open the local workspace for project tabs and Zed' : info ? `Viewer settings (${info.host}:${info.port} · ${isWritable ? 'Writable' : 'Read-only'})` : 'Viewer settings'}
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => { setOpen(value => !value); setCopied(''); }}
    >
      {triggerLabel && <span className={shared ? 'lm-workspace-link' : 'lm-viewer-settings-port'}>{triggerLabel}</span>}
      {!shared && <ControlIcon name="settings" />}
      {showWarningDot && <span className="lm-viewer-settings-dot" aria-hidden="true" />}
    </button>
    {open && <div className="lm-viewer-settings-panel" role="dialog" aria-label={label}>
      {shared ? <SharedAccess recovery={info.workspaceRecovery} project={resumeProject} route={route}
        pid={info.pid} refresh={loadRuntime} expired={Boolean(workspace) || initialPid.current !== info.pid} /> : <>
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
                    ? <button type="button" className="lm-vs-project-switch" onClick={() => { onSelectProject(item.id); setOpen(false); }}>{item.name}</button>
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
      </>}
    </div>}
  </div>;
}
