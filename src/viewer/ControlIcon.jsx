import React from 'react';

const strokes = {
  inspect: 'M3 4h18v16H3zM7 8h10M7 12h7M7 16h5',
  files: 'M14 2H5v17h14V7zM14 2v5h5M8 11h8M8 15h5',
  more: 'M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2M12 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2M19 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2',
  refresh: 'M20 10a8 8 0 1 0-2 8M20 4v6h-6',
  new: 'M12 5v14M5 12h14',
  discard: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  return: 'M9 5 3 11l6 6M4 11h11a6 6 0 0 1 6 6v2',
  back: 'M19 12H5m6-6-6 6 6 6',
  collapse: 'm7 10 5 5 5-5',
  expand: 'm7 14 5-5 5 5',
  locate: 'M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  expandAll: 'm7 9 5-5 5 5M7 15l5 5 5-5',
  collapseAll: 'm7 5 5 5 5-5M7 19l5-5 5 5',
  options: 'M3 7h8m4 0h6M3 17h2m4 0h12M11 4v6M8 14v6',
  path: 'M7 17h8a4 4 0 0 0 0-8H9m3-3L9 9l3 3M7 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  open: 'M3 18V5h6l2 2h8v3M3 19l3-8h15l-3 8z',
  save: 'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  share: 'm9 15 6-6m-7 3-2 2a3.5 3.5 0 0 0 5 5l3-3m2-4 2-2a3.5 3.5 0 0 0-5-5l-3 3',
  readable: 'm3 18 5-13 5 13M5 14h6m3-3c5-3 6 1 6 3v4m0-5c-7-1-7 7 0 3',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  popout: 'M7 17 17 7M9 7h8v8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-1.5a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V20a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H4a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V4a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H20a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z',
  source: 'm8 9-4 3 4 3m8-6 4 3-4 3m-5 2 2-10',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16v-4m0-4h.01',
  warning: 'M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01',
};

export function ControlIcon({ name }) {
  return <svg className="lm-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={strokes[name]} /></svg>;
}

export function RailToggle({ open, controls, onClick }) {
  return <button className="lm-rail-toggle" type="button" aria-label="Toggle diagram navigation"
    title={open ? 'Hide Contents' : 'Show Contents'} aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onClick}>
    <svg className="lm-control-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.5" aria-hidden="true" focusable="false">
      <rect x="2" y="3" width="16" height="14" rx="3" />
      <path d="M8 3v14" />
      {open && <path d="M8 3H5a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h3Z" stroke="none" fill="currentColor" opacity=".24" />}
    </svg>
  </button>;
}
