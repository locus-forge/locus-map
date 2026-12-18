import { mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [name, directory] = process.argv.slice(2);
if (!['library-flow', 'library-c4'].includes(name) || !directory) {
  throw new Error('Usage: node prepare.mjs library-flow|library-c4 NEW-DIRECTORY');
}
const output = resolve(directory);
await mkdir(output); // Refuse existing inputs instead of replacing an authored example.
await copyFile(new URL(`${name}.puml`, import.meta.url), resolve(output, `${name}.puml`));
if (name === 'library-c4') {
  await copyFile(new URL('loan-contract.json', import.meta.url), resolve(output, 'loan-contract.json'));
}
const drawSkill = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
await copyFile(new URL('assets/locus-map.puml', drawSkill), resolve(output, 'locus-map.puml'));
console.log(output);
