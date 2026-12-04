import React, { useEffect, useState } from 'react';

export function MapInputNotice({ workspace, project, documentId, session, refreshDocument }) {
  const [observation, setObservation] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    let reading = false;
    async function check() {
      if (reading || document.visibilityState === 'hidden') return;
      reading = true;
      try {
        const result = await workspace.readMapInputs(project, documentId, controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === 'unchanged-since-build' && result.admittedRevision !== session.savedRevision) {
          setObservation({ status: 'published' });
          return;
        }
        setObservation(result);
      } catch {
        if (!controller.signal.aborted) setObservation({ status: 'unknown' });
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
  }, [workspace, project, documentId, session]);

  if (observation?.status === 'reconnect') return <p className="lm-map-input-notice" role="status">A recorded build is on disk. The current file binding could not read it. Restart the project viewer to connect to the replacement.</p>;
  if (observation?.status === 'published') return <p className="lm-map-input-notice" role="status">A new saved build is ready. <button type="button" onClick={refreshDocument}>Open saved build</button></p>;
  if (observation?.status === 'unknown') return <p className="lm-map-input-notice" role="status">The configured map inputs could not be verified.</p>;
  if (observation?.status === 'unchanged-since-open') return <p className="lm-map-input-notice" role="status">No successful build is recorded for these inputs. Checking for changes while the viewer is open.</p>;
  if (observation?.status === 'different-from-build') return <p className="lm-map-input-notice" role="status">The declared inputs match the last build. The saved diagram differs and may contain layout edits. Recorded build: <code>.locus-map/{observation.artifact}</code></p>;
  if (observation?.status !== 'changed') return null;
  return <p className="lm-map-input-notice" role="status">Map inputs changed since {observation.sinceBuild ? 'the last recorded build' : 'the viewer opened'}: {observation.inputs.join(', ')}. {observation.command ? <><br /><code>{observation.command}</code></> : 'Check the last build of this diagram.'}</p>;
}
