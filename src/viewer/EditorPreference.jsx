import React, { createContext, useContext, useEffect, useState } from 'react';

const key = 'locus-map.editor';
const Preference = createContext({});

function readPreference() {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

export function EditorPreference({ children }) {
  const [preferred, setPreferred] = useState(readPreference);
  useEffect(() => {
    function update(event) {
      if (event.key === key || event.key === null) setPreferred(readPreference());
    }
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);

  function select(id) {
    setPreferred(id);
    try { localStorage.setItem(key, id); }
    catch { /* The selection still works in this tab. */ }
  }
  return <Preference.Provider value={{ preferred, select }}>{children}</Preference.Provider>;
}

// Older local viewer responses only advertised Zed.
export function useEditor(host) {
  const { editors, zedAvailable } = host ?? {};
  const { preferred, select } = useContext(Preference);
  const choices = editors ?? [{ id: 'zed', name: 'Zed', available: zedAvailable ?? Boolean(host?.originals || host?.sourceFiles) }];
  const editor = choices.find(item => item.available && item.id === preferred)
    ?? choices.find(item => item.available);
  return { editor, choices, select };
}
