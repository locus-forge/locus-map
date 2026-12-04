import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { canonicalCases, cases, validateCases, root } from "./fixtures.mjs";
import { resetCoordinator, initialize, executeCase, sensitivity, report, viewer, admitOutput, admitBuildReceipt, semanticDiff } from "./run.mjs";
test("acceptance coordinator refuses missing cases and unsupported routes", async () => {
  await assert.rejects(validateCases(cases.slice(1)));
  await assert.rejects(validateCases(cases.map((c, i) => i ? c : { ...c, route: "research" })));
});
test("acceptance receipt requires every official schema-v3 assertion", () => {
  const good = { schemaVersion: 3, status: "verified", checks: { officialBrowser: true, officialFileRestore: true, savedMatchesBuilt: true } };
  admitBuildReceipt(good);
  for (const key of Object.keys(good.checks)) assert.throws(() => admitBuildReceipt({ ...good, checks: { ...good.checks, [key]: false } }));
  assert.throws(() => admitBuildReceipt({ ...good, schemaVersion: 2 }));
  assert.throws(() => admitBuildReceipt({ ...good, status: "draft" }));
});
test("acceptance comparator preserves field identity, role, direction, containment and array order", () => {
  for (const [field, a, b] of [["label", "A", "B"], ["kind", "component", "actor"], ["from", "a", "b"], ["contains", ["a", "b"], ["b", "a"]], ["order", 1, 2]]) {
    const diff = semanticDiff({ id: "fixture", [field]: a }, { id: "fixture", [field]: b });
    assert.ok(diff.length);
    assert.equal(diff[0].semanticId, "fixture");
    assert.ok(diff[0].field.startsWith("/" + field));
  }
  assert.deepEqual(semanticDiff({ a: 1, b: 2 }, { b: 2, a: 1 }), []);
});
test("acceptance output refuses existing, tracked, unignored and symlink aliases before effects", async () => {
  const temp = await fs.mkdtemp(path.join(tmpdir(), "acceptance-boundary-"));
  try {
    await assert.rejects(admitOutput(temp), { code: "OUTPUT_EXISTS" });
    await assert.rejects(admitOutput("package.json/child"), { code: "OUTPUT_TRACKED" });
    await assert.rejects(admitOutput("new-unignored-acceptance-output"), { code: "OUTPUT_NOT_IGNORED" });
    await assert.rejects(fs.stat(path.join(root, "new-unignored-acceptance-output")), { code: "ENOENT" });
    await assert.rejects(admitOutput("new-acceptance-output.log"), { code: "OUTPUT_NOT_IGNORED" });
    const alias = path.join(temp, "alias");
    await fs.symlink(root, alias);
    await assert.rejects(admitOutput(path.join(alias, "package.json", "child")), { code: "OUTPUT_TRACKED" });
    await assert.rejects(admitOutput(path.join(alias, "fresh")), { code: "OUTPUT_NOT_IGNORED" });
    const fresh = path.join(temp, "external");
    assert.equal(await admitOutput(fresh), path.join(await fs.realpath(temp), "external"));
    await assert.rejects(fs.stat(fresh));
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

import { visit } from "./browser.mjs";
import { spawn } from "node:child_process";

const withOutput = async (fn) => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), "acceptance-state-")));
  try { await fn(dir); } finally { resetCoordinator(); await fs.rm(dir, { recursive: true, force: true }); }
};
test("environment failure keeps every baseline-dependent control not-run and preserves its cause", () => withOutput(async (dir) => {
  let effects = 0;
  resetCoordinator({ resolveBrowserExecutable: async () => { throw Object.assign(new Error("Missing browser"), { code: "BROWSER_REQUIRED" }); }, materialize: () => { effects++; }, execFileBounded: () => { effects++; }, startMapViewer: () => { effects++; } });
  await assert.rejects(initialize(dir), { code: "BROWSER_REQUIRED" });
  await sensitivity(new Map());
  assert.equal(effects, 0);
  for (const r of [...report.cases, ...report.sensitivity, report.styleControl]) {
    assert.equal(r.status, "not-run");
    assert.ok(r.family && r.route);
    for (const s of Object.values(r.steps)) assert.equal(s.code, "BROWSER_REQUIRED");
  }
  assert.equal(report.status, "failed");
  assert.match(await fs.readFile(path.join(dir, "report.md"), "utf8"), /style-control.*not-run/);
}));
test("mid-case build failure writes partial report, skips dependent work and allows the next case", () => withOutput(async (dir) => {
  let builds = 0, visits = 0;
  resetCoordinator({ resolveBrowserExecutable: async () => ({ path: "test-browser" }), execFileBounded: async () => { builds++; throw Object.assign(new Error("Build failed"), { code: "TEST_BUILD" }); }, visit: () => { visits++; } });
  await initialize(dir);
  for (const row of cases.slice(0, 2)) await assert.rejects(executeCase(row), { code: "TEST_BUILD" });
  const saved = JSON.parse(await fs.readFile(path.join(dir, "report.json"), "utf8"));
  assert.equal(builds, 2); assert.equal(visits, 0);
  assert.equal(saved.cases.length, 2);
  for (const r of saved.cases) {
    assert.equal(r.steps.build.code, "TEST_BUILD");
    assert.equal(r.steps.save.status, "not-run");
    assert.equal(r.steps.compare.status, "not-run");
  }
}));
test("wrong scene sensitivity rejection stage cannot pass as semantic drift", () => withOutput(async (dir) => {
  resetCoordinator({ resolveBrowserExecutable: async () => ({ path: "test-browser" }), execFileBounded: async () => { throw new Error("No build for malformed input"); } });
  await initialize(dir);
  // Malformed JSON must fail before semantic admission and cannot count as the expected rejection.
  const file = path.join(dir, "malformed.json"); await fs.writeFile(file, "{");
  await sensitivity(new Map([["semantic-basic", { file, baseline: {} }]]));
  const record = report.sensitivity.find((r) => r.id === "scene-admission");
  assert.equal(record.status, "failed");
  assert.equal(record.steps.admission.code, "SENSITIVITY_FAILED");
  assert.notEqual(record.result, "expected-admission-rejection");
}));
test("viewer always closes its server after a browser failure", () => withOutput(async (dir) => {
  let closes = 0;
  resetCoordinator({ resolveBrowserExecutable: async () => ({ path: "test-browser" }), startMapViewer: async () => ({ url: "http://viewer", close: async () => { closes++; } }), visit: async () => { throw new Error("Visit failed"); } });
  await initialize(dir);
  await assert.rejects(viewer("unused", dir, false), /Visit failed/);
  assert.equal(closes, 1);
}));
test("browser failure terminates its child and removes its profile, including port allocation failure", async () => {
  for (const failPort of [false, true]) {
    let profile, child;
    const owners = {
      mkdtemp: async (prefix) => profile = await fs.mkdtemp(prefix),
      availablePort: async () => { if (failPort) throw new Error("Port failed"); return 0; },
      spawn: () => child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" })
    };
    await assert.rejects(visit({ executable: "unused", url: "http://unused", screenshot: path.join(tmpdir(), `acceptance-cleanup-${process.pid}.png`), timeoutMs: 30 }, owners), failPort ? /Port failed/ : /deadline/);
    await assert.rejects(fs.stat(profile), { code: "ENOENT" });
    if (child) { assert.ok(child.exitCode !== null || child.signalCode !== null); assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" }); }
  }
  await fs.rm(path.join(tmpdir(), `acceptance-cleanup-${process.pid}.errors.json`), { force: true });
});
test("source warning and claim classification remains visible when route admission fails", () => withOutput(async (dir) => {
  resetCoordinator({ resolveBrowserExecutable: async () => ({ path: "test-browser" }), execFileBounded: async (_exe, args) => {
    const build = args.at(-1); await fs.mkdir(build);
    await fs.writeFile(path.join(build, "check.json"), JSON.stringify({ status: "draft", claims: "unverified", render: "passed", checks: [{ code: "WARNING_LIMIT", severity: "warning", passed: false, value: 3, limit: 0 }, { code: "ROUTE_ERROR", severity: "error", passed: false }] }));
    return { stdout: "", stderr: "" };
  } });
  await initialize(dir);
  await assert.rejects(executeCase(cases[0]));
  const saved = JSON.parse(await fs.readFile(path.join(dir, "report.json"), "utf8"));
  assert.equal(saved.cases[0].steps.checks.status, "failed");
  assert.equal(saved.cases[0].sourceReceipt.claims, "unverified");
  const md = await fs.readFile(path.join(dir, "report.md"), "utf8");
  for (const text of ["Overall status: failed", "draft", "unverified", "WARNING_LIMIT", '"passed":false', '"limit":0']) assert.ok(md.includes(text), text);
}));
test("failed browser spawn does not wait for an exit event from an unstarted process", { timeout: 3000 }, async () => {
  let profile;
  try {
    await assert.rejects(visit({ executable: path.join(tmpdir(), `missing-acceptance-browser-${process.pid}`), url: "http://unused", screenshot: path.join(tmpdir(), `acceptance-spawn-${process.pid}.png`) }, {
      mkdtemp: async (prefix) => profile = await fs.mkdtemp(prefix), availablePort: async () => 0, spawn
    }), { code: "ENOENT" });
    await assert.rejects(fs.stat(profile), { code: "ENOENT" });
  } finally { await fs.rm(path.join(tmpdir(), `acceptance-spawn-${process.pid}.errors.json`), { force: true }); }
});

test("post-init browser failure preserves the cause in dependent steps and baseline controls", () => withOutput(async (dir) => {
  const cause = { code: "BROWSER_LAUNCH_FAILED", message: "Browser died during build" };
  let visits = 0;
  resetCoordinator({ resolveBrowserExecutable: async () => ({ path: "test-browser" }), execFileBounded: async () => { throw Object.assign(new Error(cause.message), { code: cause.code }); }, visit: () => { visits++; } });
  await initialize(dir);
  const results = new Map();
  for (const row of cases) await assert.rejects(executeCase(row), cause);
  await sensitivity(results);
  const saved = JSON.parse(await fs.readFile(path.join(dir, "report.json"), "utf8"));
  assert.equal(visits, 0);
  assert.deepEqual(saved.cases.map(r => r.id), cases.map(r => r.id));
  for (const r of saved.cases) {
    assert.equal(r.steps.input.status, "passed");
    assert.equal(r.steps.build.status, "failed");
    for (const [name, s] of Object.entries(r.steps).filter(([name]) => name !== "input")) {
      assert.equal(s.status, name === "build" ? "failed" : "not-run");
      assert.equal(s.code, cause.code);
      assert.equal(s.message, cause.message);
    }
  }
  assert.equal(saved.sensitivity.length, 6);
  for (const r of [...saved.sensitivity, saved.styleControl]) {
    assert.equal(r.status, "not-run");
    for (const s of Object.values(r.steps)) {
      assert.equal(s.status, "not-run");
      assert.equal(s.code, cause.code);
      assert.equal(s.message, cause.message);
    }
  }
  assert.equal(saved.status, "failed");
}));
test("configuration failure through initialization records all six cases with a stable fallback cause", () => withOutput(async (dir) => {
  let effects = 0, original;
  resetCoordinator({ resolveBrowserExecutable: () => { effects++; }, materialize: () => { effects++; } });
  await assert.rejects(initialize(dir, null), error => { original = error; return true; });
  await sensitivity(new Map());
  const saved = JSON.parse(await fs.readFile(path.join(dir, "report.json"), "utf8"));
  assert.equal(effects, 0);
  assert.equal(saved.configurationError.code, "ACCEPTANCE_FAILED");
  assert.equal(saved.configurationError.message, original.message);
  assert.deepEqual(saved.cases.map(r => r.id), cases.map(r => r.id));
  assert.equal(saved.sensitivity.length, 6);
  for (const r of [...saved.cases, ...saved.sensitivity, saved.styleControl]) {
    assert.equal(r.status, "not-run");
    for (const s of Object.values(r.steps)) {
      assert.equal(s.status, "not-run");
      assert.equal(s.code, "ACCEPTANCE_FAILED");
      assert.equal(s.message, original.message);
    }
  }
  assert.equal(saved.status, "failed");
}));
test("a manifest missing a case still reports all six canonical cases with the original cause", () => withOutput(async (dir) => {
  let effects = 0, original;
  resetCoordinator({ resolveBrowserExecutable: () => { effects++; }, materialize: () => { effects++; } });
  // Simulate cases.json without one row: the loaded manifest itself drifts, not only the validated rows.
  const index = cases.findIndex((row) => row.id === "sequence-large");
  const [removed] = cases.splice(index, 1);
  try {
    await assert.rejects(initialize(dir), (error) => { original = error; return true; });
    await sensitivity(new Map());
  } finally {
    cases.splice(index, 0, removed);
  }
  const saved = JSON.parse(await fs.readFile(path.join(dir, "report.json"), "utf8"));
  assert.equal(effects, 0);
  assert.equal(saved.configurationError.message, original.message);
  assert.ok(saved.configurationError.code);
  assert.deepEqual(saved.cases.map(({ id, family, route }) => ({ id, family, route })), canonicalCases.map((row) => ({ ...row })));
  for (const r of [...saved.cases, ...saved.sensitivity, saved.styleControl]) {
    assert.equal(r.status, "not-run");
    for (const s of Object.values(r.steps)) {
      assert.equal(s.status, "not-run");
      assert.equal(s.code, saved.configurationError.code);
      assert.equal(s.message, original.message);
    }
  }
  assert.equal(saved.status, "failed");
}));
