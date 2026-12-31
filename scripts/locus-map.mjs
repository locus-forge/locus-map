#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { checkInstalledDraw } from '../src/authoring/runtimeIdentity.mjs';

const root = resolve(import.meta.dirname, '..');
const usage = `Usage:
  locus-map doctor [--json]
  locus-map link-skills [--global] [--codex] [--claude] [--skill NAME]
  locus-map settings [--dir DIR] [--json]
  locus-map init [main] [--dir DIR] [--force]
  locus-map build [build-map options]
  locus-map sketch --help
  locus-map tasks export [--root DIR] [--dir .tasks] [--include-archived]
  locus-map view --help
  locus-map view [--local] [--source-root DIR | --no-source-root] [--read-only] [--port N] [--html-port N]
  locus-map view --resume URL
  locus-map view TARGET [--source-root DIR | --no-source-root] [--read-only] [--port N] [--html-port N] [--previous-document FILE]`;

const viewHelp = `${usage.slice(usage.indexOf('  locus-map view [--local]'))}

Run locus-map view to start the local workspace. Keep the printed launch URL private.
Keep the first process running. Repeat the same command from another registered
project to reuse this workspace without gaining write access.
Register named folders in ~/.locus-map/projects.toml.
Without a registry, view opens Personal and any library in the launch directory.
--local skips the home registry. Explicit targets and --source-root launches also skip it.
TARGET may be a .locus-map.json file, locus-map.toml, topic directory, or bare topic name under
.locus-map/ (.locus-map/<name>/). Isolated launches infer the enclosing project directory for editor actions
and original HTML files when the target lives under .locus-map/ or the launch directory; pass an
explicit --source-root DIR to authorize taskSources/mapSources, or --no-source-root to disable
inferred original-file links.
Workspace launches default to 127.0.0.1:8181 or the configured port. The bare address
and /?cwd=DIR or /?tab=NAME links (with optional &map=…&view=…&node=…) open the selected page
with all configured project tabs and local file actions. Choose an editor in Viewer settings.
--resume URL prints a private workspace address for the same OS user on a running local viewer.
Only the original writable launch can save.
--port N overrides the configured port. Isolated launches choose a free port automatically.
--html-port N is accepted for configuration compatibility (sandboxed HTML originals serve on the viewer port under /html/).
--read-only disables file saves and write locks process-wide.
Launch and configuration guide: ${join(root, 'docs', 'VIEWER-LAUNCH.md')}`;

