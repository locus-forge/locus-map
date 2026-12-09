import React, { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { ControlIcon } from './ControlIcon.jsx';
import { unbuiltView } from './projectNavigation.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function collectAvailableChoices(catalog, contents) {
  const choices = [];
  const seen = new Set();
  const visit = rows => {
    for (const row of rows ?? []) {
      if ((row.available || row.unbuilt) && row.map && row.view && !seen.has(row.map)) {
        seen.add(row.map);
        choices.push({
          map: row.map,
          view: row.view,
          title: row.title || row.map,
          disambiguator: row.disambiguator || null,
          isDraft: Boolean(row.isDraft),
          unbuilt: Boolean(row.unbuilt),
          isMain: Boolean(row.isMain),
          isEntry: Boolean(catalog?.entry && catalog.entry.map === row.map && catalog.entry.view === row.view),
        });
      }
      if (row.children?.length) visit(row.children);
    }
  };
  visit(contents?.rows);
  if (!choices.length && Array.isArray(catalog?.documents)) {
    for (const doc of catalog.documents) {
      if (doc.status === 'available' && doc.views?.length && !seen.has(doc.id)) {
        seen.add(doc.id);
        choices.push({
          map: doc.id,
          view: doc.views[0].id,
          title: doc.title || doc.id,
          disambiguator: null,
          isDraft: false,
          unbuilt: false,
          isMain: false,
          isEntry: Boolean(catalog?.entry && catalog.entry.map === doc.id),
        });
      } else if (doc.status === 'unbuilt' && !seen.has(doc.id)) {
        seen.add(doc.id);
        choices.push({
          map: doc.id,
          view: unbuiltView,
          title: doc.title || doc.id,
          disambiguator: null,
          isDraft: false,
          unbuilt: true,
          isMain: false,
          isEntry: Boolean(catalog?.entry && catalog.entry.map === doc.id),
        });
      }
    }
  }
  return choices;
}

