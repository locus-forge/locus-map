import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { validateModel } from '../../src/contract/index.js';

const preamble = '@startuml shop\n!include <C4/C4_Component>\n!include locus-map.puml\nLM_Question("How does an order reach storage?")\ntitle Shop\nskinparam linetype ortho\n';
const puml = body => preamble + body + '\n@enduml\n';
const parse = body => parsePlantumlSource(puml(body), { sourcePath: 'shop.puml' });
const has = code => error => error.diagnostics?.some(row => row.code === code && Number.isInteger(row.line) && row.column >= 1);
const basic = 'Component(api, "API")\nContainerDb(db, "Orders")\nRel(api, db, "writes")';
const plantumlSkill = new URL(import.meta.resolve('@locus-forge/locus-draw-legacy/skill'));

// Compare every source field and array, including fields invisible in the compiled scene.
function defaults(input) {
  const s = structuredClone(input);
  s.language ??= 'en'; s.relations ??= []; s.areas ??= []; s.page ??= {};
  for (const node of s.nodes) {
    node.kind ??= 'component'; node.body ??= ''; node.external ??= node.kind === 'external';
    node.size ??= 'normal'; node.status ??= 'current';
  }
  for (const edge of s.relations) {
    edge.kind ??= 'flow'; edge.label ??= ''; edge.status ??= 'current'; edge.line ??= 'solid'; edge.colour ??= 'default';
    edge.displayLabel ??= Boolean(edge.label || edge.technology); edge.labelPosition ??= 'auto'; edge.ports ??= {};
    if (edge.labelPosition !== 'auto') edge.labelPosition.gap ??= 8;
    for (const port of Object.values(edge.ports)) port.at ??= 0.5;
  }
  for (const area of s.areas) { area.style ??= s.profile === 'c4-reference-v1' ? 'dashed' : 'tinted'; area.notes ??= []; }
  s.layout.routing ??= 'orthogonal';
  if (s.layout.mode === 'auto') { s.layout.direction ??= 'TB'; s.layout.hints ??= []; }
  if (s.layout.mode === 'grid') s.layout.gap ??= s.profile === 'c4-reference-v1' ? [72, 80] : [48, 64];
  s.page.notes ??= [];
  for (const note of s.page.notes) { note.tone ??= 'normal'; if (note.cell?.length === 2) note.cell.push(1); }
  s.page.legend ??= { mode: 'auto' };
  if (s.page.legend !== false) s.page.legend.position ??= 'bottom';
  return s;
}
const fixtures = ['a', 'a-unreadable', 'auto-branching-area', 'auto-lr', 'c4', 'c4-grid', 'details', 'editorial', 'editorial-grid'];
for (const name of fixtures) test('round trip preserves all source data and compilation: ' + name, async () => {
  const file = new URL('../fixtures/authoring/diagram-source-' + name + '.map.json', import.meta.url);
  const source = JSON.parse(await readFile(file, 'utf8'));
  const printed = printPlantumlSource(source), result = parsePlantumlSource(printed);
  const fixtureText = await readFile(new URL('../fixtures/authoring/plantuml/' + name + '.puml', import.meta.url), 'utf8');
  assert.deepEqual(defaults(parsePlantumlSource(fixtureText).source), defaults(source));
  assert.deepEqual(defaults(result.source), defaults(source));
  assert.deepEqual(compileDiagramSource(result.source), compileDiagramSource(source));
  assert.equal(printPlantumlSource(result.source), printed);
});
for (const name of ['c4', 'editorial']) test('installed Draw example equals the retained JSON example: ' + name, async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/skill-' + name + '.map.json', import.meta.url), 'utf8'));
  const text = await readFile(new URL('assets/examples/' + name + '.puml', plantumlSkill), 'utf8');
  if (name === 'editorial') {
    const draw = await import('@locus-forge/locus-draw-legacy/source');
    assert.deepEqual(defaults(draw.parsePlantumlSource(text).source), defaults(source));
    assert.throws(() => parsePlantumlSource(text), e => e.diagnostics?.some(row => row.code === 'PROFILE_RETIRED'));
    return;
  }
  const result = parsePlantumlSource(text);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(defaults(result.source), defaults(source));
  assert.deepEqual(compileDiagramSource(result.source), compileDiagramSource(source));
});

