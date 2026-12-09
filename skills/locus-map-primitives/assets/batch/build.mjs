import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { intake, rules } from './sources.mjs';

const [format, directory] = process.argv.slice(2);
if (!['plantuml', 'javascript'].includes(format) || !directory || process.argv.length !== 4) {
  throw new Error('Usage: node build.mjs plantuml|javascript NEW_PROJECT_DIRECTORY');
}
const project = resolve(directory);
await mkdir(project); // Never replace a reader's existing files.
const copy = (name, output) => copyFile(new URL(name, import.meta.url), output);
const materials = join(project, 'validation');
await mkdir(materials);
for (const name of ['materials.json', 'protocol.md', 'results.html', 'accept-batch.mjs', 'run-batch.mjs']) {
  await copy(name, join(materials, name));
}

const bin = join(dirname(fileURLToPath(import.meta.resolve('@locus-forge/locus-map/package.json'))), 'scripts/locus-map.mjs');
const maps = join(project, '.locus-map', 'batch');
for (const source of [intake, rules]) {
  const folder = join(maps, source.id);
  const build = join(folder, 'artifacts', 'builds', '1');
  await mkdir(dirname(build), { recursive: true });
  let sourcePath;
  if (source === intake && format === 'plantuml') {
    sourcePath = join(folder, 'intake.puml');
    await copy('intake.puml', sourcePath);
    const draw = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
    await copyFile(new URL('assets/locus-map.puml', draw), join(folder, 'artifacts/locus-map.puml'));
  } else {
    sourcePath = join(folder, source.id + '.map.json');
    await writeFile(sourcePath, JSON.stringify(source, null, 2) + '\n');
  }
  const args = ['build', '--source', sourcePath, '--out-dir', build, '--multi-screen'];
  if (source === intake) args.push('--details-files', join(materials, 'materials.json'));
  execFileSync(process.execPath, [bin, ...args], { cwd: project, stdio: 'inherit' });
  const saved = source.id + '.locus-map.json';
  await copyFile(join(build, saved), join(folder, saved));
}
await copy('locus-map.toml', join(maps, 'locus-map.toml'));
console.log('Project ready at ' + project);
