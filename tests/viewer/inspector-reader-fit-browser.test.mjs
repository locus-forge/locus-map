import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('T-23: simplified text Inspector fits short notes, uses available height for long text, moves Save layout to header, and prevents reflow on Note/Sources expand', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 60_000,
}, async t => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import React, { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import rawModel from './tests/fixtures/contract/component.json';
        import { indexModel } from './src/contract/index.js';
        import './src/viewer/theme.css';
        import './src/viewer/viewer.css';
        import { Inspector } from './src/viewer/Inspector.jsx';

        const model = structuredClone(rawModel);
        const shortNode = model.nodes.find(node => node.id === 'api');
        shortNode.label = 'Reader';
        shortNode.body = 'Short note paragraph that wraps across multiple lines inside the Inspector reader so we can verify line breaks stay completely stable when Note or Sources opens.';
        shortNode.sources = ['src/viewer/Inspector.jsx', 'src/viewer/details/details.css', 'src/viewer/useInspectorPosition.js'];
        shortNode.links = [{ label: 'Hidden link', href: 'https://example.test/hidden' }];

        const thresholdNode = {
          ...structuredClone(shortNode),
          id: 'threshold',
          label: 'Threshold card',
          body: 'Wrapped note text that must never reflow when expanding Sources pushes this card over the available height cap and activates the vertical scrollbar. '.repeat(8),
          sources: Array.from({ length: 14 }, (_, i) => 'src/module-' + i + '.js'),
        };
        const longNode = {
          ...structuredClone(shortNode),
          id: 'long-doc',
          label: 'Long document',
          body: 'Brief context note above a long attached Markdown specification.',
          sources: ['docs/VIEWER.md'],
        };
        model.nodes.push(thresholdNode, longNode);
        model.reading = {
          files: {
            longMd: {
              kind: 'markdown',
              name: 'long-spec.md',
              sourcePath: 'docs/long-spec.md',
              text: '# Long Specification\\n\\n' + Array.from({ length: 28 }, (_, i) =>
                '## Section ' + (i + 1) + '\\n\\n' + 'Detailed specification paragraph explaining layout sizing and scrollbar stability without reflow. '.repeat(4)
              ).join('\\n\\n'),
              images: {},
            },
          },
          items: { 'long-doc': ['longMd'] },
        };
        const indexes = indexModel(model);
        const saveCalls = [];

        function Harness() {
          const [focus, setFocus] = useState({ kind: 'node', id: 'api' });
          window.fitFixture = { setFocus, saveCalls };
          return <div className="lm-viewer" style={{ height: '100vh' }}>
            <div className="lm-viewer-stage" tabIndex={0}>
              <Inspector
                model={model}
                indexes={indexes}
                focus={focus}
                onSaveTemplate={async id => {
                  saveCalls.push(id);
                  return saveCalls.length === 1 ? 'added' : 'duplicate';
                }}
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
  await page.route('http://127.0.0.1:41999/', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><style>html,body,#root{margin:0;height:100%;}</style><div id="root"></div>',
  }));
  await page.goto('http://127.0.0.1:41999/');
  await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith('.js')).text });

  const card = page.getByRole('dialog');
  await card.waitFor();

  // 1. Short note card: only Note and Sources, no Diagram details / Connections / Related links / footer Save,
  //    auto-fitted compact height without empty whitespace or scrollbar, and no double divider lines.
  const shortState = await card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const note = el.querySelector('[data-card-section="note"]');
    const sources = el.querySelector('[data-card-section="sources"]');
    const noteStyle = getComputedStyle(note);
    const sourcesStyle = getComputedStyle(sources);
    return {
      height: rect.height,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      fitHeight: el.dataset.fitHeight,
      hasRemoved: Boolean(el.querySelector('[data-card-section="description"], .lm-connections, .lm-related-links, .lm-card-library')),
      noteBorderBottom: noteStyle.borderBottomWidth,
      sourcesBorderTop: sourcesStyle.borderTopWidth,
      scrollbarGutter: getComputedStyle(el).scrollbarGutter,
      resizeHeight: document.querySelector('.lm-inspector-resize').getBoundingClientRect().height,
    };
  });
  assert.equal(shortState.fitHeight, 'true');
  assert.equal(shortState.hasRemoved, false);
  assert.ok(shortState.height < 280, `Short note card should fit tightly, got ${shortState.height}px`);
  assert.ok(shortState.scrollHeight <= shortState.clientHeight + 1, 'Short note card should not scroll');
  assert.equal(shortState.noteBorderBottom, '0px', 'Note must not add a bottom border creating a double divider');
  assert.equal(shortState.sourcesBorderTop, '1px', 'Sources must show a single hairline divider below Note');
  assert.ok(shortState.scrollbarGutter.includes('stable'));
  assert.ok(Math.abs(shortState.resizeHeight - shortState.height) <= 1, 'Resize handles must match auto-fitted card height');

  // 2. Note-only cards render unwrapped primary prose without a collapsible Note wrapper or blockquote left border.
  assert.equal(await card.locator('.lm-note-primary').count(), 1, 'Note-only card must render unwrapped .lm-note-primary');
  assert.equal(await card.locator('.lm-author-note-toggle').count(), 0, 'Note-only card must not render collapsible Note toggle');
  const marker = card.locator('.lm-inspector-top .lm-note-badge');
  assert.equal(await marker.innerText(), 'Note');
  assert.equal(await marker.getAttribute('title'), 'Reader');
  assert.equal(await marker.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 240, 173)');
  assert.equal(await page.getByRole('dialog', { name: 'Note — Reader' }).count(), 1);
  assert.equal(await card.locator('h2.lm-inspector-title').innerText(), 'Note');
  const noteLeftBorder = await card.locator('.lm-note-primary').evaluate(el => getComputedStyle(el).borderLeftWidth);
  assert.equal(noteLeftBorder, '0px', 'Note-only card must not render blockquote left border');

  // 3. Header Save layout to library icon: exact tooltip & aria-label, keyboard activation, non-shifting, non-clipping status feedback.
  const saveButton = card.locator('.lm-inspector-top button[aria-label="Save layout to library"]');
  await saveButton.waitFor();
  assert.equal(await saveButton.getAttribute('title'), 'Save layout to library');
  const beforeSave = await card.evaluate(el => ({
    height: el.getBoundingClientRect().height,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  await saveButton.focus();
  await page.keyboard.press('Enter');
  const saveStatus = page.locator('.lm-save-template-status[role="status"]');
  await saveStatus.filter({ hasText: /Card layout saved/ }).waitFor();
  const afterSave = await card.evaluate(el => ({
    height: el.getBoundingClientRect().height,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  assert.ok(Math.abs(afterSave.height - beforeSave.height) < 0.5, 'Save status must not shift card height');
  assert.ok(afterSave.scrollHeight <= afterSave.clientHeight + 1, 'Save status must not trigger overflow on a compact card');
  assert.ok((await saveStatus.boundingBox()).height >= 16, 'Save status toast must be visible and unclipped');
  assert.deepEqual(await page.evaluate(() => window.fitFixture.saveCalls), ['api']);

  // 4. Horizontal-only resize ('e') in auto-fit mode keeps ResizeHandles aligned after text re-wraps.
  const beforeNarrow = await card.evaluate(el => ({
    width: el.getBoundingClientRect().width,
    height: el.getBoundingClientRect().height,
    right: el.getBoundingClientRect().right,
    midY: el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2,
  }));
  await page.mouse.move(beforeNarrow.right - 2, beforeNarrow.midY);
  await page.mouse.down();
  await page.mouse.move(beforeNarrow.right - 280, beforeNarrow.midY);
  await page.mouse.up();
  await page.waitForFunction(prevH => {
    const c = document.querySelector('.lm-inspector').getBoundingClientRect();
    const r = document.querySelector('.lm-inspector-resize').getBoundingClientRect();
    return c.height > prevH + 10 && Math.abs(r.height - c.height) <= 1;
  }, beforeNarrow.height);

  // Restore comfortable width for threshold check.
  const afterNarrow = await card.boundingBox();
  await page.mouse.move(afterNarrow.x + afterNarrow.width - 2, afterNarrow.y + afterNarrow.height / 2);
  await page.mouse.down();
  await page.mouse.move(afterNarrow.x + beforeNarrow.width - 2, afterNarrow.y + afterNarrow.height / 2);
  await page.mouse.up();
  await page.waitForFunction(expectedW => Math.abs(document.querySelector('.lm-inspector').getBoundingClientRect().width - expectedW) <= 4, beforeNarrow.width);

  // The title and every control share a row, including at the minimum width.
  async function checkNoteHeader(dockAction) {
    const layout = await card.evaluate(el => {
      const title = el.querySelector('.lm-inspector-title');
      const badge = title.querySelector('.lm-note-badge').getBoundingClientRect();
      const center = badge.top + badge.height / 2;
      const buttons = [...el.querySelectorAll('.lm-inspector-top button')].filter(button => button.offsetWidth);
      return {
        oneRow: buttons.every(button => {
          const rect = button.getBoundingClientRect();
          return rect.top < center && rect.bottom > center;
        }),
        badgeFits: title.scrollWidth <= title.clientWidth,
        fits: el.scrollWidth <= el.clientWidth + 1,
        actions: buttons.map(button => button.getAttribute('aria-label')),
      };
    });
    assert.deepEqual(layout, {
      oneRow: true, badgeFits: true, fits: true,
      actions: ['Back to previous details', 'Save layout to library', dockAction, 'Reading settings', 'Close details'],
    });
  }
  for (const width of [384, 280]) {
    await page.setViewportSize({ width: width + 24, height: 900 });
    assert.equal((await card.boundingBox()).width, width);
    await checkNoteHeader('Dock Inspector to right');
  }
  await page.setViewportSize({ width: 1200, height: 900 });
  await card.locator('.lm-dock-toggle').click();
  await page.getByRole('separator', { name: 'Docked inspector width' }).press('Home');
  assert.equal((await card.boundingBox()).width, 280);
  await checkNoteHeader('Float Inspector');

  // Open Contents can leave only half a phone screen for the viewer.
  await page.setViewportSize({ width: 195, height: 900 });
  const more = card.getByRole('button', { name: 'More Inspector actions' });
  const badgeFits = () => marker.evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth);
  assert.ok(await badgeFits(), 'The docked badge was clipped');
  await more.click();
  await card.locator('.lm-dock-toggle').click();
  assert.ok(await badgeFits(), 'The floating badge was clipped');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await more.press('Enter');
  await page.keyboard.press('Tab');
  assert.ok(await saveButton.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  assert.ok(await more.evaluate(el => el === document.activeElement));
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await more.click();
  await page.setViewportSize({ width: 1200, height: 900 });
  await checkNoteHeader('Dock Inspector to right');

  // 5. Threshold card on a shorter viewport: expanding Sources triggers vertical overflow,
  //    yet clientWidth, contentWidth, and every paragraph line break remain identical.
  await page.setViewportSize({ width: 1000, height: 760 });
  await page.evaluate(() => window.fitFixture.setFocus({ kind: 'node', id: 'threshold' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'threshold');
  const measureParagraph = () => card.evaluate(el => {
    const p = el.querySelector('.lm-note-primary p');
    const range = document.createRange();
    range.selectNodeContents(p);
    return {
      overflowing: el.scrollHeight > el.clientHeight + 1,
      clientWidth: el.clientWidth,
      contentWidth: el.querySelector('.lm-inspector-content').offsetWidth,
      lines: [...range.getClientRects()].map(r => Math.round(r.width)),
    };
  });
  const beforeOverflow = await measureParagraph();
  assert.equal(beforeOverflow.overflowing, false, 'Threshold fixture should fit before opening Sources');
  await card.locator('.lm-evidence-section > summary').click();
  await page.waitForFunction(() => {
    const el = document.querySelector('.lm-inspector');
    return el.scrollHeight > el.clientHeight + 1;
  });
  const afterOverflow = await measureParagraph();
  assert.equal(afterOverflow.overflowing, true);
  assert.equal(afterOverflow.clientWidth, beforeOverflow.clientWidth, 'Scrollbar appearance changed Inspector clientWidth');
  assert.equal(afterOverflow.contentWidth, beforeOverflow.contentWidth, 'Scrollbar appearance changed content width');
  assert.deepEqual(afterOverflow.lines, beforeOverflow.lines, 'Scrollbar appearance reflowed wrapped lines');

  // 6. Long Markdown document gets the full available stage height (> old 720px cap on a 900px viewport).
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.evaluate(() => window.fitFixture.setFocus({ kind: 'node', id: 'long-doc' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'long-doc');
  await page.waitForFunction(() => document.querySelector('.lm-inspector').getBoundingClientRect().height > 820);
  assert.equal(await marker.count(), 0);
  assert.equal(await card.locator('h2.lm-inspector-title').innerText(), 'Long document');
  const longHeight = (await card.boundingBox()).height;
  assert.ok(longHeight > 820 && longHeight <= 900 - 24 + 1, `Long document should use available height, got ${longHeight}px`);
  // On cards with attached materials, collapsing and expanding Note never shifts Note toggle or changes content width.
  const longNoteToggle = card.locator('.lm-author-note-toggle');
  const measureLongNote = () => card.evaluate(el => {
    const toggle = el.querySelector('.lm-author-note-toggle').getBoundingClientRect();
    return {
      left: toggle.left,
      top: toggle.top,
      clientWidth: el.clientWidth,
      contentWidth: el.querySelector('.lm-inspector-content').offsetWidth,
    };
  });
  const longExpandedBefore = await measureLongNote();
  await longNoteToggle.click();
  assert.equal(await longNoteToggle.getAttribute('aria-expanded'), 'false');
  const longCollapsed = await measureLongNote();
  assert.ok(Math.abs(longCollapsed.left - longExpandedBefore.left) < 0.5 && Math.abs(longCollapsed.top - longExpandedBefore.top) < 0.5,
    'Collapsing Note on material card shifted toggle');
  await longNoteToggle.click();
  assert.equal(await longNoteToggle.getAttribute('aria-expanded'), 'true');
  const longExpandedAfter = await measureLongNote();
  assert.equal(longExpandedAfter.clientWidth, longExpandedBefore.clientWidth);
  assert.equal(longExpandedAfter.contentWidth, longExpandedBefore.contentWidth);

  // 7. Manual height change in Reading settings fixes height (and persists fixedHeight),
  //    and Fit height to content restores auto-fit while keeping keyboard focus inside the Inspector.
  await card.locator('.lm-settings-toggle').click();
  const heightSlider = card.getByLabel('Inspector height');
  await heightSlider.fill('360');
  await heightSlider.dispatchEvent('input');
  await page.waitForFunction(() => Math.abs(document.querySelector('.lm-inspector').getBoundingClientRect().height - 360) <= 2);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('locus-map.inspector.reading.v2') || '{}').fixedHeight), true);
  const fitButton = card.getByRole('button', { name: 'Fit height to content' });
  await fitButton.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.lm-inspector').getBoundingClientRect().height > 820);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Inspector height', 'Fit height to content must keep focus inside Reading settings');
  assert.equal(await page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('locus-map.inspector.reading.v2') || '{}').fixedHeight)), false);
});

test('T-44: standalone card note opens at an independent compact width with immediate prose and preserves document width settings', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 60_000,
}, async t => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import React, { useCallback, useEffect, useRef, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import rawModel from './tests/fixtures/contract/component.json';
        import { indexModel } from './src/contract/index.js';
        import './src/viewer/theme.css';
        import './src/viewer/viewer.css';
        import { Inspector } from './src/viewer/Inspector.jsx';

        const model = structuredClone(rawModel);
        const template = structuredClone(model.nodes.find(node => node.id === 'api'));
        delete template.imageRef;
        delete template.sources;
        template.evidence = [];

        const confidenceNote = {
          ...structuredClone(template),
          id: 'confidence',
          label: 'Confidence intervals',
          body: 'Report the estimate with its lower and upper bounds. Include the confidence level so readers can compare the result with the previous run.',
        };
        const citedNote = {
          ...structuredClone(confidenceNote),
          id: 'confidence-cited',
          label: 'Confidence intervals (cited)',
          sources: ['src/stats/confidence.js:12-38', 'docs/metrics-guide.md'],
        };
        const docCard = {
          ...structuredClone(template),
          id: 'spec-doc',
          label: 'Statistical methodology',
          body: 'Summary note above the attached Markdown methodology.',
          sources: ['docs/methodology.md'],
        };
        const longNote = {
          ...structuredClone(template),
          id: 'long-note',
          label: 'Long formatted note',
          bodyFormat: 'commonmark-v1',
          body: [
            '# Confidence Interval Checklist',
            '',
            'Report the point estimate with both bounds and note the sample size before publishing a comparison.',
            '',
            '## Reporting steps',
            '',
            '- Confirm whether the interval uses a normal approximation or a bootstrap percentile band.',
            '- State the confidence level explicitly (for example, \`95% CI\`) beside the estimate.',
            '- Compare overlapping intervals carefully instead of treating overlap alone as a hypothesis test.',
            '',
            '## Caveats',
            '',
            'When running repeated evaluations across slices, keep the baseline window fixed so drift checks stay reproducible across builds.',
            '',
            'Additional context paragraph explaining how narrow viewports and larger text zoom should wrap cleanly without forcing horizontal prose scrolling.',
            '',
            'Final verification sentence at the end of the formatted note.',
          ].join('\\n'),
        };
        model.nodes = [confidenceNote, citedNote, docCard, longNote];
        model.edges = [];
        delete model.layout.nodeHints;
        model.reading = {
          files: {
            specMd: {
              kind: 'markdown',
              name: 'methodology.md',
              sourcePath: 'docs/methodology.md',
              text: '# Statistical Methodology\\n\\n' + Array.from({ length: 12 }, (_, i) =>
                '## Section ' + (i + 1) + '\\n\\nDetailed methodology paragraph for verifying independent document reading width. '.repeat(3)
              ).join('\\n\\n'),
              images: {},
            },
          },
          items: { 'spec-doc': ['specMd'] },
        };
        const indexes = indexModel(model);
        const positions = new Map();

        const anchors = {
          confidence: { x: 180, y: 200, width: 220, height: 110 },
          'confidence-cited': { x: 180, y: 200, width: 220, height: 110 },
          'spec-doc': { x: 180, y: 420, width: 220, height: 110 },
          'long-note': { x: 40, y: 60, width: 180, height: 90 },
        };
        const neighborBranch = { x: 920, y: 200, width: 240, height: 140 };

        function Harness() {
          const [focus, setFocus] = useState({ kind: 'node', id: 'confidence' });
          const openerRef = useRef(null);
          const stageRef = useRef(null);
          const closeInspector = useCallback(() => {
            setFocus(null);
            requestAnimationFrame(() => {
              const target = openerRef.current && !openerRef.current.disabled ? openerRef.current : stageRef.current;
              target?.focus({ preventScroll: true });
            });
          }, []);
          useEffect(() => {
            const onKeyDown = event => {
              if (event.key !== 'Escape' || !focus) return;
              if (!stageRef.current?.contains(document.activeElement)) return;
              event.preventDefault();
              closeInspector();
            };
            window.addEventListener('keydown', onKeyDown);
            return () => window.removeEventListener('keydown', onKeyDown);
          }, [focus, closeInspector]);
          const getPlacement = useCallback(() => ({
            anchor: focus ? anchors[focus.id] : null,
            obstacles: [neighborBranch],
          }), [focus]);
          window.t44Fixture = { setFocus, positions, neighborBranch };
          return <div className="lm-viewer" style={{ height: '100vh' }}>
            <div ref={stageRef} className="lm-viewer-stage" tabIndex={0}>
              <button
                id="map-trigger"
                ref={openerRef}
                type="button"
                onClick={() => setFocus({ kind: 'node', id: 'long-note' })}
              >Open long note</button>
              {focus && <Inspector
                model={model}
                indexes={indexes}
                focus={focus}
                getPlacement={getPlacement}
                positions={positions}
                onClose={closeInspector}
              />}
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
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

  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const measureNoteWindow = () => card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const stage = el.parentElement.getBoundingClientRect();
    const p = el.querySelector('.lm-note-primary p');
    const range = document.createRange();
    range.selectNodeContents(p);
    const branch = window.t44Fixture.neighborBranch;
    const cardBox = { x: rect.left - stage.left, y: rect.top - stage.top, width: rect.width, height: rect.height };
    const branchOverlap = Math.max(0, Math.min(cardBox.x + cardBox.width, branch.x + branch.width) - Math.max(cardBox.x, branch.x))
      * Math.max(0, Math.min(cardBox.y + cardBox.height, branch.y + branch.height) - Math.max(cardBox.y, branch.y));
    return {
      x: Math.round(cardBox.x),
      y: Math.round(cardBox.y),
      width: Math.round(cardBox.width),
      height: Math.round(cardBox.height),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      branchOverlap,
      storage: window.localStorage.getItem('locus-map.inspector.reading.v2'),
      lines: [...range.getClientRects()].map(r => ({
        left: Math.round(r.left - rect.left),
        top: Math.round(r.top - rect.top),
        width: Math.round(r.width),
      })),
    };
  });

  // Check 1: Direct open vs after setting document width to 1,100 px and 360 px.
  await settle();
  const direct = await measureNoteWindow();
  assert.equal(direct.width, 440, `Expected compact standalone note width 440px, got ${direct.width}px`);
  assert.ok(direct.scrollHeight <= direct.clientHeight + 1, 'Compact standalone note should fit without scrolling');
  assert.equal(direct.branchOverlap, 0, 'Compact standalone note should leave neighboring branch visible');
  assert.equal(direct.storage, null, 'Direct open without customization must not persist preferences eagerly');

  const setDocumentWidth = async targetWidth => {
    await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'spec-doc' }));
    await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'spec-doc');
    await settle();
    const settingsBtn = card.locator('.lm-settings-toggle');
    if (await settingsBtn.getAttribute('aria-expanded') !== 'true') await settingsBtn.click();
    const widthSlider = card.getByLabel('Inspector width');
    await widthSlider.fill(String(targetWidth));
    await widthSlider.dispatchEvent('input');
    await page.waitForFunction(expected => Math.abs(document.querySelector('.lm-inspector').getBoundingClientRect().width - expected) <= 2, targetWidth);
    await settingsBtn.click();
    await settle();
  };

  for (const docWidth of [1100, 360]) {
    await setDocumentWidth(docWidth);
    // Switch directly while open, then also test close + reopen from the map.
    await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'confidence' }));
    await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'confidence');
    await settle();
    const switched = await measureNoteWindow();
    assert.equal(switched.width, direct.width, `After ${docWidth}px doc (switch): width changed`);
    assert.ok(Math.abs(switched.x - direct.x) <= 1 && Math.abs(switched.y - direct.y) <= 1, `After ${docWidth}px doc (switch): placement drifted (${switched.x},${switched.y} vs ${direct.x},${direct.y})`);
    assert.ok(Math.abs(switched.height - direct.height) <= 1, `After ${docWidth}px doc (switch): height changed`);
    assert.deepEqual(switched.lines, direct.lines, `After ${docWidth}px doc (switch): line breaks shifted`);
    assert.ok(switched.scrollHeight <= switched.clientHeight + 1, `After ${docWidth}px doc (switch): unexpected scrollbar`);
    assert.equal(switched.branchOverlap, 0, `After ${docWidth}px doc (switch): covered neighboring branch`);

    await card.locator('.lm-close').click();
    await card.waitFor({ state: 'hidden' });
    await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'confidence' }));
    await card.waitFor({ state: 'visible' });
    await settle();
    const reopened = await measureNoteWindow();
    assert.equal(reopened.width, direct.width, `After ${docWidth}px doc (reopen): width changed`);
    assert.ok(Math.abs(reopened.x - direct.x) <= 1 && Math.abs(reopened.y - direct.y) <= 1, `After ${docWidth}px doc (reopen): placement drifted`);
    assert.deepEqual(reopened.lines, direct.lines, `After ${docWidth}px doc (reopen): line breaks shifted`);
    assert.equal(reopened.branchOverlap, 0, `After ${docWidth}px doc (reopen): covered neighboring branch`);

    // Returning to the document restores its chosen width intact.
    await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'spec-doc' }));
    await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'spec-doc');
    await settle();
    const restoredDocWidth = Math.round((await card.boundingBox()).width);
    assert.ok(Math.abs(restoredDocWidth - docWidth) <= 2, `Expected document width ${docWidth}px to be preserved, got ${restoredDocWidth}px`);
  }

  // Check 2: Collapsing Note on a document card leaves standalone note prose immediately visible and preserves the document preference.
  const docNoteToggle = card.locator('.lm-author-note-toggle');
  assert.equal(await docNoteToggle.getAttribute('aria-expanded'), 'true');
  await docNoteToggle.click();
  assert.equal(await docNoteToggle.getAttribute('aria-expanded'), 'false');

  await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'confidence' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'confidence');
  await settle();
  assert.equal(await card.locator('.lm-author-note-toggle').count(), 0, 'Standalone note must have no collapsible Note toggle');
  const noteProse = await card.locator('.lm-note-primary').evaluate(el => ({
    height: el.clientHeight,
    text: el.innerText.trim(),
  }));
  assert.ok(noteProse.height > 20, 'Standalone note prose must be visible immediately');
  assert.match(noteProse.text, /Report the estimate with its lower and upper bounds/);
  assert.match(noteProse.text, /Include the confidence level/);

  await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'spec-doc' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'spec-doc');
  await settle();
  assert.ok(await card.locator('.lm-commonmark-body h1').filter({ hasText: 'Statistical Methodology' }).isVisible(), 'Document must open directly');
  assert.equal(await card.locator('.lm-author-note-toggle').getAttribute('aria-expanded'), 'false', 'Document collapsed Note preference must stay intact');

  // Check 3: Zero vs two citations on standalone notes.
  await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'confidence' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'confidence');
  await settle();
  assert.equal(await card.locator('.lm-evidence-section').count(), 0, 'Zero citations must not render an empty Sources row');

  await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'confidence-cited' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'confidence-cited');
  await settle();
  const sourcesSummary = card.locator('.lm-evidence-section > summary');
  assert.equal((await sourcesSummary.innerText()).trim(), 'Sources · 2');
  assert.equal(await card.locator('.lm-evidence-section').evaluate(el => el.open), false);
  const measureCitedProse = () => card.evaluate(el => {
    const p = el.querySelector('.lm-note-primary p');
    const range = document.createRange();
    range.selectNodeContents(p);
    return {
      scrollTop: el.scrollTop,
      lines: [...range.getClientRects()].map(r => Math.round(r.width)),
    };
  });
  const beforeSources = await measureCitedProse();
  await sourcesSummary.click();
  await page.waitForFunction(() => document.querySelector('.lm-evidence-section')?.open === true);
  const citedTexts = await card.locator('.lm-cited-sources code').allInnerTexts();
  assert.deepEqual(citedTexts, ['src/stats/confidence.js:12-38', 'docs/metrics-guide.md']);
  const afterSources = await measureCitedProse();
  assert.deepEqual(afterSources.lines, beforeSources.lines, 'Opening Sources must not shift note line breaks');
  assert.equal(afterSources.scrollTop, beforeSources.scrollTop, 'Opening Sources must not lose reading position');

  // Adjusting standalone note width persists noteWidth independently of the saved document width.
  await card.locator('.lm-settings-toggle').click();
  const noteWidthSlider = card.getByLabel('Inspector width');
  await noteWidthSlider.fill('520');
  await noteWidthSlider.dispatchEvent('input');
  await page.waitForFunction(() => Math.abs(document.querySelector('.lm-inspector').getBoundingClientRect().width - 520) <= 2);
  await card.locator('.lm-settings-toggle').click();
  const storedAfterNoteResize = await page.evaluate(() => JSON.parse(window.localStorage.getItem('locus-map.inspector.reading.v2') || '{}'));
  assert.equal(storedAfterNoteResize.noteWidth, 520, 'Customizing standalone note width must persist noteWidth');
  assert.equal(storedAfterNoteResize.width, 360, 'Customizing standalone note width must preserve document width');
  await page.evaluate(() => window.t44Fixture.setFocus({ kind: 'node', id: 'spec-doc' }));
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'spec-doc');
  await settle();
  assert.ok(Math.abs((await card.boundingBox()).width - 360) <= 2, 'Document must still open at its saved 360px width');

  // Check 4: Longer formatted note on narrow canvas with increased text zoom, scrollable to end without horizontal prose overflow, Escape closes and returns focus to map.
  await card.locator('.lm-close').click();
  await card.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 360, height: 420 });
  const trigger = page.locator('#map-trigger');
  await trigger.focus();
  await trigger.click();
  await card.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'long-note');
  await settle();

  await card.locator('.lm-settings-toggle').click();
  const zoomSlider = card.getByLabel('Inspector text zoom');
  await zoomSlider.fill('140');
  await zoomSlider.dispatchEvent('input');
  await page.waitForFunction(() => Math.abs(Number(getComputedStyle(document.querySelector('.lm-inspector-content')).zoom) - 1.4) < 0.01);
  await card.locator('.lm-settings-toggle').click();
  await settle();

  const narrowMetrics = await card.evaluate(el => {
    const prose = el.querySelector('.lm-note-primary');
    el.scrollTop = el.scrollHeight;
    const cardRect = el.getBoundingClientRect();
    const headerRect = el.querySelector('.lm-inspector-top').getBoundingClientRect();
    const paragraphs = [...prose.querySelectorAll('p')];
    const lastParagraph = paragraphs[paragraphs.length - 1];
    const lastRect = lastParagraph.getBoundingClientRect();
    return {
      cardWidth: cardRect.width,
      cardHeight: cardRect.height,
      cardScrollWidth: el.scrollWidth,
      cardClientWidth: el.clientWidth,
      proseScrollWidth: prose.scrollWidth,
      proseClientWidth: prose.clientWidth,
      overflowingVertically: el.scrollHeight > el.clientHeight + 1,
      lastText: lastParagraph.innerText.trim(),
      lastVisibleTop: lastRect.top >= headerRect.bottom - 1,
      lastVisibleBottom: lastRect.bottom <= cardRect.bottom + 1,
      lastClippedRight: lastRect.right > cardRect.right + 1,
    };
  });
  assert.ok(narrowMetrics.cardWidth <= 336 + 1, `Narrow card exceeded stage width: ${narrowMetrics.cardWidth}`);
  assert.ok(narrowMetrics.overflowingVertically, 'Long formatted note at 140% zoom on 360x420 must scroll vertically');
  assert.ok(narrowMetrics.cardScrollWidth <= narrowMetrics.cardClientWidth + 1, `Card overflowed horizontally: ${narrowMetrics.cardScrollWidth} > ${narrowMetrics.cardClientWidth}`);
  assert.ok(narrowMetrics.proseScrollWidth <= narrowMetrics.proseClientWidth + 1, `Prose overflowed horizontally: ${narrowMetrics.proseScrollWidth} > ${narrowMetrics.proseClientWidth}`);
  assert.equal(narrowMetrics.lastText, 'Final verification sentence at the end of the formatted note.');
  assert.equal(narrowMetrics.lastVisibleTop, true, 'Concluding sentence clipped by sticky header');
  assert.equal(narrowMetrics.lastVisibleBottom, true, 'Concluding sentence clipped at bottom after scrolling to end');
  assert.equal(narrowMetrics.lastClippedRight, false, 'Concluding sentence clipped on right edge');

  await card.locator('.lm-close').focus();
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.id === 'map-trigger');
});
