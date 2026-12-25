import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { inspectDrawSkill } from '../../scripts/lib/draw-skill.mjs';

test('inspectDrawSkill resolves the pinned Draw export and diagnoses incomplete layouts without legacy profiles', async t => {
  const pinned = import.meta.resolve('@locus-forge/locus-draw/skill');
  const resolved = await inspectDrawSkill(pinned);
  assert.equal(resolved.entry.href, new URL(pinned).href);
  assert.equal(resolved.index.href, new URL('references/index.md', pinned).href);
  assert.equal(resolved.jsGuide.href, new URL('references/diagrams-js/authoring.md', pinned).href);

  const root = await mkdtemp(join(tmpdir(), 'Draw skill '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const skill = pathToFileURL(join(root, 'SKILL.md'));
  const index = new URL('references/index.md', skill);
  const jsGuide = new URL('references/diagrams-js/authoring.md', skill);
  const legacyProfiles = new URL('references/legacy/card-profiles.md', skill);

  await mkdir(new URL('references/diagrams-js/', skill), { recursive: true });
  await mkdir(new URL('references/legacy/', skill), { recursive: true });
  await writeFile(skill, '# Draw');
  await writeFile(legacyProfiles, '# Legacy card profiles');
  await assert.rejects(inspectDrawSkill(skill), /references\/index\.md/);

  await writeFile(index, '# Reference');
  await assert.rejects(inspectDrawSkill(skill), /references\/diagrams-js\/authoring\.md/);

  await mkdir(jsGuide);
  await assert.rejects(inspectDrawSkill(skill), /Expected a Draw skill file.*references\/diagrams-js\/authoring\.md/);
  await rm(jsGuide, { recursive: true });
  await writeFile(jsGuide, '# JavaScript authoring');
  await rm(legacyProfiles);
  assert.deepEqual(await inspectDrawSkill(skill), { entry: skill, index, jsGuide });

  for (const [file, pattern] of [[index, /references\/index\.md/], [skill, /SKILL\.md/]]) {
    await rm(file);
    await assert.rejects(inspectDrawSkill(skill), pattern);
    await writeFile(file, '# Restored');
  }
  await rm(new URL('references/', skill), { recursive: true, force: true });
  await writeFile(new URL('references', skill), 'not a directory');
  await assert.rejects(inspectDrawSkill(skill), /Expected a Draw skill file.*references\/index\.md/);
});
