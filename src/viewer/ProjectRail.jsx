import { ControlIcon } from './ControlIcon.jsx';
import { destinationTitle, pageKey } from './projectNavigation.js';
import { clearPointerFocus, markKeyboardFocus, markPointerFocus } from './pointerFocus.js';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

export function ProjectRail({ id, catalog, contents, route, active = true, onNavigate, collapsedGroups, onToggleGroup, onExpandAll, location, projectFolder, actions, width, onResize, railScroll }) {
  const members = useMemo(() => new Map(catalog?.documents.map(doc => [doc.id, doc])), [catalog]);
  // Keep room for both paths across page changes, including pages without a source.
  const hasSources = useMemo(() => catalog?.documents.some(doc => doc.sourcePath), [catalog]);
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
  const pointerDownRef = useRef(false);
  const [hint, setHint] = useState(null);
  useEffect(() => {
    const reset = () => { pointerDownRef.current = false; };
    window.addEventListener('pointerup', reset);
    window.addEventListener('pointercancel', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointerup', reset);
      window.removeEventListener('pointercancel', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const [offscreen, setOffscreen] = useState(false);
  const current = route && contents.destination(route);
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
    // Clicking a row moves focus to the button; never pop a stuck tooltip from pointer focus.
    if (event.type === 'focus' && pointerDownRef.current) return;
    const control = event.target.closest('button[data-hint]');
    if (!control) { setHint(null); return; }
    // Suppress redundant tooltips that merely repeat an untruncated row label with no extra context.
    if (control.dataset.hintExtra !== '1') {
      const label = control.querySelector('strong');
      if (label && label.scrollWidth <= label.clientWidth + 1) {
        setHint(null);
        return;
      }
    }
    const rect = control.getBoundingClientRect();
    const position = rect.bottom < window.innerHeight / 2 ? { top: rect.bottom + 4 } : { bottom: window.innerHeight - rect.top + 4 };
    setHint({ text: control.dataset.hint, style: { left: Math.max(4, Math.min(rect.left, innerWidth - 320)), ...position } });
  }
  const chevron = <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4.25 2.5 3.5 3.5-3.5 3.5" /></svg>;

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
        {containsCurrent && <span className="lm-active-branch-dot" aria-hidden="true" />}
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
          aria-expanded={expanded} data-hint={title} data-hint-extra="1" onClick={() => onToggleGroup(key)}>
          {chevron}
        </button>}
        <button className="lm-tree-destination" type="button"
          data-target-map-id={item.map} data-target-view-id={item.view}
          aria-label={accessibleName} aria-description={description || undefined} data-hint={title}
          data-hint-extra={description ? '1' : undefined}
          aria-current={selected ? 'page' : undefined}
          onClick={() => onNavigate({ map: item.map, view: item.view })}>{label}</button>
      </div>
      {expanded && item.children?.map(child => render(child, depth + 1))}
    </div>;
  }

  return <aside ref={rail} id={id} className="lm-chain-navigation lm-project-navigation" aria-label="Project diagrams"
    style={{ '--rail-width': Math.min(width, maximum) + 'px' }}>
    <div className="lm-rail-heading">
      <h2>Contents</h2>
      {actions}
      {collapsedGroups.size > 0 && onExpandAll && <button type="button" className="lm-reveal-current"
        aria-label="Expand all" title="Expand all" onClick={onExpandAll}><ControlIcon name="expandAll" /></button>}
      {current && offscreen && <button type="button" className="lm-reveal-current" onClick={reveal}
        aria-label="Show current page" title={`Show current page — ${current.item.title}`}><ControlIcon name="locate" /></button>}
    </div>
    <nav ref={nav} style={{ '--tree-max-depth': contents.maxDepth }} aria-label="Contents"
      onPointerDown={event => { if (event.button === 0) pointerDownRef.current = true; setHint(null); }}
      onMouseOver={showHint} onMouseLeave={() => setHint(null)}
      onFocus={showHint} onBlur={() => setHint(null)} onClick={() => setHint(null)}
      onKeyDown={event => { pointerDownRef.current = false; if (event.key === 'Escape') setHint(null); }}
      onScroll={event => { if (active) railScroll.current = event.currentTarget.scrollTop; setHint(null); }}>
      {contents.rows.map(item => render(item, 0))}
    </nav>
    {(projectFolder || location) && <div className="lm-rail-files">
      {projectFolder}
      {location && <div className="lm-document-location" data-has-sources={hasSources || undefined}>{location}</div>}
    </div>}
    {hint && <div className="lm-tree-hint" aria-hidden="true" style={hint.style}>{hint.text}</div>}
    <div className="lm-rail-resize" role="separator" tabIndex={0} aria-label="Diagram navigation width" aria-orientation="vertical"
      aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={Math.min(width, maximum)}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        markPointerFocus(event.currentTarget);
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, start: event.clientX, width: rail.current.offsetWidth };
      }}
      onPointerMove={event => {
        if (drag.current?.pointerId === event.pointerId) resize(drag.current.width + event.clientX - drag.current.start);
      }} onLostPointerCapture={() => { drag.current = null; }}
      onBlur={event => clearPointerFocus(event.currentTarget)}
      onKeyDown={event => {
        const current = rail.current.offsetWidth;
        const sizes = { Home: minimum, End: maximum, ArrowLeft: current - 24, ArrowRight: current + 24 };
        if (Object.hasOwn(sizes, event.key)) {
          event.preventDefault();
          markKeyboardFocus(event.currentTarget);
          resize(sizes[event.key]);
        }
      }} />
  </aside>;
}