test('text encoding, comments, paragraphs, portable links and preview warnings preserve literal data', () => {
  const result = parse("Component(api, 'A %chr(34)quote%chr(34), B', $descr=\"50% and %chr(37)date()\", $link=\"src/api.js:1-4\") /' ignored '/\n"
    + "LM_Details(api, \"First paragraph\")\nLM_Details(api, \"Second paragraph with \\\\ and \\nline\")\n"
    + "LM_Sources(api, \"src/model.js:7\")\n' comment\nfooter Footer %chr(39)quote%chr(39)\n");
  const node = result.source.nodes[0];
  assert.equal(node.label, 'A "quote", B');
  assert.equal(node.body, '50% and %date()');
  assert.equal(node.details, 'First paragraph\n\nSecond paragraph with \\ and \nline');
  assert.deepEqual(node.sources, ['src/api.js:1-4', 'src/model.js:7']);
  assert.equal(result.source.page.footer, "Footer 'quote'");
  assert(result.diagnostics.some(row => row.code === 'TEXT_PREVIEW_DIFFERS'));
  assert.deepEqual(defaults(parsePlantumlSource(printPlantumlSource(result.source)).source), defaults(result.source));
});

test('nested membership and explicit order survive canonical printing', () => {
  const source = parse('Boundary(outer, "Outer") {\nComponent(a, "A")\nBoundary(inner, "Inner") {\nComponent(b, "B")\n}\nComponent(c, "C")\n}\n'
    + 'LM_NodeOrder("c b a")\nLM_AreaOrder("inner outer")\nLM_AreaNote(inner, note1, "Inner note")\n'
    + 'LM_Note(n1, "First", $place="below:c", $area="outer")\nnote bottom of b : Second\nLM_Note(n2, "Third")\n').source;
  assert.deepEqual(source.nodes.map(node => node.id), ['c', 'b', 'a']);
  assert.deepEqual(source.areas.map(area => area.id), ['inner', 'outer']);
  assert.deepEqual(source.areas[1].nodes, ['a', 'c']);
  assert.deepEqual(source.page.notes.map(note => note.id), ['n1', 'b-note', 'n2']);
  assert.deepEqual(defaults(parsePlantumlSource(printPlantumlSource(source)).source), defaults(source));
});

test('leading block comments never change comment-looking text inside a quoted argument', () => {
  for (const prefix of ['', "/' prefix '/ ", "/' first\nsecond '/ "]) for (const label of ["A /' B '/ C", "A /' B"]) {
    const result = parse(prefix + 'Component(api, "' + label + '")');
    assert.equal(result.source.nodes[0].label, label);
    assert.deepEqual(result.diagnostics, []);
  }
});

test('printer refuses ambiguous legends and unrepresentable aliases or statement whitespace', () => {
  const source = parse(basic).source;
  for (const change of [
    value => { value.title = ' Shop'; },
    value => { value.page.eyebrow = 'Eyebrow '; },
    value => { value.page.footer = '\nFooter'; },
  ]) {
    const candidate = structuredClone(source); change(candidate);
    assert.throws(() => printPlantumlSource(candidate), has('TEXT_NOT_REPRESENTABLE'));
  }
  const alias = structuredClone(source);
  alias.nodes[0].id = 'api-one'; alias.relations[0].from = 'api-one';
  assert.throws(() => printPlantumlSource(alias), has('ALIAS_INVALID'));
  const legend = structuredClone(source);
  legend.page.legend = { mode: 'declared', items: [
    { id: 'same', label: 'First', sample: { node: 'api' } },
    { id: 'same', label: 'Second', sample: { node: 'db' } },
  ] };
  assert.throws(() => printPlantumlSource(legend), error => error.diagnostics.some(row => row.code === 'DUPLICATE_ID'));
});

test('relation identity is independent of declaration order and preserves parallel explicit relations', () => {
  for (const relations of [
    'Rel(api, db, "one")\nLM_Rel(other, api, db, "two")',
    'LM_Rel(other, api, db, "two")\nRel(api, db, "one")',
  ]) {
    const source = parse('Component(api, "API")\nComponent(db, "DB")\n' + relations).source;
    assert.deepEqual(defaults(parsePlantumlSource(printPlantumlSource(source)).source), defaults(source));
  }
});

