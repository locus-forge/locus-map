import { destinationTitle, mapNavigationLinks, pageKey } from './projectNavigation.js';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

export function ProjectRail({ id, catalog, contents, route, origin, active = true, onNavigate, collapsedGroups, onToggleGroup, onExpandAll, width, onResize, railScroll }) {
  const members = useMemo(() => new Map(catalog?.documents.map(doc => [doc.id, doc])), [catalog]);
  const rail = useRef(null);
  const drag = useRef(null);
  const [maximum, setMaximum] = useState(720);
  useLayoutEffect(() => {
    const parent = rail.current.parentElement;
    const measure = () => setMaximum(Math.max(1, Math.min(720, parent.clientWidth - Math.min(320, parent.clientWidth / 2))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  const minimum = Math.min(160, maximum);
  const resize = value => onResize(Math.max(minimum, Math.min(maximum, value)));
  const nav = useRef(null);
  const [hint, setHint] = useState(null);
  const [offscreen, setOffscreen] = useState(false);
  const current = route && contents.destination(route);
  const pages = useMemo(() => [...contents.rowByKey.values()], [contents]);
  const position = pages.indexOf(current?.item);
  const links = mapNavigationLinks(catalog, route, origin);
  const ancestorKeys = current?.ancestors ?? [];
  const hiddenBy = ancestorKeys.find(key => collapsedGroups.has(key));
  const reveal = () => {
    const viewport = nav.current;
    const row = viewport?.querySelector('[data-current-row]');
    if (!row) return;
    const bounds = viewport.getBoundingClientRect(), target = row.getBoundingClientRect();
    if (target.top < bounds.top) viewport.scrollTop += target.top - bounds.top;
    else if (target.bottom > bounds.bottom) viewport.scrollTop += target.bottom - bounds.bottom;
  };
  // A newly committed editor has a different DOM slot. Restore the old rail
  // position before paint and move only as far as its new destination requires.
  useLayoutEffect(() => {
    if (active) nav.current.scrollTop = railScroll.current;
  }, [active, railScroll]);
  useLayoutEffect(() => {
    if (!active) return;
    reveal();
    const target = nav.current.querySelector('[data-current-row]');
    if (!target) { setOffscreen(false); return; }
    const observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting), { root: nav.current });
    observer.observe(target);
    return () => observer.disconnect();
  }, [active, current, hiddenBy, route]);

  function showHint(event) {
    const control = event.target.closest('button[data-hint]');
    if (!control) { setHint(null); return; }
    const rect = control.getBoundingClientRect();
    const position = rect.bottom < window.innerHeight / 2 ? { top: rect.bottom + 4 } : { bottom: window.innerHeight - rect.top + 4 };
    setHint({ text: control.dataset.hint, style: { left: Math.max(4, Math.min(rect.left, innerWidth - 320)), ...position } });
  }
  const chevron = <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4 2.5 3.5 3.5L4 9.5" /></svg>;

  function render(item, depth) {
    const key = pageKey(item);
    const expanded = !collapsedGroups.has(key);
    const selected = current?.item === item;
    const containsCurrent = hiddenBy === key;
    const toggle = Boolean(item.children?.length);
    const member = members.get(item.map);
    const target = item.available && item.map !== route?.map ? destinationTitle(member, item.view) : '';
    const statusHint = [item.isDraft && 'Draft', item.unbuilt && 'Unbuilt topic source'].filter(Boolean).join(' · ');
    const description = [
      contents.describe(item),
      statusHint,
      target && 'Open: ' + target,
      containsCurrent && 'Contains current page: ' + current.item.title,
    ].filter(Boolean).join(' · ');
    const accessibleName = [
      item.title,
      item.disambiguator,
      item.isDraft && 'Draft',
      item.unbuilt && 'Unbuilt',
    ].filter(Boolean).join(' — ');
    const title = [item.title, description].filter(Boolean).join(' — ');
    const label = <span className="lm-tree-label">
      <span className="lm-tree-title-row">
        <strong>{item.title}</strong>
        {item.isDraft && <span className="lm-draft-pill">DRAFT</span>}
        {item.unbuilt && <span className="lm-draft-pill lm-unbuilt-pill">UNBUILT</span>}
      </span>
      {item.disambiguator && <small className="lm-tree-disambiguator">{item.disambiguator}</small>}
    </span>;
    return <div key={key} className={toggle ? 'lm-library-group' : 'lm-library-leaf'}>
      <div className="lm-tree-row" style={{ '--tree-depth': depth + (item.depth || 0) }}
        data-root={depth === 0 || undefined}
        data-main={Boolean(item.isMain) || undefined}
        data-group={toggle || undefined}
        data-draft={Boolean(item.isDraft) || undefined}
        data-unbuilt={Boolean(item.unbuilt) || undefined}
        data-selected={selected || undefined}
        data-active-branch={containsCurrent || undefined}
        data-current-row={(selected || containsCurrent) || undefined}>
        {toggle && <button className="lm-library-group-toggle" type="button"
          aria-label={(expanded ? 'Collapse ' : 'Expand ') + accessibleName}
          aria-description={description || undefined}
          aria-expanded={expanded} data-hint={title} onClick={() => onToggleGroup(key)}>
          {chevron}
        </button>}
        <button className="lm-tree-destination" type="button"
          data-target-map-id={item.map} data-target-view-id={item.view}
          aria-label={accessibleName} aria-description={description || undefined} data-hint={title}
          aria-current={selected ? 'page' : undefined}
          onClick={() => onNavigate({ map: item.map, view: item.view })}>{label}</button>
      </div>
      {selected && links.length > 0 && <div role="group" aria-label="Map links" className="lm-map-links">
        <strong>Map links</strong>
        {links.map(link => {
          const { target, kind, card } = link;
          const page = destinationTitle(members.get(target.map), target.view) || target.view;
          return <button key={JSON.stringify([kind, target, card])} type="button" onClick={() => onNavigate(target, link.origin)}>
            <span>{kind}</span>
            <span>{kind === 'Opens' ? [card, page].filter(Boolean).join(' → ') : [page, card].filter(Boolean).join(' › ')}</span>
          </button>;
        })}
      </div>}
      {expanded && item.children?.map(child => render(child, depth + 1))}
    </div>;
  }

  return <aside ref={rail} id={id} className="lm-chain-navigation lm-project-navigation" aria-label="Project diagrams"
    style={{ '--rail-width': Math.min(width, maximum) + 'px' }}>
    <div className="lm-rail-heading">
      <h2>Contents</h2>
      {position >= 0 && pages.length > 1 && <div className="lm-page-steps">
        {[-1, 1].map(step => {
          const item = pages[position + step];
          const direction = step < 0 ? 'Previous page' : 'Next page';
          return <React.Fragment key={step}>
            {step > 0 && <span>{position + 1} / {pages.length}</span>}
            <button type="button" disabled={!item} aria-label={direction}
              title={item ? direction + ' · ' + item.title : direction}
              onClick={() => onNavigate({ map: item.map, view: item.view })}>{step < 0 ? '←' : '→'}</button>
          </React.Fragment>;
        })}
      </div>}
      {collapsedGroups.size > 0 && onExpandAll && <button type="button" className="lm-reveal-current"
        onClick={onExpandAll}>Expand all</button>}
      {current && offscreen && <button type="button" className="lm-reveal-current" onClick={reveal}
        title={current.item.title}>Show current page</button>}
    </div>
    {contents.diagnostics?.length > 0 && <div className="lm-rail-diagnostics" role="region" aria-label="Library diagnostics">
      {contents.diagnostics.map((item, index) => (
        <p key={`${item.code ?? 'diag'}:${item.folder ?? ''}:${index}`}
          className="lm-rail-diagnostic" data-diagnostic-code={item.code || undefined}
          data-diagnostic-scope={item.root ? 'root' : 'folder'}>
          {(item.folder || item.title) && <><strong>{item.folder || item.title}</strong>{' '}</>}
          <span>{item.message}</span>
        </p>
      ))}
    </div>}
    <nav ref={nav} style={{ '--tree-max-depth': contents.maxDepth }} aria-label="Contents" onMouseOver={showHint} onMouseLeave={() => setHint(null)}
      onFocus={showHint} onBlur={() => setHint(null)} onClick={() => setHint(null)}
      onKeyDown={event => { if (event.key === 'Escape') setHint(null); }}
      onScroll={event => { if (active) railScroll.current = event.currentTarget.scrollTop; setHint(null); }}>
      {contents.rows.map(item => render(item, 0))}
    </nav>
    {hint && <div className="lm-tree-hint" aria-hidden="true" style={hint.style}>{hint.text}</div>}
    <div className="lm-rail-resize" role="separator" tabIndex={0} aria-label="Diagram navigation width" aria-orientation="vertical"
      aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={Math.min(width, maximum)}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, start: event.clientX, width: rail.current.offsetWidth };
      }}
      onPointerMove={event => {
        if (drag.current?.pointerId === event.pointerId) resize(drag.current.width + event.clientX - drag.current.start);
      }} onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        const current = rail.current.offsetWidth;
        const sizes = { Home: minimum, End: maximum, ArrowLeft: current - 24, ArrowRight: current + 24 };
        if (Object.hasOwn(sizes, event.key)) { event.preventDefault(); resize(sizes[event.key]); }
      }} />
  </aside>;
}
