import React, { useEffect, useRef, useState } from 'react';

const key = 'locus-map.inspector.reading.v2';
const legacyKey = 'locus-map.inspector.reading.v1';
const legacyDefaults = { width: 640, height: 500, zoom: 100 };
const settings = {
  width: { label: 'Width', unit: 'px', initial: 760, min: 280, max: 1280, step: 10 },
  height: { label: 'Height', unit: 'px', initial: 720, min: 180, max: 1200, step: 10 },
  zoom: { label: 'Text zoom', unit: '%', initial: 100, min: 75, max: 200, step: 5 },
};

function bounded(name, value) {
  const { initial, min, max } = settings[name];
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : initial;
}

function readStored(storageKey) {
  let stored;
  try {
    const cookie = document.cookie.split('; ').find(entry => entry.startsWith(storageKey + '='));
    if (cookie) stored = JSON.parse(decodeURIComponent(cookie.slice(storageKey.length + 1)));
  } catch { /* Browser privacy settings can disable cookies. */ }
  if (!stored) {
    try { stored = JSON.parse(window.localStorage.getItem(storageKey)); } catch { /* Storage is optional. */ }
  }
  return stored && typeof stored === 'object' ? stored : null;
}

export function resolveInspectorReadingPreferences(stored, legacy = null) {
  if (stored && typeof stored === 'object') {
    return Object.fromEntries(Object.keys(settings).map(name => [name, bounded(name, stored[name])]));
  }
  if (legacy && typeof legacy === 'object') {
    return Object.fromEntries(Object.keys(settings).map(name => [
      name,
      Number.isFinite(legacy[name]) && legacy[name] !== legacyDefaults[name]
        ? bounded(name, legacy[name])
        : settings[name].initial,
    ]));
  }
  return Object.fromEntries(Object.keys(settings).map(name => [name, settings[name].initial]));
}

function readPreferences() {
  return resolveInspectorReadingPreferences(readStored(key), readStored(legacyKey));
}

export function useInspectorReadingSettings(cardRef, onResize) {
  const [values, setValues] = useState(readPreferences);
  const dirtyRef = useRef(false);
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;
  useEffect(() => {
    if (!dirtyRef.current) return;
    const data = JSON.stringify(values);
    // Host-only preferences survive the local viewer choosing a new port.
    // Store only these three bounded display numbers once customized.
    try { document.cookie = key + '=' + encodeURIComponent(data) + '; Path=/; Max-Age=31536000; SameSite=Strict'; }
    catch { /* A per-origin fallback remains available. */ }
    try { window.localStorage.setItem(key, data); } catch { /* Keep the session controls usable. */ }
  }, [values]);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    // A native resize writes inline pixel dimensions. Viewport clamping only changes the computed size.
    const observer = new MutationObserver(() => {
      const size = {};
      for (const name of ['width', 'height']) {
        if (!/^\d+(?:\.\d+)?px$/.test(card.style[name])) continue;
        size[name] = bounded(name, Number.parseFloat(card.style[name]));
        card.style.removeProperty(name);
      }
      if (Object.keys(size).length) {
        dirtyRef.current = true;
        onResizeRef.current?.(size);
        setValues(previous => ({ ...previous, ...size }));
      }
    });
    observer.observe(card, { attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [cardRef]);
  return {
    values,
    change: (name, value) => {
      const next = bounded(name, value);
      dirtyRef.current = true;
      if (name === 'width' || name === 'height') onResizeRef.current?.({ [name]: next });
      setValues(previous => ({ ...previous, [name]: next }));
    },
  };
}

export function InspectorReadingSettings({ values, change }) {
  return <fieldset className="lm-reading-settings">
    <legend>Reading settings</legend>
    {Object.entries(settings).map(([name, { label, unit, min, max, step }]) =>
      <label key={name}>{label}
        <input type="range" min={min} max={max} step={step} value={values[name]}
          aria-label={`Inspector ${label.toLowerCase()}`} aria-valuetext={`${values[name]} ${unit}`}
          onChange={event => change(name, Number(event.target.value))} />
        <output>{values[name]}{unit}</output>
      </label>)}
  </fieldset>;
}
