import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { execFileBounded } from "../../src/authoring/boundedProcess.mjs";
import { resolveBrowserExecutable, browserEvidence } from "../../src/authoring/browserExecutable.mjs";
import { runBrowserRestore } from "../../src/authoring/browserBuild.mjs";
import { startMapViewer } from "../../scripts/lib/map-viewer-server.mjs";
import { loadChainBundle, saveChainBundle } from "../../src/bundle/chain.js";
import { jsonHash } from "../../src/bundle/safety.js";
import { projectView } from "../../src/adapter/chain.js";
import { inspectSavedSemanticScene } from "../../src/adapter/semanticAdmission.js";
import { canonicalCases, cases, root, validateCases, materialize, readJson, writeJson } from "./fixtures.mjs";
import { visit } from "./browser.mjs";
const contains = (a, b) => b === a || b.startsWith(a + path.sep);
const failure = (code, message) => Object.assign(new Error(message), { code });
const failureReason = (error) => ({ code: error.code ?? "ACCEPTANCE_FAILED", message: error.message, diagnostics: error.diagnostics ?? [] });
async function admitOutput(value) {
  if (!value) throw failure("OUTPUT_REQUIRED", "--out-dir <new-directory> is required");
  let requested = path.resolve(root, value), parent = path.dirname(requested), suffix = [path.basename(requested)];
  try {
    await fs.lstat(requested);
    throw failure("OUTPUT_EXISTS", "Output already exists");
  } catch (e) {
    if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e;
  }
  while (true) {
    try {
      parent = await fs.realpath(parent);
      break;
    } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e;
      suffix.unshift(path.basename(parent));
      parent = path.dirname(parent);
    }
  }
  requested = path.join(parent, ...suffix);
  const realRoot = await fs.realpath(root);
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean).map((p) => path.join(realRoot, p));
  if (tracked.some((p) => contains(p, requested) || contains(requested, p))) throw failure("OUTPUT_TRACKED", "Output intersects tracked paths");
  if (contains(realRoot, requested)) {
    const relativeParent = path.relative(realRoot, path.dirname(requested));
    if (!relativeParent) throw failure("OUTPUT_NOT_IGNORED", "Output requires an ignored parent inside the checkout");
    try {
      execFileSync("git", ["check-ignore", "--quiet", "--", relativeParent], { cwd: root });
    } catch (e) {
      if (e.status !== 1) throw e;
      throw failure("OUTPUT_NOT_IGNORED", "Output requires an ignored parent inside the checkout");
    }
  }
  return requested;
}
function semanticDiff(expected, observed, field = "", semanticId) {
  if (expected && typeof expected === "object") semanticId = expected.id ?? semanticId;
  if (Object.is(expected, observed)) return [];
  if (expected && observed && typeof expected === "object" && typeof observed === "object" && Array.isArray(expected) === Array.isArray(observed)) return [.../* @__PURE__ */ new Set([...Object.keys(expected), ...Object.keys(observed)])].sort().flatMap((k) => semanticDiff(expected[k], observed[k], field + "/" + k, semanticId));
  return [{ semanticId: semanticId ?? "document", field, expected: expected ?? null, observed: observed ?? null }];
}
const meaning = (chain) => {
  const c = structuredClone(chain);
  for (const v of c.views) {
    delete v.layout;
    if (v.page) delete v.page.geometry;
  }
  return c;
};
function admitBuildReceipt(receipt) {
  assert.equal(receipt.schemaVersion, 3);
  assert.equal(receipt.status, "verified");
  for (const k of ["officialBrowser", "officialFileRestore", "savedMatchesBuilt"]) assert.equal(receipt.checks[k], true, k);
}
// Only external process/I/O owners are replaceable for deterministic failure tests.
const defaults = { resolveBrowserExecutable, materialize, execFileBounded, startMapViewer, visit, runBrowserRestore };
let owners = { ...defaults };
const report = { schemaVersion: 1, cases: [], sensitivity: [] };
function resetCoordinator(overrides = {}) {
  for (const key of Object.keys(report)) delete report[key];
  Object.assign(report, { schemaVersion: 1, cases: [], sensitivity: [] });
  preparedInputs.clear();
  output = undefined;
  browser = undefined;
  owners = { ...defaults, ...overrides };
}
let output, browser;
const preparedInputs = /* @__PURE__ */ new Map();
const steps = ["input", "build", "checks", "independent-comparison", "save", "readback", "cold-open", "compare"];
async function step(record, name, fn) {
  try {
    const value = await fn();
    record.steps[name] = record.steps[name]?.code === "RECEIPT_CLASSIFIED" ? record.steps[name] : { status: "passed", code: "OK", message: name };
    return value;
  } catch (e) {
    record.steps[name] = { status: "failed", ...failureReason(e) };
    throw e;
  }
}
async function viewer(file, dir, save, node) {
  const server = await owners.startMapViewer({ filePath: file, readOnly: !save });
  try {
    return await owners.visit({ executable: browser.path, url: server.url, screenshot: path.join(dir, save ? "before-save.png" : "cold-open.png"), save, node });
  } finally {
    await server.close({ force: true });
  }
}
async function persist() {
  report.status = report.cases.length === 6 && report.cases.every((r) => r.status === "passed") && report.sensitivity.length === 6 && report.sensitivity.every((r) => r.status === "passed") && report.styleControl?.status === "passed" ? "passed" : "failed";
  await writeJson(path.join(output, "report.json"), report);
  const records = [...report.cases, ...report.sensitivity, ...(report.styleControl ? [report.styleControl] : [])];
  await fs.writeFile(path.join(output, "report.md"), "# Acceptance run\n\nOverall status: " + report.status + "\n\n" + records.map((r) =>
    `- [${r.id}](${r.evidence ?? "report.json"}) (${r.family}/${r.route}): ${r.status}\n` +
    Object.entries(r.steps).map(([k, v]) => `  - ${k}: ${v.status}; ${v.code}; ${v.message}${v.diagnostics?.length ? "; diagnostics: " + JSON.stringify(v.diagnostics) : ""}`).join("\n") +
    (r.sourceReceipt ? "\n  - Source receipt (classification only): " + JSON.stringify(r.sourceReceipt) : "") +
    (r.researchReceipt ? "\n  - Research receipt (classification only): " + JSON.stringify(r.researchReceipt) : "")
  ).join("\n") + "\n");
}
async function executeCase(row, { mutation, baseline: original } = {}) {
  const id = mutation ? `sensitivity-${mutation}` : row.id, dir = path.join(output, id);
  await fs.mkdir(dir);
  const record = { id, family: row.family, route: row.route, evidence: id + "/", status: "failed", steps: Object.fromEntries(steps.map((s) => [s, { status: "not-run", code: "DEPENDENCY", message: "Previous step has not passed" }])) };
  (mutation ? report.sensitivity : report.cases).push(record);
  try {
    const input = await step(record, "input", () => mutation ? owners.materialize(row, path.join(dir, "input"), mutation) : preparedInputs.get(row.id));
    await writeJson(path.join(dir, "baseline.json"), input.baseline);
    await step(record, "build", async () => {
      try {
        const result = await owners.execFileBounded(process.execPath, ["scripts/build-map.mjs", ...input.args, "--out-dir", path.join(dir, "build")], { cwd: root, timeoutMs: 24e4, maxBuffer: 32 * 1024 * 1024 });
        await fs.writeFile(path.join(dir, "stdout.txt"), result.stdout);
        await fs.writeFile(path.join(dir, "stderr.txt"), result.stderr);
      } catch (e) {
        await fs.writeFile(path.join(dir, "stdout.txt"), String(e.stdout ?? ""));
        await fs.writeFile(path.join(dir, "stderr.txt"), String(e.stderr ?? e.message));
        throw e;
      }
    });
    await step(record, "checks", async () => {
      if (row.route === "source") {
        const c = await readJson(path.join(dir, "build/check.json"));
        record.sourceStatus = c.status;
        record.sourceReceipt = { status: c.status, claims: c.claims, render: c.render, checks: c.checks, diagnostics: c.diagnostics ?? [], evidence: id + "/build/check.json" };
        assert.equal(c.render, "passed");
        assert.ok(!c.checks.some((c2) => c2.severity === "error" && c2.passed === false));
        record.steps.checks = { status: "passed", code: "RECEIPT_CLASSIFIED", message: "Route receipt classified; warning failures and unverified claims are not successful metrics" };
      } else {
        const receipt = await readJson(path.join(dir, "build/build.json"));
        admitBuildReceipt(receipt);
        const metrics = await readJson(path.join(dir, "build/metrics.json"));
        record.metricThresholds = metrics.thresholds;
        record.researchReceipt = { status: receipt.status, checks: receipt.checks, diagnostics: receipt.diagnostics ?? [], thresholds: metrics.thresholds, evidence: id + "/build/metrics.json" };
        record.steps.checks = { status: "passed", code: "RECEIPT_CLASSIFIED", message: "Route receipt classified; not-configured and not-applicable do not assert metric success" };
        await readJson(path.join(dir, "build/saved-vs-built.json"));
      }
    });
    const names = await fs.readdir(path.join(dir, "build"));
    const file = path.join(dir, "build", names.find((n) => n.endsWith(".locus-map.json")) ?? "MISSING");
    const built = await loadChainBundle(await fs.readFile(file, "utf8"));
    await step(record, "independent-comparison", async () => {
      if (row.route === "research") assert.deepEqual(built.chain, await readJson(path.join(dir, "build/chain.json")));
      for (const v of input.baseline.chain.views) if (v.layout) {
        const actual = built.chain.views.find((x) => x.id === v.id);
        for (const key of Object.keys(v.layout)) assert.deepEqual(actual.layout[key], v.layout[key]);
      }
      const diff = [...semanticDiff(input.baseline.model, built.model, "/model"), ...semanticDiff(meaning(input.baseline.chain), meaning(built.chain), "/chain")];
      await writeJson(path.join(dir, "independent-diff.json"), diff);
      assert.equal(diff.length, 0, JSON.stringify(diff));
    });
    await step(record, "save", () => viewer(file, dir, true, built.model.nodes[0]));
    const saved = await step(record, "readback", async () => {
      const bytes = await fs.readFile(file, "utf8"), loaded = await loadChainBundle(bytes);
      const restored = await owners.runBrowserRestore({ projectRoot: root, bundle: bytes, browser, viewport: { width: 1600, height: 1e3 } });
      await writeJson(path.join(dir, "restore.json"), restored);
      for (const v of loaded.chain.views) {
        const inspection = inspectSavedSemanticScene(projectView(loaded.model, loaded.chain, v.id), loaded.scenes[v.id], { baselineScene: built.scenes[v.id] });
        await writeJson(path.join(dir, `inspection-${v.id}.json`), inspection);
        assert.equal(inspection.valid, true, JSON.stringify(inspection));
      }
      return loaded;
    });
    await step(record, "cold-open", () => viewer(file, dir, false, saved.model.nodes[0]));
    await step(record, "compare", async () => {
      const cold = await loadChainBundle(await fs.readFile(file, "utf8"));
      const base = original ?? input.baseline;
      const diff = [...semanticDiff(base.model, cold.model, "/model"), ...semanticDiff(original ? meaning(base.chain) : built.chain, original ? meaning(cold.chain) : cold.chain, "/chain")];
      await writeJson(path.join(dir, "cold-diff.json"), diff);
      if (mutation) {
        assert.ok(diff.length, "Comparator accepted a semantic substitution");
        record.comparison = "expected-comparison-rejection";
      } else assert.equal(diff.length, 0, JSON.stringify(diff));
      assert.deepEqual(saved.model, cold.model);
      assert.deepEqual(saved.chain, cold.chain);
    });
    record.status = "passed";
    record.file = path.relative(output, file);
    return { baseline: input.baseline, built, file };
  } catch (e) {
    record.error = failureReason(e);
    for (const name of steps) if (record.steps[name].status === "not-run") record.steps[name] = { status: "not-run", ...record.error };
    throw e;
  } finally {
    await persist();
  }
}
async function initialize(dir, rows = cases) {
  assert.ok(dir, "Explicit acceptance output directory is required");
  output = dir;
  try {
    await validateCases(rows);
  } catch (e) {
    report.configurationError = failureReason(e);
    for (const row of canonicalCases) report.cases.push(unavailableRecord(row.id, row, steps, report.configurationError));
    await persist();
    throw e;
  }
  report.environment = { head: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), node: process.version, npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(), draw: (await readJson(path.join(root, "package.json"))).dependencies["@locus-forge/locus-draw"], platform: process.platform, viewport: { width: 1600, height: 1e3 } };
  try {
    browser = await owners.resolveBrowserExecutable();
    report.environment.browser = browserEvidence(browser);
    await fs.mkdir(path.join(output, "inputs"));
    for (const row of cases) preparedInputs.set(row.id, await owners.materialize(row, path.join(output, "inputs", row.id)));
    await persist();
  } catch (e) {
    report.environmentError = failureReason(e);
    for (const row of canonicalCases) report.cases.push(unavailableRecord(row.id, row, steps, report.environmentError));
    await persist();
    throw e;
  }
}
function unavailableRecord(id, row, names, reason) {
  return { id, family: row.family, route: row.route, evidence: "report.json", status: "not-run", steps: Object.fromEntries(names.map((name) => [name, { status: "not-run", code: reason.code, message: reason.message, diagnostics: reason.diagnostics ?? [] }])) };
}
async function sensitivity(results) {
  const reasonFor = (id) => report.cases.find((r) => r.id === id)?.error ?? report.environmentError ?? report.configurationError ?? { code: "BASELINE_FAILED", message: "Positive baseline unavailable" };
  for (const [mutation, id] of [["label", "semantic-basic"], ["role", "semantic-basic"], ["direction", "semantic-basic"], ["contains", "component-basic"], ["order", "sequence-basic"]]) {
    const original = results.get(id);
    if (!original) {
      report.sensitivity.push(unavailableRecord(`sensitivity-${mutation}`, canonicalCases.find((c) => c.id === id), steps, reasonFor(id)));
      continue;
    }
    try {
      await executeCase(cases.find((c) => c.id === id), { mutation, baseline: original.baseline });
    } catch {
    }
  }
  const control = results.get("semantic-basic");
  const style = unavailableRecord("style-control", canonicalCases[0], ["admission", "cold-open", "comparison"], reasonFor("semantic-basic"));
  report.styleControl = style;
  if (control) {
    try {
      const dir = path.join(output, "style-control");
      await fs.mkdir(dir);
      const loaded = await loadChainBundle(await fs.readFile(control.file, "utf8"));
      const scenes = structuredClone(loaded.scenes);
      const shape = scenes[loaded.chain.rootViewId].elements.find((e) => e.type === "rectangle" && e.customData?.locusMap?.semanticId === loaded.model.nodes[0].id);
      assert.ok(shape);
      shape.roughness = shape.roughness === 0 ? 1 : 0;
      const text = await saveChainBundle({ model: loaded.model, chain: loaded.chain, scenes, assets: loaded.assets });
      const admitted = await step(style, "admission", () => loadChainBundle(text));
      const diff = [...semanticDiff(loaded.model, admitted.model), ...semanticDiff(loaded.chain, admitted.chain)];
      const file = path.join(dir, "style.locus-map.json");
      await fs.writeFile(file, text);
      await step(style, "cold-open", () => viewer(file, dir, false, admitted.model.nodes[0]));
      await step(style, "comparison", async () => assert.equal(diff.length, 0));
      await writeJson(path.join(dir, "diff.json"), diff);
      Object.assign(style, { status: "passed", changed: "node frame roughness", evidence: "style-control/", file: path.relative(output, file) });
    } catch (e) {
      style.status = "failed";
      style.steps.control = { status: "failed", code: e.code ?? "STYLE_CONTROL_FAILED", message: e.message };
    }
  }
  const positive = results.get("semantic-basic");
  const record = unavailableRecord("scene-admission", canonicalCases[0], ["loader", "viewer-before-url"], reasonFor("semantic-basic"));
  report.sensitivity.push(record);
  if (!positive) { await persist(); return; }
  record.status = "failed";
  record.evidence = "scene-admission/";
  try {
    const bundle = JSON.parse(await fs.readFile(positive.file, "utf8"));
    const scene = bundle.scenes[bundle.chain.rootViewId];
    const label = scene.elements.find((e) => e.type === "text" && e.customData?.locusMap?.semanticId === bundle.model.nodes[0].id && e.text === bundle.model.nodes[0].label);
    assert.ok(label);
    label.text = "Changed invented label";
    label.originalText = label.text;
    bundle.manifest.scenes.find((e) => e.viewId === bundle.chain.rootViewId).sha256 = await jsonHash(scene);
    const dir = path.join(output, "scene-admission");
    await fs.mkdir(dir);
    const file = path.join(dir, "drift.locus-map.json");
    await writeJson(file, bundle);
    for (const name of ["loader", "viewer-before-url"]) {
      let error;
      try {
        if (name === "loader") await loadChainBundle(JSON.stringify(bundle));
        else {
          const v = await owners.startMapViewer({ filePath: file });
          await v.close({ force: true });
        }
      } catch (e) {
        error = e;
      }
      assert.equal(error?.code, "SEMANTIC_DRIFT");
      assert.ok(error.diagnostics?.some((d) => d.code === "NODE_LABEL_CHANGED"));
      record.steps[name] = { status: "passed", code: error.code, message: error.message, diagnostics: error.diagnostics ?? [] };
    }
    record.status = "passed";
    record.result = "expected-admission-rejection";
  } catch (e) {
    record.steps.admission = { status: "failed", code: e.code ?? "SENSITIVITY_FAILED", message: e.message };
  }
  await persist();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.argv.length, 4, "Usage: npm run test:acceptance -- --out-dir <new-directory>");
    assert.equal(process.argv[2], "--out-dir");
    const dir = await admitOutput(process.argv[3]);
    await fs.mkdir(dir, { recursive: true });
    const result = await owners.execFileBounded(process.execPath, ["--import", "./tests/setup.mjs", "--test", "tests/acceptance/families.test.mjs"], { cwd: root, env: { ...process.env, LOCUS_MAP_ACCEPTANCE: "1", LOCUS_MAP_ACCEPTANCE_OUT: dir }, timeoutMs: 36e5, maxBuffer: 32 * 1024 * 1024 }).catch((e) => e);
    await fs.writeFile(path.join(dir, "runner.tap"), String(result.stdout ?? ""));
    await fs.writeFile(path.join(dir, "runner.stderr"), String(result.stderr ?? ""));
    process.stdout.write(String(result.stdout ?? ""));
    process.stderr.write(String(result.stderr ?? ""));
    process.exitCode = result instanceof Error ? 1 : 0;
  } catch (e) {
    console.error(`${e.code ?? "ACCEPTANCE_FAILED"}: ${e.message}`);
    process.exitCode = 1;
  }
}
export {
  resetCoordinator,
  viewer,
  admitBuildReceipt,
  admitOutput,
  executeCase,
  initialize,
  report,
  semanticDiff,
  sensitivity
};
