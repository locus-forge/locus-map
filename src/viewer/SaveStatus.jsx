import React, { useEffect, useRef, useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';

export function SaveStatus({ message, dirty }) {
  if (!message) return null;
  return <span className="lm-save-status" role="status" title={message} data-dirty={dirty || undefined}>
    <ControlIcon name="info" />
    <span>{message}</span>
  </span>;
}

export function UnsavedChanges({ children, message, onDiscard, disabled, count = 1 }) {
  const [open, setOpen] = useState(false);
  const menu = useRef(null);
  useEffect(() => {
    if (!open) return;
    const details = menu.current;
    const dismiss = event => {
      if (!details.contains(event.target)) details.open = false;
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      details.open = false;
      details.querySelector('summary').focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return <div className="lm-draft-actions">
    <details className="lm-edit-prompt" ref={menu} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="lm-save-status" data-dirty="true" title="Unsaved changes · Review and share edits">
        <ControlIcon name="info" /><span>Unsaved changes</span>
      </summary>
      {open && <div className="lm-edit-prompt-body">
        {message && message !== 'Unsaved changes' && <p role="status">{message}</p>}
        {children}
      </div>}
    </details>
    {onDiscard && <button type="button" className="lm-discard" title="Discard all unsaved changes in this document"
      disabled={disabled} onClick={onDiscard}>
      <ControlIcon name="discard" /><span>{count > 1 ? 'Discard all (' + count + ')' : 'Discard'}</span>
    </button>}
  </div>;
}
