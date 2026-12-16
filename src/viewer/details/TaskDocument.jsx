import React, { useEffect, useState } from 'react';
import { PathActionButtons } from '../PathActions.jsx';
import { LocalMarkdownBody } from './ReadingMarkdown.jsx';

export function useTaskDocument(task, readOriginal) {
  const [loaded, setLoaded] = useState(null);
  const [activeTask, setActiveTask] = useState(task);
  if (activeTask !== task) {
    setActiveTask(task);
    setLoaded(null);
  }
  useEffect(() => {
    setLoaded(null);
    if (!task) return;
    const controller = new AbortController();
    async function read() {
      const record = await readOriginal(task.id, controller.signal);
      if (controller.signal.aborted) return;
      if (record.status !== 'original' || record.id !== task.id || record.path !== task.locator) {
        throw new Error('The original task is unavailable or has moved. Refresh tasks to reload this source.');
      }
      setLoaded({ task, record });
    }
    read().catch(error => { if (!controller.signal.aborted) setLoaded({ task, error: error.message }); });
    return () => controller.abort();
  }, [task, readOriginal]);
  return activeTask === task && loaded?.task === task ? loaded : null;
}

export function TaskDocument({ task, document }) {
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (status !== 'Path copied.') return;
    const timer = setTimeout(() => setStatus(''), 1600);
    return () => clearTimeout(timer);
  }, [status]);
  const { record, error } = document ?? {};
  return <>
    {record ? <article aria-label="Original task document">
      {task.locator && <header className="lm-material-source lm-material-source-top">
        <div className="lm-source-path">
          <code title={task.locator}>{task.locator}</code>
          <PathActionButtons copyValue={task.locator} onStatus={setStatus} />
        </div>
        {status && <span className="lm-source-action-status" role="status">{status}</span>}
      </header>}
      {record.description && <blockquote className="lm-author-note" data-card-section="note" tabIndex={-1}>
        <strong>Note</strong><p className="lm-task-description">{record.description}</p>
      </blockquote>}
      <LocalMarkdownBody body={record.body} original={record.text} title={record.title} id={record.id} />
      <details className="lm-markdown-source"><summary>View original Markdown</summary><pre tabIndex={0}>{record.text}</pre></details>
    </article> : <p role="status">{error ?? 'Loading original task document…'}</p>}
    {(task.references.length > 0 || task.remaining > 0) && <details className="lm-card-section">
      <summary>Task references</summary>
      <ul>{task.references.map((ref, index) => <li key={index}>{ref}</li>)}</ul>
      {task.remaining > 0 && <p>{task.remaining} more unresolved references in the original.</p>}
    </details>}
  </>;
}
