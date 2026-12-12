import React, { createContext, useCallback, useContext } from 'react';

// Both display grammars call this in reading order, after suppressing any
// repeated task title. Synthetic Inspector destinations live outside the index.
export function createHeadingIndex() {
  const headings = [], used = new Set(), suffixes = new Map();
  function target(text, level, line) {
    text = text.trim();
    const base = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '').trim().replace(/\s+/gu, '-') || 'section';
    let id = base, suffix = suffixes.get(base) ?? 1;
    while (used.has(id)) id = `${base}-${suffix++}`;
    used.add(id);
    suffixes.set(base, suffix);
    headings.push({ id, text, level, line });
    return { 'data-heading-id': id, 'data-heading-line': line, tabIndex: -1 };
  }
  return { headings, target };
}

// Registration follows the mounted body, including late linked originals.
// Keep notes, raw disclosures and embedded HTML outside this channel.
export const MarkdownReader = createContext(null);

export function MarkdownDocument({ headings, children }) {
  const register = useContext(MarkdownReader);
  const attach = useCallback(body => register?.(body && { body, headings }), [register, headings]);
  return <div className="lm-commonmark-body" ref={attach} tabIndex={-1}>{children}</div>;
}
