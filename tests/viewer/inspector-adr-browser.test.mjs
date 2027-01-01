import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('T-52: governed component click opens Decisions with coverage, statuses, inline ADR Markdown without reflow, host actions, and preserves zero-clutter ungoverned notes', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 60_000,
}, async t => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import React, { useRef, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import rawModel from './tests/fixtures/contract/component.json';
        import { indexModel } from './src/contract/index.js';
        import './src/viewer/theme.css';
        import './src/viewer/viewer.css';
        import { Inspector } from './src/viewer/Inspector.jsx';

        const model = structuredClone(rawModel);
        const governed = model.nodes.find(node => node.id === 'api');
        governed.label = 'Billing API';
        governed.body = 'Wrapped component explanation paragraph that must keep identical line widths and zero horizontal reflow whenever ADR Markdown expands or switches below.';
        governed.coverage = ['Idempotent charge intake', 'Webhook HMAC signature verification'];
        governed.sources = ['src/billing/charges.js:12-88'];
        governed.adrs = [
          {
            id: 'ADR-014',
            title: 'Store idempotency keys in PostgreSQL',
            status: 'accepted',
            summary: 'Keep retry tokens inside the transactional billing database.',
            covers: ['POST /charges idempotency', '24h key retention'],
            sourcePath: 'docs/adr/ADR-014.md',
            fileId: 'adr-1',
            fragment: 'decision',
          },
          {
            id: 'ADR-008',
            title: 'Cache retry keys in Redis',
            status: 'superseded',
            supersededBy: 'ADR-014',
            summary: 'Original in-memory retry cache before transactional guarantees.',
            sourcePath: 'docs/adr/ADR-008.md',
            fileId: 'adr-2',
          },
          {
            id: 'ADR-019',
            title: 'Async settlement webhooks',
            status: 'proposed',
            summary: 'Emit signed settlement webhooks after ledger commit.',
            covers: 'Outbound webhook delivery',
            sourcePath: 'docs/adr/ADR-019.md',
          },
          {
            id: 'ADR-002',
            title: 'Legacy XML billing endpoint',
            status: 'deprecated',
            summary: 'Retained read-only for one migration cycle.',
          },
        ];

        const ungoverned = {
          ...structuredClone(model.nodes.find(n => n.id !== 'api')),
          id: 'plain-note',
          label: 'Plain Note Card',
          body: 'Compact standalone card note with no ADRs, no coverage, and no reading materials.',
          evidence: [],
        };
        delete ungoverned.adrs;
        delete ungoverned.coverage;
        delete ungoverned.sources;

        const coverageOnly = {
          ...structuredClone(ungoverned),
          id: 'coverage-only',
          label: 'Ledger Store',
          body: 'Immutable append-only ledger.',
          coverage: 'Double-entry balance invariants across all accounts.',
        };

        model.nodes = [governed, ungoverned, coverageOnly];
        model.edges = [];
        delete model.layout.nodeHints;
        model.reading = {
          items: {},
          files: {
            'adr-1': {
              kind: 'markdown',
              name: 'docs/adr/ADR-014.md',
              sourcePath: 'docs/adr/ADR-014.md',
              text: [
                '# ADR-014: Store idempotency keys in PostgreSQL',
                '',
                '## Context',
                '',
                'Billing clients retry timed-out charge requests automatically.',
                '',
                '## Decision',
                '',
                'Persist idempotency keys in the same PostgreSQL transaction as the charge row.',
                '',
                ...Array.from({ length: 18 }, (_, i) => '### Detail ' + (i + 1) + '\\n\\n' + 'Long ADR rationale paragraph to force vertical scrolling inside the Inspector dialog. '.repeat(3)),
              ].join('\\n'),
              images: {},
            },
            'adr-2': {
              kind: 'markdown',
              name: 'docs/adr/ADR-008.md',
              sourcePath: 'docs/adr/ADR-008.md',
              text: '# ADR-008: Redis Cache\\n\\nSuperseded by transactional PostgreSQL storage.',
              images: {},
            },
          },
        };

        const indexes = indexModel(model);
        const hostCalls = [];
        const boundHost = {
          editors: [{ id: 'zed', name: 'Zed', available: true }],
          fileManagerName: 'Finder',
          originals: { 'adr-1': 'available', 'adr-2': 'available' },
          originalReveals: { 'adr-1': 'available', 'adr-2': 'available' },
          sourceFiles: {
            'docs/adr/ADR-019.md': { editor: 'available', reveal: 'available' },
            'src/billing/charges.js': { editor: 'available', reveal: 'available' },
          },
          client: {
            openOriginal: async (id, path, line, editorId) => { hostCalls.push({ op: 'openOriginal', id, path, line, editorId }); },
            revealOriginal: async (id, path) => { hostCalls.push({ op: 'revealOriginal', id, path }); },
            openSourceFile: async (path, editorId) => { hostCalls.push({ op: 'openSourceFile', path, editorId }); },
            revealSourceFile: async path => { hostCalls.push({ op: 'revealSourceFile', path }); },
          },
        };

        function Harness() {
          const [focus, setFocus] = useState({ kind: 'node', id: 'api' });
          const [bindingMode, setBindingMode] = useState('bound');
          const [history, setHistory] = useState([]);
          const [restoreState, setRestoreState] = useState(null);
          const captureStateRef = useRef(null);

          const navigateTo = nextFocus => {
            const snapshot = captureStateRef.current?.();
            setHistory(prev => [...prev, { focus, state: snapshot }]);
            setRestoreState(null);
            setFocus(nextFocus);
          };
          const goBack = () => {
            setHistory(prev => {
              if (!prev.length) return prev;
              const last = prev.at(-1);
              setFocus(last.focus);
              setRestoreState(last.state);
              return prev.slice(0, -1);
            });
          };

          window.adrFixture = { navigateTo, goBack, setBindingMode, hostCalls };
          return <div className="lm-viewer" style={{ height: '100vh' }}>
            <div className="lm-viewer-stage" tabIndex={0}>
              <Inspector
                model={model}
                indexes={indexes}
                focus={focus}
                originalBinding={bindingMode === 'bound' ? boundHost : undefined}
                historyLength={history.length}
                restoreState={restoreState}
                captureStateRef={captureStateRef}
                onBack={goBack}
                onClose={() => {}}
              />
            </div>
          </div>;
        }
        createRoot(document.querySelector('#root')).render(<Harness />);
      `,
      resolveDir: fileURLToPath(new URL('../..', import.meta.url)),
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    outdir: 'out',
    external: ['*.woff2', '*.woff', '*.ttf'],
  });

  const browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain', '--disable-features=OverlayScrollbar'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.route('http://127.0.0.1:41998/', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><style>html,body,#root{margin:0;height:100%;}</style><div id="root"></div>',
  }));
  await page.goto('http://127.0.0.1:41998/');
  await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith('.js')).text });

  const card = page.getByRole('dialog');
  await card.waitFor();

  // 1. Governed component opens in 760px document width mode with real title, ADR · 4 badge, and expanded Decisions · 4.
  const governedMetrics = await card.evaluate(el => ({
    width: Math.round(el.getBoundingClientRect().width),
    title: el.querySelector('h2.lm-inspector-title')?.textContent,
    badge: el.querySelector('.lm-adr-badge')?.textContent,
    noteBadgeCount: el.querySelectorAll('.lm-note-badge').length,
    decisionsHeading: el.querySelector('.lm-decisions-toggle strong')?.textContent,
    decisionsExpanded: el.querySelector('.lm-decisions-toggle')?.getAttribute('aria-expanded'),
    coverageItems: [...el.querySelectorAll('.lm-adr-coverage-list li')].map(li => li.textContent),
    statuses: [...el.querySelectorAll('.lm-adr-status')].map(s => [s.dataset.status, s.textContent]),
    lineage: el.querySelector('.lm-adr-lineage')?.textContent,
    scrollbarGutter: getComputedStyle(el).scrollbarGutter,
    materialPickerCount: el.querySelectorAll('[data-material-picker]').length,
  }));
  assert.equal(governedMetrics.width, 760);
  assert.equal(governedMetrics.title, 'Billing API');
  assert.equal(governedMetrics.badge, 'ADR · 4');
  assert.equal(governedMetrics.noteBadgeCount, 0);
  assert.equal(governedMetrics.decisionsHeading, 'Decisions · 4');
  assert.equal(governedMetrics.decisionsExpanded, 'true');
  assert.deepEqual(governedMetrics.coverageItems, ['Idempotent charge intake', 'Webhook HMAC signature verification']);
  assert.deepEqual(governedMetrics.statuses, [
    ['accepted', 'Accepted'],
    ['superseded', 'Superseded'],
    ['proposed', 'Proposed'],
    ['deprecated', 'Deprecated'],
  ]);
  assert.match(governedMetrics.lineage, /Superseded by ADR-014/);
  assert.ok(governedMetrics.scrollbarGutter.includes('stable'));
  assert.equal(governedMetrics.materialPickerCount, 0, 'ADR files must stay out of MaterialPathPicker');

  // Measure wrapped note prose line widths BEFORE expanding ADR Markdown (no scrollbar yet).
  const measureProseLines = () => card.evaluate(el => {
    const p = el.querySelector('.lm-note-primary p');
    const range = document.createRange();
    range.selectNodeContents(p);
    return [...range.getClientRects()].map(r => Math.round(r.width * 10) / 10);
  });
  const linesBefore = await measureProseLines();

  // 2. Host editor actions work for both packaged ADR (openOriginal) and sourcePath-only ADR (openSourceFile).
  await card.locator('[data-adr-id="ADR-014"] [data-path-action="editor"]').click();
  await card.locator('[data-adr-id="ADR-019"] [data-path-action="editor"]').click();
  const hostCalls = await page.evaluate(() => window.adrFixture.hostCalls);
  assert.deepEqual(hostCalls.map(c => [c.op, c.path, c.editorId]), [
    ['openOriginal', 'docs/adr/ADR-014.md', 'zed'],
    ['openSourceFile', 'docs/adr/ADR-019.md', 'zed'],
  ]);

  // 3. Expand ADR-014 inline: renders formatted CommonMark, wires MarkdownOutline + #decision heading, causes ZERO prose reflow.
  await card.locator('[data-adr-id="ADR-014"] .lm-adr-read-toggle').click();
  await card.locator('[data-adr-reader="ADR-014"] [data-heading-id="decision"]').waitFor();
  assert.equal(await card.locator('[data-adr-id="ADR-014"] .lm-adr-read-toggle').innerText(), 'Hide ADR');
  assert.equal(await card.locator('.lm-outline-toggle').count(), 1, 'Expanded ADR connects MarkdownOutline');

  const afterExpand = await card.evaluate(el => ({
    scrolls: el.scrollHeight > el.clientHeight,
    scrollTop: el.scrollTop,
  }));
  assert.equal(afterExpand.scrolls, true, 'Expanded long ADR activates vertical scrolling');
  const linesAfterExpand = await measureProseLines();
  assert.deepEqual(linesAfterExpand, linesBefore, 'Expanding ADR Markdown must cause zero horizontal prose line-width reflow');

  // Switch directly to ADR-008: zero horizontal prose reflow and switches reader cleanly.
  await card.locator('[data-adr-id="ADR-008"] .lm-adr-read-toggle').click();
  await card.locator('[data-adr-reader="ADR-008"]').waitFor();
  assert.equal(await card.locator('[data-adr-reader="ADR-014"]').count(), 0);
  const linesAfterSwitch = await measureProseLines();
  assert.deepEqual(linesAfterSwitch, linesBefore, 'Switching expanded ADRs must cause zero prose reflow');

  // 4. Offline portability: removing originalBinding still renders packaged ADR-008 and ADR-014 Markdown cleanly.
  await page.evaluate(() => window.adrFixture.setBindingMode('offline'));
  await card.locator('[data-adr-reader="ADR-008"]').waitFor();
  assert.match(await card.locator('[data-adr-reader="ADR-008"]').innerText(), /Superseded by transactional PostgreSQL storage/);

  // 5. Navigate to ungoverned standalone note card: ZERO Decisions DOM nodes, yellow Note badge, 440px width, compact T-23 auto-fit height!
  await page.evaluate(() => window.adrFixture.navigateTo({ kind: 'node', id: 'plain-note' }));
  await card.locator('.lm-note-badge').waitFor();
  const ungovernedState = await card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      fitHeight: el.dataset.fitHeight,
      decisionsCount: el.querySelectorAll('.lm-decisions-section').length,
      adrBadgeCount: el.querySelectorAll('.lm-adr-badge').length,
      noteBadge: el.querySelector('.lm-note-badge')?.textContent,
    };
  });
  assert.equal(ungovernedState.width, 440, 'Ungoverned standalone note preserves 440px T-44 width');
  assert.equal(ungovernedState.fitHeight, 'true');
  assert.ok(ungovernedState.height < 220, `Ungoverned note fits tightly, got ${ungovernedState.height}px`);
  assert.ok(ungovernedState.scrollHeight <= ungovernedState.clientHeight + 1);
  assert.equal(ungovernedState.decisionsCount, 0, 'Ungoverned card renders zero Decisions DOM nodes');
  assert.equal(ungovernedState.adrBadgeCount, 0, 'Ungoverned card renders zero ADR header badges');
  assert.equal(ungovernedState.noteBadge, 'Note');

  // 6. Back restores governed card with ADR-008 still expanded!
  await page.evaluate(() => window.adrFixture.goBack());
  await card.locator('[data-adr-reader="ADR-008"]').waitFor();
  assert.equal(await card.locator('[data-adr-id="ADR-008"] .lm-adr-read-toggle').getAttribute('aria-expanded'), 'true');

  // 7. Coverage-only node shows "Architectural coverage" heading and zero ADR header badge.
  await page.evaluate(() => window.adrFixture.navigateTo({ kind: 'node', id: 'coverage-only' }));
  await card.locator('[data-adr-coverage]').waitFor();
  assert.equal(await card.locator('.lm-decisions-toggle strong').innerText(), 'Architectural coverage');
  assert.equal(await card.locator('.lm-adr-badge').count(), 0);
  assert.equal(await card.locator('.lm-note-badge').count(), 0);
});
