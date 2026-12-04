import React, { useEffect, useRef, useState } from 'react';
import { formatSceneEditPrompt, sceneEditChanges } from './sceneEditPrompt.js';

export function SceneEditPrompt({ api, baseline, target, model, drift, readDraftElements, inspectScene, flush, bound }) {
  const [expanded, setExpanded] = useState(false), [preview, setPreview] = useState('');
  const [feedback, setFeedback] = useState(null);
  const text = useRef(null);
  const generate = () => {
    const elements = readDraftElements();
    if (!elements) return '';
    const inspection = inspectScene(model, elements);
    return formatSceneEditPrompt({ target, model, changes: sceneEditChanges(baseline, elements),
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

  return <details className={'lm-edit-prompt' + (drift ? ' lm-drift' : '')}
    onToggle={event => { setExpanded(event.currentTarget.open); setFeedback(null); }}>
    <summary>Prompt{drift && <span> · Reconciliation needed</span>}</summary>
    {expanded && <div className="lm-edit-prompt-body">
      <p>{drift ? 'Scene and model are out of sync. Inspection and valid export require reconciliation. ' : ''}
        Copy the changes for your authoring agent. Keep this draft open until you have the prompt.</p>
      <button type="button" onClick={copy}>Copy prompt</button>
      <span role="status">{(feedback?.prompt === undefined || feedback.prompt === preview) && feedback?.message}</span>
      {preview ? <textarea ref={text} aria-label="Prompt for the authoring agent" readOnly value={preview} /> : <p>No element changes in this view.</p>}
      <p>{bound ? 'After the agent rebuilds the file in place, reload to open the disk version. If the file was replaced, relaunch the viewer.' : 'After the agent rebuilds the document, open the new file in the viewer.'} Reloading discards unsaved edits.</p>
    </div>}
  </details>;
}