test('hints retain source order and duplicates; fixed modes drop only documented hints', () => {
  const body = 'Component(a, "A")\nComponent(b, "B")\nLM_Row("a b")\nRel_R(a, b, "calls")\nLay_R(a, b)\nLM_Place(a, top)';
  assert.deepEqual(parse(body).source.layout.hints, [{ row: ['a', 'b'] }, { node: 'b', rightOf: 'a' }, { node: 'b', rightOf: 'a' }, { node: 'a', place: 'top' }]);
  const grid = parse(body + '\nLM_Cell(a, 0, 0)\nLM_Cell(b, 0, 1)');
  assert.equal(grid.source.layout.mode, 'grid');
  assert.equal(grid.source.layout.hints, undefined);
  assert.equal(grid.diagnostics.filter(row => row.code === 'LAYOUT_HINT_IGNORED').length, 3);
});

test('legend absence, empty declaration and independent legend IDs preserve their distinct meaning', () => {
  assert.equal(parse(basic).source.page.legend, false);
  const empty = parse(basic + '\nLM_Legend($mode="declared")').source;
  assert.deepEqual(empty.page.legend, { mode: 'declared', items: [] });
  assert.deepEqual(defaults(parsePlantumlSource(printPlantumlSource(empty)).source), defaults(empty));
  const legend = parse(basic + '\nLM_LegendItem(api, "API component", "node:api")').source;
  assert.equal(legend.page.legend.items[0].id, 'api');
});

test('external C4 macros retain their kinds through the real compiler and diagram scene', () => {
  const source = parse('Container_Ext(a, "Container")\nComponent_Ext(b, "Component")\nSystem(c, "System", $tags="external")\n'
    + 'Person_Ext(d, "Person")\nSystemDb_Ext(e, "Store")\nLM_Cell(a,0,0)\nLM_Cell(b,0,1)\nLM_Cell(c,1,0)\nLM_Cell(d,1,1)\nLM_Cell(e,2,0)').source;
  const { model } = compileDiagramSource(source), scene = sceneFor(model);
  assert.deepEqual(model.nodes.map(node => [node.kind, node.technical.external]),
    [['application', true], ['component', true], ['system', true], ['actor', true], ['database', true]]);
  assert(scene.elements.some(element => element.customData?.locusMap?.semanticId === 'a' && element.customData.locusMap.role === 'shape'));
  assert.deepEqual(defaults(parsePlantumlSource(printPlantumlSource(source)).source), defaults(source));
  const wrongType = structuredClone(model); wrongType.nodes[0].technical.type = 'Person';
  assert(validateModel(wrongType).diagnostics.some(row => row.code === 'PRESENTATION_ROLE_CONFLICT'));
  const wrongExternal = structuredClone(model); wrongExternal.nodes[0].technical.external = 'true';
  assert(validateModel(wrongExternal).diagnostics.some(row => row.code === 'INVALID_C4_EXTERNAL'));
});

