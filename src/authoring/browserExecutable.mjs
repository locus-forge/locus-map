import { constants } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { execFileBounded } from './boundedProcess.mjs';
import { MapAuthoringError } from './mapAuthoring.js';

const help = 'Pass --chromium PATH or set CHROMIUM_PATH. The build does not download a browser.';
const failure = message => Object.assign(new MapAuthoringError([{ code: 'BROWSER_REQUIRED', path: '/browser', message: `${message} ${help}` }]), { code: 'BROWSER_REQUIRED' });
const snap = path => path === '/usr/bin/snap' || path === '/snap/bin' || path.startsWith('/snap/bin/');

export function browserCandidates({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (platform === 'darwin') return ['/Applications', join(home, 'Applications')].flatMap(directory => [
    ['Google Chrome.app', 'Google Chrome'], ['Chromium.app', 'Chromium'], ['Microsoft Edge.app', 'Microsoft Edge'],
  ].map(([app, executable]) => ({ path: join(directory, app, 'Contents/MacOS', executable),
    location: directory === '/Applications' ? 'macOS /Applications' : 'macOS ~/Applications' })));
  if (platform === 'linux') return [
    ...(env.PATH ?? '').split(':').flatMap((directory, index) => !directory || snap(resolve(directory)) ? [] : [
      'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable',
    ].map(name => ({ path: join(directory, name), location: `Linux PATH entry ${index + 1}` }))),
    { path: '/opt/google/chrome/chrome', location: 'Linux /opt/google/chrome' },
    { path: '/opt/microsoft/msedge/msedge', location: 'Linux /opt/microsoft/msedge' },
  ];
  return [];
}

export function browserEvidence(browser) {
  if (!browser) return undefined;
  const { source, product, version, location } = browser;
  return { source, product, version, location };
}

// Markers the build environment reference treats as a denial by the environment, not a broken browser.
const ENVIRONMENT_DENIAL = /listen EPERM|MachPortRendezvousServer|sandbox_parameters_mac/u;

/** Advice follows the actual failure text: another browser cannot fix an environment denial. */
export function describeBrowser(browser, failure = '') {
  const advice = ENVIRONMENT_DENIAL.test(failure)
    ? 'The environment denied the browser launch; another browser does not help: stop and report it.' : help;
  return `Selected browser ${browser.product} ${browser.version} (source=${browser.source}, location=${browser.location}). ${advice}`;
}

/** All discovery inputs and file/probe effects can be replaced without consulting the host. */
export async function resolveBrowserExecutable({ chromiumPath, source = 'api', env = process.env,
  platform = process.platform, home = homedir(), cwd = process.cwd(),
  candidates = browserCandidates({ env, platform, home }),
  files = { realpath, stat, access }, probe = execFileBounded,
} = {}) {
  if (platform === 'win32') throw new MapAuthoringError([{ code: 'BROWSER_PLATFORM_UNSUPPORTED', path: '/browser',
    message: 'The CLI build supports macOS/Linux with POSIX process ownership; viewing maps in the browser is not restricted.' }]);
  const explicit = chromiumPath !== undefined;
  const environment = !explicit && typeof env.CHROMIUM_PATH === 'string' && env.CHROMIUM_PATH.trim() !== '';
  const selectedSource = explicit ? (source === 'flag' ? 'flag' : 'api') : environment ? 'env' : 'discovered';
  const overrideKind = environment ? 'CHROMIUM_PATH' : source === 'flag' ? '--chromium' : 'API chromiumPath';
  const override = explicit ? chromiumPath : environment ? env.CHROMIUM_PATH : undefined;
  if ((explicit || environment) && (typeof override !== 'string' || !override.trim())) throw failure(`${overrideKind} must name a nonempty browser executable.`);
  const choices = explicit || environment ? [{ path: override, location: environment ? 'environment override' : 'explicit override' }] : candidates;
  for (const candidate of choices) {
    let path;
    try {
      path = await files.realpath(resolve(cwd, candidate.path));
      if (snap(path) || snap(resolve(cwd, candidate.path)) || !(await files.stat(path)).isFile()) throw new Error('Not a supported executable file.');
      await files.access(path, constants.X_OK);
    } catch {
      if (explicit || environment) throw failure(`${overrideKind} names an unavailable browser executable.`);
      continue;
    }
    let product = 'unknown', version = 'unknown';
    try {
      const { stdout } = await probe(path, ['--version'], { timeoutMs: 5000, maxBuffer: 4096 });
      const match = stdout.trim().match(/^(Google Chrome(?: for Testing)?|Chromium|Microsoft Edge)\s+(\d+(?:\.\d+){1,3})(?:\s.*)?$/u);
      if (match) [, product, version] = match;
    } catch { /* Version evidence is optional; a failed launch is diagnosed by the operation. */ }
    return { path, source: selectedSource, product, version, location: candidate.location };
  }
  const searched = new Map();
  for (const candidate of choices) {
    const names = searched.get(candidate.location) ?? new Set();
    names.add(basename(candidate.path.split('/Contents/MacOS/')[0]));
    searched.set(candidate.location, names);
  }
  throw failure(`No Chrome, Chromium or Edge executable was found. Searched: ${[...searched].map(([location, names]) => `${location}: ${[...names].join(', ')}`).join('; ') || '(no candidates)'}.`);
}
