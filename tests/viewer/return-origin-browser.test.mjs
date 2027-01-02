import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { projectView } from '../../src/adapter/chain.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

async function atomicWrite(targetPath, text) {
  const tmp = path.join(path.dirname(targetPath), `.atomic-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`);
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, targetPath);
}

async function buildBundle({ id, title, views }) {
  const allNodesMap = new Map();
  for (const v of views) {
    for (const n of v.nodes) {
      if (!allNodesMap.has(n.id)) allNodesMap.set(n.id, { id: n.id, label: n.label, kind: 'component' });
    }
  }
  const compiled = compileDiagramSource({
    schemaVersion: 1,
    id: views[0].id,
    title,
    profile: 'editorial-v5',
    nodes: [...allNodesMap.values()],
    relations: [],
    layout: { mode: 'auto' },
  });
  const model = { ...compiled.model, id };
  const perView = views.map(v => compileDiagramSource({
    schemaVersion: 1,
    id: v.id,
    title: v.title ?? title,
    profile: 'editorial-v5',
    nodes: v.nodes.map(n => ({ id: n.id, label: n.label, kind: 'component' })),
    relations: [],
    layout: { mode: 'auto' },
  }).chain.views[0]);
  const chain = views.length === 1
    ? compiled.chain
    : {
      ...compiled.chain,
      rootViewId: views[0].id,
      views: perView,
      links: views.slice(1).map(v => ({
        fromViewId: views[0].id,
        toViewId: v.id,
        trigger: views[0].nodes[0].id,
      })),
    };
  const scenes = {};
  for (const v of views) {
    scenes[v.id] = sceneFor(projectView(model, chain, v.id));
  }
  return saveChainBundle({ model, chain, scenes });
}

