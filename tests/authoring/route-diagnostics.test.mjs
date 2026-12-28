import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plantumlRouteDiagnostic } from '../../src/authoring/plantumlSyntax.js';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileDiagramSource, parseDiagramSourceText } from '../../src/authoring/diagramSource.js';
import { buildInstalledScene, runBrowserBuild } from '../helpers/route-refusal-browser.mjs';

const source = {
  schemaVersion: 1, id: 'blocked-parcel', title: 'Blocked parcel', question: 'Can the parcel leave?', profile: 'c4-reference-v1',
  nodes: [{ id: 'sender', label: 'Sender' }, { id: 'receiver', label: 'Receiver' }],
  relations: [{ id: 'parcel-transfer', from: 'sender', to: 'receiver', label: 'sends',
    ports: { from: { side: 'right' }, to: { side: 'left' } } }],
  layout: { mode: 'explicit', routing: 'curved', positions: { sender: { x: 0, y: 0 }, receiver: { x: 50, y: 0 } } },
  page: { legend: false },
};
// These cards overlap, so only the leading repair applies here; the end proves the text is not cut.
function checkDiagnostic(diagnostic) {
  assert.equal(diagnostic.code, 'DECLARED_ROUTE_OBSTRUCTED');
  assert.match(diagnostic.message, /^Relation "parcel-transfer" has no clear route\. If its cards overlap, .*move the cards/);
  assert.match(diagnostic.message, /a larger gap may be enough\.$/);
}

test('moving the overlapping cards, the leading repair, lets the refused source build', async () => {
  const moved = structuredClone(source);
  moved.layout.positions.receiver.x = 500;
  const scene = await buildInstalledScene(compileDiagramSource(parseDiagramSourceText(JSON.stringify(moved))));
  assert.ok(scene.elements.some(element => element.id === 'lm:edge:parcel-transfer:arrow'));
});

test('installed Draw repairs survive the real Map adapter and failed check.json', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-route-diagnostics-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sourcePath = join(directory, 'source.map.json'), outputDir = join(directory, 'output');
  await writeFile(sourcePath, JSON.stringify(source));
  await assert.rejects(buildDiagram({ sourcePath, outputDir }, { browserBuilder: runBrowserBuild }), error => {
    checkDiagnostic(error.diagnostics[0]); return true;
  });
  const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  checkDiagnostic(report.diagnostics[0]);
});

test('build-map stderr and check.json retain the same installed Draw repair message', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-route-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sourcePath = join(directory, 'source.map.json'), outputDir = join(directory, 'output');
  await writeFile(sourcePath, JSON.stringify(source));
  let stderr;
  await assert.rejects(promisify(execFile)(process.execPath, [
    '--loader', new URL('../helpers/route-refusal-loader.mjs', import.meta.url).pathname,
    'scripts/build-map.mjs', '--source', sourcePath, '--out-dir', outputDir,
  ], { cwd: new URL('../../', import.meta.url).pathname, timeout: 15000 }), error => {
    assert.equal(error.code, 2); stderr = error.stderr; return true;
  });
  const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  checkDiagnostic(report.diagnostics[0]);
  assert.ok(stderr.includes(report.diagnostics[0].message));
});

test('a rendered native loop keeps its measured refusal through installed Draw, Map and check.json', async t => {
  const value = {...source, id:'looped-parcel',
    nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'}],
    relations:[{id:'parcel-transfer',from:'sender',to:'receiver',label:'carries parcels',
      ports:{from:{side:'right'},to:{side:'right'}},route:{waypoints:[{x:1050,y:100},{x:1050,y:700}]}}],
    layout:{mode:'explicit',routing:'curved',positions:{sender:{x:0,y:0},receiver:{x:700,y:600},obstacle:{x:1100,y:160}}},
  };
  const directory=await mkdtemp(join(tmpdir(),'map-curve-readability-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const sourcePath=join(directory,'source.map.json'),outputDir=join(directory,'output');
  await writeFile(sourcePath,JSON.stringify(value));
  let diagnostic;
  await assert.rejects(buildDiagram({sourcePath,outputDir},{browserBuilder:runBrowserBuild}), error=>{
    diagnostic=error.diagnostics[0];
    assert.equal(diagnostic.code,'CURVE_UNREADABLE');assert.equal(diagnostic.path,'/relations/parcel-transfer');
    assert.match(diagnostic.message,/returns to within 0\.2 units of itself/);
    assert.doesNotMatch(diagnostic.message,/LM_LineShape/);
    assert.match(diagnostic.message,/"routing":"rounded"/);
    return true;
  });
  const report=JSON.parse(await readFile(join(outputDir,'check.json'),'utf8'));
  assert.equal(report.status,'failed');assert.deepEqual(report.diagnostics[0],diagnostic);
  value.relations[0].route.waypoints[1].y=656;
  const repaired=await buildInstalledScene(compileDiagramSource(parseDiagramSourceText(JSON.stringify(value))));
  assert.ok(repaired.elements.some(e=>e.id==='lm:edge:parcel-transfer:arrow'&&e.roundness?.type===2));
});

test('PlantUML label budget advice follows the actual Draw repair for mixed and rounded routes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'map-budget-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = new URL('../fixtures/authoring/diagram-source-editorial-grid.map.json', import.meta.url);
  const value = JSON.parse(await readFile(fixture, 'utf8'));
  value.page.legend = false;
  value.layout.routing = 'rounded';
  value.relations = Array.from({ length: 45 }, (_, i) => ({
    id: `dense-${i}`, from: 'sender', to: 'budget', label: `Dense visible relation ${i}`,
    ports: { from: { side: 'right' }, to: { side: 'left' } },
  }));
  for (const mixed of [false, true]) {
    if (mixed) value.relations.push({ id: 'other', from: 'station', to: 'reader', shape: 'curved' });
    const sourcePath = join(dir, 'budget.puml'), outputDir = join(dir, mixed ? 'mixed' : 'rounded');
    await writeFile(sourcePath, printPlantumlSource(value));
    await assert.rejects(buildDiagram({ sourcePath, outputDir }, { browserBuilder: runBrowserBuild }), error => {
      const limit = error.diagnostics.find(row => row.code === 'LAYOUT_RESOURCE_LIMIT');
      assert.match(limit.path, /^\/layout\/labels\/dense-/u);
      assert.equal(limit.message.includes('LM_LineShape(rounded)'), mixed);
      assert.doesNotMatch(limit.message, /LM_Shape\(/u);
      return true;
    });
  }
});

test('a manual route removal has its own PlantUML repair, independent of the shape', () => {
  const row = { code: 'CURVE_UNREADABLE', path: '/relations/parcel-transfer',
    message: 'Shorten that label, or remove its waypoints so the route search can make room (delete its "route" property).' };
  const { message } = plantumlRouteDiagnostic(row);
  assert.match(message, /LM_Route/u);
  assert.doesNotMatch(message, /LM_LineShape/u);
});
