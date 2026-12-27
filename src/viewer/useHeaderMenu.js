import { useCallback, useEffect, useId, useRef, useState } from 'react';

export function useHeaderMenu({ responsive = false } = {}) {
  const id = useId();
  const menu = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    if (!menu.current) return;
    // A collapsed menu stays mounted so it can become an inline toolbar.
    for (const panel of menu.current.querySelectorAll('details[open]')) panel.open = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!responsive) return;
    const button = trigger.current;
    let folded = button.offsetWidth > 0;
    const observer = new ResizeObserver(() => {
      const next = button.offsetWidth > 0;
      if (folded !== next) close();
      folded = next;
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [responsive, close]);

  useEffect(() => {
    if (!open) return;
    const container = menu.current;
    const dismiss = event => {
      if (!container.contains(event.target)) close();
    };
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open, close]);
  return { id, menu, trigger, open, close, toggle: () => open ? close() : setOpen(true) };
}