test('Return button and Backspace preserve origin identity across missing cards, same-model view changes, foreign replacements, and retries', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'map-return-origin-e2e-')));
  const homeDir = path.join(base, 'home');
  const demoRepo = path.join(base, 'atlas');
  const lib = path.join(demoRepo, '.locus-map');
  let workspace, browser;
  t.after(async () => {
    await browser?.close();
    await workspace?.close();
    await fs.rm(base, { recursive: true, force: true });
  });

  for (const dir of ['main', 'payments', 'payments/gateway', 'payments/gateway/audit', 'orders/gateway']) {
    await fs.mkdir(path.join(lib, dir), { recursive: true });
  }
  await fs.mkdir(path.join(homeDir, '.locus-map'), { recursive: true });

  const mainId = 'main/main.locus-map.json';
  const paymentsId = 'payments/payments.locus-map.json';
  const payGwId = 'payments/gateway/gateway.locus-map.json';
  const auditId = 'payments/gateway/audit/audit.locus-map.json';
  const ordGwId = 'orders/gateway/gateway.locus-map.json';
  const payGwPath = path.join(lib, payGwId);
  const auditPath = path.join(lib, auditId);
  const ordGwPath = path.join(lib, ordGwId);
  const tomlPath = path.join(lib, 'locus-map.toml');

  const mainJson = await buildBundle({
    id: 'atlas-main',
    title: 'Atlas Main',
    views: [{ id: 'main', title: 'Main', nodes: [{ id: 'payments', label: 'Payments' }, { id: 'orders', label: 'Orders' }] }],
  });
  const paymentsJson = await buildBundle({
    id: 'payments',
    title: 'Payments',
    views: [{ id: 'payments', title: 'Payments', nodes: [{ id: 'pay-gw', label: 'Payments Gateway' }] }],
  });
  const payGwOriginalJson = await buildBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    views: [{
      id: 'overview',
      title: 'Overview',
      nodes: [
        { id: 'payment-ledger', label: 'Payment Ledger' },
        { id: 'pay-router', label: 'Router' },
      ],
    }],
  });
  const payGwNoCardJson = await buildBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    views: [{ id: 'overview', title: 'Overview', nodes: [{ id: 'pay-router', label: 'Router' }] }],
  });
  const payGwRenamedViewJson = await buildBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    views: [{
      id: 'overview-v2',
      title: 'Overview v2',
      nodes: [
        { id: 'payment-ledger', label: 'Payment Ledger' },
        { id: 'pay-router', label: 'Router' },
      ],
    }],
  });
  const payGwMultiOriginalJson = await buildBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    views: [
      { id: 'summary', title: 'Summary', nodes: [{ id: 'pay-router', label: 'Router' }] },
      {
        id: 'overview',
        title: 'Overview',
        nodes: [
          { id: 'payment-ledger', label: 'Payment Ledger' },
          { id: 'pay-router', label: 'Router' },
        ],
      },
    ],
  });
  const payGwViewRemovedJson = await buildBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    views: [{ id: 'summary', title: 'Summary', nodes: [{ id: 'pay-router', label: 'Router' }] }],
  });
  const payGwImpostorJson = await buildBundle({
    id: 'impostor-pay-gw',
    title: 'Impostor Gateway',
    views: [{
      id: 'overview',
      title: 'Overview',
      nodes: [{ id: 'payment-ledger', label: 'Fake Payment Ledger' }],
    }],
  });
  const auditJson = await buildBundle({
    id: 'payments-audit',
    title: 'Payments Audit',
    views: [{ id: 'audit', title: 'Audit', nodes: [{ id: 'reconciler', label: 'Reconciler' }] }],
  });
  const ordGwOriginalJson = await buildBundle({
    id: 'orders-gateway',
    title: 'Orders Gateway',
    views: [{ id: 'orders-gateway', title: 'Orders Gateway', nodes: [{ id: 'payment-ledger', label: 'Orders Same-ID Card' }] }],
  });
  const ordGwRenamedViewJson = await buildBundle({
    id: 'orders-gateway',
    title: 'Orders Gateway',
    views: [{ id: 'orders-gateway-v2', title: 'Orders Gateway v2', nodes: [{ id: 'payment-ledger', label: 'Orders Same-ID Card' }] }],
  });

  const validToml = [
    'version = 1',
    `entry = { map = "${mainId}", view = "main" }`,
    '',
    '[topics."payments"]',
    'title = "Payments"',
    '',
    '[topics."payments/gateway"]',
    'parent = "payments"',
    '',
    '[topics."payments/gateway/audit"]',
    'parent = "payments/gateway"',
    '',
    '[topics."orders/gateway"]',
    'title = "Orders Gateway"',
    '',
    '[[links]]',
    `from = { map = "${payGwId}", view = "overview", trigger = "payment-ledger" }`,
    `to = { map = "${auditId}", view = "audit" }`,
    '',
    '[[links]]',
    `from = { map = "${ordGwId}", view = "orders-gateway", trigger = "payment-ledger" }`,
    `to = { map = "${auditId}", view = "audit" }`,
    '',
  ].join('\n');

  await fs.writeFile(path.join(lib, mainId), mainJson);
  await fs.writeFile(path.join(lib, paymentsId), paymentsJson);
  await fs.writeFile(payGwPath, payGwOriginalJson);
  await fs.writeFile(auditPath, auditJson);
  await fs.writeFile(ordGwPath, ordGwOriginalJson);
  await fs.writeFile(tomlPath, validToml);
  await fs.writeFile(
    path.join(homeDir, '.locus-map', 'projects.toml'),
    `[[projects]]\nname = "Atlas"\nfolder = ${JSON.stringify(lib)}\nsource_root = ${JSON.stringify(demoRepo)}\n`,
  );

  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.stack || String(error));
    t.diagnostic(error.stack);
  });

  workspace = await launchWorkspace({ cwd: demoRepo, home: homeDir, args: ['--port', '0', '--read-only'] });
  const activeStage = page.locator('.lm-project-active > .lm-project-active');
  const rail = activeStage.locator('nav[aria-label="Contents"]');
  const returnButton = activeStage.locator('.lm-return-source');
  const fileMessage = activeStage.locator('.lm-chain-file-message');
  const missingScreen = activeStage.locator('.lm-missing-screen');

  const clickRefreshAndWait = async () => {
    const refreshBtn = activeStage.locator('button[aria-label="Refresh library"]').first();
    await refreshBtn.click();
    await activeStage.locator('button[aria-label="Refresh library"]:not([disabled])').first().waitFor();
    await page.locator('.lm-project-pending').waitFor({ state: 'detached' });
  };
  const waitCurrentPage = async (mapId, viewId) => {
    await rail.locator(`[data-target-map-id="${mapId}"][aria-current="page"]`).waitFor();
    if (viewId) {
      await page.waitForFunction(expected => new URL(window.location.href).searchParams.get('view') === expected, viewId);
    }
  };
  const clickCardToAudit = async sourceMapId => {
    const drilldown = activeStage.locator('.lm-drilldown button[aria-label*="Payments Audit"]');
    await drilldown.waitFor();
    await drilldown.click();
    await waitCurrentPage(auditId, 'audit');
    assert.equal(new URL(page.url()).searchParams.get('map'), auditId);
    assert.ok(sourceMapId);
  };
  const pressBackspaceInView = async () => {
    await page.locator('body').focus();
    await page.keyboard.press('Backspace');
  };

  // Start directly on payments/gateway (overview).
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(payGwId)}&view=overview`);
  await waitCurrentPage(payGwId, 'overview');

  // 1. Control: card exists -> click into audit -> Backspace returns to exact card with zero error.
  await clickCardToAudit(payGwId);
  await returnButton.waitFor();
  assert.match(await returnButton.getAttribute('aria-label'), /Payment Ledger/);
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), 'payment-ledger');
  assert.equal(await fileMessage.count(), 0);

  // 2. S1 + C3: remove source card (same modelId & view; orders/gateway still has id "payment-ledger")
  //    -> Refresh -> click Return button -> opens payments/gateway/overview with missing-card notice (never orders/gateway).
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwNoCardJson);
  await clickRefreshAndWait();
  await returnButton.click();
  await waitCurrentPage(payGwId, 'overview');
  assert.equal(new URL(page.url()).searchParams.get('map'), payGwId);
  assert.equal(new URL(page.url()).searchParams.get('node'), null);
  await fileMessage.filter({ hasText: 'Card "payment-ledger" is missing from this view.' }).waitFor();

  // Restore source card + Refresh -> Return selects payment-ledger again.
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwNoCardJson);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();
  assert.equal(await fileMessage.count(), 0);

  // 3. S2a: rename source view overview -> overview-v2 (same modelId) -> Refresh:
  //    parent is directly visible above in open Contents (returnInTree hides duplicate button),
  //    Backspace returns cleanly to payments/gateway/overview-v2; hiding Contents reveals button; restoring restores card origin.
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwRenamedViewJson);
  await clickRefreshAndWait();
  assert.equal(await returnButton.count(), 0);
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'overview-v2');
  assert.equal(await fileMessage.count(), 0);

  // Restore overview, click back into audit, rename again, hide Contents -> Return button is shown and works.
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwRenamedViewJson);
  await clickRefreshAndWait();
  await activeStage.locator('.lm-rail-toggle').click();
  await returnButton.waitFor();
  await returnButton.click();
  await activeStage.locator('.lm-rail-toggle').click();
  await waitCurrentPage(payGwId, 'overview-v2');
  assert.equal(await fileMessage.count(), 0);

  // Restoring 'overview' + Refresh while still on audit restores exact card-level origin.
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwRenamedViewJson);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await returnButton.waitFor();
  await returnButton.click();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();

  // 4. S2b: multi-view source removes 'overview' leaving 'summary' (same modelId) -> Refresh -> Backspace opens summary.
  await atomicWrite(payGwPath, payGwMultiOriginalJson);
  await clickRefreshAndWait();
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(payGwId)}&view=overview`);
  await waitCurrentPage(payGwId, 'overview');
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwViewRemovedJson);
  await clickRefreshAndWait();
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'summary');
  assert.equal(await fileMessage.count(), 0);

  // Restore single-view original.
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();

  // 5. C5: click from non-parent sibling orders/gateway -> rename its view -> Refresh -> Return stays on orders/gateway.
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(ordGwId)}&view=orders-gateway`);
  await waitCurrentPage(ordGwId, 'orders-gateway');
  await clickCardToAudit(ordGwId);
  await atomicWrite(ordGwPath, ordGwRenamedViewJson);
  await clickRefreshAndWait();
  await returnButton.waitFor();
  await returnButton.click();
  await waitCurrentPage(ordGwId, 'orders-gateway-v2');
  assert.equal(new URL(page.url()).searchParams.get('map'), ordGwId);
  await atomicWrite(ordGwPath, ordGwOriginalJson);
  await clickRefreshAndWait();

  // 6. Valid manifest + delete -> Refresh -> recreate same path with DIFFERENT modelId (same parent/view/cardId):
  //    Return button & Backspace MUST refuse with explicit model-mismatch error, stay on audit, and NEVER open impostor
  //    or silently redirect to another page; direct entry still opens the valid recreated parent.
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(payGwId)}&view=overview`);
  await waitCurrentPage(payGwId, 'overview');
  await clickCardToAudit(payGwId);
  await fs.rm(payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwImpostorJson);
  await clickRefreshAndWait();
  await returnButton.waitFor();
  const mismatchLabel = await returnButton.getAttribute('aria-label');
  assert.doesNotMatch(mismatchLabel, /Impostor Gateway/);
  await returnButton.click();
  await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);
  await fileMessage.getByRole('button', { name: 'Dismiss' }).click();
  await pressBackspaceInView();
  await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);

  // Control: direct entry to audit (without click origin) still follows the valid recreated parent unchanged.
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(auditId)}&view=audit`);
  await waitCurrentPage(auditId, 'audit');
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'overview');
  assert.equal(new URL(page.url()).searchParams.get('map'), payGwId);

  // Restore original payments-gateway.
  await fs.rm(payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();

  // 7. C4 + S4: transiently broken TOML keeps click return working; broken TOML + impostor refuses Return cleanly.
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(payGwId)}&view=overview`);
  await waitCurrentPage(payGwId, 'overview');
  await clickCardToAudit(payGwId);
  await fs.writeFile(tomlPath, 'version = [\n');
  await clickRefreshAndWait();
  await returnButton.click();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();

  await clickCardToAudit(payGwId);
  await fs.rm(payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwImpostorJson);
  await clickRefreshAndWait();
  await returnButton.waitFor();
  assert.doesNotMatch(await returnButton.getAttribute('aria-label'), /Impostor Gateway/);
  await returnButton.click();
  await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);

  // Restore valid TOML and original payments-gateway -> Return recovers cleanly.
  await fs.rm(payGwPath);
  await atomicWrite(tomlPath, validToml);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await returnButton.click();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();

  // 8. Race between target calculation and Return action (Open latest version retry without prior Refresh library):
  //    (a) foreign model replacement -> Open latest version refreshes catalog and STILL refuses impostor;
  //    (b) same-model renamed view -> Open latest version refreshes catalog and opens overview-v2 cleanly.
  await clickCardToAudit(payGwId);
  await atomicWrite(payGwPath, payGwImpostorJson);
  await returnButton.click();
  await fileMessage.filter({ hasText: 'DOCUMENT_CHANGED' }).waitFor();
  await activeStage.getByRole('button', { name: 'Open latest version' }).click();
  await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);

  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwRenamedViewJson);
  await returnButton.click();
  await fileMessage.filter({ hasText: 'DOCUMENT_CHANGED' }).waitFor();
  await activeStage.getByRole('button', { name: 'Open latest version' }).click();
  await waitCurrentPage(payGwId, 'overview-v2');
  assert.equal(await fileMessage.count(), 0);

  // 9. S3: deleted source map -> explicit unavailability leaving audit open; restore + Refresh recovers.
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await clickCardToAudit(payGwId);
  await fs.rm(payGwPath);
  await clickRefreshAndWait();
  await returnButton.click();
  await fileMessage.filter({ hasText: 'This document is not registered in the project.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);
  await atomicWrite(payGwPath, payGwOriginalJson);
  await clickRefreshAndWait();
  await returnButton.click();
  await waitCurrentPage(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();

  // 10. Transient MissingMapScreen recovery on Refresh preserves click-origin node & modelId on both paths:
  //     (a) Browser Forward onto MissingMapScreen while audit is missing, then Refresh after audit returns;
  //     (b) Active audit disappears on Refresh without history traversal, then Refresh after audit returns.
  const verifyMissingRecoveryPreservesOrigin = async viaForward => {
    await clickCardToAudit(payGwId);
    if (viaForward) {
      await page.goBack();
      await waitCurrentPage(payGwId, 'overview');
      await fs.rm(auditPath);
      await clickRefreshAndWait();
      await page.goForward();
    } else {
      await fs.rm(auditPath);
      await clickRefreshAndWait();
    }
    await missingScreen.waitFor();
    await atomicWrite(auditPath, auditJson);
    await clickRefreshAndWait();
    await waitCurrentPage(auditId, 'audit');
    await returnButton.waitFor();
    assert.match(await returnButton.getAttribute('aria-label'), /Payment Ledger/);

    // Replace origin with foreign impostor under valid manifest -> Backspace MUST refuse (never open Impostor Gateway).
    await fs.rm(payGwPath);
    await clickRefreshAndWait();
    await atomicWrite(payGwPath, payGwImpostorJson);
    await clickRefreshAndWait();
    await pressBackspaceInView();
    await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('map'), auditId);

    // Restoring original payments-gateway -> Backspace opens exact originating card payment-ledger.
    await fs.rm(payGwPath);
    await clickRefreshAndWait();
    await atomicWrite(payGwPath, payGwOriginalJson);
    await clickRefreshAndWait();
    await pressBackspaceInView();
    await waitCurrentPage(payGwId, 'overview');
    await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('node'), 'payment-ledger');
  };

  await verifyMissingRecoveryPreservesOrigin(true);
  await verifyMissingRecoveryPreservesOrigin(false);

  // Cross-map isolation: navigating to another map after recovery never carries stale click origin.
  await clickCardToAudit(payGwId);
  await fs.rm(auditPath);
  await clickRefreshAndWait();
  await missingScreen.waitFor();
  await atomicWrite(auditPath, auditJson);
  await clickRefreshAndWait();
  await waitCurrentPage(auditId, 'audit');
  await rail.locator(`[data-target-map-id="${ordGwId}"]`).first().click();
  await waitCurrentPage(ordGwId, 'orders-gateway');
  for (const label of await returnButton.evaluateAll(nodes => nodes.map(el => el.getAttribute('aria-label') || ''))) {
    assert.doesNotMatch(label, /Payment Ledger|Payments Gateway/);
  }
  await pressBackspaceInView();
  await waitCurrentPage(mainId, 'main');

  // Direct-link control: direct URL open of audit keeps direct-entry semantics across MissingMapScreen recovery.
  await page.goto(`${workspace.url.origin}/?tab=Atlas&map=${encodeURIComponent(auditId)}&view=audit`);
  await waitCurrentPage(auditId, 'audit');
  await fs.rm(auditPath);
  await clickRefreshAndWait();
  await missingScreen.waitFor();
  await atomicWrite(auditPath, auditJson);
  await clickRefreshAndWait();
  await waitCurrentPage(auditId, 'audit');
  assert.equal(await returnButton.count(), 0);
  await fs.rm(payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(payGwPath, payGwImpostorJson);
  await clickRefreshAndWait();
  await pressBackspaceInView();
  await waitCurrentPage(payGwId, 'overview');
  assert.equal(new URL(page.url()).searchParams.get('node'), null);
  assert.equal((await activeStage.locator('.lm-chain-breadcrumb').textContent())?.trim(), 'Impostor Gateway');
  assert.deepEqual(pageErrors, []);
});

