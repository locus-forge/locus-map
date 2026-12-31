import { lstatSync, mkdirSync, readlinkSync, realpathSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';

export const hostPaths = { codex: '.agents/skills', claude: '.claude/skills' };
const resources = {
  'locus-map': ['SKILL.md'],
  'locus-map-research': ['SKILL.md'],
  'risk-storming': ['SKILL.md', 'assets/register.md', 'references/recovery.md'],
};
export const skillNames = Object.keys(resources);

export function selectedHosts(values) {
  const hosts = Object.keys(hostPaths).filter(host => values[host]);
  return hosts.length ? hosts : Object.keys(hostPaths);
}

export function skillEntry(root, name) {
  const dir = join(root, 'skills', name);
  for (const file of resources[name]) {
    const path = join(dir, file);
    const state = lstatSync(path, { throwIfNoEntry: false });
    if (!state?.isFile() || !state.size) throw new Error(`Missing or empty skill file: ${path}`);
  }
  return join(dir, 'SKILL.md');
}

export function checkDirectory(home, path) {
  let current = home;
  for (const segment of relative(home, path).split(sep).filter(Boolean)) {
    current = join(current, segment);
    const state = lstatSync(current, { throwIfNoEntry: false });
    if (state && !state.isDirectory()) throw new Error(`Installation directory is occupied or linked: ${current}`);
  }
}

export function linkSkillsCommand(root, args) {
  const { values } = parseArgs({ args, options: {
    help: { type: 'boolean', short: 'h' }, global: { type: 'boolean' },
    codex: { type: 'boolean' }, claude: { type: 'boolean' }, skill: { type: 'string' },
  } });
  if (values.help) return `Usage: locus-map link-skills [--global] [--codex] [--claude] [--skill NAME]
Link skills from this package in the current directory or, with --global, your home.
Defaults to both hosts and all skills: ${skillNames.join(', ')}. Existing paths are never replaced.`;
  if (values.skill !== undefined && !skillNames.includes(values.skill)) {
    throw new Error(`Choose --skill from: ${skillNames.join(', ')}`);
  }
  const names = values.skill ? [values.skill] : skillNames;
  const hosts = selectedHosts(values);
  const home = realpathSync(values.global ? homedir() : process.cwd());
  for (const name of names) skillEntry(root, name);

  // Check every selected destination before writing. Never unlink a user's copy, even on upgrade.
  const pending = [];
  for (const host of hosts) {
    const dir = join(home, hostPaths[host]);
    checkDirectory(home, dir);
    for (const name of names) {
      const path = join(dir, name);
      const target = relative(dir, join(root, 'skills', name));
      const state = lstatSync(path, { throwIfNoEntry: false });
      if (state?.isSymbolicLink() && readlinkSync(path) === target) continue;
      if (state) throw new Error(`Installation will not replace an existing path: ${path}`);
      pending.push({ dir, path, target });
    }
  }
  const created = [];
  try {
    for (const { dir, path, target } of pending) {
      mkdirSync(dir, { recursive: true });
      symlinkSync(target, path);
      created.push(path);
    }
  } catch (error) {
    if (!created.length) throw error;
    throw new Error(`${error.message}\nAlready linked: ${created.join(', ')}. Fix the error and rerun the same command to finish.`, { cause: error });
  }
  return `Linked ${names.join(', ')} for ${hosts.join(', ')} in ${home}. Open a new agent session.`;
}
