import React from 'react';
import { createRoot } from 'react-dom/client';
import { createScene } from '../../src/adapter/index.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';

const key = 'map-saved-font-regression', output = document.querySelector('#result');
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const labels = scene => scene.elements.filter(element => !element.isDeleted && element.type === 'text'
  && element.customData?.locusMap?.kind === 'edge' && element.customData.locusMap.role === 'label')
  .map(element => Object.fromEntries(['id', 'text', 'originalText', 'fontFamily', 'fontSize', 'x', 'y', 'width', 'height', 'autoResize'].map(key => [key, element[key]])));
const cascadiaLoaded = () => [...document.fonts].some(face => face.family.replaceAll('"', '') === 'Cascadia' && face.status === 'loaded');
try {
  const stored = sessionStorage.getItem(key);
  if (!stored) {
    const source = await (await fetch('/tests/fixtures/authoring/skill-editorial.map.json')).json();
    const { model, chain } = compileDiagramSource(source), view = chain.views[0];
    const scene = await createScene(projectedModel(model, view));
    const bundle = await createChainBundle({ model, chain, scenes: { [view.id]: scene } });
    sessionStorage.setItem(key, JSON.stringify({ bundle: JSON.stringify(bundle), expected: labels(scene), opens: 0 }));
    location.reload();
  } else {
    const record = JSON.parse(stored), loaded = await loadChainBundle(record.bundle);
    const view = loaded.chain.views[0], model = projectedModel(loaded.model, view), scene = loaded.scenes[view.id];
    assert(!cascadiaLoaded(), 'The saved-scene test must start in a fresh font context.');
    let api, current;
    createRoot(document.querySelector('#root')).render(<DiagramViewer model={model} scene={scene}
      sourceDescription={loaded.model.description} onReady={value => { api = value; }} onSceneChange={value => { current = value; }} />);
    const deadline = Date.now() + 20_000;
    while ((!api || !current || document.querySelector('.lm-picker select')?.disabled !== false) && Date.now() < deadline) {
      const error = document.querySelector('.lm-open-error');
      if (error) throw new Error(error.textContent);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert(api && current, 'Cold viewer did not install the saved document.');
    await new Promise(resolve => setTimeout(resolve, 300));
    assert(cascadiaLoaded(), 'Cascadia must be loaded before exposing the editor.');
    assert(!document.querySelector('.lm-drift'), 'Cold installation changed semantic geometry.');
    assert(JSON.stringify(labels(current)) === JSON.stringify(record.expected), 'Cold installation changed label text, font or geometry.');
    const saved = await saveChainBundle({ model: loaded.model, chain: loaded.chain,
      scenes: { [view.id]: current }, baselineScenes: loaded.scenes });
    const reopened = await loadChainBundle(saved);
    assert(JSON.stringify(labels(reopened.scenes[view.id])) === JSON.stringify(record.expected), 'Save/load changed label text or geometry.');
    if (record.opens === 0) {
      sessionStorage.setItem(key, JSON.stringify({ ...record, bundle: saved, opens: 1 }));
      location.reload();
    } else {
      sessionStorage.removeItem(key);
      output.textContent = JSON.stringify({ ok: true, coldOpens: 2, saveReload: true, labels: record.expected });
    }
  }
} catch (error) {
  sessionStorage.removeItem(key);
  output.textContent = JSON.stringify({ ok: false, error: error.stack ?? error.message });
}
