import React, { useEffect, useRef } from 'react';
import { useHeaderMenu } from './useHeaderMenu.js';
import { ControlIcon } from './ControlIcon.jsx';
import homeIcon from './locus-map-home.svg?no-inline';

function HeaderMenu({ label, icon, className, children }) {
  const { id, menu, trigger, open, close, toggle } = useHeaderMenu({ responsive: true });
  return <div className={className} ref={menu}>
    <button ref={trigger} type="button" className="lm-header-trigger" aria-label={label} title={label}
      aria-expanded={open} aria-controls={id} onClick={toggle}>
      <ControlIcon name={icon} /><ControlIcon name="collapse" />
    </button>
    <div id={id} className="lm-header-panel" onChange={event => {
      if (event.target.matches('.lm-project-picker')) close();
    }} onClick={event => {
      if (event.target.closest('.lm-project-strip button, .lm-project-sections button, .lm-library-actions button, .lm-chain-actions > button')) close();
    }}>{children}</div>
  </div>;
}

export function ViewerHeader({ railToggle, projects, libraryActions, returnTo, children }) {
  const header = useRef(null);
  useEffect(() => {
    const bar = header.current;
    const openPanel = () => bar.querySelector('details[open][name]');
    const dismiss = event => {
      const panel = openPanel();
      if (panel && !panel.contains(event.target)) panel.open = false;
    };
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const panel = openPanel();
      // The narrow menu handles Escape for the entire group.
      if (!panel || panel.closest('.lm-file-menu')?.querySelector('.lm-header-trigger[aria-expanded="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      panel.open = false;
      panel.querySelector('summary').focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, []);
  useEffect(() => {
    if (!returnTo) return;
    const viewer = header.current.closest('.lm-view-chain');
    if (!viewer) return;
    const goUp = event => {
      if (event.key !== 'Backspace' || event.repeat || event.isComposing || event.defaultPrevented
        || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
      const target = event.target;
      if (!(target instanceof Element) || (target !== document.body && !viewer.contains(target))) return;
      if (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"], [role="dialog"], .lm-inspector, .lm-item-menu')
        || viewer.closest('[inert]') || header.current.querySelector('details[open], .lm-header-trigger[aria-expanded="true"]')
        || viewer.querySelector('.lm-mode button:last-child[aria-pressed="true"], [role="dialog"], .lm-canvas-preview, .lm-html-preview, .lm-item-menu')
        || viewer.closest('.lm-chain-host')?.querySelector('.lm-project-departure')) return;
      event.preventDefault();
      returnTo.onReturn();
    };
    window.addEventListener('keydown', goUp);
    return () => window.removeEventListener('keydown', goUp);
  }, [returnTo]);
  const returnLabel = returnTo && `Return to ${returnTo.title}`;
  return <header ref={header} className="lm-chain-header">
    <a className="lm-workspace-home" href="/" aria-label="Locus Map home" title="Locus Map home">
      <img src={homeIcon} width={22} height={22} alt="" />
    </a>
    {railToggle}
    {(projects || libraryActions) && <HeaderMenu className="lm-workspace-menu" label="Projects and library" icon="files">
      {projects}
      {libraryActions}
    </HeaderMenu>}
    {returnTo && !returnTo.inTree && <button type="button" className="lm-return-source lm-icon-button"
      title={`${returnLabel} (Backspace)`} aria-label={returnLabel} aria-keyshortcuts="Backspace" onClick={returnTo.onReturn}>
      <ControlIcon name="return" />
    </button>}
    {children}
  </header>;
}

export function FileActions({ label, children }) {
  return <HeaderMenu className="lm-file-menu" label={label} icon="more">
    <div className="lm-chain-actions" role="group" aria-label={label}>{children}</div>
  </HeaderMenu>;
}
