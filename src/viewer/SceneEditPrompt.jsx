import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { describeSceneEdits, sceneEditChanges } from './sceneEditPrompt.js';
import { createEditHandoff, downloadEditHandoff, snapshotEditScene } from './editHandoff.js';

async function copyDraftPng(readHandoff) {
  const clipboard = navigator.clipboard;
  if (!clipboard?.write || !window.ClipboardItem || ClipboardItem.supports?.('image/png') === false) {
    return 'Image clipboard is unavailable here. Use Download PNG instead.';
  }

  // Start the write in the click handler. Awaiting the render first can lose clipboard permission.
  let renderFailure;
  const png = readHandoff().then(async data => {
    if (!data) {
      renderFailure = 'Finish the current edit before copying.';
      throw new Error(renderFailure);
    }
    const { renderDraftPng } = await import('./editHandoffPreview.js');
    return renderDraftPng(data.after, data.model);
  });
  // Permission may be refused before the browser reads the item's promise.
  png.catch(error => { renderFailure ??= 'Could not render the draft PNG. ' + error.message + ' Use Download PNG instead.'; });
  try {
    await clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return 'Draft PNG copied. Paste it into your prompt.';
  } catch (error) {
    if (renderFailure) return renderFailure;
    return error.name === 'NotAllowedError' || error.name === 'SecurityError'
      ? 'Clipboard access was denied. Use Download PNG instead.'
      : 'Could not copy the draft PNG. Use Download PNG instead.';
  }
}

export function EditHandoffButton({ readHandoff, disabled, copyPrompt, promptText }) {
  const [exporting, setExporting] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const pending = useRef(false);
  const busy = disabled || Boolean(exporting);
  const share = async format => {
    if (pending.current) return;
    pending.current = true;
    setExporting(format);
    setFeedback(null);
    try {
      if (format === 'prompt') return setFeedback(await copyPrompt());
      if (format === 'copy-png') return setFeedback({ message: await copyDraftPng(readHandoff) });
      const data = await readHandoff();
      if (!data) return setFeedback({ message: 'Finish the current edit before exporting.' });
      const { renderDraftPng, renderEditHandoffPreview } = await import('./editHandoffPreview.js');
      if (format === 'png') {
        downloadEditHandoff(data, await renderDraftPng(data.after, data.model));
        return setFeedback({ message: 'Draft PNG ready. Attach it to your prompt.' });
      }
      const handoff = createEditHandoff(data);
      handoff.preview = await renderEditHandoffPreview(handoff);
      downloadEditHandoff(handoff);
      setFeedback({ message: handoff.preview.error
        ? 'Edits exported. PNG previews could not be rendered.'
        : 'Edits exported. Give the downloaded file to your authoring agent.' });
    } catch (error) {
      setFeedback({ message: 'Could not share the draft. ' + error.message });
    } finally {
      pending.current = false;
      setExporting(null);
    }
  };

  return <>
    {copyPrompt && <button type="button" disabled={busy} onClick={() => share('prompt')}>Copy prompt</button>}
    <button type="button" disabled={busy} onClick={() => share('copy-png')}>
      {exporting === 'copy-png' ? 'Copying PNG…' : 'Copy PNG'}
    </button>
    <button type="button" disabled={busy} onClick={() => share('png')}>
      {exporting === 'png' ? 'Rendering…' : 'Download PNG'}
    </button>
    <button type="button" disabled={busy} onClick={() => share('json')}>
      {exporting === 'json' ? 'Exporting edits…' : 'Export edits'}
    </button>
    {feedback && (feedback.prompt === undefined || feedback.prompt === promptText) && <span role="status">{feedback.message}</span>}
  </>;
}

const emptyPreview = { text: '', highlights: [] };

export function SceneEditPrompt({ promptTarget, api, baseline, target, model, drift, readDraft, inspectScene, flush, bound, revision }) {
  const [expanded, setExpanded] = useState(false), [preview, setPreview] = useState(emptyPreview);
  const [intent, setIntent] = useState('');
  const visible = Boolean(promptTarget) || expanded;
  const text = useRef(null);
  const withIntent = prompt => prompt && intent.trim()
    ? 'Intended change: ' + JSON.stringify(intent.trim()) + '\n\n' + prompt : prompt;
  const promptText = withIntent(preview.text);
  const generate = (draft = readDraft()) => {
    if (!draft) return emptyPreview;
    const inspection = inspectScene(model, draft);
    const changes = sceneEditChanges(baseline.elements, draft.elements);
    // Only managed editors normalize native grid defaults against the opened scene.
    const settings = (promptTarget ? ['viewBackgroundColor', 'gridModeEnabled', 'gridSize', 'gridStep'] : ['viewBackgroundColor'])
      .filter(key => draft.appState?.[key] !== baseline.appState?.[key])
      .map(key => key + ': ' + JSON.stringify(draft.appState?.[key] ?? null));
    const prompt = describeSceneEdits({ target, model, changes, settings, elements: draft.elements,
      diagnostics: inspection.valid ? [] : inspection.diagnostics });
    if (!prompt.text && promptTarget && revision?.opened !== revision?.known?.()) {
      return { ...emptyPreview, text: 'This draft matches the view as opened, but differs from the latest save. Compare the draft PNG with the saved view before updating the source.\nTarget: ' + JSON.stringify(target) };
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
    if (!await flush()) return { message: 'Finish the current edit before copying.' };
    const latest = generate();
    setPreview(latest);
    const prompt = withIntent(latest.text);
    if (!prompt) return { prompt, message: 'No element changes to copy.' };
    try {
      await navigator.clipboard.writeText(prompt);
      return { prompt, message: 'Prompt copied. Paste it before copying the PNG.' };
    } catch {
      requestAnimationFrame(() => { text.current?.focus(); text.current?.select(); });
      return { prompt, message: 'Select and copy the prompt below.' };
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
    {drift && <p className="lm-drift" role="alert"><strong>Save blocked.</strong> Review these changes with your agent before saving.</p>}
    {preview.highlights.length > 0 && <ul className="lm-edit-highlights" aria-label="Key changes">
      {preview.highlights.slice(0, 3).map(({ name, detail }, index) =>
        <li key={index}><strong>{name}</strong> {detail}</li>)}
    </ul>}
    {promptText && <label className="lm-edit-intent">What did you intend to change? (optional)
      <input type="text" value={intent} maxLength={500} onChange={event => setIntent(event.target.value)}
        placeholder="Add context for your agent" />
    </label>}
    <p>Paste the prompt first, then the PNG. Use <strong>Export edits</strong> for exact connections and before-and-after previews.</p>
    <div className="lm-handoff-actions">
      <EditHandoffButton readHandoff={readHandoff} copyPrompt={copy} promptText={promptText} />
    </div>
    {promptText ? <textarea ref={text} aria-label="Prompt for the authoring agent" readOnly value={promptText} /> : <p>No element changes in this view.</p>}
    <p>{bound ? 'Refresh library keeps this draft open. Discard opens the latest saved version.' : 'Open the rebuilt file to see the agent’s changes.'} Reloading the tab loses unsaved edits.</p>
  </>;
  if (promptTarget) return createPortal(body, promptTarget);
  return <details className={'lm-edit-prompt' + (drift ? ' lm-drift' : '')}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Prompt{drift && <span> · Reconciliation needed</span>}</summary>
    {expanded && <div className="lm-edit-prompt-body">{body}</div>}
  </details>;
}
