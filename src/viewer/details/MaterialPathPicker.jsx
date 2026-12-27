import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MaterialActions } from './ReadingFiles.jsx';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function PathText({ entry: { displayPath: path, isPath }, option = false }) {
  const prefix = option ? 'lm-material-option' : 'lm-material-path';
  const split = isPath ? path.lastIndexOf('/') + 1 : 0;
  return <span className={option ? 'lm-material-option-path' : 'lm-material-path-text'} data-has-dir={split > 0 || undefined}>
    {split > 0 && <span className={prefix + '-dir'}>{path.slice(0, split)}</span>}
    <span className={prefix + '-file'}>{path.slice(split)}</span>
  </span>;
}

// Scroll just the list. Focusing an offscreen option must not move the document underneath it.
function revealOption(menu, option) {
  const top = option.offsetTop;
  if (top < menu.scrollTop) menu.scrollTop = top;
  else if (top + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
    menu.scrollTop = Math.min(top, top + option.offsetHeight - menu.clientHeight);
  }
}

function PathMenu({ entries, active, cardRef, headerRef, onSelect }) {
  const { id: activeId, displayPath: path } = active;
  const activeIndex = Math.max(0, entries.findIndex(entry => entry.id === activeId));
  const listboxId = useId();
  const pickerRef = useRef(null), triggerRef = useRef(null), menuRef = useRef(null);
  const [open, setOpen] = useState(false);

  function close() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  useBrowserLayoutEffect(() => {
    if (!open) return;
    const header = headerRef.current, card = cardRef.current;
    const menu = menuRef.current, trigger = triggerRef.current;
    const selected = menu.querySelector('[aria-selected="true"]');
    const place = () => {
      const anchor = trigger.getBoundingClientRect();
      const origin = header.getBoundingClientRect();
      const bottom = card.getBoundingClientRect().bottom - origin.top - 8;
      // Leave room for at least one wrapped path even in the shortest card.
      const top = Math.min(anchor.bottom - origin.top + 4, Math.max(8, bottom - 104));
      menu.style.top = top + 'px';
      menu.style.maxHeight = Math.max(0, bottom - top) + 'px';
      menu.style.minWidth = anchor.width + 'px';
      const lastLeft = header.clientWidth - menu.offsetWidth - 8;
      menu.style.left = Math.max(8, Math.min(anchor.left - origin.left, lastLeft)) + 'px';
      if (menu.contains(document.activeElement)) revealOption(menu, document.activeElement);
    };
    place();
    selected?.focus({ preventScroll: true });
    if (selected) revealOption(menu, selected);
    const observer = new ResizeObserver(place);
    for (const el of [header, card, trigger, menu]) observer.observe(el);
    const dismiss = event => {
      if (!pickerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss, true);
    };
  }, [open, activeId, cardRef, headerRef]);

  function handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (!open) {
      if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (key === 'Tab') {
      close();
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const menu = menuRef.current;
    const options = Array.from(menu.children);
    // Pointer interaction with the scrollbar can focus the list itself.
    const focused = options.indexOf(event.target);
    const current = focused < 0 ? entries.indexOf(active) : focused;
    let next;
    if (key === 'Home') next = 0;
    else if (key === 'End') next = options.length - 1;
    else if (key === 'ArrowDown') next = (current + 1) % options.length;
    else if (key === 'ArrowUp') next = (current + options.length - 1) % options.length;
    else return;
    event.preventDefault();
    const option = options[next];
    option.focus({ preventScroll: true });
    revealOption(menu, option);
  }

  return <div ref={pickerRef} className="lm-material-picker" data-menu-open={open || undefined} onKeyDown={handleKey}>
    <button ref={triggerRef} type="button" className="lm-material-picker-trigger"
      data-material-picker="" data-material-active={activeId}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listboxId}
      aria-label={'Choose material: ' + path}
      title={path} onClick={() => setOpen(!open)}>
      <PathText entry={active} />
      <span className="lm-material-picker-count" aria-hidden="true">{activeIndex + 1}/{entries.length}</span>
      <svg className="lm-material-picker-chevron" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4.25 6.25 8 10l3.75-3.75" />
      </svg>
    </button>
    <div ref={menuRef} id={listboxId} className="lm-material-menu" tabIndex={-1} role="listbox"
      aria-label="Materials" data-no-drag="" hidden={!open}>
      {entries.map(entry => <button key={entry.id} type="button" role="option" tabIndex={-1}
        className="lm-material-option" aria-selected={entry.id === activeId} data-material-option={entry.id}
        aria-label={entry.displayPath} title={entry.displayPath} onClick={() => { close(); onSelect(entry.id); }}>
        <span className="lm-material-option-check" aria-hidden="true">
          <svg viewBox="0 0 16 16"><path d="M3.25 8.5 6.4 11.65 12.75 4.75" /></svg>
        </span>
        <PathText entry={entry} option />
      </button>)}
    </div>
  </div>;
}

export function MaterialPathPicker({ entries, activeId, activeFile, binding, selectedLine, cardRef, headerRef, onSelect }) {
  const active = entries.find(entry => entry.id === activeId);
  return <div className="lm-inspector-material">
    {entries.length > 1
      ? <PathMenu {...{ entries, active, cardRef, headerRef, onSelect }} />
      : <span className="lm-material-path-static" data-no-drag="" data-material-active={activeId} title={active.displayPath}>
        <PathText entry={active} />
      </span>}
    {activeFile.sourcePath && <MaterialActions key={activeId} file={activeFile} id={activeId} binding={binding} selectedLine={selectedLine} />}
  </div>;
}
