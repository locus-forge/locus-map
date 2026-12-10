import React, { useEffect, useState } from 'react';

function summarizeProjectChanges(observation) {
  const parts = [];
  if (observation?.added?.length) parts.push(`added: ${observation.added.join(', ')}`);
  if (observation?.removed?.length) parts.push(`removed: ${observation.removed.join(', ')}`);
  if (observation?.changed?.length) parts.push(`updated: ${observation.changed.join(', ')}`);
  return parts.join('; ');
}

export function MapInputNotice({ workspace, project, documentId, session, refreshDocument, refreshLibrary, catalogFreshness = null, monitorWorkspace = true }) {
  const [polled, setPolled] = useState(null);
  const [trackedFreshness, setTrackedFreshness] = useState(catalogFreshness);
  const [copyStatus, setCopyStatus] = useState('');
  const pollEnabled = Boolean(monitorWorkspace && workspace);

  // Reset stale polled state immediately when Refresh library delivers a fresher catalogFreshness.
  if (trackedFreshness !== catalogFreshness) {
    setTrackedFreshness(catalogFreshness);
    setPolled(null);
  }
  const activePolled = trackedFreshness === catalogFreshness ? polled : null;

  const observation = pollEnabled ? (activePolled ?? catalogFreshness) : catalogFreshness;
  const mainNotice = observation?.status === 'project-changed'
    ? observation
    : (observation?.mainFreshness ?? (activePolled ? null : catalogFreshness));

  useEffect(() => {
    setCopyStatus('');
  }, [project, documentId, mainNotice?.command, observation?.command]);

  useEffect(() => {
    if (!pollEnabled) {
      setPolled(null);
      return;
    }
    const controller = new AbortController();
    let reading = false;
    async function check() {
      if (reading || document.visibilityState === 'hidden') return;
      reading = true;
      try {
        const result = await workspace.readMapInputs(project, documentId, controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === 'unchanged-since-build' && result.admittedRevision !== session.savedRevision) {
          setPolled({ status: 'published', ...(result.mainFreshness && { mainFreshness: result.mainFreshness }) });
          return;
        }
        setPolled(result);
      } catch {
        if (!controller.signal.aborted) setPolled({ status: 'unknown' });
      } finally { reading = false; }
    }
    check();
    const timer = window.setInterval(check, 5000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [pollEnabled, workspace, project, documentId, session, catalogFreshness]);

  async function copyCommand(command) {
    if (!command) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(command);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Select and copy manually');
    }
  }

  let inputNotice = null;
  if (observation?.status === 'reconnect') {
    inputNotice = <p className="lm-map-input-notice" role="status">
      A new saved build replaced the file on disk.{' '}
      {refreshLibrary
        ? <button type="button" onClick={refreshLibrary}>Refresh library</button>
        : 'Select Refresh library to load the replacement.'}
    </p>;
  } else if (observation?.status === 'published') {
    inputNotice = <p className="lm-map-input-notice" role="status">A new saved build is ready. <button type="button" onClick={refreshDocument}>Open saved build</button></p>;
  } else if (observation?.status === 'unknown') {
    inputNotice = <p className="lm-map-input-notice" role="status">The configured map inputs could not be verified.</p>;
  } else if (observation?.status === 'unchanged-since-open') {
    inputNotice = <p className="lm-map-input-notice" role="status">No successful build is recorded for these inputs. Checking for changes while the viewer is open.</p>;
  } else if (observation?.status === 'different-from-build') {
    inputNotice = <p className="lm-map-input-notice" role="status">The declared inputs match the last build. The saved diagram differs and may contain layout edits. Recorded build: <code>.locus-map/{observation.artifact}</code></p>;
  } else if (observation?.status === 'changed') {
    inputNotice = <p className="lm-map-input-notice" role="status">Map inputs changed since {observation.sinceBuild ? 'the last recorded build' : 'the viewer opened'}: {observation.inputs.join(', ')}. {observation.command ? <><br /><code>{observation.command}</code></> : 'Check the last build of this diagram.'}</p>;
  }

  let projectNotice = null;
  if (mainNotice?.status === 'project-changed') {
    const summary = summarizeProjectChanges(mainNotice);
    projectNotice = <p className="lm-map-input-notice" role="status" data-notice-kind="main-freshness">
      Project pages changed{summary ? ` (${summary})` : ''} — rebuild main.
      {mainNotice.command && <>{' '}<code>{mainNotice.command}</code>{' '}<button type="button" onClick={() => copyCommand(mainNotice.command)}>{copyStatus || 'Copy command'}</button></>}
    </p>;
  } else if (mainNotice?.status === 'unknown' && observation?.status !== 'unknown') {
    projectNotice = <p className="lm-map-input-notice" role="status" data-notice-kind="main-freshness">The project page freshness could not be verified.</p>;
  }

  if (!inputNotice && !projectNotice) return null;
  return <>{inputNotice}{projectNotice}</>;
}
