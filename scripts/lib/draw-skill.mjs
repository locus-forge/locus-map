import { stat } from 'node:fs/promises';

async function present(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// Resolve paths from Draw's package export, including when npm hoists Draw above Map.
export async function inspectDrawSkill(skill) {
  const index = new URL('references/index.md', skill);
  const currentProfiles = new URL('references/legacy/card-profiles.md', skill);
  // A stale profile guide must not mask a missing index after a partial upgrade.
  const grouped = await present(index) || await present(currentProfiles);
  const profiles = grouped ? currentProfiles : new URL('references/presentation-profiles.md', skill);
  const required = [new URL(skill), profiles];
  if (grouped) required.push(index);
  for (const file of required) {
    if (!(await stat(file)).isFile()) throw new Error(`Expected a Draw skill file at ${file.href}.`);
  }
  return { index: grouped ? index : null, profiles };
}
