#!/usr/bin/env node
import { automaticLayoutOptions } from './automaticLayout.js';
import { pathToFileURL } from 'node:url';
import { applyMapLayouts, assertSameAuthoringSnapshot, authoringSnapshot, collectMapAuthoring, compileMapSemantics } from './mapAuthoring.js';

async function main() {
  const [phase, authorPath] = process.argv.slice(2);
  if (!['semantic', 'layout'].includes(phase) || !authorPath?.endsWith('.mjs')) throw new Error('Expected semantic|layout and one .mjs author path.');
  process.stdin.setEncoding('utf8');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = JSON.parse(chunks.join(''));
  const module = await import(`${pathToFileURL(authorPath).href}?worker=${phase}`);
  const definition = collectMapAuthoring(module.default, { packet: input.packet, contract: input.contract });
  const snapshot = authoringSnapshot(definition);
  if (phase === 'layout') assertSameAuthoringSnapshot(snapshot, input.expectedDefinition);
  const compiled = compileMapSemantics(definition, input.packet, input.contract, input.evidence);
  const layoutSelections = [];
  let automaticSelector;
  if (phase === 'layout' && definition.views.some(view => automaticLayoutOptions(view.arrange) !== null)) {
    const [{ selectAutomaticLayout }, { initLayoutEngines }] = await Promise.all([
      import('./selectAutomaticLayout.mjs'), import('../adapter/autoLayout/engines.js'),
    ]);
    const engines = await initLayoutEngines();
    automaticSelector = (model, options, viewId) => {
      const { readerTasks, thresholds } = input.packet.projection;
      return selectAutomaticLayout(model, options, engines, { viewId,
        readerTasks: readerTasks.filter(task => task.kind !== 'trace' || task.views.includes(viewId))
          .map(task => task.kind === 'trace' ? { ...task, views: [viewId] } : task),
        thresholds: { ...thresholds,
          views: Object.fromEntries(Object.entries(thresholds.views).filter(([id]) => id === viewId)),
          exceptions: thresholds.exceptions.filter(row => row.view === viewId) },
      });
    };
  }
  const chain = phase === 'layout' ? applyMapLayouts(definition, compiled.model, compiled.chain,
    { automaticSelector, onSelection: report => layoutSelections.push(report) }) : compiled.chain;
  process.stdout.write(JSON.stringify({ definition: snapshot, model: compiled.model, chain,
    ...(layoutSelections.length ? { layoutSelections } : {}) }));
}

try { await main(); }
catch (error) {
  process.stderr.write(`${JSON.stringify({ code: error.code ?? 'AUTHOR_WORKER_FAILED', message: error.message, diagnostics: error.diagnostics ?? [], ...(error.selectionReport ? { selectionReport: error.selectionReport } : {}) })}\n`);
  process.exitCode = 1;
}
