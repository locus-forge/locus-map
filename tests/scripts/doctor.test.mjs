import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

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
    cp(join(repoRoot, 'scripts/lib/skill-links.mjs'), join(root, 'scripts/lib/skill-links.mjs')),
    symlink(join(repoRoot, 'src'), join(root, 'src')),
  ]);
  for (const rel of [
    'docs/DIAGRAM-SOURCE.md', 'skills/locus-map/SKILL.md', 'skills/locus-map-research/SKILL.md', 'dist/index.html',
    'skills/risk-storming/SKILL.md', 'skills/risk-storming/assets/register.md', 'skills/risk-storming/references/recovery.md',
  ]) {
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
  assert.equal(report.riskStormingSkillPath, join(repoRoot, 'skills/risk-storming/SKILL.md'));
  assert.equal('draftSkillPath' in report || 'primitivesSkillPath' in report, false);
  assert.equal(report.drawSkillPath, import.meta.resolve('@locus-forge/locus-draw/skill'));
  assert.equal(report.draw?.status, 'npm-version');
  assert.equal(report.draw.installedVersion, drawPkg.version);
  assert.equal(report.plantumlAvailable, true);
  assert.equal(report.plantumlError, null);
  assert.equal(report.plantumlSkillPath, import.meta.resolve('@locus-forge/locus-draw-legacy/skill'));
});

test('doctor reports a missing optional risk exercise independently of build and view readiness', async t => {
  const { root, runDoctor } = await createDoctorFixture(t, { hoisted: true });
  const skill = join(root, 'skills/risk-storming');
  assert.equal((await runDoctor()).report.riskStormingSkillPath, join(skill, 'SKILL.md'));
  for (const file of ['SKILL.md', 'assets/register.md', 'references/recovery.md']) {
    const target = join(skill, file);
    await rename(target, target + '.missing');
    const { code, report } = await runDoctor();
    assert.equal(code, 0, file);
    assert.equal(report.riskStormingSkillPath, null);
    assert.ok(report.buildReady && report.viewReady);
    assert.ok(report.reasons.some(reason => reason.includes(target)));
    await assert.rejects(exec(process.execPath, [join(root, 'scripts/locus-map.mjs'), 'link-skills'], { cwd: root }),
      error => error.code === 2 && error.stderr.includes(target));
    await assert.rejects(realpath(join(root, '.agents')), { code: 'ENOENT' });
    await rename(target + '.missing', target);
  }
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
