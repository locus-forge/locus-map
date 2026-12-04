import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { cases } from "./fixtures.mjs";
import { initialize, executeCase, sensitivity, report } from "./run.mjs";
const enabled = process.env.LOCUS_MAP_ACCEPTANCE === "1", results = /* @__PURE__ */ new Map();
if (enabled) {
  before(() => initialize(process.env.LOCUS_MAP_ACCEPTANCE_OUT));
  after(async () => {
    await sensitivity(results);
    if (report.environmentError || report.configurationError) return;
    assert.equal(report.styleControl?.status, "passed");
    assert.equal(report.sensitivity.length, 6);
    assert.ok(report.sensitivity.every((r) => r.status === "passed"), "Sensitivity controls did not pass");
  });
}
for (const row of cases) test(`acceptance: ${row.id}`, { skip: !enabled, timeout: 3e5 }, async () => {
  results.set(row.id, await executeCase(row));
});
