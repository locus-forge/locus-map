import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function mountedDocument(document) {
  const { body, headings, fragment } = document;
  const content = body.closest('.lm-inspector-content');
  const note = content.querySelector('[data-card-section="note"]');
  const targets = body.querySelectorAll('[data-heading-id]');
  const startsWithHeading = body.firstElementChild?.matches('[data-heading-id]');
  const entries = [];
  if (note) {
    entries.push({ key: 'note', text: 'Note', target: note.querySelector('button') ?? note });
    // A document can start with prose, including when a task title moved into the header.
    if (!startsWithHeading) {
      entries.push({ key: 'start', text: document.documentTitle, target: body });
    }
  }
  headings.forEach((heading, i) => entries.push({ ...heading, key: 'heading:' + heading.id, target: targets[i] }));
  const target = fragment && entries.find(entry => entry.id === fragment);
  return { ...document, entries, target, initial: note || startsWithHeading ? entries[0] : null };
}

function sectionAt(entries, top) {
  let low = 0, high = entries.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (entries[middle].target.getBoundingClientRect().top <= top) low = middle + 1;
    else high = middle;
  }
  return low ? entries[low - 1] : undefined;
}

function nestedSections(entries) {
  const root = { children: [] }, stack = [root];
  for (const entry of entries) {
    while (stack.length > 1 && (stack.at(-1).entry.level >= entry.level || !entry.level)) stack.pop();
    const item = { entry, children: [] };
    stack.at(-1).children.push(item);
    if (entry.level) stack.push(item);
  }
  return root.children;
}

function Outline({ id, entries, active, onJump }) {
  const current = useRef(null);
  useBrowserLayoutEffect(() => {
    const button = current.current;
    if (!button) return;
    const list = button.closest('nav');
    if (list.contains(document.activeElement)) return;
    const offset = button.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (offset < 0) list.scrollTop += offset;
    else if (offset + button.offsetHeight > list.clientHeight) list.scrollTop += offset + button.offsetHeight - list.clientHeight;
  }, [active]);

  function move(event) {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = event.currentTarget.querySelectorAll('button');
    const index = Array.prototype.indexOf.call(buttons, event.target);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 };
    event.preventDefault();
    event.stopPropagation();
    buttons[next[event.key]]?.focus();
  }

  function list(items, depth = 0) {
    return <ol>{items.map(({ entry, children }) => <li key={entry.key} data-note={entry.key === 'note' || undefined}>
      <button type="button" ref={entry === active ? current : null} aria-current={entry === active ? 'location' : undefined}
        data-level={entry.level} style={{ '--level': depth }} onClick={() => onJump(entry)}>
        {entry.text || 'Untitled section'}
      </button>
      {children.length > 0 && list(children, depth + 1)}
    </li>)}</ol>;
  }
  return <nav className="lm-outline" id={id} aria-label="Document outline" onKeyDown={move}>
    {list(nestedSections(entries))}
  </nav>;
}

export function useMarkdownOutline(cardRef, headerRef, restoreState) {
  const id = useId();
  const [reader, setReader] = useState(null);
  const [active, setActive] = useState(null);
  const [open, setOpen] = useState(false);
  const position = useRef(null), reflow = useRef(null);
  const register = useCallback(document => {
    position.current = null;
    setActive(null);
    setReader(document && mountedDocument(document));
  }, []);

  useBrowserLayoutEffect(() => {
    if (restoreState) setOpen(Boolean(restoreState.outlineOpen));
  }, [restoreState]);

  function readingTop() {
    return headerRef.current.getBoundingClientRect().bottom + 8;
  }

  function jump(entry, focus = true, offset = 0) {
    const card = cardRef.current;
    card.scrollTop += entry.target.getBoundingClientRect().top - readingTop() - offset;
    // The last heading may be visible without enough space below it to
    // reach the header. Ignore that programmatic scroll until the user moves.
    position.current = { top: card.scrollTop, entry, offset };
    setActive(entry);
    if (focus) entry.target.focus({ preventScroll: true });
  }

  useBrowserLayoutEffect(() => {
    if (!reader) return;
    const card = cardRef.current, header = headerRef.current;
    const { entries, target, restore } = reader;
    const previous = restore && entries.find(entry => entry.key === restore.outlineTarget);
    let width, height;
    function track() {
      // A narrower column wraps paragraphs. Widening it can clamp scrollTop
      // before ResizeObserver runs. Neither is a new reader selection.
      if (position.current?.top === card.scrollTop || width !== reader.body.offsetWidth || height !== card.clientHeight) return;
      const top = readingTop();
      const entry = card.scrollTop ? sectionAt(entries, top + 1) : null;
      position.current = entry && { top: card.scrollTop, entry, offset: entry.target.getBoundingClientRect().top - top };
      setActive(entry ?? null);
    }
    function measure() {
      const resized = width !== reader.body.offsetWidth || height !== card.clientHeight;
      width = reader.body.offsetWidth;
      height = card.clientHeight;
      const top = header.offsetHeight - parseFloat(getComputedStyle(card).paddingTop);
      card.style.setProperty('--lm-outline-top', top + 'px');
      card.style.setProperty('--lm-outline-height', card.clientHeight - header.offsetHeight - 12 + 'px');
      const saved = position.current;
      if (saved?.entry && (resized || saved.top === card.scrollTop)) {
        // A deep offset in a narrow column can overshoot the entire section
        // after widening. In that case return to the same heading.
        const next = entries[entries.indexOf(saved.entry) + 1];
        const overshoots = next && saved.offset < 0 &&
          next.target.getBoundingClientRect().top - saved.entry.target.getBoundingClientRect().top + saved.offset <= 1;
        jump(saved.entry, false, overshoots ? 0 : saved.offset);
      } else if (previous && saved?.top === card.scrollTop) {
        // The Inspector has finished restoring scroll, including a delayed file.
        position.current = { ...saved, entry: previous, offset: previous.target.getBoundingClientRect().top - readingTop() };
      } else track();
    }
    measure();
    if (previous) {
      position.current = { top: restore.scrollTop };
      setActive(previous);
    } else if (!restore && target) jump(target, false);
    reflow.current = measure;
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    observer.observe(header);
    observer.observe(reader.body);
    card.addEventListener('scroll', track);
    return () => {
      reflow.current = null;
      observer.disconnect();
      card.removeEventListener('scroll', track);
    };
  }, [reader, cardRef, headerRef]);

  // Apply a disclosure resize before the next wheel or key event.
  useBrowserLayoutEffect(() => { reflow.current?.(); }, [open]);

  // Highlight the opening row without sending a line to the editor until the reader navigates.
  const hasOutline = reader?.entries.length > 0;
  const label = open ? 'Hide document outline' : 'Show document outline';
  return {
    register, open, active, reader,
    toggle: hasOutline && <button type="button" className="lm-outline-toggle" aria-expanded={open}
      aria-controls={open ? id : undefined} aria-label={label} title={label} onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="2" /><path d="M6 2v12" /></svg>
    </button>,
    panel: hasOutline && open && <Outline id={id} entries={reader.entries} active={active ?? reader.initial} onJump={jump} />,
  };
}
