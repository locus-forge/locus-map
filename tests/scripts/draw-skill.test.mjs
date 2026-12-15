import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { inspectDrawSkill } from '../../scripts/lib/draw-skill.mjs';

test('the installed Draw entry selects the profile guide without mixing layouts', async t => {
  const root = await mkdtemp(join(tmpdir(), 'Draw skill '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const skill = pathToFileURL(join(root, 'SKILL.md'));
  const oldGuide = new URL('references/presentation-profiles.md', skill);
  const profiles = new URL('references/legacy/card-profiles.md', skill);
  const index = new URL('references/index.md', skill);
  await mkdir(new URL('references/legacy/', skill), { recursive: true });
  await writeFile(skill, '# Draw');
  await assert.rejects(inspectDrawSkill(skill), /presentation-profiles\.md/);
  await writeFile(oldGuide, '# Profiles');
  assert.deepEqual(await inspectDrawSkill(skill), { index: null, profiles: oldGuide });

  await writeFile(index, '# Reference');
  await assert.rejects(inspectDrawSkill(skill), /card-profiles\.md/);
  await mkdir(profiles);
  await assert.rejects(inspectDrawSkill(skill), /Expected a Draw skill file/);
  await rm(profiles, { recursive: true });
  await writeFile(profiles, '# Card profiles');
  assert.deepEqual(await inspectDrawSkill(skill), { index, profiles });
  await rm(index);
  await assert.rejects(inspectDrawSkill(skill), /index\.md/);
  await writeFile(index, '# Reference');
  await rm(skill);
  await assert.rejects(inspectDrawSkill(skill), /SKILL\.md/);
});