async function doctor(json) {
  const result = {
    schemaVersion: 1,
    productRoot: root,
    docsRoot: join(root, 'docs'),
    mapSkillPath: join(root, 'skills/locus-map/SKILL.md'),
    researchSkillPath: join(root, 'skills/locus-map-research/SKILL.md'),
    riskStormingSkillPath: null,
    drawSkillPath: null,
    node: process.versions.node,
    draw: null,
    plantumlAvailable: false,
    plantumlError: null,
    plantumlSkillPath: null,
    browser: null,
    buildReady: false,
    viewReady: false,
    reasons: [],
  };
  let docsReady = false;
  let viewerReady = false;
  const [major, minor] = result.node.split('.').map(Number);
  const nodeReady = major > 22 || (major === 22 && minor >= 16);
  if (!nodeReady) result.reasons.push('Use Node.js 22.16 or later.');

  try {
    result.draw = await checkInstalledDraw(root);
    const { plantumlAvailable, plantumlError } = await import('../src/authoring/plantumlSyntax.js');
    result.plantumlAvailable = plantumlAvailable;
    result.plantumlError = plantumlError;
    const skill = import.meta.resolve('@locus-forge/locus-draw/skill');
    const { inspectDrawSkill } = await import('./lib/draw-skill.mjs');
    await inspectDrawSkill(skill);
    result.drawSkillPath = skill;
  } catch (error) { result.reasons.push(error.message); }

  if (result.plantumlAvailable) {
    try {
      const guide = import.meta.resolve('@locus-forge/locus-draw-legacy/skill');
      if ((await stat(new URL(guide))).isFile()) result.plantumlSkillPath = guide;
    } catch (error) {
      // The optional reference is independent of the converter and the JS skill.
      if (!['ENOENT', 'ENOTDIR', 'ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) result.reasons.push(error.message);
    }
  }

  try {
    await Promise.all([join(result.docsRoot, 'DIAGRAM-SOURCE.md'), result.mapSkillPath, result.researchSkillPath]
      .map(async path => {
        if (!(await stat(path)).isFile()) throw new Error(`Expected a file at ${path}.`);
      }));
    docsReady = true;
  } catch (error) { result.reasons.push(error.message); }

  // The optional exercise is independent of build and viewer readiness.
  try {
    const { skillEntry } = await import('./lib/skill-links.mjs');
    result.riskStormingSkillPath = skillEntry(root, 'risk-storming');
  } catch (error) { result.reasons.push(error.message); }

  if (result.draw) {
    try {
      const { browserEvidence, resolveBrowserExecutable } = await import('../src/authoring/browserExecutable.mjs');
      result.browser = browserEvidence(await resolveBrowserExecutable());
    } catch (error) { result.reasons.push(error.message); }
  }

  try {
    viewerReady = (await stat(join(root, 'dist/index.html'))).isFile();
  } catch (error) {
    if (error.code !== 'ENOENT') result.reasons.push(error.message);
  }
  if (!viewerReady) result.reasons.push('The viewer build is missing. Run the installer again.');

  result.buildReady = Boolean(nodeReady && result.drawSkillPath && docsReady && result.browser);
  result.viewReady = nodeReady && viewerReady && Boolean(result.draw);
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Locus Map at ${root}`);
    console.log(`Build: ${result.buildReady ? 'ready' : 'unavailable'}; viewer: ${result.viewReady ? 'ready' : 'unavailable'}`);
    console.log(`PlantUML: ${result.plantumlAvailable ? 'available' : 'unavailable (optional)'}`);
    if (result.plantumlError) console.log(result.plantumlError);
    result.reasons.forEach(reason => console.log(reason));
  }
  return result.buildReady && result.viewReady ? 0 : 2;
}

async function run(script, args) {
  // The wrapper owns terminal signals; the existing entrypoint owns its child resources.
  const child = spawn(process.execPath, [join(root, 'scripts', script), ...args], {
    stdio: 'inherit',
    detached: true,
  });
  const forward = signal => child.kill(signal);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, forward);
  try {
    const [code, signal] = await new Promise((done, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => done([code, signal]));
    });
    if (signal) return 128 + (signal === 'SIGINT' ? 2 : signal === 'SIGTERM' ? 15 : 1);
    return code;
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, forward);
  }
}

async function main([command, ...args]) {
  if (command === undefined || command === '--help' || command === '-h') {
    console.log(usage);
    return 0;
  }
  if (command === 'doctor' && (args.length === 0 || (args.length === 1 && args[0] === '--json'))) {
    return doctor(args.length === 1);
  }
  if (command === 'link-skills') {
    const { linkSkillsCommand } = await import('./lib/skill-links.mjs');
    console.log(linkSkillsCommand(root, args));
    return 0;
  }
  if (command === 'settings') {
    const { settingsCommand } = await import('./lib/map-settings.mjs');
    console.log(await settingsCommand(args));
    return 0;
  }
  if (command === 'view' && args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(viewHelp);
    return 0;
  }
  if (command === 'tasks') {
    const { taskMapCommand } = await import('./lib/task-map-build.mjs');
    await taskMapCommand(args);
    return 0;
  }
  if (command === 'init') {
    const { initCommand } = await import('./lib/init-main.mjs');
    console.log(await initCommand(args));
    return 0;
  }
  if (command === 'build') return run('build-map.mjs', args);
  if (command === 'sketch') {
    const { sketchCommand } = await import('./lib/sketch-command.mjs');
    const result = await sketchCommand(args);
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    return 0;
  }
  if (command === 'view' && args[0] === '--resume') {
    if (args.length !== 2) throw new Error(usage);
    const { resumeWorkspace } = await import('./lib/workspace-resume.mjs');
    console.log(await resumeWorkspace(args[1]));
    return 0;
  }
  if (command === 'view') {
    const { resolveViewArgs } = await import('./lib/view-args.mjs');
    const { openArgs } = await resolveViewArgs(args, { cwd: process.cwd(), usage });
    return run('open-map.mjs', openArgs);
  }
  throw new Error(usage);
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (error) {
  console.error(error.outcome ? `${error.code ?? 'WRITE_FAILED'} (${error.outcome}): ${error.message}` : error.message);
  for (const warning of error.cleanupWarnings ?? []) console.error(warning);
  process.exitCode = 2;
}
