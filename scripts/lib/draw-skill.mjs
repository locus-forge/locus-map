import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Resolve guides from Draw's package export, including when npm hoists Draw above Map.
export async function inspectDrawSkill(skill) {
  const entry = new URL(skill);
  const index = new URL('references/index.md', entry);
  const jsGuide = new URL('references/diagrams-js/authoring.md', entry);
  for (const file of [entry, index, jsGuide]) {
    let info;
    try {
      info = await stat(file);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        throw new Error(`Expected a Draw skill file at ${fileURLToPath(file)}.`, { cause: error });
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new Error(`Expected a Draw skill file at ${fileURLToPath(file)}.`);
    }
  }
  return { entry, index, jsGuide };
}