test('Cancelling a pending project tab switch via the active tab preserves returnTo, node, and modelId without affecting normal tab switching or history', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'map-pending-tab-cancel-e2e-')));
  const homeDir = path.join(base, 'home');
  const alphaRepo = path.join(base, 'alpha');
  const betaRepo = path.join(base, 'beta');
  const alphaLib = path.join(alphaRepo, '.locus-map');
  const betaLib = path.join(betaRepo, '.locus-map');
  const pageErrors = [];
  let workspace, browser;
  t.after(async () => {
    await browser?.close();
    await workspace?.close();
    await fs.rm(base, { recursive: true, force: true });
  });

  const mainId = 'main/main.locus-map.json';
  const paymentsId = 'payments/payments.locus-map.json';
  const payGwId = 'payments/gateway/gateway.locus-map.json';
  const auditId = 'payments/gateway/audit/audit.locus-map.json';

  const writeLibrary = async (libDir, prefix, label) => {
    for (const dir of ['main', 'payments', 'payments/gateway', 'payments/gateway/audit']) {
      await fs.mkdir(path.join(libDir, dir), { recursive: true });
    }
    const payGwJson = await buildBundle({
      id: `${prefix}-payments-gateway`,
      title: `${label} Payments Gateway`,
      views: [{
        id: 'overview',
        title: 'Overview',
        nodes: [
          { id: 'payment-ledger', label: `${label} Payment Ledger` },
          { id: 'pay-router', label: `${label} Router` },
        ],
      }],
    });
    const payGwImpostorJson = await buildBundle({
      id: `impostor-${prefix}-gw`,
      title: `Impostor ${label} Gateway`,
      views: [{
        id: 'overview',
        title: 'Overview',
        nodes: [{ id: 'payment-ledger', label: `Fake ${label} Payment Ledger` }],
      }],
    });
    await fs.writeFile(path.join(libDir, mainId), await buildBundle({
      id: `${prefix}-main`,
      title: `${label} Main`,
      views: [{ id: 'main', title: 'Main', nodes: [{ id: 'payments', label: `${label} Payments` }] }],
    }));
    await fs.writeFile(path.join(libDir, paymentsId), await buildBundle({
      id: `${prefix}-payments`,
      title: `${label} Payments`,
      views: [{ id: 'payments', title: 'Payments', nodes: [{ id: 'pay-gw', label: `${label} Payments Gateway` }] }],
    }));
    await fs.writeFile(path.join(libDir, payGwId), payGwJson);
    await fs.writeFile(path.join(libDir, auditId), await buildBundle({
      id: `${prefix}-payments-audit`,
      title: `${label} Payments Audit`,
      views: [{ id: 'audit', title: 'Audit', nodes: [{ id: 'reconciler', label: `${label} Reconciler` }] }],
    }));
    await fs.writeFile(path.join(libDir, 'locus-map.toml'), [
      'version = 1',
      `entry = { map = "${mainId}", view = "main" }`,
      '',
      '[topics."payments"]',
      `title = "${label} Payments"`,
      '',
      '[topics."payments/gateway"]',
      'parent = "payments"',
      '',
      '[topics."payments/gateway/audit"]',
      'parent = "payments/gateway"',
      '',
      '[[links]]',
      `from = { map = "${payGwId}", view = "overview", trigger = "payment-ledger" }`,
      `to = { map = "${auditId}", view = "audit" }`,
      '',
    ].join('\n'));
    return { payGwPath: path.join(libDir, payGwId), payGwJson, payGwImpostorJson };
  };

  await fs.mkdir(path.join(homeDir, '.locus-map'), { recursive: true });
  const alpha = await writeLibrary(alphaLib, 'alpha', 'Alpha');
  await writeLibrary(betaLib, 'beta', 'Beta');
  await fs.writeFile(
    path.join(homeDir, '.locus-map', 'projects.toml'),
    [
      '[[projects]]',
      'name = "Alpha"',
      `folder = ${JSON.stringify(alphaLib)}`,
      `source_root = ${JSON.stringify(alphaRepo)}`,
      '',
      '[[projects]]',
      'name = "Beta"',
      `folder = ${JSON.stringify(betaLib)}`,
      `source_root = ${JSON.stringify(betaRepo)}`,
      '',
    ].join('\n'),
  );

  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => {
    pageErrors.push(error.stack || String(error));
    t.diagnostic(error.stack);
  });

  workspace = await launchWorkspace({ cwd: alphaRepo, home: homeDir, args: ['--port', '0', '--read-only'] });
  const activeStage = page.locator('.lm-project-active > .lm-project-active');
  const rail = activeStage.locator('nav[aria-label="Contents"]');
  const projectStrip = activeStage.locator('.lm-project-strip');
  const returnButton = activeStage.locator('.lm-return-source');
  const fileMessage = activeStage.locator('.lm-chain-file-message');

  const waitProjectAndPage = async (projectName, mapId, viewId) => {
    await projectStrip.locator('[aria-current]', { hasText: projectName }).waitFor();
    await rail.locator(`[data-target-map-id="${mapId}"][aria-current="page"]`).waitFor();
    if (viewId) {
      await page.waitForFunction(expected => new URL(window.location.href).searchParams.get('view') === expected, viewId);
    }
    await page.locator('.lm-project-pending').waitFor({ state: 'detached' });
  };
  const clickRefreshAndWait = async () => {
    const refreshBtn = activeStage.locator('button[aria-label="Refresh library"]').first();
    await refreshBtn.click();
    await activeStage.locator('button[aria-label="Refresh library"]:not([disabled])').first().waitFor();
    await page.locator('.lm-project-pending').waitFor({ state: 'detached' });
  };
  const pressBackspaceInView = async () => {
    await page.locator('body').focus();
    await page.keyboard.press('Backspace');
  };
  const clickAlphaCardToAudit = async () => {
    const drilldown = activeStage.locator('.lm-drilldown button[aria-label*="Alpha Payments Audit"]');
    await drilldown.waitFor();
    await drilldown.click();
    await waitProjectAndPage('Alpha', auditId, 'audit');
  };

  // Start on Alpha's payments/gateway and enter Alpha's audit from card payment-ledger.
  await page.goto(`${workspace.url.origin}/?tab=Alpha&map=${encodeURIComponent(payGwId)}&view=overview`);
  await waitProjectAndPage('Alpha', payGwId, 'overview');
  const alphaProjectId = new URL(page.url()).searchParams.get('project');
  await clickAlphaCardToAudit();
  await returnButton.waitFor();
  assert.match(await returnButton.getAttribute('aria-label'), /Alpha Payments Gateway › Alpha Payment Ledger/);

  // Hold Beta's catalog request deterministically without timers; always unblock on exit/failure.
  const betaCatalogMatcher = url => url.pathname === '/api/project' && url.searchParams.get('project') !== alphaProjectId;
  const cancelPendingBetaSwitch = async (expectedMapId, expectedViewId) => {
    const heldBeta = Promise.withResolvers();
    const releaseBeta = Promise.withResolvers();
    const betaRouteSettled = Promise.withResolvers();
    t.after(() => releaseBeta.resolve());
    await page.route(betaCatalogMatcher, async route => {
      try {
        const response = await route.fetch();
        heldBeta.resolve(route.request());
        await releaseBeta.promise;
        await route.fulfill({ response }).catch(() => {});
      } catch {
        heldBeta.resolve(route.request());
        await route.abort().catch(() => {});
      } finally {
        betaRouteSettled.resolve();
      }
    }, { times: 1 });

    try {
      await projectStrip.getByRole('button', { name: 'Beta', exact: true }).click();
      await heldBeta.promise;
      await page.locator('.lm-project-pending').waitFor();

      // Cancel pending switch by clicking the already-active Alpha tab.
      await projectStrip.getByRole('button', { name: 'Alpha', exact: true }).click();
      await waitProjectAndPage('Alpha', expectedMapId, expectedViewId);

      // Release the late Beta response and confirm it cannot switch away from Alpha.
      releaseBeta.resolve();
      await betaRouteSettled.promise;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    } finally {
      releaseBeta.resolve();
      await page.unroute(betaCatalogMatcher).catch(() => {});
    }
  };

  await cancelPendingBetaSwitch(auditId, 'audit');

  await waitProjectAndPage('Alpha', auditId, 'audit');
  assert.equal(new URL(page.url()).searchParams.get('project'), alphaProjectId);
  assert.equal((await activeStage.locator('.lm-chain-breadcrumb').textContent())?.trim(), 'Alpha Payments Audit');
  assert.equal(await returnButton.count(), 1);
  assert.match(await returnButton.getAttribute('aria-label'), /Alpha Payments Gateway › Alpha Payment Ledger/);

  // Replace Alpha's origin with foreign impostor under valid manifest -> Backspace MUST refuse MODEL_ID_MISMATCH.
  await fs.rm(alpha.payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(alpha.payGwPath, alpha.payGwImpostorJson);
  await clickRefreshAndWait();
  await pressBackspaceInView();
  await fileMessage.filter({ hasText: 'This file now contains a different model.' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), auditId);
  assert.equal(new URL(page.url()).searchParams.get('project'), alphaProjectId);

  // Restore original Alpha Payments Gateway -> Backspace returns to exact card payment-ledger.
  await fs.rm(alpha.payGwPath);
  await clickRefreshAndWait();
  await atomicWrite(alpha.payGwPath, alpha.payGwJson);
  await clickRefreshAndWait();
  await pressBackspaceInView();
  await waitProjectAndPage('Alpha', payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), 'payment-ledger');

  // Verify route.node on the active entry also survives cancelling a pending switch via the active tab.
  await cancelPendingBetaSwitch(payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), 'payment-ledger');

  // Controls: normal project switching (lastVisit) and normal Browser Back history remain unchanged.
  await clickAlphaCardToAudit();
  await projectStrip.getByRole('button', { name: 'Beta', exact: true }).click();
  await waitProjectAndPage('Beta', mainId, 'main');
  const expandBeta = activeStage.getByRole('button', { name: 'Expand all' });
  if (await expandBeta.count()) await expandBeta.click();
  await rail.locator(`[data-target-map-id="${auditId}"]`).first().click();
  await waitProjectAndPage('Beta', auditId, 'audit');

  // Normal Browser Back returns to Alpha's audit with returnTo intact -> Backspace restores payment-ledger.
  await page.goBack();
  await waitProjectAndPage('Beta', mainId, 'main');
  await page.goBack();
  await waitProjectAndPage('Alpha', auditId, 'audit');
  await returnButton.waitFor();
  await pressBackspaceInView();
  await waitProjectAndPage('Alpha', payGwId, 'overview');
  await activeStage.locator('.lm-located-node[data-node-id="payment-ledger"]').waitFor();

  // Normal project tab switch (Alpha audit -> Beta tab -> Alpha tab) still uses lastVisit route without returnTo.
  await clickAlphaCardToAudit();
  await projectStrip.getByRole('button', { name: 'Beta', exact: true }).click();
  await waitProjectAndPage('Beta', mainId, 'main');
  if (await expandBeta.count()) await expandBeta.click();
  await rail.locator(`[data-target-map-id="${auditId}"]`).first().click();
  await waitProjectAndPage('Beta', auditId, 'audit');
  await projectStrip.getByRole('button', { name: 'Alpha', exact: true }).click();
  await waitProjectAndPage('Alpha', auditId, 'audit');
  assert.equal(await returnButton.count(), 0);
  await pressBackspaceInView();
  await waitProjectAndPage('Alpha', payGwId, 'overview');
  assert.equal(new URL(page.url()).searchParams.get('node'), null);
  assert.deepEqual(pageErrors, []);
});
