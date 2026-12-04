import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Write npm's installed-tree record only inside an isolated test consumer. */
export async function writeInstalledDrawRecord(directory, resolved) {
  await mkdir(resolve(directory, 'node_modules'), { recursive: true });
  await writeFile(resolve(directory, 'node_modules/.package-lock.json'), JSON.stringify({ lockfileVersion: 3,
    packages: { 'node_modules/@locus-forge/locus-draw': { resolved } } }));
}

/** Give an isolated consumer the actual installed source entry, without Map or engines. */
export async function installDrawSourceFixture(directory) {
  const installed = dirname(fileURLToPath(import.meta.resolve('@locus-forge/locus-draw/package.json')));
  const target = resolve(directory, 'node_modules/@locus-forge/locus-draw');
  await mkdir(resolve(target, 'dist'), { recursive: true });
  await cp(resolve(installed, 'package.json'), resolve(target, 'package.json'));
  await cp(resolve(installed, 'dist/source'), resolve(target, 'dist/source'), { recursive: true });
  const metadata = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  await writeInstalledDrawRecord(directory, metadata.dependencies['@locus-forge/locus-draw']);
}
