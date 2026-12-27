import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { taskRelationKey } from '../tasks/taskIndex.js';
import { taskStatusColor } from '../adapter/cards/taskStatus.js';
import { DiagramViewer } from './DiagramViewer.jsx';
import { inspectSavedSemanticScene, resolveSavedSemanticSelection } from '../adapter/index.js';
import { openChainBundle } from './chainInstallation.js';
import './projectTasks.css';

const messages = {
  unconfigured: 'No task source configured. Add [[taskSources]] to this library’s locus-map.toml with a locally authorized source_root.',
  missing: 'The configured task directory is missing. Check its path and restart the viewer.',
  unavailable: 'This task source is unavailable. Check directory access, task records and links, then reopen the viewer.',
  unauthored: 'No project map module found. Use the Locus Map skill to author the configured .mjs file.',
  unbuilt: 'Build this map from the configured repository root, then refresh.',
  outdated: 'The task inputs have changed. Showing the last built diagram.',
  invalid: 'The built task map is invalid. Check the project module and rebuild.',
  empty: 'No task records found in this directory.',
};

export function ProjectTasks({ project, workspace, onReady, toolbarTarget }) {
  const sources = project?.taskSources ?? [];
  const [source, setSource] = useState(sources[0]?.id);
  const selectedSource = sources.find(item => item.id === source);
  if (!sources.length) return <p className="lm-task-message" role="status">{messages.unconfigured}</p>;
  return <TaskSource key={source} projectId={project.id} source={selectedSource} workspace={workspace} onReady={onReady} toolbarTarget={toolbarTarget}>
    <div className="lm-task-source">
      {sources.length > 1 ? <select aria-label="Task source" value={source} onChange={event => setSource(event.target.value)}>
        {sources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select> : <strong>{sources[0].name}</strong>}
      <code>{selectedSource?.path}/{selectedSource?.map ?? 'map.mjs'}</code>
    </div>
  </TaskSource>;
}

function shellArgument(value) {
  return /^[a-zA-Z0-9_./-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function TaskSource({ projectId, source, workspace, onReady, toolbarTarget, children }) {
  const [refreshCount, refresh] = useState(0);
  const [archive, setArchive] = useState(false);
  const [canvas, setCanvas] = useState({});
  const nextKey = useRef(0);
  const { active, candidate, status, message } = canvas;
  const editor = active?.editor;
  const rebuildCommand = ['locus-map build', '--tasks-dir=' + shellArgument(source.path),
    '--map=' + shellArgument(source.map ?? 'map.mjs'), ...(source.includeArchived ? ['--include-archived'] : [])].join(' ');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const result = await workspace.readTasks(projectId, { source: source.id }, signal);
      if (signal.aborted) return;
      const key = ++nextKey.current;
      setCanvas(previous => {
        const response = { status: result.status, message: result.message, workingDirectory: result.workingDirectory };
        const previousActive = previous.active;
        if (!result.bundle) return { ...response, active: previousActive && { ...previousActive, tasks: [] } };
        if (previousActive && result.revision && previousActive.revision === result.revision) {
          return { ...response, active: { ...previousActive, tasks: result.tasks } };
        }
        return { ...response, active: previousActive && { ...previousActive, tasks: [] },
          candidate: { key, bundle: result.bundle, tasks: result.tasks, revision: result.revision } };
      });
    }
    read().catch(error => {
      if (!signal.aborted) setCanvas(previous => ({ status: 'error', message: error.message,
        active: previous.active && { ...previous.active, tasks: [] } }));
    });
    return () => controller.abort();
  }, [workspace, projectId, source.id, refreshCount]);

  useEffect(() => { if (editor) onReady?.(editor.api); }, [editor, onReady]);
  function installed(slot, api) {
    setCanvas(previous => previous.candidate?.key !== slot.key ? previous : {
      ...previous, active: { ...slot, editor: api }, candidate: null,
    });
  }
  function failed(slot, error) {
    setCanvas(previous => previous.candidate?.key !== slot.key ? previous : {
      ...previous, status: 'error', message: error.message, candidate: null,
    });
  }
  const tasks = active?.tasks ?? [];
  const working = tasks.filter(task => !task.archived), archived = tasks.filter(task => task.archived);
  const showArchive = archived.length > 0 && (archive || !working.length);
  const listed = showArchive ? archived : working;
  function jump(task, inspect = false) {
    if (!editor || !task) return;
    const id = 'task:' + task.id;
    editor.prepareLocation(id)();
    if (inspect) editor.inspectNode(id);
  }
  const readOriginal = useCallback((taskId, signal) => workspace.readTasks(projectId, { source: source.id, task: taskId }, signal),
    [workspace, projectId, source.id]);
  return <div className="lm-task-workspace">
    <aside className="lm-task-rail" aria-label="Task index">
      <div className="lm-task-rail-heading"><h2>Tasks</h2><button type="button" title="Reload the last project map build" onClick={() => {
        editor?.prepareLocation(null)();
        refresh(n => n + 1);
      }}>Refresh</button></div>
      {children}
      {tasks.length > 0 && <>
        <nav aria-label="Locate tasks on canvas">{[[false, 'Working', working], [true, 'Archive', archived]].map(([isArchive, label, items]) =>
          <button type="button" key={label} disabled={!items.length || !editor} aria-pressed={isArchive === showArchive}
            onClick={() => { setArchive(isArchive); jump(items[0]); }}>{label}<span>{items.length}</span></button>)}</nav>
        <section className="lm-task-list" aria-label={showArchive ? 'Archived tasks' : 'Working tasks'}>
          {listed.map(task => <button type="button" key={task.id} disabled={!editor} onClick={() => jump(task, true)}>
            <span className="lm-task-row-heading"><strong>{task.id}</strong>
              <span className="lm-task-status" style={{ backgroundColor: taskStatusColor(task.status) }}>{task.status}</span>
            </span>{task.title}</button>)}
        </section>
      </>}
    </aside>
    <section className="lm-task-main" aria-label="Task canvas">
      {status && status !== 'ready' && <div className={active ? 'lm-task-layout-notice' : 'lm-task-message'} role="status">
        {messages[status] ?? message}
        {['unbuilt', 'outdated'].includes(status) && <div>Run in <code>{canvas.workingDirectory ?? "the configured task repository root"}</code>:<br /><code>{rebuildCommand}</code></div>}
      </div>}
      {!active && !status && <p className="lm-task-message" role="status">Loading tasks…</p>}
      {[active, candidate].filter(Boolean).map(slot => <div key={slot.key}
        className={slot === active ? 'lm-task-canvas' : 'lm-task-canvas lm-project-staged'} inert={slot === active ? undefined : ''}>
        <TaskDiagram slot={slot} readOriginal={readOriginal} toolbarTarget={slot === active ? toolbarTarget : null}
          onInstalled={api => installed(slot, api)} onError={error => failed(slot, error)} />
      </div>)}
    </section>
  </div>;
}

