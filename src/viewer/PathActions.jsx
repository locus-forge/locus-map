import React, { useEffect, useRef, useState } from 'react';

export function defaultFileManagerName() {
  if (typeof navigator === 'undefined') return 'File Manager';
  const platform = `${navigator.userAgentData?.platform ?? ''} ${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  if (/mac|darwin/iu.test(platform)) return 'Finder';
  if (/win/iu.test(platform)) return 'Explorer';
  return 'File Manager';
}

function normalizePath(value) {
  return typeof value === 'string' ? value.replace(/\\/gu, '/').replace(/\/+$/u, '') : '';
}

export function projectRelativePath({ projectPath, documentPath, libraryPath, libraryFolder, relativePath }) {
  const root = normalizePath(projectPath);
  const full = normalizePath(documentPath);
  if (root && full) {
    const prefix = root + '/';
    if (full.startsWith(prefix)) return full.slice(prefix.length);
  }
  const lib = normalizePath(libraryPath);
  const rel = typeof relativePath === 'string' ? relativePath.replace(/^\/+/u, '') : '';
  if (rel) {
    if (root && lib && lib.startsWith(root + '/')) {
      const libPrefix = lib.slice(root.length + 1);
      return `${libPrefix}/${rel}`;
    }
    if (root && lib && lib === root) return rel;
    const folder = typeof libraryFolder === 'string' && libraryFolder.trim() ? libraryFolder.trim().replace(/^\/+|\/+$/gu, '') : '';
    if (folder && !rel.startsWith(`${folder}/`)) return `${folder}/${rel}`;
    return rel;
  }
  return '';
}

export function copyableLocationPath({ projectPath, documentPath, libraryPath, libraryFolder, relativePath }) {
  const root = normalizePath(projectPath);
  const full = typeof documentPath === 'string' ? documentPath.trim() : '';
  const fullNormalized = normalizePath(full);
  if (root && fullNormalized && fullNormalized.startsWith(root + '/')) {
    return fullNormalized.slice(root.length + 1);
  }
  const libRaw = typeof libraryPath === 'string' ? libraryPath.trim().replace(/[\\/]+$/u, '') : '';
  const lib = normalizePath(libRaw);
  const rel = typeof relativePath === 'string' ? relativePath.replace(/^\/+/u, '') : '';
  if (rel) {
    if (root && lib && lib.startsWith(root + '/')) {
      return `${lib.slice(root.length + 1)}/${rel}`;
    }
    if (root && lib && lib === root) return rel;
    // External library (outside workspace.projectPath): copy the real host path rather than a synthetic path.
    if (full) return full;
    if (libRaw) return `${libRaw}/${rel}`;
    // Shared/public view with host paths omitted: copy the portable library-relative path.
    return projectRelativePath({ libraryFolder, relativePath: rel });
  }
  if (full) return full;
  return '';
}

export function ActionIcon({ name }) {
  switch (name) {
    case 'copy':
      return <svg className="lm-file-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <rect x="9" y="9" width="11" height="11" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>;
    case 'copied':
      return <svg className="lm-file-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M5 13l4 4L19 7" />
      </svg>;
    case 'finder':
      return <svg className="lm-file-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M3 7V5a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
      </svg>;
    case 'zed':
      return <svg className="lm-file-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M8.5 8.5h7l-7 7h7" />
      </svg>;
    case 'browser':
      return <svg className="lm-file-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" />
        <path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
      </svg>;
    default:
      return null;
  }
}

export function PathActionButtons({
  copyValue,
  copyLabel = 'Copy path',
  onReveal,
  revealDisabled = false,
  revealReason,
  revealLabel,
  fileManagerName,
  kind = 'file',
  onOpenZed,
  zedDisabled = false,
  zedReason,
  zedLabel = 'Open in Zed',
  zedAfterCopy = false,
  browserHref,
  showBrowser = false,
  browserLabel = 'Open in browser',
  browserTooltip = 'Open in browser',
  browserReason,
  onStatus,
  className,
  showTooltips = true,
  onActionHover,
}) {
  const [copyState, setCopyState] = useState('idle');
  const [busy, setBusy] = useState(null);
  const copyTimer = useRef(null);
  const copyRequest = useRef(0);
  const copyLabelRef = useRef(copyLabel);
  copyLabelRef.current = copyLabel;
  const onActionHoverRef = useRef(onActionHover);
  onActionHoverRef.current = onActionHover;
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  useEffect(() => {
    copyRequest.current++;
    setCopyState('idle');
    if (copyTimer.current) { clearTimeout(copyTimer.current); copyTimer.current = null; }
    onActionHoverRef.current?.('copy', copyLabelRef.current, undefined, { ifCurrent: true });
  }, [copyValue]);

  const manager = fileManagerName || defaultFileManagerName();
  const effectiveRevealLabel = revealLabel || (kind === 'directory' ? `Open in ${manager}` : `Reveal in ${manager}`);
  const copyNotice = copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Select and copy manually' : '';
  const copyTooltip = copyNotice || copyLabel;

  const scheduleCopyReset = delayMs => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => {
      setCopyState('idle');
      copyTimer.current = null;
      onActionHoverRef.current?.('copy', copyLabelRef.current, undefined, { ifCurrent: true });
    }, delayMs);
  };

  const handleCopy = async () => {
    if (!copyValue) return;
    const req = ++copyRequest.current;
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(copyValue);
      if (copyRequest.current !== req) return;
      setCopyState('copied');
      onStatus?.('Path copied.');
      onActionHover?.('copy', 'Copied');
      scheduleCopyReset(1600);
    } catch {
      if (copyRequest.current !== req) return;
      setCopyState('failed');
      onStatus?.('Select the path and copy it manually.');
      onActionHover?.('copy', 'Select and copy manually');
      scheduleCopyReset(2400);
    }
  };

  const runAction = async (key, fn) => {
    if (!fn || busy) return;
    setBusy(key);
    onStatus?.('');
    try { await fn(); }
    catch (error) { onStatus?.(error?.message || 'Action failed.'); }
    finally { setBusy(null); }
  };

  const revealUnavailable = Boolean(revealDisabled || !onReveal || busy);
  const zedUnavailable = Boolean(zedDisabled || !onOpenZed || busy);
  const hasReveal = Boolean(onReveal || revealReason);
  const hasZed = Boolean(onOpenZed || zedReason);
  const hasBrowser = Boolean(browserHref || showBrowser);

  const zedButton = hasZed && <button
    type="button"
    className="lm-file-action"
    data-path-action="zed"
    aria-label={zedLabel}
    aria-description={zedReason || undefined}
    aria-disabled={zedUnavailable || undefined}
    title={!showTooltips ? [zedLabel, zedReason].filter(Boolean).join(' — ') : undefined}
    onMouseEnter={() => onActionHover?.('zed', zedLabel, zedReason)}
    onFocus={() => onActionHover?.('zed', zedLabel, zedReason)}
    onClick={() => { if (!zedUnavailable) runAction('zed', onOpenZed); }}
  >
    <ActionIcon name="zed" />
    {showTooltips && <span className="lm-file-action-tip" aria-hidden="true">{zedReason ? `${zedLabel} (${zedReason})` : zedLabel}</span>}
  </button>;

  return <span className={className ? `lm-file-actions ${className}` : 'lm-file-actions'}>
    {copyValue && <button
      type="button"
      className={copyState === 'copied' ? 'lm-file-action lm-file-action-copied' : 'lm-file-action'}
      data-path-action="copy"
      aria-label={copyLabel}
      title={!showTooltips ? copyTooltip : undefined}
      onMouseEnter={() => onActionHover?.('copy', copyTooltip)}
      onFocus={() => onActionHover?.('copy', copyTooltip)}
      onClick={handleCopy}
    >
      <ActionIcon name={copyState === 'copied' ? 'copied' : 'copy'} />
      {showTooltips && <span className="lm-file-action-tip" aria-hidden="true">{copyTooltip}</span>}
    </button>}
    {zedAfterCopy && zedButton}
    {hasReveal && <button
      type="button"
      className="lm-file-action"
      data-path-action="reveal"
      aria-label={effectiveRevealLabel}
      aria-description={revealReason || undefined}
      aria-disabled={revealUnavailable || undefined}
      title={!showTooltips ? [effectiveRevealLabel, revealReason].filter(Boolean).join(' — ') : undefined}
      onMouseEnter={() => onActionHover?.('reveal', effectiveRevealLabel, revealReason)}
      onFocus={() => onActionHover?.('reveal', effectiveRevealLabel, revealReason)}
      onClick={() => { if (!revealUnavailable) runAction('reveal', onReveal); }}
    >
      <ActionIcon name="finder" />
      {showTooltips && <span className="lm-file-action-tip" aria-hidden="true">{revealReason ? `${effectiveRevealLabel} (${revealReason})` : effectiveRevealLabel}</span>}
    </button>}
    {!zedAfterCopy && zedButton}
    {hasBrowser && (browserHref
      ? <a
        className="lm-file-action"
        data-path-action="browser"
        href={browserHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={browserLabel}
        title={!showTooltips ? browserTooltip : undefined}
        onMouseEnter={() => onActionHover?.('browser', browserTooltip)}
        onFocus={() => onActionHover?.('browser', browserTooltip)}
      >
        <ActionIcon name="browser" />
        {showTooltips && <span className="lm-file-action-tip" aria-hidden="true">{browserTooltip}</span>}
      </a>
      : <button
        type="button"
        className="lm-file-action"
        data-path-action="browser"
        aria-label={browserLabel}
        aria-description={browserReason || undefined}
        aria-disabled="true"
        title={!showTooltips ? [browserTooltip, browserReason].filter(Boolean).join(' — ') : undefined}
        onMouseEnter={() => onActionHover?.('browser', browserTooltip, browserReason)}
        onFocus={() => onActionHover?.('browser', browserTooltip, browserReason)}
      >
        <ActionIcon name="browser" />
        {showTooltips && <span className="lm-file-action-tip" aria-hidden="true">{browserReason ? `${browserTooltip} (${browserReason})` : browserTooltip}</span>}
      </button>)}
  </span>;
}
