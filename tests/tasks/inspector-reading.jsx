import React from 'react';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import { ProjectTasks } from '../../src/viewer/ProjectTasks.jsx';

export async function checkTaskInspector({ root, host, assert, until }) {
  const { canvas, document: saved, original } = await (await fetch('/__task-fixture')).json();
  const tasks = canvas.tasks;
  const binding = value => value && [value.elementId, value.focus, value.gap, value.fixedPoint];
  const geometry = elements => elements.filter(el => ['shape', 'arrow'].includes(el.customData?.locusMap?.role))
    .map(({ id, x, y, width, height, angle, points, roundness, startBinding, endBinding }) =>
      [id, x, y, width, height, angle, points, roundness, binding(startBinding), binding(endBinding)]);
  const expected = JSON.stringify(geometry(saved.bundle.scenes[saved.bundle.chain.rootViewId].elements));
  let api;
  const ready = value => { api = value; };
  root.render(<ViewChainViewer documentClient={{ read: async () => saved }} onReady={ready} />);
  await until(() => api, 'Ordinary saved document did not install');
  assert(JSON.stringify(geometry(api.getSceneElements())) === expected, 'Ordinary viewer changed saved card or arrow geometry');
  api = null;
  const requests = [];
  let currentCanvas = canvas;
  const workspace = { readTasks(projectId, { source, task }, signal) {
    assert(projectId === 'project' && source === 'local', 'Task read used the wrong project or source');
    if (!task) return Promise.resolve(currentCanvas);
    return new Promise(resolve => requests.push({ id: task, signal, resolve }));
  } };
  root.render(<div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
    <ProjectTasks project={{ id: 'project', taskSources: [{ id: 'local', name: 'Local tasks', path: 'items' }] }} workspace={workspace} onReady={ready} />
  </div>);
  const button = id => [...host.querySelectorAll('.lm-task-list button')].find(item => item.querySelector('strong')?.textContent === id);
  const card = () => host.querySelector('.lm-inspector');
  const body = () => card()?.querySelector('.lm-commonmark-body');
  await until(() => button('T-1') && !button('T-1').disabled, 'Task viewer did not install');
  const { locusMap, locusDraw } = canvas.bundle.manifest.provenance.tools;
  const optionsDetails = host.querySelector('.lm-viewer-toolbar .lm-settings');
  const optionsTrigger = optionsDetails?.querySelector(':scope > summary');
  assert(!host.querySelector('.lm-viewer-toolbar > .lm-build-provenance')
    && !host.querySelector('.lm-viewer-body .lm-build-provenance')
    && !host.querySelector('.lm-viewer-version')
    && optionsDetails && !optionsDetails.open,
    'The Tasks tab must keep build versions out of its persistent toolbar and footer');
  optionsTrigger.click();
  const provenance = host.querySelector('.lm-viewer-toolbar .lm-settings-panel .lm-build-provenance[aria-label="Document build versions"]');
  const provenanceEntries = provenance
    ? [...provenance.querySelectorAll('dt')].map((dt, index) => [dt.textContent.trim(), provenance.querySelectorAll('dd')[index]?.textContent.trim()])
    : [];
  const provenanceRect = provenance?.getBoundingClientRect();
  assert(provenance && provenanceRect.width > 0 && provenanceRect.height > 0
    && provenanceEntries.length === 2
    && provenanceEntries[0][0] === 'Locus Map' && provenanceEntries[0][1] === locusMap
    && provenanceEntries[1][0] === 'Locus Draw' && provenanceEntries[1][1] === locusDraw,
    'The Tasks tab must expose the producing versions inside its Diagram Options panel');
  optionsTrigger.click();
  assert(JSON.stringify(geometry(api.getSceneElements())) === expected, 'Tasks regenerated saved card or arrow geometry');
  const initialEditor = api;
  const sameCamera = () => {
    const state = api.getAppState();
    return state.zoom.value === 0.75 && state.scrollX === -150 && state.scrollY === 110;
  };
  api.updateScene({ appState: { zoom: { value: 0.75 }, scrollX: -150, scrollY: 110 } });
  await until(sameCamera, 'Test camera was not installed');
  currentCanvas = { ...canvas, status: 'outdated' };
  host.querySelector('.lm-task-rail-heading button').click();
  await until(() => host.querySelector('.lm-task-layout-notice')?.textContent.includes('locus-map build --tasks-dir=items'), 'Stale map omitted its rebuild command');
  assert(api === initialEditor && sameCamera() && button('T-1') && !button('T-1').disabled, 'An input edit replaced the saved task canvas');
  currentCanvas = { ...canvas, revision: 'broken-candidate', bundle: { manifest: {} } };
  host.querySelector('.lm-task-rail-heading button').click();
  await until(() => host.querySelector('.lm-task-layout-notice') && !host.querySelector('.lm-task-layout-notice code')
    && !host.querySelector('.lm-task-canvas.lm-project-staged'), 'A rejected candidate did not report a read error');
  assert(api === initialEditor && sameCamera() && JSON.stringify(geometry(api.getSceneElements())) === expected, 'A rejected candidate displaced the installed scene');
  currentCanvas = canvas;
  host.querySelector('.lm-task-rail-heading button').click();
  await until(() => button('T-1') && !button('T-1').disabled, 'The retained map lost its index after recovery');
  const labels = tasks.map(task => button(task.id).querySelector('.lm-task-status'));
  assert(labels.every((label, index) => label.textContent === tasks[index].status), 'Index rows must show their source status');
  assert(getComputedStyle(labels[0]).backgroundColor !== getComputedStyle(labels[1]).backgroundColor, 'Planning and doing need distinct fills');
  const idBox = button('T-1').querySelector('strong').getBoundingClientRect();
  const statusBox = labels[0].getBoundingClientRect();
  assert(statusBox.left >= idBox.right && statusBox.top < idBox.bottom, 'The status must sit in the top row to the right of the task ID');
  async function select(id) {
    const before = requests.length;
    button(id).click();
    await until(() => requests.length > before && requests.at(-1).id === id, 'Selecting a task did not read its original');
    return requests.at(-1);
  }
  const first = await select('T-1');
  const second = await select('T-2');
  assert(first.signal.aborted && !body(), 'Task switch retained the previous read or document');
  second.resolve(original);
  await until(() => body()?.querySelector('h2')?.textContent === 'Last heading', 'The full Markdown was not open inside the Inspector');
  const heading = body().querySelector('h2');
  const reference = document.createElement('div');
  reference.className = 'lm-commonmark-body';
  reference.append(heading.cloneNode(true));
  host.append(reference);
  assert(getComputedStyle(heading).marginBlockStart === getComputedStyle(reference.firstChild).marginBlockStart, 'Task headings must retain the normal Markdown spacing');
  reference.remove();
  assert(card().querySelector('[data-card-section="header"]').textContent === 'Second task' && !body().querySelector('h1'), 'The task title must appear once');
  assert(card().querySelector('.lm-author-note p').textContent === '**literal**' && !card().querySelector('.lm-author-note p strong'), 'The description must be a plain-text note');
  assert(!card().querySelector('.lm-markdown-source') && !card().textContent.includes('View original Markdown'), 'Task document must not render a raw Markdown disclosure');
  assert(!card().textContent.includes('schema: task.v3'), 'Task metadata must not leak into the rendered body');
  assert(!card().innerText.includes('Read original') && !host.querySelector('dialog[open]'), 'Task document requires a second reader');
  first.resolve({ status: 'original', id: first.id, path: tasks[0].locator, title: tasks[0].title, body: 'Delayed first task', text: 'Delayed first task' });
  await new Promise(requestAnimationFrame);
  assert(!body().textContent.includes('Delayed first task'), 'An obsolete response replaced the current task');

  const taskReferences = () => [...card().querySelectorAll('details')]
    .find(details => details.querySelector('summary')?.textContent === 'Task references');
  assert(taskReferences() && !taskReferences().open, 'Task references disclosure should start closed');
  taskReferences().open = true;
  assert(!card().querySelector('.lm-connections') && !card().querySelector('[data-card-section="description"]'), 'Simplified Inspector must omit Connections and Diagram details');
  const sources = card().querySelector('.lm-evidence-section');
  if (sources) sources.open = true;
  card().scrollTop = 360;
  const previousScroll = card().scrollTop;
  assert(previousScroll > 0, 'The test task did not scroll');
  const chooseEdge = () => {
    const picker = host.querySelector('[aria-label="Inspect a diagram item"]');
    const edgeOption = [...picker.options].find(option => option.value.startsWith('edge:'));
    assert(edgeOption, 'Missing task relationship option in diagram picker');
    picker.value = edgeOption.value;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  };
  chooseEdge();
  await until(() => card()?.dataset.semanticKind === 'edge', 'Opening the task relationship did not select its Inspector');
  const beforeBack = requests.length;
  card().querySelector('.lm-back').click();
  await until(() => requests.length > beforeBack && !body(), 'Back did not wait for the original');
  requests.at(-1).resolve(original);
  await until(() => body()?.querySelector('h2'), 'Back did not reopen the original task');
  assert(taskReferences()?.open, 'Back lost the open Task references disclosure');
  assert(!card().querySelector('.lm-markdown-source'), 'Back must not render a raw Markdown disclosure');
  assert(card().scrollTop === previousScroll, 'Back lost the reading position');

  chooseEdge();
  await until(() => card()?.dataset.semanticKind === 'edge', 'The task relationship did not reopen');
  const beforeFailure = requests.length;
  card().querySelector('.lm-back').click();
  await until(() => requests.length > beforeFailure, 'Back did not reread the task');
  requests.at(-1).resolve({ status: 'unavailable' });
  await until(() => card()?.querySelector('[role="status"]')?.innerText.includes('Refresh tasks'), 'Back did not present the unavailable original');
  assert(!card().querySelector('details[open]') && card().scrollTop === 0 && document.activeElement === card().querySelector('.lm-close'), 'Failed Back applied the missing document’s disclosures, scroll or focus');

  const moved = await select('T-1');
  moved.resolve({ status: 'original', id: moved.id, path: 'elsewhere/task.md', title: tasks[0].title, body: 'Wrong source', text: 'Wrong source' });
  await until(() => card()?.querySelector('[role="status"]')?.textContent.includes('Refresh tasks'), 'Changed original path did not report an unavailable source');
  assert(!body(), 'Stale or mismatched content remained visible');
  const fresh = await select('T-2');
  const renamedTitle = 'Updated second task';
  const renamedBody = '# ' + renamedTitle + '\n\nCurrent original';
  fresh.resolve({ status: 'original', id: fresh.id, path: tasks[1].locator, title: renamedTitle, body: renamedBody, text: renamedBody });
  await until(() => body()?.textContent === 'Current original', 'Reselecting a task did not reread it');
  assert(card().querySelector('[data-card-section="header"]').textContent === renamedTitle && !body().querySelector('h1'), 'The current original title must appear once');
  assert(button('T-2').textContent.includes(tasks[1].title), 'Reading a renamed original changed the canvas snapshot');
  assert(!card().querySelector('.lm-author-note'), 'A task with no description shows an empty note');

  const pending = await select('T-1');
  host.querySelector('.lm-task-rail-heading button').click();
  await until(() => pending.signal.aborted && button('T-1') && !button('T-1').disabled, 'Refresh retained a pending task read');
  assert(!card() && JSON.stringify(geometry(api.getSceneElements())) === expected, 'Refresh lost the saved geometry or kept an old Inspector');

  const projects = [
    { id: 'first', name: 'First project', taskSources: [{ id: 'local', name: 'Local tasks', path: 'items' },
      { id: 'other', name: 'Other source', path: 'other' }] },
    { id: 'second', name: 'Second project', taskSources: [] },
  ];
  const registry = {
    list: async () => projects,
    client: id => ({ id, readCatalog: async () => ({ documents: [], links: [], library: { name: id } }) }),
    readTasks: async (projectId, { source }) => {
      assert(projectId === 'first', 'Project switch reused the previous task binding');
      return source === 'local' ? canvas : { status: 'empty' };
    },
  };
  root.render(<ProjectViewChainViewer projectClient={registry.client('first')} workspace={registry} />);
  const section = name => [...host.querySelectorAll('[aria-label="Project sections"] button')]
    .find(el => el.textContent === name && !el.closest('[inert]'));
  await until(() => section('Tasks') && !section('Tasks').disabled, 'Registered project did not open');
  section('Tasks').click();
  await until(() => button('T-1') && !button('T-1').disabled, 'Tasks section did not restore its file');
  const header = host.querySelector('.lm-view-chain:has(.lm-task-workspace) > .lm-chain-header');
  header.style.width = '320px';
  for (const selector of ['.lm-settings-panel', '.lm-path-controls']) {
    const panel = header.querySelector(selector);
    assert(panel, 'Expected the task controls inside the header');
    panel.parentElement.querySelector('summary').click();
    const box = panel.getBoundingClientRect(), bounds = header.getBoundingClientRect();
    assert(box.width > 0 && box.left >= bounds.left && box.right <= bounds.right,
      'Task diagram controls must fit a 320px header');
    panel.parentElement.querySelector('summary').click();
  }
  header.style.removeProperty('width');
  const sourcePicker = host.querySelector('[aria-label="Task source"]');
  sourcePicker.value = 'other';
  sourcePicker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => host.textContent.includes('No task records found') && !button('T-1'), 'Source switch retained the previous index');
  section('Maps').click();
  await until(() => !host.querySelector('.lm-task-workspace'), 'Maps kept the Tasks canvas mounted');
  section('Tasks').click();
  await until(() => button('T-1') && !button('T-1').disabled, 'Reopening Tasks did not restore its file');
  const projectTab = [...host.querySelectorAll('[aria-label="Projects"] button')]
    .find(el => !el.closest('[inert]') && el.textContent === projects[1].name);
  projectTab.click();
  const activeProject = () => [...host.querySelectorAll('[aria-label="Projects"] [aria-current]')]
    .find(el => !el.closest('[inert]'))?.textContent;
  await until(() => activeProject() === projects[1].name && !host.querySelector('.lm-task-workspace') && !section('Tasks'),
    'Switching to a library without task sources did not return to Maps');
}
