import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';

export function LibraryWarnings({ diagnostics }) {
  const [open, setOpen] = useState(false);
  const container = useRef(null);
  const trigger = useRef(null);
  const panel = useRef(null);
  const panelId = useId();
  const label = `Library warnings (${diagnostics.length})`;

  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current;
    const dialog = panel.current;
    const header = button.closest('.lm-chain-header');
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const bounds = header.getBoundingClientRect();
      const width = dialog.offsetWidth;
      const left = anchor.left > window.innerWidth / 2 ? anchor.right - width : anchor.left;
      dialog.style.left = Math.max(6, Math.min(left, window.innerWidth - width - 6)) - bounds.left + 'px';
      dialog.style.maxHeight = `min(65dvh, ${window.innerHeight - bounds.bottom - 10}px)`;
    };
    const dismiss = event => {
      if (!container.current.contains(event.target)) setOpen(false);
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.focus();
    };
    position();
    dialog.querySelector('ul').focus({ preventScroll: true });
    // A notice above the viewer can move the controls without a window resize.
    const observer = new ResizeObserver(position);
    observer.observe(header.closest('.lm-view-chain'));
    observer.observe(header);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('focusin', dismiss);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('focusin', dismiss);
    };
  }, [open]);

  return <div ref={container} className="lm-library-warnings">
    <button ref={trigger} type="button" className="lm-library-warnings-trigger"
      aria-label={label} title={label} aria-expanded={open} aria-haspopup="dialog"
      aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
      <ControlIcon name="warning" />
      <span className="lm-library-warnings-count" aria-hidden="true">{diagnostics.length}</span>
    </button>
    {open && <div ref={panel} id={panelId} className="lm-library-warnings-panel" role="dialog" aria-label="Library warnings">
      <h3>Library warnings</h3>
      <ul className="lm-library-warnings-list" tabIndex={0}>
        {diagnostics.map((item, index) => {
          const subject = item.path || item.folder || item.title;
          return <li key={`${item.code}:${subject}:${index}`} className="lm-library-warning-item" data-diagnostic-code={item.code}>
            {subject && <><code className="lm-library-warning-path">{subject}</code>{' '}</>}
            <span className="lm-library-warning-message">{item.message}</span>
          </li>;
        })}
      </ul>
    </div>}
  </div>;
}