function TaskDiagram({ slot, readOriginal, onInstalled, onError, toolbarTarget }) {
  const [installation, setInstallation] = useState(null);
  const errorHandler = useRef(onError);
  errorHandler.current = onError;
  useEffect(() => {
    let disposed = false, owned;
    openChainBundle(slot.bundle).then(result => {
      if (disposed) result.dispose();
      else { owned = result; setInstallation(result); }
    }).catch(error => { if (!disposed) errorHandler.current(error); });
    return () => { disposed = true; owned?.dispose(); };
  }, [slot.bundle]);
  const viewId = installation?.chain.rootViewId;
  const model = installation?.projected.get(viewId), scene = installation?.scenes.get(viewId);
  const view = installation?.chain.views.find(item => item.id === viewId);
  const sourceDescription = installation?.model.description;
  const inspectScene = useCallback((model, candidate) => inspectSavedSemanticScene(model, candidate, {
    baselineScene: scene, sourceDescription,
  }), [scene, sourceDescription]);
  const resolveSelection = useCallback((model, candidate, ids) => resolveSavedSemanticSelection(model, candidate, ids, {
    baselineScene: scene, sourceDescription,
  }), [scene, sourceDescription]);
  const previews = useMemo(() => new Map(slot.tasks?.map(task => ['task:' + task.id, task])), [slot.tasks]);
  const relationKeys = useMemo(() => model && taskRelationKey(model), [model]);
  if (!scene) return null;
  return <DiagramViewer viewOnly toolbarTarget={toolbarTarget} initialFraming="readable" model={model} scene={scene}
    buildProvenance={installation.provenance}
    assetUrls={installation.assetUrls} sourceDescription={sourceDescription} readingTree={view?.readingTree}
    inspectScene={inspectScene} resolveSelection={resolveSelection} onInstalled={onInstalled} onInstallError={onError}
    originalBinding={{ previews, readOriginal, relationKeys, compactLinks: !model.edges.length }} />;
}