export function MissingMapScreen({
  route,
  reason = 'not-found',
  member = null,
  diagnostic = null,
  catalog,
  contents,
  active = true,
  onInstalled,
  controls,
  openFile,
  fileMessage,
  compactHeader = false,
  canBack = false,
  onBack,
  viewerSettings,
  railToggle,
  side,
  location,
  refreshing = false,
  busy = false,
  onRefresh,
  onNavigate,
}) {
  const headingId = useId();
  const panelRef = useRef(null);
  const installedRef = useRef(false);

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

  const choices = useMemo(() => collectAvailableChoices(catalog, contents), [catalog, contents]);
  const entryRoute = catalog?.entry && (catalog.entry.map !== route?.map || catalog.entry.view !== route?.view)
    ? catalog.entry
    : null;
  const entryDoc = entryRoute && catalog?.documents?.find(doc => doc.id === entryRoute.map);
  const entryLabel = entryDoc?.title?.trim() || entryRoute?.map;

  const heading = reason === 'view-not-found'
    ? 'Requested diagram view not found'
    : reason === 'unbuilt-mismatch'
      ? 'Requested map has not been built yet'
      : reason === 'unavailable'
        ? 'Requested map is unavailable'
        : 'Requested map not found';
  const pill = reason === 'unbuilt-mismatch' ? 'UNBUILT' : reason === 'unavailable' ? 'UNAVAILABLE' : 'MISSING';
  const summary = reason === 'view-not-found'
    ? 'The requested map exists in this library, but the bookmarked diagram view is no longer present.'
    : reason === 'unbuilt-mismatch'
      ? 'This topic source has not been built into a diagram yet. Open its unbuilt page for the build command or refresh after building.'
      : reason === 'unavailable'
        ? (diagnostic?.message || 'The requested map could not be admitted from this library.')
        : 'The requested map is not present in this library. It may have been moved, renamed, or deleted.';

  const showLocation = Boolean(location || compactHeader);
  const breadcrumbTitle = route?.map || 'Unavailable map';

  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label="Document title">
      <span aria-current="page" title={breadcrumbTitle}>{breadcrumbTitle}</span>
    </nav>
    <div className="lm-chain-actions" role="group" aria-label="Missing map actions">
      {canBack && <button className="lm-chain-back lm-icon-button" type="button"
        title="Back to previous diagram" aria-label="Back to previous diagram" onClick={onBack}>
        <ControlIcon name="back" />
      </button>}
      <button className="lm-icon-button" type="button" aria-label="Open chain file" title="Open chain file" onClick={openFile}>
        <ControlIcon name="open" />
      </button>
    </div>
  </>;

  return <article className="lm-view-chain lm-missing-screen"
    data-missing-map={route?.map}
    data-missing-view={route?.view || undefined}
    data-missing-node={route?.node || undefined}
    data-missing-reason={reason}>
    <header className="lm-chain-header">
      {controls}
      {!compactHeader && documentControls}
      {viewerSettings}
    </header>
    {!showLocation && fileMessage}
    <div className={showLocation ? 'lm-chain-current lm-current-with-location' : 'lm-chain-current'}>
      {showLocation && <div className="lm-document-location">{location}</div>}
      {railToggle}
      {showLocation && (compactHeader || fileMessage) && <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {fileMessage}
      </div>}
      {side}
      <div className="lm-chain-layout">
        <section ref={panelRef} tabIndex={-1} className="lm-unbuilt-panel lm-missing-panel"
          aria-labelledby={headingId} aria-hidden={!active || undefined}>
          <div className="lm-unbuilt-card lm-missing-card">
            <div className="lm-unbuilt-heading">
              <h1 id={headingId}>{heading}</h1>
              <span className="lm-draft-pill lm-missing-pill">{pill}</span>
            </div>
            <p className="lm-unbuilt-summary" role="alert">{summary}</p>
            {route?.map && <div className="lm-unbuilt-section" data-missing-address="true">
              <h2>Requested address</h2>
              <dl className="lm-missing-address">
                <dt>Map</dt>
                <dd><code>{route.map}</code></dd>
                {route.view && <>
                  <dt>View</dt>
                  <dd><code>{route.view}</code></dd>
                </>}
                {route.node && <>
                  <dt>Card</dt>
                  <dd><code>{route.node}</code></dd>
                </>}
              </dl>
            </div>}
            <div className="lm-missing-actions">
              {onRefresh && <button type="button" className="lm-unbuilt-primary"
                disabled={refreshing || busy} onClick={onRefresh}>
                {refreshing ? 'Refreshing…' : 'Refresh library'}
              </button>}
              {reason === 'view-not-found' && member?.views?.[0] && <button type="button" className="lm-unbuilt-action"
                disabled={busy} onClick={() => onNavigate?.({ map: member.id, view: member.views[0].id })}>
                Open {member.title || member.id}
              </button>}
              {reason === 'unbuilt-mismatch' && member && <button type="button" className="lm-unbuilt-action"
                disabled={busy} onClick={() => onNavigate?.({ map: member.id, view: unbuiltView })}>
                Open unbuilt topic
              </button>}
              {entryRoute && <button type="button" className="lm-unbuilt-action"
                disabled={busy} onClick={() => onNavigate?.(entryRoute)}>
                Open project entry{entryLabel ? ` (${entryLabel})` : ''}
              </button>}
            </div>
            <div className="lm-unbuilt-section">
              <h2>Available maps</h2>
              {choices.length > 0 ? <ul className="lm-missing-list" aria-label="Available maps">
                {choices.map(item => (
                  <li key={`${item.map}\0${item.view}`}>
                    <button type="button" className="lm-missing-choice" disabled={busy}
                      data-choice-map-id={item.map} data-choice-view-id={item.view}
                      onClick={() => onNavigate?.({ map: item.map, view: item.view })}>
                      <span className="lm-missing-choice-title">
                        <strong>{item.title}</strong>
                        {item.isEntry && <span className="lm-draft-pill lm-missing-entry-pill">ENTRY</span>}
                        {item.isDraft && <span className="lm-draft-pill">DRAFT</span>}
                        {item.unbuilt && <span className="lm-draft-pill lm-unbuilt-pill">UNBUILT</span>}
                      </span>
                      <code className="lm-missing-choice-path">{item.map}</code>
                    </button>
                  </li>
                ))}
              </ul> : <p className="lm-unbuilt-hint">
                No available maps were found in this library. Restore or build a map and select <strong>Refresh library</strong>.
              </p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  </article>;
}
