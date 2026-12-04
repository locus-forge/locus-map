import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createResearchPacket, admitResearchStage, researchStageInputs } from "../../src/research/contract.js";
import { inspectDocumentSnapshots, materializeDocumentSnapshots, materializeSourceEvidence } from "../../src/authoring/sourceEvidence.mjs";
import { runAuthorModule } from "../../src/authoring/moduleRunner.mjs";
import { parsePlantumlSource } from "../../src/authoring/plantumlSource.js";
import { compileDiagramSource } from "../../src/authoring/diagramSource.js";
import { LAYOUT_FAMILIES } from "../../src/contract/index.js";
const root = fileURLToPath(new URL("../../", import.meta.url));
const here = fileURLToPath(new URL(".", import.meta.url));
const readJson = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const writeJson = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + "\n");
const cases = await readJson(path.join(here, "cases.json"));
// Fixed identity of the six required cases; reports list these even when cases.json drifts.
const canonicalCases = Object.freeze([
  { id: "semantic-basic", family: "semantic", route: "source" },
  { id: "component-basic", family: "component", route: "research" },
  { id: "sequence-basic", family: "sequence", route: "research" },
  { id: "decision-basic", family: "decision", route: "research" },
  { id: "component-large", family: "component", route: "research" },
  { id: "sequence-large", family: "sequence", route: "research" }
].map((row) => Object.freeze(row)));
const contract = await readJson(path.join(root, "skills/locus-map-research/references/stages.json"));
async function validateCases(rows = cases) {
  const registry = await readJson(path.join(root, "docs/capabilities.json"));
  assert.deepEqual(rows.map(({ id, family, route }) => ({ id, family, route })), canonicalCases.map((row) => ({ ...row })));
  for (const families of [LAYOUT_FAMILIES, contract.supportedAuthoringFamilies, registry.routes.flatMap((x) => x.families)])
    assert.deepEqual([...new Set(rows.map((x) => x.family))].sort(), [...new Set(families)].sort());
  for (const row of rows) assert.equal(row.route, row.id === "semantic-basic" ? "source" : "research");
  for (const row of rows) assert.ok(registry.routes.some((x) => x.id === row.route && x.families.includes(row.family)));
}
function declareFixture(map, { packet }) {
  const p = packet.projection, view = p.views[0];
  map.diagram({ id: view.id, title: view.title, rootViewId: view.id });
  for (const { sourceIds, ...n } of p.components) map.node({ ...n, evidence: sourceIds });
  for (const { sourceIds, action, ...e } of p.relations) map.edge({ ...e, label: action, evidence: sourceIds });
  for (const c of p.claims) map.claim(c);
  const { level, readingOrder, placementIntent, ...fields } = view;
  map.view({ ...fields, ...["component", "sequence"].includes(view.family) ? { layout: { ...view.family === "component" ? { direction: "LR" } : {}, nodeHints: Object.fromEntries(view.nodeIds.map((id, order) => [id, { lane: 0, order }])) } } : {}, ...["semantic", "decision"].includes(view.family) ? { arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 220 }) } : {} });
}
async function materialize(row, dir, mutation) {
  await fs.mkdir(dir);
  const sourcePath = path.join(here, row.source);
  if (row.route === "source") {
    let text = await fs.readFile(sourcePath, "utf8");
    if (mutation === "label") text = text.replace('Club request"', 'Club application"');
    if (mutation === "role") text = text.replace("Component(n0,", "Person(n0,");
    if (mutation === "direction") text = text.replace('n0, n1, "Submit', 'n1, n0, "Submit');
    const local = path.join(dir, "source.puml");
    await fs.writeFile(local, text);
    const baseline2 = compileDiagramSource(parsePlantumlSource(text, { sourcePath: local }).source);
    if (!mutation) checkExpected(row, baseline2.model);
    return { baseline: baseline2, args: ["--source", local] };
  }
  const data = await readJson(path.join(here, row.declaration));
  if (mutation === "contains") data.edges.find((e) => e.kind === "contains").from = "n1";
  if (mutation === "order") {
    const [a, b] = data.edges;
    [a.order, b.order] = [b.order, a.order];
  }
  const plan = await inspectDocumentSnapshots([{ id: "story", type: "document", path: row.story, revision: "snapshot", lines: { start: 1, end: (await fs.readFile(path.join(here, row.story), "utf8")).trimEnd().split("\n").length }, root: here }], path.join(dir, "snapshots"));
  const sources = await materializeDocumentSnapshots(plan);
  const bindings = { documents: Object.fromEntries(sources.map((s) => [s.path, { root: s.root, path: s.path, revision: s.revision, origin: { root: s.originRoot, path: s.originPath } }])) };
  let packet = createResearchPacket(contract);
  const accept = (stageId, payload) => {
    const result = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId, attempt: 1, inputs: researchStageInputs(packet, stageId), status: "accepted", payload, gaps: [] });
    assert.ok(result.accepted, JSON.stringify(result.diagnostics));
    packet = result.packet;
  };
  const tasks = [{ id: "trace", kind: "trace", question: "How does this invented scenario proceed?" }, { id: "owners", kind: "distinction", question: "Which participants have distinct responsibilities?" }, { id: "outcome", kind: "distinction", question: "What outcome is recorded?" }];
  const ids = data.nodes.map((n) => n.id), eids = data.edges.map((e) => e.id);
  const view = { id: row.id, title: "Invented " + row.id, question: tasks[0].question, family: row.family, nodeIds: ids, edgeIds: eids, claimIds: [], readerTaskIds: tasks.map((t) => t.id), maxNodes: ids.length, level: "overview", readingOrder: "left to right", placementIntent: "Follow the named handovers." };
  accept("R0", { request: { verbatim: "Explain this invented acceptance scenario.", audience: "Acceptance operator", decision: "Check preservation of declared meaning.", scopeIn: ["invented scenario"], scopeOut: ["real organizations"], language: "English", sourceAccess: ["local document snapshot"], delivery: { surfaces: ["interactive-bundle"], viewport: { width: 1600, height: 1e3 }, cards: true, navigation: true, assistance: "none" }, sourceScope: sources.map((s) => ({ type: "document", identity: s.path, revision: s.revision, path: "" })) }, readerTasks: tasks });
  accept("R1", { project: { purpose: "Invented acceptance scenario", repositoryType: "document", entrypoints: [row.story], tests: ["acceptance"], configuration: ["cases.json"], exclusions: ["real organizations"] }, sources: sources.map(({ root: root2, originRoot, originPath, ...s }) => s) });
  accept("R2", { components: data.nodes.map((n) => ({ id: n.id, kind: n.kind, description: n.body, status: n.status, sourceIds: n.sourceIds })) });
  accept("R3", { questions: [{ id: "q", question: tasks[0].question, why: "Preserve the declared handovers.", stopWhen: "All declared facts are represented.", componentIds: ids }], depth: ids.map((componentId) => ({ componentId, decision: "expand", reason: "Included in the fixture.", stopWhen: "The declared responsibility is visible." })) });
  accept("R4", { sources: [], facts: data.nodes.map((n) => ({ id: "fact-" + n.id, claim: n.body, sourceIds: n.sourceIds, componentIds: [n.id] })), gaps: [] });
  accept("R5", { relations: data.edges, claims: [], answerKey: tasks.map((t) => ({ taskId: t.id, answer: "Follow the declared participants and named handovers.", sourceIds: ["story"], factIds: packet.facts.map((f) => f.id), relationIds: eids, dangerousInferences: ["This invented story describes a real organization."] })) });
  accept("R6", { projection: { revision: packet.revision, components: data.nodes, relations: data.edges, claims: [], answerKey: packet.answerKey, coverage: tasks.map((t) => ({ taskId: t.id, factIds: packet.facts.map((f) => f.id), relationIds: eids, surfaces: ids.map((id) => ({ viewId: row.id, kind: "node", id, access: "canvas" })).concat(eids.map((id) => ({ viewId: row.id, kind: "edge", id, access: "canvas" }))) })), dispositions: [...packet.components.map((n) => ({ kind: "component", id: n.id })), ...packet.facts.map((n) => ({ kind: "fact", id: n.id })), ...data.edges.map((n) => ({ kind: "relation", id: n.id }))].map((n) => ({ ...n, decision: "include", reason: "Declared fixture fact." })), views: [view], links: [], readerTasks: tasks.map((t) => t.kind === "trace" ? { ...t, views: [row.id], edges: [eids[0]] } : t), thresholds: { schemaVersion: 1, views: { [row.id]: {} }, exceptions: [] } } });
  accept("R7", { review: { reviewerId: "deterministic-fixture-reviewer", authorIds: ["fixture-author"], truthAccepted: true, frameAccepted: true, sketchAccepted: true, status: "accepted", findings: [], checkedSourceIds: ["story"] } });
  const evidence = await materializeSourceEvidence(packet.sources, bindings);
  const authorPath = mutation ? path.join(dir, "author.mjs") : sourcePath;
  if (mutation) await fs.writeFile(authorPath, `import { declareFixture } from ${JSON.stringify(pathToFileURL(path.join(here, "fixtures.mjs")).href)};
export default map => declareFixture(map, {packet:${JSON.stringify(packet)}});
`);
  const baseline = await runAuthorModule(authorPath, "semantic", { packet, contract, evidence });
  if (!mutation) checkExpected(row, baseline.model);
  await writeJson(path.join(dir, "packet.json"), packet);
  await writeJson(path.join(dir, "bindings.json"), bindings);
  return { baseline, args: ["--single-diagram", "--author", authorPath, "--research", path.join(dir, "packet.json"), "--source-bindings", path.join(dir, "bindings.json")] };
}
function checkExpected(row, model) {
  assert.deepEqual(model.nodes.map(({id,kind,body,technical})=>({id,kind,body,technical})),row.expected.nodeFacts);
  assert.deepEqual(model.edges.map(({id,from,to,label,kind,condition,order})=>({id,from,to,label,kind,...(condition===undefined?{}:{condition}),...(order===undefined?{}:{order})})),row.expected.edgeFacts);
  assert.equal(model.nodes.length, row.expected.nodeCount);
  assert.equal(model.edges.length, row.expected.edgeCount);
  assert.deepEqual(model.nodes.map((n) => n.label), row.expected.labels);
  assert.deepEqual(model.edges.filter((e) => e.condition).map((e) => e.condition), row.expected.conditions);
  assert.deepEqual(model.edges.filter((e) => e.kind === "contains").map((e) => [e.from, e.to]), row.expected.contains);
  assert.deepEqual(model.edges.filter((e) => e.order !== void 0).map((e) => e.order), row.expected.orders);
}
function declareNamedFixture(map, id, data) {
  const row = cases.find((c) => c.id === id), ids = data.nodes.map((n) => n.id);
  const view = { id, title: "Invented " + id, question: "How does this invented scenario proceed?", family: row.family, nodeIds: ids, edgeIds: data.edges.map((e) => e.id), claimIds: [], readerTaskIds: ["trace", "owners", "outcome"], maxNodes: ids.length };
  declareFixture(map, { packet: { projection: { components: data.nodes, relations: data.edges, claims: [], views: [view] } } });
}
export {
  canonicalCases,
  cases,
  contract,
  declareFixture,
  declareNamedFixture,
  materialize,
  readJson,
  root,
  validateCases,
  writeJson
};
