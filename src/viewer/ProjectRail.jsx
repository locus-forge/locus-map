import { destinationTitle } from './projectNavigation.js';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

export function ProjectRail({ id, catalog, contents, route, active = true, onNavigate, collapsedGroups, onToggleGroup, width, onResize, railScroll }) {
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
  const ancestorKeys = current?.ancestors.map((_, i, path) => path.slice(0, i + 1).join('/')) ?? [];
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
  function render(item, depth, key) {
    const expanded = !collapsedGroups.has(key);
    const selected = current?.item === item;
    const containsCurrent = hiddenBy === key;
    const toggle = Boolean(item.children?.length || item.notice);
    const groupEntry = Boolean(item.groupFallback && !item.folder);
    const nodeAnchor = Boolean(!item.children && item.node);
    const member = members.get(item.map);
    const onCurrentView = Boolean(item.map === route?.map && item.view === route?.view);
    const target = item.available && (groupEntry || item.map !== route?.map || (nodeAnchor && !onCurrentView))
      ? destinationTitle(member, item.view, item.node && contents.destination(item)?.item.title) : '';
    const onPage = nodeAnchor && item.available && onCurrentView ? 'Card on this page' : '';
    const description = [item.folder || contents.describe(item), onPage, target && 'Open: ' + target,
      containsCurrent && (current.item.node ? 'Contains current card: ' : 'Contains current page: ') + current.item.title].filter(Boolean).join(' · ');
    const title = [item.title, description].filter(Boolean).join(' — ');
    const label = <span className="lm-tree-label">
      <span className="lm-tree-title-row">
        <strong>{item.title}</strong>
        {item.draftGroup && <span className="lm-draft-pill">DRAFT</span>}
      </span>
      {item.folder && <small>{item.folder}</small>}
    </span>;
    const nonNavigable = Boolean((!item.map && toggle) || (item.map && !item.available));
    return <div key={key} className={item.children ? 'lm-library-group' : 'lm-library-leaf'}>
      <div className="lm-tree-row" style={{ '--tree-depth': depth + (item.depth || 0) }}
        data-root={Boolean(item.folder) || undefined} data-group={Boolean(item.children) || undefined}
        data-draft-group={Boolean(item.draftGroup) || undefined}
        data-unbuilt={Boolean(item.unbuilt) || undefined}
        data-node-anchor={nodeAnchor || undefined}
        data-non-navigable={nonNavigable || undefined}
        data-selected={selected || undefined} data-active-branch={containsCurrent || undefined} data-current-row={(selected || containsCurrent) || undefined}>
        {toggle && <button className="lm-library-group-toggle" type="button"
          aria-label={(expanded ? 'Collapse ' : 'Expand ') + item.title} aria-description={description || undefined}
          aria-expanded={expanded} data-hint={title} onClick={() => onToggleGroup(key)}>
          {chevron}
        </button>}
        {!item.map && toggle && <button type="button" className="lm-tree-destination" aria-disabled="true" aria-label={item.title}
          data-hint={title + ' — No available destination'} aria-description={[description, 'No available destination'].filter(Boolean).join(' · ')}>{label}</button>}
        {item.map && <button className="lm-tree-destination" type="button" disabled={!item.available}
          data-group-entry={groupEntry || undefined}
          data-target-map-id={groupEntry ? undefined : item.map} data-target-view-id={groupEntry ? undefined : item.view} data-target-node-id={groupEntry ? undefined : item.node}
          aria-label={item.title} aria-description={description || undefined} data-hint={title}
          aria-current={selected ? (nodeAnchor ? 'location' : 'page') : undefined}
          onClick={() => onNavigate({ map: item.map, view: item.view, ...(item.node && { node: item.node }) })}>{label}</button>}
        {item.diagnostic && <p className={item.unbuilt ? 'lm-project-unavailable lm-project-unbuilt' : 'lm-project-unavailable'}>
          <strong>{item.title}</strong>{item.unbuilt && <span className="lm-draft-pill">UNBUILT</span>}{item.diagnostic}
        </p>}
      </div>
      {expanded && item.notice && <p className="lm-project-unavailable">{item.notice}</p>}
      {expanded && item.children?.map((child, index) => render(child, depth + 1, key + '/' + index))}
    </div>;
  }

  return <aside ref={rail} id={id} className="lm-chain-navigation lm-project-navigation" aria-label="Project diagrams"
    style={{ '--rail-width': Math.min(width, maximum) + 'px' }}>
    <div className="lm-rail-heading"><h2>Contents</h2>
      {current && offscreen && <button type="button" className="lm-reveal-current" onClick={reveal}
        title={current.item.title}>{current.item.node ? 'Show current card' : 'Show current page'}</button>}
    </div>
    <nav ref={nav} style={{ '--tree-max-depth': contents.maxDepth }} aria-label="Contents" onMouseOver={showHint} onMouseLeave={() => setHint(null)}
      onFocus={showHint} onBlur={() => setHint(null)} onClick={() => setHint(null)}
      onKeyDown={event => { if (event.key === 'Escape') setHint(null); }}
      onScroll={event => { if (active) railScroll.current = event.currentTarget.scrollTop; setHint(null); }}>
      {contents.rows.map((item, index) => render(item, 0, String(index)))}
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
