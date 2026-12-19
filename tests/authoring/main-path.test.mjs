import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDiagramChecks } from '../../src/authoring/diagramChecks.js';
const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
function evaluate(rects, { mainPath = ids.slice(0, rects.length), edges } = {}) {
    const nodes = rects.map((_, i) => ({ id: ids[i] }));
    const scene = { elements: rects.map(([x, y, width = 40, height = 40], i) => ({
            id: `card-${ids[i]}`, type: 'rectangle', x, y, width, height, angle: 0, isDeleted: false,
            customData: { locusMap: { kind: 'node', role: 'shape', semanticId: ids[i] } },
        })) };
    const model = { nodes, edges: edges ?? nodes.slice(1).map((n, i) => ({ id: `e${i}`, from: ids[i], to: n.id })) };
    const before = structuredClone({ model, scene });
    const checks = evaluateDiagramChecks({ model, scene, mainPath }).checks.filter(c => c.code.startsWith('MAIN_PATH_'));
    assert.deepEqual({ model, scene }, before);
    return checks;
}
const row = (checks, code) => checks.find(c => c.code === `MAIN_PATH_${code}`);
test('folded path reports exactly two turns with node IDs', () => {
    const checks = evaluate([[0, 0], [100, 0], [200, 0], [200, 100], [200, 200], [300, 200]]);
    assert.deepEqual(row(checks, 'TURNS'), { code: 'MAIN_PATH_TURNS', severity: 'warning', passed: false, ids: ['c', 'e'], value: 2, limit: 0 });
});
test('explicit V distinguishes separated and overlapping transverse bands', () => {
    assert.equal(row(evaluate([[0, 0], [100, 100], [200, 0]]), 'TURNS').value, 1);
    assert.equal(row(evaluate([[0, 0, 80, 200], [300, 100, 80, 200], [600, 0, 80, 200]]), 'TURNS').value, 0);
});
test('straight LR rows and TB columns allow unequal card heights', () => {
    for (const rects of [[[0, 0], [200, 0], [400, 0]], [[0, 0, 80, 100], [200, 0, 80, 600], [400, 0, 80, 180]],
        [[0, 0], [0, 200], [0, 400]], [[0, 0, 40, 40], [0, 200, 40, 100], [0, 400, 40, 160]]]) {
        const checks = evaluate(rects);
        assert.equal(checks.length, 4);
        assert.ok(checks.every(c => c.passed));
    }
});
test('entry, result and missing link warnings name offending nodes; reverse links are accepted', () => {
    const checks = evaluate([[100, 0], [200, 0], [0, 0], [300, 0]], { mainPath: ['a', 'b'], edges: [] });
    assert.deepEqual(row(checks, 'ENTRY_NOT_FIRST').ids, ['c']);
    assert.deepEqual(row(checks, 'RESULT_NOT_LAST').ids, ['d']);
    assert.deepEqual(row(checks, 'GAP').ids, ['a', 'b']);
    assert.equal(row(evaluate([[0, 0], [100, 0]], { edges: [{ id: 'back', from: 'b', to: 'a' }] }), 'GAP').passed, true);
});
test('axis tolerance includes eight units and backwards reading violates endpoint order', () => {
    assert.equal(row(evaluate([[0, 0], [100, 0], [8, 200]], { mainPath: ['a', 'b'] }), 'ENTRY_NOT_FIRST').value, 0);
    assert.equal(row(evaluate([[0, 0], [100, 0], [-8.01, 200]], { mainPath: ['a', 'b'] }), 'ENTRY_NOT_FIRST').value, 1);
    for (const rects of [[[100, 0], [0, 0]], [[0, 100], [0, 0]]]) {
        const checks = evaluate(rects);
        assert.equal(row(checks, 'ENTRY_NOT_FIRST').value, 1);
        assert.equal(row(checks, 'RESULT_NOT_LAST').value, 1);
    }
});
test('absent path leaves check rows unchanged outside editorial flow profiles', () => {
    assert.deepEqual(evaluate([[0, 0], [100, 0]], { mainPath: null }), []);
});
test('editorial flow builds report MAIN_PATH_MISSING while structural C4 omits it unless explicitly declared', () => {
    const rows = (presentationProfile, mainPath) => {
        const scene = { elements: [[0, 0], [100, 0]].map(([x, y], i) => ({ id: `card-${ids[i]}`, type: 'rectangle', x, y, width: 40, height: 40,
            angle: 0, isDeleted: false, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: ids[i] } } })) };
        const model = { presentationProfile, nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ id: 'ab', from: 'a', to: 'b' }] };
        return evaluateDiagramChecks({ model, scene, mainPath }).checks.filter(c => c.code.startsWith('MAIN_PATH_'));
    };
    for (const profile of ['editorial-v1', 'editorial-v2', 'editorial-v4', 'editorial-v5']) {
        assert.deepEqual(rows(profile, undefined), [{ code: 'MAIN_PATH_MISSING', severity: 'warning', passed: false, ids: [], value: false, limit: true }]);
        const declared = rows(profile, ['a', 'b']);
        assert.equal(declared.length, 5);
        assert.deepEqual(row(declared, 'MISSING'), { code: 'MAIN_PATH_MISSING', severity: 'warning', passed: true, ids: [], value: true, limit: true });
    }
    // Structural C4 views are multi-flow topology maps and omit MAIN_PATH_MISSING when undeclared,
    // while still running the 4 path checks if mainPath is explicitly declared.
    for (const profile of ['c4-reference-v1', 'c4-modern-v1', 'c4-modern-v2']) {
        assert.deepEqual(rows(profile, undefined), []);
        const declared = rows(profile, ['a', 'b']);
        assert.equal(declared.length, 4);
        assert.equal(row(declared, 'MISSING'), undefined);
        assert.ok(declared.every(c => c.passed));
    }
    assert.deepEqual(rows('task-card-v1', undefined), []);

    // Edge-free catalogs/matrices omit MAIN_PATH_MISSING so authors are not pressured to invent artificial arrows.
    const catalogScene = { elements: [[0, 0], [100, 0]].map(([x, y], i) => ({ id: `card-${ids[i]}`, type: 'rectangle', x, y, width: 40, height: 40,
        angle: 0, isDeleted: false, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: ids[i] } } })) };
    for (const profile of ['c4-reference-v1', 'editorial-v4', 'editorial-v5']) {
        const catalogChecks = evaluateDiagramChecks({
            model: { presentationProfile: profile, nodes: [{ id: 'a' }, { id: 'b' }], edges: [] },
            scene: catalogScene,
        }).checks.filter(c => c.code.startsWith('MAIN_PATH_'));
        assert.deepEqual(catalogChecks, []);
    }
});
test('buildDiagram passes source mainPath separately and publishes its warnings with a browser double', async (t) => {
    const { mkdtemp, readFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { buildDiagram } = await import('../../src/authoring/buildDiagram.mjs');
    const { compileDiagramSource } = await import('../../src/authoring/diagramSource.js');
    const { parsePlantumlSource } = await import('../../src/authoring/plantumlSource.js');
    const sourcePath = new URL('../fixtures/authoring/main-path/folded.puml', import.meta.url).pathname;
    const source = parsePlantumlSource(await readFile(sourcePath, 'utf8')).source;
    const compiled = compileDiagramSource(source);
    assert.equal(JSON.stringify(compiled).includes('mainPath'), false);
    const directory = await mkdtemp(join(tmpdir(), 'main-path-build-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const outputDir = join(directory, 'output');
    const browserBuilder = async ({ model, chain }) => {
        assert.equal(JSON.stringify({ model, chain }).includes('mainPath'), false);
        const viewId = chain.rootViewId;
        const rects = [[0, 0], [100, 0], [200, 0], [200, 100], [200, 200], [300, 200]];
        return { ok: true, mode: 'build', staticDelivery: false,
            scenes: { [viewId]: { elements: rects.map(([x, y], i) => ({
                        id: `card-${ids[i]}`, type: 'rectangle', x, y, width: 40, height: 40, angle: 0, isDeleted: false,
                        customData: { locusMap: { kind: 'node', role: 'shape', semanticId: ids[i] } }
                    })), appState: {}, files: {} } },
            images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
            checks: [{ viewId, testDouble: true }], layoutDiagnostics: [{ viewId, diagnostics: [] }],
            diagramMeasurements: { [viewId]: { viewport: { width: 1600, height: 1000 }, png: { width: 1600, height: 1000 }, deviceScaleFactor: 1, fitZoom: 0.8, fontsAvailable: true } }
        };
    };
    // A double intentionally cannot certify OFFICIAL_RENDER; warning propagation still runs.
    await assert.rejects(buildDiagram({ sourcePath, outputDir, chromiumPath: '/unused' }, { browserBuilder, browserRestorer: async () => null }));
    const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
    assert.equal(row(report.checks, 'TURNS').value, 2);
    assert.deepEqual(row(report.checks, 'TURNS').ids, ['c', 'e']);
    assert.deepEqual(JSON.parse(await readFile(join(outputDir, 'source.map.json'), 'utf8')).mainPath, ids);
});
test('an editorial source build without a declared path reports MAIN_PATH_MISSING while structural C4 omits it', async (t) => {
    const { mkdtemp, readFile, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { buildDiagram } = await import('../../src/authoring/buildDiagram.mjs');
    const directory = await mkdtemp(join(tmpdir(), 'main-path-missing-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const fixture = await readFile(new URL('../fixtures/authoring/main-path/folded.puml', import.meta.url), 'utf8');
    const stripped = fixture.split('\n').filter(line => !line.startsWith('LM_MainPath('));
    const editorialPath = join(directory, 'editorial-folded.puml');
    await writeFile(editorialPath, [stripped[0], stripped[1], stripped[2], 'LM_Profile("editorial-v5")', ...stripped.slice(3)].join('\n'));
    const c4Path = join(directory, 'c4-folded.puml');
    await writeFile(c4Path, stripped.join('\n'));
    const browserBuilder = async ({ chain }) => {
        const viewId = chain.rootViewId;
        return { ok: true, mode: 'build', staticDelivery: false,
            scenes: { [viewId]: { elements: ids.map((id, i) => ({ id: `card-${id}`, type: 'rectangle', x: i * 100, y: 0, width: 40, height: 40,
                angle: 0, isDeleted: false, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: id } } })), appState: {}, files: {} } },
            images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
            checks: [{ viewId, testDouble: true }], layoutDiagnostics: [{ viewId, diagnostics: [] }],
            diagramMeasurements: { [viewId]: { viewport: { width: 1600, height: 1000 }, png: { width: 1600, height: 1000 }, deviceScaleFactor: 1, fitZoom: 0.8, fontsAvailable: true } } };
    };
    // The double cannot certify OFFICIAL_RENDER, so the build fails; editorial still surfaces MAIN_PATH_MISSING.
    const editorialOut = join(directory, 'output-editorial');
    await assert.rejects(buildDiagram({ sourcePath: editorialPath, outputDir: editorialOut, chromiumPath: '/unused' }, { browserBuilder, browserRestorer: async () => null }),
        error => error.diagnostics.some(item => item.code === 'MAIN_PATH_MISSING' && item.severity === 'warning'));
    const editorialReport = JSON.parse(await readFile(join(editorialOut, 'check.json'), 'utf8'));
    assert.deepEqual(row(editorialReport.checks, 'MISSING'), { code: 'MAIN_PATH_MISSING', severity: 'warning', passed: false, ids: [], value: false, limit: true });
    assert.equal(row(editorialReport.checks, 'TURNS'), undefined);

    // Structural C4 without LM_MainPath omits MAIN_PATH_MISSING cleanly.
    const c4Out = join(directory, 'output-c4');
    await assert.rejects(buildDiagram({ sourcePath: c4Path, outputDir: c4Out, chromiumPath: '/unused' }, { browserBuilder, browserRestorer: async () => null }),
        error => !error.diagnostics.some(item => item.code === 'MAIN_PATH_MISSING'));
    const c4Report = JSON.parse(await readFile(join(c4Out, 'check.json'), 'utf8'));
    assert.equal(row(c4Report.checks, 'MISSING'), undefined);
});
