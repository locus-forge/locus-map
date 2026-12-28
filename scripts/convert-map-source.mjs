#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseDiagramSourceText } from '../src/authoring/diagramSource.js';
import { parsePlantumlSource } from '../src/authoring/plantumlSource.js';
import { printPlantumlSource } from '../src/authoring/printPlantumlSource.js';

try {
  const { values } = parseArgs({ options: { source: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } } });
  if (values.help) console.log(`Usage: node scripts/convert-map-source.mjs --source diagram.map.json --out NEW.puml
       node scripts/convert-map-source.mjs --source diagram.puml --out NEW.map.json
Both directions require PlantUML support (check locus-map doctor).
The output must not exist. Includes are never read or evaluated.`);
  else {
    if (!values.source || !values.out) throw new Error('--source and --out are required.');
    const sourcePath = resolve(values.source), outputPath = resolve(values.out);
    const isPlantuml = extname(sourcePath).toLowerCase() === '.puml';
    if (isPlantuml ? !outputPath.endsWith('.map.json') : !sourcePath.endsWith('.map.json') || !outputPath.endsWith('.puml')) {
      throw new Error('Convert between .puml and .map.json files.');
    }
    const text = await readFile(sourcePath, 'utf8');
    let result;
    if (isPlantuml) {
      const imported = parsePlantumlSource(text, { sourcePath });
      for (const row of imported.diagnostics) console.error(row.sourcePath + ':' + row.line + ':' + row.column + ' ' + row.code + ': ' + row.message);
      result = JSON.stringify(imported.source, null, 2) + '\n';
    } else result = printPlantumlSource(parseDiagramSourceText(text));
    await writeFile(outputPath, result, { flag: 'wx' });
    console.log(outputPath);
  }
} catch (error) {
  console.error('convert-map-source: ' + (error.code ?? 'CONVERSION_FAILED') + ': ' + error.message);
  for (const row of error.diagnostics ?? []) console.error((row.sourcePath === undefined ? row.path || '/' : row.sourcePath + ':' + row.line + ':' + row.column)
    + ' ' + row.code + ': ' + row.message);
  process.exitCode = 2;
}
