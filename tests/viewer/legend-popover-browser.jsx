import React from 'react';
import { createRoot } from 'react-dom/client';
import { createScene, inspectSavedSemanticScene, resolveSavedSemanticSelection, isPageLegendElement } from '../../src/adapter/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';

const root = createRoot(document.querySelector('#root'));
let api = null;
let latestScene = null;
let changeCount = 0;

function makeDeploymentSource({ extraLegendRows = 0 } = {}) {
  const extraNodes = Array.from({ length: extraLegendRows }, (_, i) => ({
    id: `step-${i}`, label: `Extra step ${i + 1}`, kind: 'component',
  }));
  const cells = { build: [0, 0], release: [0, 1] };
  extraNodes.forEach((node, i) => { cells[node.id] = [Math.floor(i / 2) + 1, i % 2]; });
  return validateDiagramSource({
    schemaVersion: 1,
    id: 'deploy-browser-check',
    title: 'Схема доставки',
    question: 'Как релиз пересекает границу доставки?',
    language: 'ru',
    profile: 'editorial-v4',
    accent: 'release',
    nodes: [
      { id: 'build', label: 'Сборка', kind: 'component' },
      { id: 'release', label: 'Релиз', kind: 'component' },
      ...extraNodes,
    ],
    relations: [
      { id: 'handoff', from: 'build', to: 'release', label: 'сигнал OK', colour: 'accent', line: 'solid' },
    ],
    areas: [
      { id: 'delivery', title: 'Контур доставки', style: 'outline', nodes: ['build', 'release'] },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells },
    page: {
      footer: 'Обычный подвал остаётся на холсте.',
      notes: [{ id: 'note-1', text: 'Обычная заметка остаётся на холсте.', below: 'build', area: 'delivery' }],
      legend: {
        mode: 'declared',
        title: 'Условные обозначения',
        items: [
          { id: 'boundary', label: 'Граница доставки', sample: { area: 'delivery' } },
          { id: 'handoff-ok', label: 'Проверенный стык / сигнал OK', sample: { relation: 'handoff' } },
          { id: 'release-card', label: 'Ключевой шаг релиза', sample: { node: 'release' } },
          { id: 'build-card', label: 'Обычный шаг пайплайна', sample: { node: 'build' } },
          ...extraNodes.map((node, i) => ({
            id: `extra-${i}`, label: `Дополнительная строка легенды ${i + 1} для проверки прокрутки`, sample: { node: node.id },
          })),
        ],
      },
    },
  });
}

function makeStandardSource() {
  return validateDiagramSource({
    schemaVersion: 1,
    id: 'standard-c4',
    title: 'Standard C4 overview',
    question: 'Which components collaborate?',
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'web', label: 'Web App', kind: 'component' },
      { id: 'db', label: 'Main DB', kind: 'store' },
    ],
    relations: [
      { id: 'reads', from: 'web', to: 'db', label: 'reads' },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells: { web: [0, 0], db: [0, 1] } },
    page: { legend: false },
  });
}

function makeTaskSource() {
  return validateDiagramSource({
    schemaVersion: 1,
    id: 'task-canvas',
    title: 'Project tasks',
    question: 'What blocks the release?',
    profile: 'task-card-v1',
    nodes: [
      { id: 'task:T-1', label: 'Prepare schema', kind: 'component', tag: 'T-1', technology: 'doing' },
      { id: 'task:T-2', label: 'Ship viewer', kind: 'component', tag: 'T-2', technology: 'planning' },
    ],
    relations: [
      { id: 't-dep', from: 'task:T-1', to: 'task:T-2', label: 'blocks' },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells: { 'task:T-1': [0, 0], 'task:T-2': [1, 0] } },
    page: { legend: false },
  });
}

const fixtures = {};

async function prepareFixture(name, source, { includePageLegend = false, originalBinding } = {}) {
  const { model, chain } = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  const scene = await createScene(projection, { includePageLegend });
  fixtures[name] = { model: projection, scene, originalBinding };
}

window.legendFixture = {
  async init() {
    await document.fonts.ready;
    await prepareFixture('deployment', makeDeploymentSource());
    await prepareFixture('deploymentLong', makeDeploymentSource({ extraLegendRows: 12 }));
    await prepareFixture('retained', makeDeploymentSource(), { includePageLegend: true });
    await prepareFixture('standard', makeStandardSource());
    await prepareFixture('tasks', makeTaskSource(), {
      originalBinding: {
        compactLinks: false,
        relationKeys: [
          { id: 'dependency', label: 'Blocks', stroke: '#4F5D75', strokeStyle: 'solid', arrowhead: 'triangle' },
          { id: 'flow', label: 'Parent of', stroke: '#4F5D75', strokeStyle: 'dashed', arrowhead: 'triangle' },
        ],
      },
    });
    return {
      freshDeploymentHasLegendOnScene: fixtures.deployment.scene.elements.some(el => isPageLegendElement(fixtures.deployment.model, el)),
      retainedHasLegendOnScene: fixtures.retained.scene.elements.some(el => isPageLegendElement(fixtures.retained.model, el)),
    };
  },
  mount(name) {
    const entry = fixtures[name];
    if (!entry) throw new Error(`Unknown fixture ${name}`);
    latestScene = null;
    root.render(
      <DiagramViewer
        model={entry.model}
        scene={entry.scene}
        originalBinding={entry.originalBinding}
        inspectScene={(m, s) => inspectSavedSemanticScene(m, s, { baselineScene: entry.scene })}
        resolveSelection={(m, s, ids) => resolveSavedSemanticSelection(m, s, ids, { baselineScene: entry.scene })}
        onReady={value => { api = value; }}
        onSceneChange={snapshot => { latestScene = snapshot; changeCount += 1; }}
      />
    );
  },
  state(name) {
    const entry = fixtures[name];
    const displayed = api?.getSceneElements() ?? [];
    const appState = api?.getAppState();
    return {
      ready: Boolean(api && latestScene && !document.querySelector('.lm-camera button')?.disabled),
      displayedLegendCount: displayed.filter(el => isPageLegendElement(entry.model, el)).length,
      displayedHasTitle: displayed.some(el => el.customData?.locusMap?.role === 'title'),
      displayedHasQuestion: displayed.some(el => el.customData?.locusMap?.role === 'question'),
      displayedHasFooter: displayed.some(el => el.customData?.locusMap?.role === 'footer'),
      displayedHasNote: displayed.some(el => el.customData?.locusMap?.role === 'note'),
      emittedValid: latestScene ? inspectSavedSemanticScene(entry.model, latestScene, { baselineScene: entry.scene }).valid : false,
      emittedLegendCount: latestScene ? latestScene.elements.filter(el => isPageLegendElement(entry.model, el)).length : 0,
      camera: appState ? { zoom: appState.zoom.value, scrollX: appState.scrollX, scrollY: appState.scrollY } : null,
      changeCount,
    };
  },
};
