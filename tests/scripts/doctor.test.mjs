import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import * as source from '@locus-forge/locus-draw/source';

const exec = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const drawPkg = JSON.parse(await readFile(join(repoRoot, 'node_modules/@locus-forge/locus-draw/package.json'), 'utf8'));
const drawDistFiles = [...new Set(Object.values(drawPkg.exports).flatMap(v => (typeof v === 'string' ? [v] : Object.values(v))))]
  .filter(p => typeof p === 'string' && p.startsWith('./dist/')).map(p => p.slice(2));

async function createDoctorFixture(t, { hoisted = false } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-doctor-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = hoisted ? join(base, 'node_modules/@locus-forge/locus-map') : join(base, 'map');
  const drawRoot = join(hoisted ? base : root, 'node_modules/@locus-forge/locus-draw');
  const drawSkillRoot = join(drawRoot, 'skills/locus-draw');

  await mkdir(join(root, 'scripts/lib'), { recursive: true });
  await Promise.all([
    cp(join(repoRoot, 'package.json'), join(root, 'package.json')),
    cp(join(repoRoot, 'scripts/locus-map.mjs'), join(root, 'scripts/locus-map.mjs')),
    cp(join(repoRoot, 'scripts/lib/draw-skill.mjs'), join(root, 'scripts/lib/draw-skill.mjs')),
    symlink(join(repoRoot, 'src'), join(root, 'src')),
  ]);
  for (const rel of ['docs/DIAGRAM-SOURCE.md', 'skills/locus-map/SKILL.md', 'skills/locus-map-research/SKILL.md', 'dist/index.html']) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), `${rel}\n`);
  }
  await mkdir(drawRoot, { recursive: true });
  await writeFile(join(drawRoot, 'package.json'), JSON.stringify(drawPkg));
  for (const file of drawDistFiles) {
    await mkdir(dirname(join(drawRoot, file)), { recursive: true });
    await writeFile(join(drawRoot, file), 'export {};\n');
  }
  for (const rel of ['SKILL.md', 'references/index.md', 'references/diagrams-js/authoring.md']) {
    await mkdir(dirname(join(drawSkillRoot, rel)), { recursive: true });
    await writeFile(join(drawSkillRoot, rel), `# ${rel}\n`);
  }
  const browser = join(base, 'fake-chromium.sh');
  await writeFile(browser, '#!/bin/sh\necho "Chromium 130.0.0.0"\n');
  await chmod(browser, 0o755);

  const runDoctor = async () => {
    try {
      const { stdout } = await exec(process.execPath, [join(root, 'scripts/locus-map.mjs'), 'doctor', '--json'],
        { cwd: root, env: { ...process.env, CHROMIUM_PATH: browser } });
      return { code: 0, report: JSON.parse(stdout) };
    } catch (error) {
      return { code: error.code, report: JSON.parse(error.stdout) };
    }
  };
  return { root, drawRoot, drawSkillRoot, runDoctor };
}

test('checkout doctor emits only active skills and resolves the pinned Draw export', async () => {
  const { stdout } = await exec(process.execPath, [join(repoRoot, 'scripts/locus-map.mjs'), 'doctor', '--json'], { cwd: repoRoot })
    .catch(error => { assert.equal(error.code, 2); return error; });
  const report = JSON.parse(stdout);
  assert.equal(report.mapSkillPath, join(repoRoot, 'skills/locus-map/SKILL.md'));
  assert.equal(report.researchSkillPath, join(repoRoot, 'skills/locus-map-research/SKILL.md'));
  assert.equal('draftSkillPath' in report || 'primitivesSkillPath' in report, false);
  assert.equal(report.drawSkillPath, import.meta.resolve('@locus-forge/locus-draw/skill'));
  assert.equal(report.draw?.status, 'npm-version');
  assert.equal(report.plantumlAvailable, typeof source.parsePlantumlSource === 'function'
    && typeof source.printPlantumlSource === 'function' && typeof source.locatePlantumlDiagnostics === 'function');
});

test('doctor passes without legacy card profiles (local and hoisted) and diagnoses incomplete installations', async t => {
  for (const hoisted of [false, true]) {
    const fixture = await createDoctorFixture(t, { hoisted });
    const { code, report } = await fixture.runDoctor();
    assert.equal(code, 0, `hoisted=${hoisted}`);
    assert.equal(report.buildReady && report.viewReady, true);
    assert.deepEqual(report.reasons, []);
    assert.equal('draftSkillPath' in report || 'primitivesSkillPath' in report, false);
    assert.equal(report.drawSkillPath, pathToFileURL(join(fixture.drawSkillRoot, 'SKILL.md')).href);
  }

  const fixture = await createDoctorFixture(t);
  const drawSkillPrefix = 'node_modules/@locus-forge/locus-draw/skills/locus-draw';
  for (const [rel, field, needle] of [
    [`${drawSkillPrefix}/references/diagrams-js/authoring.md`, 'buildReady', 'references/diagrams-js/authoring.md'],
    [`${drawSkillPrefix}/references/index.md`, 'buildReady', 'references/index.md'],
    [`${drawSkillPrefix}/SKILL.md`, 'buildReady', 'skills/locus-draw/SKILL.md'],
    ['skills/locus-map/SKILL.md', 'buildReady', 'skills/locus-map/SKILL.md'],
    ['skills/locus-map-research/SKILL.md', 'buildReady', 'skills/locus-map-research/SKILL.md'],
    ['docs/DIAGRAM-SOURCE.md', 'buildReady', 'DIAGRAM-SOURCE.md'],
    ['dist/index.html', 'viewReady', 'viewer build is missing'],
  ]) {
    const target = join(fixture.root, rel);
    await rename(target, `${target}.gone`);
    try {
      const { code, report } = await fixture.runDoctor();
      assert.equal(code, 2, rel);
      assert.equal(report[field], false, rel);
      if (rel.startsWith(drawSkillPrefix)) assert.equal(report.drawSkillPath, null, rel);
      assert.ok(report.reasons.some(x => x.includes(needle)), `${rel}: ${JSON.stringify(report.reasons)}`);
    } finally { await rename(`${target}.gone`, target); }
  }

  const { ['./skill']: _removed, ...withoutSkill } = drawPkg.exports;
  await writeFile(join(fixture.drawRoot, 'package.json'), JSON.stringify({ ...drawPkg, exports: withoutSkill }));
  const { code, report } = await fixture.runDoctor();
  assert.equal(code, 2);
  assert.equal(report.buildReady, false);
  assert.equal(report.drawSkillPath, null);
  assert.ok(report.reasons.some(x => x.includes('./skill')));
});
