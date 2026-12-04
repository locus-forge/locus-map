import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectMapAuthoring } from '../../src/authoring/mapAuthoring.js';
import { buildMap } from '../../src/authoring/buildMap.mjs';
import { buildAcceptedPacket, overviewAuthor } from '../research/fixtures.mjs';
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url)));

test('build refuses multi-diagram research before reading sources or invoking the author', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-single-boundary-'));
  try {
    const packet = buildAcceptedPacket(contract, 'a'.repeat(40));
    // The current format admits multi-view history; ordinary execution explicitly requests one diagram.
    const researchPath = join(directory, 'research.json'), bindingsPath = join(directory, 'bindings.json');
    await writeFile(researchPath, JSON.stringify(packet));
    await writeFile(bindingsPath, '{}');
    let authorCalled = false;
    await assert.rejects(buildMap({ authorPath: join(directory, 'does-not-exist.mjs'), researchPath, bindingsPath, outputDir: join(directory, 'output'), singleDiagram: true }, {
      authorRunner: async () => { authorCalled = true; throw new Error('author must not run'); },
    }), error => error.diagnostics.some(row => row.code === 'SINGLE_DIAGRAM_REQUIRED'));
    assert.equal(authorCalled, false);
    await assert.rejects(readFile(join(directory, 'output', 'build.json')));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
