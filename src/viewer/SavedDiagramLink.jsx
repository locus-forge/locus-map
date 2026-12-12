import React, { useState } from 'react';
import { ControlIcon } from './ControlIcon.jsx';

export function projectBookmark(origin, tab) {
  const url = new URL('/', origin);
  url.search = new URLSearchParams({ tab, exact: '1' });
  return url;
}

export function savedDiagramAddress(location, binding, project, viewId, node = project?.route?.node) {
  if (!binding) return null;
  const tab = project?.route && project.catalog.library?.tab;
  const url = tab ? projectBookmark(location.origin, tab) : new URL(location.pathname, location.origin);
  if (project?.route) {
    if (!tab) {
      url.searchParams.set('project', project.catalog.project);
    }
    url.searchParams.set('map', project.route.map);
  } else {
    url.searchParams.set('document', binding.path);
  }
  url.searchParams.set('view', viewId);
  if (node) url.searchParams.set('node', node);
  return url.href;
}

function bookmarkChoices(address) {
  const url = new URL(address);
  const choices = [];
  if (url.searchParams.has('node')) choices.push(['Card', url.href]);
  url.searchParams.delete('node');
  choices.push(['View', url.href]);
  url.searchParams.delete('view');
  choices.push(['Map', url.href]);
  url.searchParams.delete('map');
  choices.push(['Project', url.href]);
  return choices;
}

export function SavedDiagramLink({ address, cardLabel, dirty, group, status, readOnlyReason }) {
  const [copied, setCopied] = useState('');
  const label = address ? 'Share saved diagram' : 'How to open this file in another browser';
  const named = address && new URL(address).searchParams.has('tab');
  async function copy(url, name) {
    try { await navigator.clipboard.writeText(url); setCopied(name + ' copied.'); }
    catch { setCopied('Use the link to copy its address manually.'); }
  }
  return <details name={group} className="lm-saved-link" onToggle={() => setCopied('')}>
    <summary className="lm-icon-button" title={label} aria-label={label}><ControlIcon name="share" /></summary>
    <div className="lm-saved-link-body">{status && <p role="status">{status}</p>}{readOnlyReason && <p>{readOnlyReason}</p>}{address ? <>
      {dirty && <p>Unsaved edits are only in this tab. Links open the last saved version.</p>}
      {named ? <>
        <strong>Read-only links</strong>
        <p>Reopen on this computer after restart with the same port, project name and saved target.</p>
        {bookmarkChoices(address).map(([name, url]) => <div className="lm-bookmark" key={name}>
          <a href={url} target="_blank" rel="noopener noreferrer">{name}{name === 'Card' && cardLabel ? ' · ' + cardLabel : ''}</a>
          <button type="button" aria-label={`Copy ${name.toLowerCase()} link`} onClick={() => copy(url, name + ' link')}>Copy</button>
        </div>)}
      </> : <>
        <p>This read-only link is for the current viewer session. A stable project bookmark needs a registered, addressable tab name.</p>
        <a href={address} target="_blank" rel="noopener noreferrer">Open saved diagram in a new tab</a>
        <button type="button" onClick={() => copy(address, 'Address')}>Copy address</button>
      </>}
      {copied && <span role="status">{copied}</span>}
    </> : <p>This import is available in this tab only. Download a copy to keep edits, then launch
      {' '}<code>locus-map view FILE</code> with the saved file. Open the printed address and choose Share saved diagram.</p>}</div>
  </details>;
}
