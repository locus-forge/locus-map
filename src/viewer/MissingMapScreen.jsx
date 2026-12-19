import React, { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { ProjectTabs } from './ProjectTabs.jsx';
import { ViewerHeader } from './ViewerHeader.jsx';
import { ViewerSettings } from './ViewerSettings.jsx';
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
  libraryWarnings,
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
  const folder = reason === 'not-found' && route?.map?.replace(/\/$/u, '');
  const inFolder = folder ? choices.filter(item => item.map.startsWith(folder + '/')) : [];
  const entryRoute = catalog?.entry && (catalog.entry.map !== route?.map || catalog.entry.view !== route?.view)
    ? catalog.entry
    : null;
  const entryDoc = entryRoute && catalog?.documents?.find(doc => doc.id === entryRoute.map);
  const entryLabel = entryDoc?.title?.trim() || entryRoute?.map;

  const heading = inFolder.length ? 'Choose a map in this folder' : reason === 'view-not-found'
    ? 'Requested diagram view not found'
    : reason === 'unbuilt-mismatch'
      ? 'Requested map has not been built yet'
      : reason === 'unavailable'
        ? 'Requested map is unavailable'
        : 'Requested map not found';
  const pill = inFolder.length ? 'FOLDER' : reason === 'unbuilt-mismatch' ? 'UNBUILT' : reason === 'unavailable' ? 'UNAVAILABLE' : 'MISSING';
  const summary = inFolder.length ? 'This address names a folder. Open a page below or browse the full library in Contents.' : reason === 'view-not-found'
    ? 'The requested map exists in this library, but the bookmarked diagram view is no longer present.'
    : reason === 'unbuilt-mismatch'
      ? 'This topic source has not been built into a diagram yet. Open its unbuilt page for source details and available actions, or refresh the library.'
      : reason === 'unavailable'
        ? (diagnostic?.message || 'The requested map could not be admitted from this library.')
        : 'The requested map is not present in this library. It may have been moved, renamed, or deleted.';

  const showLocation = Boolean(location || compactHeader);
  const breadcrumbTitle = route?.map || 'Unavailable map';

  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label="Document title">
      <span aria-current="page" title={breadcrumbTitle}>{breadcrumbTitle}</span>
    </nav>
    {libraryWarnings}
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
    <ViewerHeader>
      {controls}
      {!compactHeader && documentControls}
      {viewerSettings}
    </ViewerHeader>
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
                {(inFolder.length ? inFolder : choices).map(item => (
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

export function MissingProjectScreen({
  missingProject,
  projects,
  defaultProject = null,
  onOpenProject,
}) {
  const headingId = useId();
  const tab = missingProject?.tab ?? null;
  const conflicting = Boolean(missingProject?.conflicting);
  const map = missingProject?.map ?? null;
  const view = missingProject?.view ?? null;
  const node = missingProject?.node ?? null;
  const hasAddress = Boolean(tab || map || view || node);
  const defaultName = defaultProject?.name || 'default project';
  const heading = conflicting ? 'Conflicting project address' : 'Requested project tab not found';
  const pill = conflicting ? 'UNAVAILABLE' : 'MISSING';
  const summary = conflicting
    ? 'This address combines a project tab with another project or document selector. Another project was not opened automatically.'
    : tab
      ? 'The requested project tab is not registered in this viewer. Another project was not opened automatically.'
      : 'The requested project tab address is invalid or not registered in this viewer.';

  return <article className="lm-view-chain lm-missing-screen"
    data-missing-project-tab={tab || undefined}
    data-missing-map={map || undefined}
    data-missing-view={view || undefined}
    data-missing-node={node || undefined}
    data-missing-reason={conflicting ? 'conflicting-selector' : 'project-not-found'}>
    <ViewerHeader>
      <ProjectTabs projects={projects} onSelect={onOpenProject} />
      <nav className="lm-chain-breadcrumb" aria-label="Document title">
        <span aria-current="page" title={tab || 'Unavailable project'}>
          {tab ? `Project "${tab}"` : 'Unavailable project'}
        </span>
      </nav>
      <ViewerSettings onSelectProject={onOpenProject} />
    </ViewerHeader>
    <div className="lm-chain-current">
      <div className="lm-chain-layout">
        <section tabIndex={-1} className="lm-unbuilt-panel lm-missing-panel" aria-labelledby={headingId}>
          <div className="lm-unbuilt-card lm-missing-card">
            <div className="lm-unbuilt-heading">
              <h1 id={headingId}>{heading}</h1>
              <span className="lm-draft-pill lm-missing-pill">{pill}</span>
            </div>
            <p className="lm-unbuilt-summary" role="alert">{summary}</p>
            {hasAddress && <div className="lm-unbuilt-section" data-missing-address="true">
              <h2>Requested address</h2>
              <dl className="lm-missing-address">
                {tab && <>
                  <dt>Project</dt>
                  <dd><code>{tab}</code></dd>
                </>}
                {map && <>
                  <dt>Map</dt>
                  <dd><code>{map}</code></dd>
                </>}
                {view && <>
                  <dt>View</dt>
                  <dd><code>{view}</code></dd>
                </>}
                {node && <>
                  <dt>Card</dt>
                  <dd><code>{node}</code></dd>
                </>}
              </dl>
            </div>}
            <div className="lm-missing-actions">
              {defaultProject?.id && <button type="button" className="lm-unbuilt-primary"
                onClick={() => onOpenProject?.(defaultProject.id)}>
                Open {defaultName}
              </button>}
            </div>
            {defaultProject?.id && <div className="lm-unbuilt-section">
              <h2>Available project</h2>
              <ul className="lm-missing-list" aria-label="Available projects">
                <li>
                  <button type="button" className="lm-missing-choice"
                    data-choice-project-id={defaultProject.id}
                    onClick={() => onOpenProject?.(defaultProject.id)}>
                    <span className="lm-missing-choice-title">
                      <strong>{defaultName}</strong>
                      <span className="lm-draft-pill lm-missing-entry-pill">DEFAULT</span>
                    </span>
                    <code className="lm-missing-choice-path">/?project={defaultProject.id}</code>
                  </button>
                </li>
              </ul>
            </div>}
          </div>
        </section>
      </div>
    </div>
  </article>;
}
