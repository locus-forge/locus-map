#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { drawDependencyRangeForVersion, parseExactSemver } from '../src/authoring/runtimeIdentity.mjs';

const exec = promisify(execFile);
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const usage = 'Usage: node scripts/pack-npm.mjs --draw-tarball FILE.tgz --draw-version EXACT_VERSION --out-dir NEW_DIRECTORY';
export const ALLOWED_DRAW_POSTINSTALL_MODULE = 'dist/package/postinstall.js';
export const ALLOWED_DRAW_POSTINSTALL_COMMAND = `node ${ALLOWED_DRAW_POSTINSTALL_MODULE}`;
export const STAGING_NPM_INSTALL_ARGS = Object.freeze([
  'install', '--omit=dev', '--ignore-scripts', '--no-save', '--package-lock=false', '--no-audit', '--no-fund',
]);

export async function validateDrawArchive(archive, drawVersion) {
  const entries = (await exec('tar', ['-tzf', archive], { maxBuffer: 4 * 1024 * 1024 })).stdout.trim().split('\n');
  if (entries.some(name => !name.startsWith('package/') || name.includes('\\') || name.split('/').some(part => part === '..' || part === '.')))
    throw new Error('Draw archive must contain only portable package/ paths.');
  const draw = JSON.parse((await exec('tar', ['-xOzf', archive, 'package/package.json'], { maxBuffer: 1024 * 1024 })).stdout);
  if (draw.name !== '@locus-forge/locus-draw' || draw.version !== drawVersion || draw.private === true)
    throw new Error('Expected the reviewed publishable Draw archive at the explicit version (private must not be true).');
  const scripts = draw.scripts ?? {};
  const hasPostinstall = Object.hasOwn(scripts, 'postinstall') && scripts.postinstall !== undefined;
  const hasUnexpectedPostinstall = hasPostinstall && scripts.postinstall !== ALLOWED_DRAW_POSTINSTALL_COMMAND;
  if (['prepare', 'preinstall', 'install'].some(name => scripts[name]) || hasUnexpectedPostinstall || !draw.bin?.['locus-draw'] || !draw.exports?.['./skill'])
    throw new Error('Draw archive needs its CLI/skill and prebuilt resources without consumer build hooks (only the prebuilt Draw postinstall hook is allowed).');
  if (hasPostinstall) {
    const entry = `package/${ALLOWED_DRAW_POSTINSTALL_MODULE}`;
    if (!entries.includes(entry))
      throw new Error(`Draw archive declares the postinstall hook but lacks ${entry}.`);
    let moduleSource = '';
    try {
      moduleSource = (await exec('tar', ['-xOzf', archive, entry], { maxBuffer: 1024 * 1024 })).stdout;
    } catch {
      throw new Error(`Draw archive declares the postinstall hook but ${entry} is not a readable file.`);
    }
    if (!moduleSource.trim())
      throw new Error(`Draw archive declares the postinstall hook but ${entry} is empty.`);
  }
  return draw;
}

async function run(command, args, cwd) {
  const env = { ...process.env, NODE_ENV: 'production' };
  for (const name of Object.keys(env)) if (name.startsWith('VITE_')) delete env[name];
  await new Promise((done, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', env });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? done() : reject(new Error(`${command} failed (${signal ?? code}).`)));
  });
}

async function main() {
  const { values } = parseArgs({ options: {
    'draw-tarball': { type: 'string' }, 'draw-version': { type: 'string' },
    'out-dir': { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(usage); return; }
  if (!values['draw-tarball'] || !values['out-dir']
    || !parseExactSemver(values['draw-version'] ?? '')) throw new Error(usage);
  const archive = await realpath(resolve(values['draw-tarball']));
  const out = resolve(values['out-dir']);
  try { await lstat(out); throw new Error('The output directory must be new.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }

  // Inspect the reviewed npm archive before npm installs its code or any staging is created.
  const draw = await validateDrawArchive(archive, values['draw-version']);

  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const inputs = [...metadata.files.filter(name => name !== 'dist/'), 'package.json', 'scripts/check-layout-wasm-assets.mjs'];
  const options = { cwd: root, maxBuffer: 4 * 1024 * 1024 };
  const untracked = (await exec('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', ...inputs], options)).stdout;
  if (untracked) throw new Error('Stage the intended new package inputs before packing. Untracked product files are refused.');
  await exec('git', ['diff', '--exit-code', '--', ...inputs], options).catch(() => { throw new Error('Stage the intended package changes before packing.'); });
  const files = (await exec('git', ['ls-files', '--cached', '-z', '--', ...inputs], options)).stdout.split('\0').filter(Boolean);
  const stage = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-npm-')));
  try {
    for (const name of new Set(files)) {
      const from = join(root, name);
      if (!(await lstat(from)).isFile() || await realpath(from) !== from) throw new Error(`Package input must be an ordinary source file: ${name}`);
      await mkdir(dirname(join(stage, name)), { recursive: true });
      await copyFile(from, join(stage, name));
    }
    metadata.private = false;
    const drawDependency = drawDependencyRangeForVersion(draw.version);
    metadata.dependencies['@locus-forge/locus-draw'] = drawDependency;
    await writeFile(join(stage, 'package.json'), JSON.stringify(metadata, null, 2) + '\n');
    // Install the very same Draw archive that the consumer will receive without running install hooks in staging; never reuse checkout dist/.
    await run('npm', [...STAGING_NPM_INSTALL_ARGS, archive], stage);
    await run(process.execPath, ['scripts/check-installed-draw.mjs'], stage);
    await run('npm', ['run', 'build'], stage);
    await chmod(join(stage, metadata.bin['locus-map']), 0o755);
    await mkdir(dirname(out), { recursive: true });
    await mkdir(out);
    const packed = JSON.parse((await exec('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', out], { cwd: stage, maxBuffer: 8 * 1024 * 1024 })).stdout)[0];
    const report = { name: packed.name, version: packed.version, drawVersion: draw.version, drawDependency,
      archive: join(out, packed.filename), files: packed.files, unpackedSize: packed.unpackedSize };
    await writeFile(join(out, 'pack-report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ ...report, files: report.files.length }, null, 2));
  } finally { await rm(stage, { recursive: true, force: true }); }
}

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  try { await main(); }
  catch (error) { console.error(`pack-npm: ${error.message}`); process.exitCode = 1; }
}
