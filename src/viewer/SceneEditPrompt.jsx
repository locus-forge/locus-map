import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { formatSceneEditPrompt, sceneEditChanges } from './sceneEditPrompt.js';
import { createEditHandoff, downloadEditHandoff, snapshotEditScene } from './editHandoff.js';

export function EditHandoffButton({ readHandoff, disabled }) {
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const download = async () => {
    if (pending.current) return;
    pending.current = true;
    setExporting(true);
    setMessage('');
    try {
      const data = await readHandoff();
      if (!data) { setMessage('Finish the current edit before exporting.'); return; }
      const handoff = createEditHandoff(data);
      const { renderEditHandoffPreview } = await import('./editHandoffPreview.js');
      handoff.preview = await renderEditHandoffPreview(handoff);
      downloadEditHandoff(handoff);
      setMessage(handoff.preview.error
        ? 'Edits exported. PNG previews could not be rendered.'
        : 'Edits exported. Give the downloaded file to your authoring agent.');
    } catch (error) {
      setMessage('Could not export edits. ' + error.message);
    } finally {
      pending.current = false;
      setExporting(false);
    }
  };

  return <><button type="button" disabled={disabled || exporting} onClick={download}>{exporting ? 'Exporting edits…' : 'Export edits'}</button>
    {message && <span role="status">{message}</span>}</>;
}

export function SceneEditPrompt({ promptTarget, api, baseline, target, model, drift, readDraftElements, inspectScene, flush, bound, revision }) {
  const [expanded, setExpanded] = useState(false), [preview, setPreview] = useState('');
  const [feedback, setFeedback] = useState(null);
  const text = useRef(null);
  const generate = () => {
    const elements = readDraftElements();
    if (!elements) return '';
    const inspection = inspectScene(model, elements);
    return formatSceneEditPrompt({ target, model, changes: sceneEditChanges(baseline.elements, elements),
      diagnostics: inspection.valid ? [] : inspection.diagnostics });
  };

  useEffect(() => {
    if (!expanded) return;
    let timer;
    const update = () => setPreview(generate());
    update();
    // Only an expanded preview needs live updates. Read once after a burst of
    // native edits; Copy always takes a fresh snapshot.
    const off = api.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(update, 140);
    });
    return () => { clearTimeout(timer); off(); };
  }, [api, expanded, baseline, target, model, readDraftElements, inspectScene]);

  const copy = async () => {
    if (!await flush()) { setFeedback({ message: 'Finish the current edit before copying.' }); return; }
    const prompt = generate();
    setPreview(prompt);
    if (!prompt) { setFeedback({ prompt, message: 'No element changes to copy.' }); return; }
    try {
      await navigator.clipboard.writeText(prompt);
      setFeedback({ prompt, message: 'Prompt copied. Your draft is still open.' });
    } catch {
      setFeedback({ prompt, message: 'Select and copy the prompt below.' });
      requestAnimationFrame(() => { text.current?.focus(); text.current?.select(); });
    }
  };

  const readHandoff = async () => {
    if (!await flush()) return null;
    const elements = readDraftElements();
    if (!elements) return null;
    return {
      target: { ...target, kind: 'semantic-view', openedRevision: revision?.opened ?? null, knownRevision: revision?.known?.() ?? null },
      before: snapshotEditScene(baseline),
      after: snapshotEditScene({ elements, appState: api.getAppState(), files: api.getFiles() }),
      model, inspectScene,
    };
  };

  const prompt = <details className={'lm-edit-prompt' + (drift ? ' lm-drift' : '')}
    onToggle={event => { setExpanded(event.currentTarget.open); setFeedback(null); }}>
    <summary>Prompt{drift && <span> · Reconciliation needed</span>}</summary>
    {expanded && <div className="lm-edit-prompt-body">
      <p>{drift ? 'Scene and model are out of sync. Saving this draft requires reconciliation. ' : ''}
        Give your authoring agent the exported edits or copy the text prompt.</p>
      <button type="button" onClick={copy}>Copy prompt</button>
      <span role="status">{(feedback?.prompt === undefined || feedback.prompt === preview) && feedback?.message}</span>
      <EditHandoffButton readHandoff={readHandoff} />
      {preview ? <textarea ref={text} aria-label="Prompt for the authoring agent" readOnly value={preview} /> : <p>No element changes in this view.</p>}
      <p>{bound ? 'Keep a copy of unsaved edits before using Refresh library to open the rebuilt file.' : 'After the agent rebuilds the document, open the new file in the viewer.'} Reloading discards unsaved edits.</p>
    </div>}
  </details>;
  return promptTarget ? createPortal(prompt, promptTarget) : prompt;
}
