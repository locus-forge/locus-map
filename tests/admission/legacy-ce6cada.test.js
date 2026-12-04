import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const variants = ['unchanged', 'whole-node-move', 'uniform-card-move'];
const longTextFixtures = ['semantic', 'decision'].flatMap(family =>
  ['title', 'description'].flatMap(field => [
    `bundle-v1-${family}-long-${field}.json`,
    `chain-v3-${family}-long-${field}.json`,
  ]));
const fixtureNames = [
  ...['semantic', 'decision', 'component', 'sequence'].flatMap(family =>
    variants.map(variant => `bundle-v1-${family}-${variant}.json`)),
  ...variants.map(variant => `chain-v3-self-map-${variant}.json`),
  ...longTextFixtures,
];

test('ce6cada saved files open, view, export and canonicalize on re-save without layout engines', async t => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const loader = fileURLToPath(new URL('../bundle/fixtures/block-layout-engines-loader.mjs', import.meta.url));
  const verifier = fileURLToPath(new URL('./fixtures/legacy-ce6cada-admission.mjs', import.meta.url));
  const fixtureDirectory = fileURLToPath(new URL('../fixtures/legacy-ce6cada/', import.meta.url));
  const paths = fixtureNames.map(name => `${fixtureDirectory}${name}`);
  const { stdout } = await execFileAsync(process.execPath,
    ['--experimental-loader', loader, verifier, ...paths], { cwd: root, maxBuffer: 4 * 1024 * 1024 });
  const results = JSON.parse(stdout);
  assert.equal(results.length, fixtureNames.length);

  for (const name of fixtureNames) {
    await t.test(name, () => {
      const result = results.find(entry => entry.name === name);
      assert.ok(result, 'fixture result is present');
      assert.equal(result.pass, true, result.error);
      const expectedViews = name.startsWith('chain-v3-') ? 4 : 1;
      assert.equal(result.views, expectedViews, 'all saved views passed the standard check');
      assert.equal(result.exports, expectedViews, 'all saved views exported');
      assert.ok(Number.isInteger(result.legacyTextCount) && result.legacyTextCount >= 0);
      if (name.includes('component') || name.includes('sequence') || name.startsWith('chain-v3-')) {
        assert.ok(result.legacyTextCount > 0, 'fixture exercises ce6cada authored-text normalization');
      }
      assert.equal(result.foreignRefusals, name.includes('-long-') ? 8 : 0,
        'both foreign line-break forms are refused at all four entry points');
    });
  }
});
