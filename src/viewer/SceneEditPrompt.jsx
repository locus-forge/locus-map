import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { formatSceneEditPrompt, sceneEditChanges } from './sceneEditPrompt.js';
import { createEditHandoff, downloadEditHandoff, snapshotEditScene } from './editHandoff.js';

export function EditHandoffButton({ readHandoff, disabled }) {
  const [exporting, setExporting] = useState(null);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const download = async format => {
    if (pending.current) return;
    pending.current = true;
    setExporting(format);
    setMessage('');
    try {
      const data = await readHandoff();
      if (!data) { setMessage('Finish the current edit before exporting.'); return; }
      if (format === 'png') {
        const { renderDraftPng } = await import('./editHandoffPreview.js');
        const png = await renderDraftPng(data.after, data.model);
        downloadEditHandoff(data, png);
        setMessage('Draft PNG ready. Attach it to your prompt.');
        return;
      }
      const handoff = createEditHandoff(data);
      const { renderEditHandoffPreview } = await import('./editHandoffPreview.js');
      handoff.preview = await renderEditHandoffPreview(handoff);
      downloadEditHandoff(handoff);
      setMessage(handoff.preview.error
        ? 'Edits exported. PNG previews could not be rendered.'
        : 'Edits exported. Give the downloaded file to your authoring agent.');
    } catch (error) {
      setMessage((format === 'png' ? 'Could not render the draft PNG. ' : 'Could not export edits. ') + error.message);
    } finally {
      pending.current = false;
      setExporting(null);
    }
  };

  return <>
    <button type="button" disabled={disabled || Boolean(exporting)} onClick={() => download('png')}>
      {exporting === 'png' ? 'Rendering…' : 'Download PNG'}
    </button>
    <button type="button" disabled={disabled || Boolean(exporting)} onClick={() => download('json')}>
      {exporting === 'json' ? 'Exporting edits…' : 'Export edits'}
    </button>
    {message && <span role="status">{message}</span>}</>;
}

export function SceneEditPrompt({ promptTarget, api, baseline, target, model, drift, readDraft, inspectScene, flush, bound, revision }) {
  const [expanded, setExpanded] = useState(false), [preview, setPreview] = useState('');
  const visible = Boolean(promptTarget) || expanded;
  const [feedback, setFeedback] = useState(null);
  const text = useRef(null);
  const generate = (draft = readDraft()) => {
    if (!draft) return '';
    const inspection = inspectScene(model, draft);
    const changes = sceneEditChanges(baseline.elements, draft.elements);
    // Only managed editors normalize native grid defaults against the opened scene.
    const settings = (promptTarget ? ['viewBackgroundColor', 'gridModeEnabled', 'gridSize', 'gridStep'] : ['viewBackgroundColor'])
      .filter(key => draft.appState?.[key] !== baseline.appState?.[key])
      .map(key => key + ': ' + JSON.stringify(draft.appState?.[key] ?? null));
    const prompt = formatSceneEditPrompt({ target, model, changes, settings, diagnostics: inspection.valid ? [] : inspection.diagnostics });
    if (!prompt && promptTarget && revision?.opened !== revision?.known?.()) {
      return 'This draft matches the view as opened, but differs from the latest save. Compare the draft PNG with the saved view before updating the source.\nTarget: ' + JSON.stringify(target);
    }
    return prompt;
  };

  useEffect(() => {
    if (!visible) return;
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
  }, [api, visible, baseline, target, model, readDraft, inspectScene]);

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
    const draft = readDraft();
    if (!draft) return null;
    setPreview(generate(draft));
    return {
      target: { ...target, kind: 'semantic-view', openedRevision: revision?.opened ?? null, knownRevision: revision?.known?.() ?? null },
      before: snapshotEditScene(baseline),
      after: snapshotEditScene(draft),
      model, inspectScene,
    };
  };

  const body = <>
    {drift && <p className="lm-drift" role="alert"><strong>Reconciliation needed.</strong> The drawing no longer matches the model. Ask your agent to reconcile the changes before saving.</p>}
    <p>Copy the prompt and attach a PNG of this draft. Export edits for exact changes and before-and-after previews.</p>
    <div className="lm-handoff-actions">
      <button type="button" onClick={copy}>Copy prompt</button>
      <EditHandoffButton readHandoff={readHandoff} />
    </div>
    <span role="status">{(feedback?.prompt === undefined || feedback.prompt === preview) && feedback?.message}</span>
    {preview ? <textarea ref={text} aria-label="Prompt for the authoring agent" readOnly value={preview} /> : <p>No element changes in this view.</p>}
    <p>{bound ? 'Refresh library keeps this draft open. Discard opens the latest saved version.' : 'Open the rebuilt file to see the agent’s changes.'} Reloading the tab loses unsaved edits.</p>
  </>;
  if (promptTarget) return createPortal(body, promptTarget);
  return <details className={'lm-edit-prompt' + (drift ? ' lm-drift' : '')}
    onToggle={event => { setExpanded(event.currentTarget.open); setFeedback(null); }}>
    <summary>Prompt{drift && <span> · Reconciliation needed</span>}</summary>
    {expanded && <div className="lm-edit-prompt-body">{body}</div>}
  </details>;
}
