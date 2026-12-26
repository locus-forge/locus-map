import React, { useCallback, useEffect, useRef, useState } from 'react';
import { inspectorSizeLimits } from '../inspectorPosition.js';

const key = 'locus-map.inspector.reading.v2';
const legacyKey = 'locus-map.inspector.reading.v1';
const legacyDefaults = { width: 640, height: 500, zoom: 100 };
const settings = {
  width: { label: 'Width', unit: 'px', initial: 760, ...inspectorSizeLimits.width, step: 10 },
  height: { label: 'Height', unit: 'px', initial: 720, ...inspectorSizeLimits.height, step: 10 },
  zoom: { label: 'Text zoom', unit: '%', initial: 100, min: 75, max: 200, step: 5 },
};

const MAX_STORED_HEIGHT = 8192;

function bounded(name, value) {
  const { initial, min, max } = settings[name];
  const limit = name === 'height' ? MAX_STORED_HEIGHT : max;
  return Number.isFinite(value) ? Math.min(limit, Math.max(min, Math.round(value))) : initial;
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

export function useInspectorReadingSettings() {
  const initialStored = useRef(undefined);
  if (initialStored.current === undefined) initialStored.current = readStored(key);
  const [values, setValues] = useState(readPreferences);
  const [fixedHeight, setFixedHeight] = useState(() => Boolean(initialStored.current?.fixedHeight));
  const dirtyRef = useRef(false);
  useEffect(() => {
    if (!dirtyRef.current) return;
    const data = JSON.stringify(fixedHeight ? { ...values, fixedHeight: true } : values);
    // Host-only preferences survive the local viewer choosing a new port.
    // Store only these bounded display values once customized.
    try { document.cookie = key + '=' + encodeURIComponent(data) + '; Path=/; Max-Age=31536000; SameSite=Strict'; }
    catch { /* A per-origin fallback remains available. */ }
    try { window.localStorage.setItem(key, data); } catch { /* Keep the session controls usable. */ }
  }, [values, fixedHeight]);
  const change = useCallback(changes => {
    dirtyRef.current = true;
    const { fixedHeight: nextFixedHeight, ...sizeChanges } = changes;
    if (nextFixedHeight !== undefined) setFixedHeight(Boolean(nextFixedHeight));
    else if (sizeChanges.height !== undefined) setFixedHeight(true);
    if (Object.keys(sizeChanges).length > 0) {
      setValues(previous => ({ ...previous, ...sizeChanges }));
    }
  }, []);
  return { values, fixedHeight, change };
}

export function InspectorReadingSettings({ values, fixedHeight = true, docked = false, change }) {
  const heightInputRef = useRef(null);
  // Keep the slider range stable while reducing a height set on a tall screen.
  const heightAtOpen = useRef(values.height);
  const visibleEntries = Object.entries(settings).filter(([name]) => !docked || name === 'zoom');
  return <fieldset className="lm-reading-settings">
    <legend>Reading settings</legend>
    {visibleEntries.map(([name, { label, unit, min, max, step }]) =>
      <label key={name}>{label}
        <input ref={name === 'height' ? heightInputRef : undefined} type="range" min={min} max={name === 'height' ? Math.max(max, heightAtOpen.current, values.height) : max} step={step} value={values[name]}
          aria-label={`Inspector ${label.toLowerCase()}`} aria-valuetext={name === 'height' && !fixedHeight ? 'Auto' : `${values[name]} ${unit}`}
          onChange={event => change({ [name]: bounded(name, Number(event.target.value)) })} />
        <output>{name === 'height' && !fixedHeight ? 'Auto' : `${values[name]}${unit}`}</output>
      </label>)}
    {docked && <p className="lm-muted">Float Inspector to adjust card width and height.</p>}
    {!docked && fixedHeight && <button type="button" className="lm-reading-settings-auto" onClick={() => {
      heightInputRef.current?.focus({ preventScroll: true });
      change({ fixedHeight: false });
    }}>Fit height to content</button>}
  </fieldset>;
}