const refusals = [
  ['!define FOO x\n' + basic, 'PREPROCESSOR_UNSUPPORTED'],
  [basic + '\n!include /etc/passwd', 'PREPROCESSOR_UNSUPPORTED'],
  ['ComponentQueue(a, "Queue")', 'ELEMENT_UNSUPPORTED'],
  ['PersonDb(a, "Person")', 'STATEMENT_UNSUPPORTED'],
  ['PersonDb_Ext(a, "Person")', 'STATEMENT_UNSUPPORTED'],
  ['ContainerDb(a, "Store", $tags="library")', 'TAG_NOT_ALLOWED'],
  ['ComponentDb(a, "Store", $tags="artifact")', 'TAG_NOT_ALLOWED'],
  [basic + '\nBiRel(api, db, "two ways")', 'RELATION_FORM_UNSUPPORTED'],
  [basic + '\nRel_Back(db, api, "back")', 'RELATION_FORM_UNSUPPORTED'],
  [basic + '\nMystery(foo)', 'STATEMENT_UNSUPPORTED'],
  [basic + '\nSHOW_PERSON_BOGUS()', 'STATEMENT_UNSUPPORTED'],
  [basic + '\nLM_Unknown(api)', 'STATEMENT_UNSUPPORTED'],
  ['Component(api, "API")\nRel(api, missing, "call")', 'ALIAS_UNKNOWN'],
  [basic + '\nRel(api, db, "another")', 'RELATION_ID_REQUIRED'],
  [basic + '\nLM_Rel("api-db", db, api, "collision")', 'RELATION_ID_COLLISION'],
  [basic + '\nLM_Shape("api-db", spline)', 'INVALID_VALUE'],
  [basic + '\nLM_LineShape(spline)', 'LINE_SHAPE_UNSUPPORTED'],
  [basic + '\nLM_Details(missing, "detail")', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_Place(missing, top)', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_Note(note1, "Note", $place="below:missing")', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_Note(note1, "Note", $area="missing")', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_LegendItem(example, "Example", "node:missing")', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_Cell(api,0,0)\nLM_Cell(db,0,1)\nLM_Row("missing")', 'LM_TARGET_UNKNOWN'],
  [basic + '\nLM_Tag(api, "ONE")\nLM_Tag(api, "TWO")', 'LM_DUPLICATE'],
  ['Component(api, "API")\nLM_Technology(api, "JS")', 'LM_DUPLICATE'],
  ['System(api, "API", $type="Service")\nLM_Tag(api, "SYSTEM")', 'LM_DUPLICATE'],
  ['Component(a, "A", $tags="proposed+unknown")', 'TAG_CONFLICT'],
  ['System(a, "A", $tags="library")', 'TAG_NOT_ALLOWED'],
  ['Component(a, "A", $label="Again")', 'ARGUMENT_INVALID'],
  ['Component(a, "A", $unknown="Unknown")', 'ARGUMENT_INVALID'],
  ['Component(a, "A", $descr="\\t")', 'TEXT_ESCAPE_UNSUPPORTED'],
  ['Component(a, "%date()")', 'TEXT_FUNCTION_UNSUPPORTED'],
  ['Component(a, "%chr(36)")', 'TEXT_FUNCTION_UNSUPPORTED'],
  ['Component("bad-id", "A")', 'ALIAS_INVALID'],
  ['Component(constructor, "A")', 'ALIAS_INVALID'],
  [basic + '\nLM_Cell(api, 0, 0)', 'GRID_CELL_MISSING'],
  [basic + '\nLM_Position(api, 0, 0)', 'POSITION_MISSING'],
  [basic + '\nLM_Cell(api, 0, 0)\nLM_Position(db, 0, 0)', 'LAYOUT_MODE_CONFLICT'],
  [basic + '\nLM_GridGap(48, 64)', 'LAYOUT_MODE_CONFLICT'],
  [basic + '\nLM_Legend($mode="auto")\nLM_LegendItem(x, "X", "node:api")', 'LEGEND_MODE_CONFLICT'],
  [basic + '\nnote bottom of api : One\nnote right of api : Two', 'NOTE_ID_REQUIRED'],
  [basic + '\nLM_NodeOrder("db")', 'ARGUMENT_INVALID'],
  [basic + '\ntitle Another', 'STATEMENT_DUPLICATE'],
  [basic + '\n}', 'SYNTAX_UNBALANCED'],
  ['Component(api, "Unclosed)', 'SYNTAX_UNTERMINATED'],
  ['Boundary(area, "Area") {\n' + basic, 'SYNTAX_UNTERMINATED'],
  [basic + '\nRel(db, api, "back", $descr="No")', 'RELATION_DESCR_UNSUPPORTED'],
  ['Boundary(area, "Area") {\n' + basic + '\n}\nRel(api, area, "No")', 'RELATION_ENDPOINT_NOT_NODE'],
  [basic + '\nLM_Sources(api, "../secret")', 'UNSAFE_PATH'],
];
for (const [body, code] of refusals) test('refuses ' + code + ': ' + body.slice(-65), () => assert.throws(() => parse(body), has(code)));

test('includes, delimiters, shape defaults and limits fail before output', () => {
  for (const [text, code] of [
    [puml(basic).replace('@startuml shop', '@startuml'), 'DIAGRAM_ID_MISSING'],
    [puml(basic).replace('@enduml', ''), 'DIAGRAM_END_MISSING'],
    [puml(basic) + 'title More', 'MULTIPLE_DIAGRAMS'],
    [puml(basic).replace('!include <C4/C4_Component>\n', ''), 'LM_INCLUDE_ORDER'],
    [puml(basic).replace('!include locus-map.puml\n', ''), 'LM_INCLUDE_MISSING'],
    [puml(basic).replace('<C4/C4_Component>', '<C4/C4_Context>'), 'C4_INCLUDE_INSUFFICIENT'],
    [puml(basic) + "/' unclosed", 'SYNTAX_UNTERMINATED'],
    ["'".repeat(2_000_001), 'INPUT_LIMIT'],
    [puml(Array.from({ length: 65 }, (_, i) => 'Boundary(b' + i + ', "B") {').join('\n') + '\n' + basic + '\n' + '}\n'.repeat(65)), 'INPUT_LIMIT'],
  ]) assert.throws(() => parsePlantumlSource(text), has(code), code);
  const truncated = parse(basic + '\n' + 'hide stereotype\n'.repeat(110)).diagnostics;
  assert.equal(truncated.length, 100); assert.equal(truncated.at(-1).code, 'DIAGNOSTICS_TRUNCATED');
  assert.throws(() => parse(basic + '\n' + 'hide stereotype\n'.repeat(110) + 'Unknown()'), has('DIAGNOSTICS_TRUNCATED'));
});

test('definitions and drawn aliases must be available at the statement that uses them', () => {
  const complete = puml(basic);
  for (const [text, code] of [
    [complete.replace('!include <C4/C4_Component>\n', '').replace('@startuml shop\n', '@startuml shop\nComponent(early, "Early")\n!include <C4/C4_Component>\n'), 'C4_INCLUDE_MISSING'],
    [complete.replace('!include <C4/C4_Component>', '!include <C4/C4_Context>\nComponent(early, "Early")\n!include <C4/C4_Component>'), 'C4_INCLUDE_INSUFFICIENT'],
    [complete.replace('!include locus-map.puml\n', '').replace('title Shop', '!include locus-map.puml\ntitle Shop'), 'LM_INCLUDE_MISSING'],
    [complete.replace('!include locus-map.puml', 'Component(early, "Early", $tags="wide")\n!include locus-map.puml'), 'LM_INCLUDE_MISSING'],
    [complete.replace('!include <C4/C4_Component>', '!include <C4/C4>\nSHOW_PERSON_PORTRAIT()\n!include <C4/C4_Component>'), 'C4_INCLUDE_INSUFFICIENT'],
    [complete.replace('!include <C4/C4_Component>', '!include <C4/C4>\nLAYOUT_WITH_LEGEND()\n!include <C4/C4_Component>'), 'C4_INCLUDE_INSUFFICIENT'],
  ]) assert.throws(() => parsePlantumlSource(text), has(code), code);
  for (const statement of ['Rel(api, db, "calls")', 'LM_Rel(early, api, db, "calls")', 'Lay_R(api, db)', 'note bottom of api : Note']) {
    assert.throws(() => parse(statement + '\n' + basic), has('ALIAS_UNKNOWN'), statement);
  }
  // Non-drawing LM metadata can refer forward: the declared procedure is a no-op in PlantUML.
  const source = parse('LM_Details(api, "Extra context for the node.")\n' + basic).source;
  assert.equal(source.nodes[0].details, 'Extra context for the node.');
});

test('schema diagnostics point to the originating argument, including reordered and deferred data', () => {
  assert.throws(() => parse('Component(api, "API")\nComponent(db, "DB")\nLM_NodeOrder("db api")\n  LM_Sources(api, "../secret")'), error => {
    const row = error.diagnostics.find(item => item.code === 'UNSAFE_PATH');
    assert.equal(row.sourcePath, 'shop.puml'); assert.equal(row.line, 10); assert.equal(row.column, 19);
    assert.equal(row.path, '/nodes/1/sources/0'); return true;
  });
  assert.throws(() => parse('Component(a,"A")\nComponent(b,"B")\nLay_D(a,b)\nLay_D(b,a)'), error =>
    error.diagnostics.some(row => row.code === 'LAYOUT_MODE_CONFLICT' && row.path === '/layout/hints' && row.line === 9));
  assert.throws(() => parse('Component(a,"A")\nComponent(b,"B")\nLM_Cell(a,0,0)\nLM_Position(b,0,0)'), error =>
    error.diagnostics.some(row => row.code === 'LAYOUT_MODE_CONFLICT' && row.line === 10));
});

test('presentation-only statements warn and cannot define semantic tags', () => {
  const result = parse('AddElementTag("custom", $borderStyle=DashedLine())\nComponent(api, "API", $tags="custom", $link="https://example.com")\n'
    + 'skinparam rectangle {\n BackgroundColor red\n}\nlegend right\n arbitrary\nendlegend');
  assert.deepEqual(result.diagnostics.map(row => row.code), ['PLANTUML_STYLE_IGNORED', 'TAG_IGNORED', 'PLANTUML_STYLE_IGNORED', 'LEGEND_BLOCK_IGNORED', 'LINK_IGNORED']);
  assert.equal(result.source.nodes[0].sources, undefined);
});

test('ignored style calls admit extended arguments without evaluating nested values and retain syntax checks', async () => {
  const stub = await readFile(new URL('assets/locus-map.puml', plantumlSkill), 'utf8');
  const tagCalls = stub.split('\n').filter(line => /^Add(?:Element|Boundary|Rel)Tag\(/u.test(line));
  const result = parse(tagCalls.join('\n') + '\n' + basic + '\nUpdateBoundaryStyle()\nSHOW_PERSON_SPRITE("person")\nSHOW_PERSON_PORTRAIT()\nSHOW_PERSON_OUTLINE()');
  assert.equal(result.diagnostics.length, tagCalls.length + 4);
  assert(result.diagnostics.every(row => row.code === 'PLANTUML_STYLE_IGNORED'));
  for (const call of ['HIDE_STEREOTYPE(unexpected)', 'LAYOUT_AS_SKETCH(unexpected)',
    'SHOW_PERSON_PORTRAIT(unexpected)', 'SHOW_PERSON_SPRITE(one, two)', 'AddElementTag("x", $futureStyle="red")']) {
    assert.deepEqual(parse(basic + '\n' + call).diagnostics.map(row => [row.code, row.severity]), [['PLANTUML_STYLE_IGNORED', 'warning']]);
  }
  for (const call of ['AddElementTag()', 'AddRelTag()', 'AddBoundaryTag()', 'UpdateElementStyle()', 'UpdateRelStyle()', 'Lay_Distance(unexpected)',
    'AddElementTag("x", $tagStereo="again")', 'AddElementTag("x",)']) {
    assert.throws(() => parse(basic + '\n' + call), has('ARGUMENT_INVALID'), call);
  }
});

test('conversion CLI round trip and refusal preserve existing files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'plantuml-convert-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = join(directory, 'input.map.json'), output = join(directory, 'output.puml'), back = join(directory, 'back.map.json');
  const source = parse(basic).source;
  await writeFile(input, JSON.stringify(source));
  const run = (from, to) => promisify(execFile)(process.execPath, ['scripts/convert-map-source.mjs', '--source', from, '--out', to]);
  await run(input, output); await run(output, back);
  assert.deepEqual(defaults(JSON.parse(await readFile(back, 'utf8'))), defaults(source));
  const saved = await readFile(output, 'utf8');
  await assert.rejects(run(input, output), error => error.code === 2 && /EEXIST/u.test(error.stderr));
  assert.equal(await readFile(output, 'utf8'), saved);
});

test('build CLI reports source locations and import failure leaves no output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'plantuml-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sourcePath = join(directory, 'bad.puml'), outputDir = join(directory, 'output');
  await writeFile(sourcePath, puml(basic + '\n!include secret.puml'));
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', sourcePath, '--out-dir', outputDir]),
    error => error.code === 2 && error.stdout === '' && /bad\.puml:10:1 PREPROCESSOR_UNSUPPORTED/u.test(error.stderr));
  assert.deepEqual(await readdir(directory), ['bad.puml']);
});

test('build hands the imported graph to the existing compiler and retains warnings and source on render failure', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'plantuml-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sourcePath = join(directory, 'shop.puml'), outputDir = join(directory, 'output'), warnings = [];
  await writeFile(sourcePath, puml(basic + '\nhide stereotype'));
  await assert.rejects(buildDiagram({ sourcePath, outputDir }, {
    onDiagnostic: row => warnings.push(row),
    browserBuilder: async ({ model }) => {
      assert.deepEqual(model.nodes.map(node => node.id), ['api', 'db']);
      assert.deepEqual(model.edges.map(edge => edge.id), ['api-db']);
      throw new Error('Render deliberately unavailable');
    },
  }), /Render deliberately unavailable/u);
  const source = JSON.parse(await readFile(join(outputDir, 'source.map.json'), 'utf8'));
  const check = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.deepEqual(defaults(source), defaults(parse(basic).source));
  assert.equal(check.diagnostics[0].code, 'PLANTUML_STYLE_IGNORED');
  assert.equal(warnings[0].line, 10);
  assert.equal(check.render, 'unavailable');
});
