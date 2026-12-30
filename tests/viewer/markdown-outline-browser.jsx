import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import model from '../fixtures/contract/component.json';
import { indexModel } from '../../src/contract/index.js';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewer.css';
import { Inspector } from '../../src/viewer/Inspector.jsx';

const indexes = indexModel(model);
const paragraph = 'Check the status of the delivery worker before retrying the batch.\n\n'.repeat(24);
const text = [
  '---', 'title: Hidden', '---', '# Runbook', '', paragraph, '## **Overview Δ**', '', paragraph,
  '~~~', '# Ignored', '~~~', '#### [Overview Δ](https://example.org)', '', paragraph, '###### Last',
].join('\n');
const pending = [];
const binding = {
  originals: { guide: 'available', local: 'available' },
  client: {
    openOriginal() {},
    readOriginalMarkdown(id, path, signal) {
      return new Promise((resolve, reject) => pending.push({ resolve, reject, signal }));
    },
  },
};
// Authoring and host execution are outside this test. Supply decoded bindings
// directly and observe the line at the MaterialPathPicker boundary.
model.reading = {
  files: {
    guide: { kind: 'markdown', name: 'guide.md', sourcePath: 'docs/guide.md', text, images: {} },
    local: { kind: 'original', sourcePath: 'docs/local.md' },
    single: { kind: 'markdown', name: 'single.md', text: '# Price forecast without dividends\n\n' + paragraph, images: {} },
    empty: { kind: 'markdown', name: 'empty.md', text: 'No headings', images: {} },
    other: { kind: 'original', sourcePath: 'docs/other.pdf' },
  },
  items: { api: ['guide', 'local', 'single', 'empty', 'other'], worker: ['empty'] },
  fragments: { api: { local: 'overview-δ-1', empty: 'missing' } },
};
const linked = text.replace('Runbook', 'Linked guide').replace('title: Hidden', 'title: Hidden\nauthor: Example').replaceAll('\n', '\r\n');
window.outlineFixture = {
  pending, linked, text,
  settle(failed) {
    const request = pending.shift();
    if (failed) request.reject(new Error('Unavailable'));
    else request.resolve(linked);
  },
};

function Fixture() {
  const [entries, setEntries] = useState([{ focus: { kind: 'node', id: 'api' } }]);
  const captureStateRef = useRef(null);
  const { focus, restoreState } = entries.at(-1);
  window.outlineFixture.navigate = next => {
    const state = captureStateRef.current?.();
    setEntries(prev => [...prev.slice(0, -1), { ...prev.at(-1), restoreState: state }, { focus: next }]);
  };
  return <Inspector model={model} indexes={indexes} focus={focus} originalBinding={binding}
    historyLength={entries.length - 1} restoreState={restoreState} captureStateRef={captureStateRef}
    onBack={() => setEntries(entries.slice(0, -1))} />;
}

createRoot(document.querySelector('#root')).render(<Fixture />);
