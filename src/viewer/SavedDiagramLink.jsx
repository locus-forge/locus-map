import { ControlIcon } from './ControlIcon.jsx';
import React, { useState } from 'react';

export function savedDiagramAddress(location, binding, project, viewId) {
  if (!binding) return null;
  const url = new URL(location.pathname, location.origin);
  if (project?.route) {
    url.searchParams.set('project', project.catalog.project);
    url.searchParams.set('map', project.route.map);
  } else {
    url.searchParams.set('document', binding.path);
  }
  url.searchParams.set('view', viewId);
  if (project?.route?.node) url.searchParams.set('node', project.route.node);
  return url.href;
}

export function SavedDiagramLink({ address, dirty, group, status, readOnlyReason }) {
  const [copied, setCopied] = useState('');
  const label = address ? 'Share saved diagram' : 'How to open this file in another browser';
  return <details name={group} className="lm-saved-link" onToggle={() => setCopied('')}>
    <summary className="lm-icon-button" title={label} aria-label={label}><ControlIcon name="share" /></summary>
    <div className="lm-saved-link-body">{status && <p role="status">{status}</p>}{readOnlyReason && <p>{readOnlyReason}</p>}{address ? <>
      <p>{dirty ? 'Unsaved edits are only in this tab. The link opens the last saved version.' : 'This read-only address works in another tab or browser on this computer while the viewer runs.'}</p>
      <a href={address} target="_blank" rel="noopener noreferrer">Open saved diagram in a new tab</a>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(address); setCopied('Address copied.'); }
        catch { setCopied('Copy the link address from the link above.'); }
      }}>Copy address</button>
      {copied && <span role="status">{copied}</span>}
    </> : <p>This import is available in this tab only. Download a copy to keep edits, then launch
      {' '}<code>locus-map view FILE</code> with the saved file. Open the printed address and choose Share saved diagram.</p>}</div>
  </details>;
}
