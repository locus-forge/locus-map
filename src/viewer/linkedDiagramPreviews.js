import { useSyncExternalStore } from 'react';

const key = 'locus-map.previewLinkedDiagrams';
const listeners = new Set();

function read() {
  try { return localStorage.getItem(key) === '1'; }
  catch { return false; }
}

let enabled = read();

function update(next) {
  if (next === enabled) return;
  enabled = next;
  for (const listener of listeners) listener();
}

function onStorage(event) {
  if (event.key === key || event.key === null) update(read());
}

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

export function useLinkedDiagramPreviews() {
  return useSyncExternalStore(subscribe, () => enabled, () => false);
}

export function setLinkedDiagramPreviews(next) {
  try {
    if (next) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch { /* The choice still works for this tab. */ }
  update(next);
}
