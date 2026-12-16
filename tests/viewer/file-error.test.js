import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NETWORK_SERVER_HINT,
  STALE_LAUNCH_HINT,
  attachFileErrorContext,
  describeLinkedMarkdownError,
  isNetworkFetchError,
  isStaleLaunchError,
  targetFilePath,
} from '../../src/viewer/fileError.js';
import { confirmDocumentSave } from '../../src/bundle/localDocumentClient.js';

test('targetFilePath resolves explicit catalog, library, saved absolute, repeated segments, and local file paths', () => {
  const explicitCatalog = {
    folder: '.locus-map/prediction-research-story',
    documents: [
      { id: 'horizons', relativePath: 'pages/horizons/horizons.locus-map.json' },
    ],
  };
  assert.equal(
    targetFilePath(explicitCatalog, { map: 'horizons', view: 'horizons' }),
    '.locus-map/prediction-research-story/pages/horizons/horizons.locus-map.json',
  );

  // Repeated leading directory segments beneath the catalog root are preserved.
  const nestedSameNameCatalog = {
    folder: 'diagrams',
    documents: [
      { id: 'a', relativePath: 'diagrams/a.locus-map.json' },
    ],
  };
  assert.equal(
    targetFilePath(nestedSameNameCatalog, { map: 'a', view: 'root' }),
    'diagrams/diagrams/a.locus-map.json',
  );

  const libraryCatalog = {
    library: { name: 'repo', folder: '.locus-map', path: '/Users/dev/repo/.locus-map/' },
    documents: [
      { id: 'story/pages/horizons.locus-map.json', relativePath: 'story/pages/horizons.locus-map.json' },
    ],
  };
  assert.equal(
    targetFilePath(libraryCatalog, { map: 'story/pages/horizons.locus-map.json', view: 'horizons' }),
    '/Users/dev/repo/.locus-map/story/pages/horizons.locus-map.json',
  );

  const libraryWithoutAbsolutePath = {
    library: { name: 'repo' },
    documents: [
      { id: 'story/pages/horizons.locus-map.json', relativePath: 'story/pages/horizons.locus-map.json' },
    ],
  };
  assert.equal(
    targetFilePath(libraryWithoutAbsolutePath, { map: 'story/pages/horizons.locus-map.json', view: 'horizons' }),
    '.locus-map/story/pages/horizons.locus-map.json',
  );

  assert.equal(
    targetFilePath(explicitCatalog, { map: 'horizons', view: 'horizons' }, {
      saved: { documentPath: '/abs/repo/.locus-map/prediction-research-story/pages/horizons/horizons.locus-map.json' },
    }),
    '/abs/repo/.locus-map/prediction-research-story/pages/horizons/horizons.locus-map.json',
  );

  // Browser-picked files keep their clean filename even when a project catalog is active.
  assert.equal(
    targetFilePath(libraryCatalog, null, { file: { name: 'imported.locus-map.json' } }),
    'imported.locus-map.json',
  );

  // Non-file unknown route IDs do not invent a misleading file path.
  assert.equal(targetFilePath(explicitCatalog, { map: 'unknown-map', view: 'home' }), null);
});

test('isNetworkFetchError detects browser fetch failures and attachFileErrorContext preserves metadata', () => {
  assert.equal(isNetworkFetchError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkFetchError(new TypeError('Load failed')), true);
  assert.equal(isNetworkFetchError(new TypeError('NetworkError when attempting to fetch resource.')), true);
  assert.equal(isNetworkFetchError(new Error('Failed to fetch')), true);
  assert.equal(isNetworkFetchError(new Error('Document not found')), false);

  const frozen = Object.freeze(Object.assign(new TypeError('Failed to fetch'), { code: 'OPEN_FAILED' }));
  const enriched = attachFileErrorContext(frozen, '.locus-map/story/pages/horizons.locus-map.json');
  assert.notEqual(enriched, frozen);
  assert.equal(enriched.message, 'Failed to fetch');
  assert.equal(enriched.name, 'TypeError');
  assert.equal(enriched.code, 'OPEN_FAILED');
  assert.equal(enriched.filePath, '.locus-map/story/pages/horizons.locus-map.json');
  assert.equal(enriched.hint, NETWORK_SERVER_HINT);

  // Existing filePath on an error is never overwritten by a fallback path.
  const preserved = attachFileErrorContext(enriched, '.locus-map/other.locus-map.json');
  assert.equal(preserved, enriched);
  assert.equal(preserved.filePath, '.locus-map/story/pages/horizons.locus-map.json');

  // Embedded canvas errors never inherit the parent diagram path.
  const nestedError = Object.assign(new Error('Embedded canvas "child" uses unsupported mapping.'), {
    code: 'UNSUPPORTED_MAPPING_VERSION',
    nestedCanvas: true,
    rebuildAvailable: false,
  });
  const afterNested = attachFileErrorContext(nestedError, 'parent.locus-map.json');
  assert.equal(afterNested.filePath, undefined);
});

test('real confirmDocumentSave preserves network failure cause for SAVE_UNCONFIRMED server guidance', async () => {
  let caught;
  try {
    await confirmDocumentSave({
      text: '{"ok":true}',
      send: async () => { throw new TypeError('Failed to fetch'); },
      read: async () => { throw new TypeError('Failed to fetch'); },
      validateResponse: value => value,
    });
  } catch (error) {
    caught = error;
  }
  assert.equal(caught?.code, 'SAVE_UNCONFIRMED');
  assert.equal(isNetworkFetchError(caught), true);
  const enriched = attachFileErrorContext(caught, '/repo/.locus-map/overview.locus-map.json');
  assert.equal(enriched.filePath, '/repo/.locus-map/overview.locus-map.json');
  assert.equal(enriched.hint, NETWORK_SERVER_HINT);
});

test('stale launch errors and linked Markdown fetch errors produce actionable guidance', () => {
  const stale = Object.assign(new Error('Unknown project for this launch.'), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
  assert.equal(isStaleLaunchError(stale), true);
  assert.equal(isStaleLaunchError(Object.assign(new Error('Other'), { code: 'PROJECT_ADDRESS_NOT_FOUND' })), false);
  assert.match(STALE_LAUNCH_HINT, /Locus Map home/u);
  assert.match(STALE_LAUNCH_HINT, /writable link from locus-map view/u);
  const enrichedStale = attachFileErrorContext(stale, '/repo/.locus-map');
  assert.equal(enrichedStale.hint, STALE_LAUNCH_HINT);
  assert.equal(enrichedStale.filePath, '/repo/.locus-map');

  assert.equal(
    describeLinkedMarkdownError(new TypeError('Load failed')),
    `Load failed. ${NETWORK_SERVER_HINT}`,
  );
  assert.equal(
    describeLinkedMarkdownError(stale),
    `Unknown project for this launch. ${STALE_LAUNCH_HINT}`,
  );
  assert.equal(
    describeLinkedMarkdownError(new Error('File not found under the declared source root (unavailable).')),
    'File not found under the declared source root (unavailable).',
  );
});
