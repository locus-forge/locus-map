#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixturePath = 'tests/workflow/compact-native.test.mjs';
const source = await readFile(join(root, fixturePath), 'utf8');
const configuration = await readFile(join(root, '.gitleaks.toml'), 'utf8');
const publicPattern = configuration.split('\n').find(line => line.startsWith("regexes = ['''^A[I]za"));
if (!publicPattern) throw new Error('The reviewed upstream Firebase identifier exception is missing.');
const publicIdentifier = publicPattern.split("'''")[1].slice(1, -1).replace('[I]', 'I').replaceAll('\\-', '-');
assert(/^AIza[0-9A-Za-z_-]{35}$/u.test(publicIdentifier), 'The public identifier exception must remain a single literal value.');
const temporary = await mkdtemp(join(tmpdir(), 'locus-map-secret-controls-'));
try {
  for (const [rule, pattern, knownLine, allowedPath] of [
    ['curl-auth-header', /(Bearer\s+)([^\s'"`]+)/iu, undefined, fixturePath],
    ['generic-api-key', /((?:api[_-]?key)\s*=\s*)([^\s'"`]+)/iu, undefined, fixturePath],
    ['gcp-api-key', /(AIza)([0-9A-Za-z_-]{35})/u, `const clientId = "${publicIdentifier}";`, 'dist/assets/renderer.js'],
    ['generic-api-key', /(AIza)([0-9A-Za-z_-]{35})/u, `const apiKey = "${publicIdentifier}";`, 'dist/assets/renderer.js'],
  ]) {
    const line = knownLine ?? source.split('\n').find(value => pattern.test(value));
    if (!line) throw new Error(`No current redaction fixture for ${rule}.`);
    // A random string can miss the detector. Change one character of a value
    // the same rule must already flag outside its allowed path.
    const changed = line.replace(pattern, match => match.slice(0, -1) + (match.endsWith('0') ? '1' : '0'));
    for (const [name, content, path, expected] of [
      ['known-in-fixture', line, allowedPath, false],
      ['new-in-fixture', changed, allowedPath, true],
      ['known-outside-fixture', line, 'probe.mjs', true],
    ]) {
      const directory = join(temporary, rule + '-' + (knownLine ? 'public-' : '') + name), file = join(directory, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content + '\n');
      const report = join(temporary, rule + '-' + name + '.json');
      // Isolate each rule so overlapping default rules cannot suppress its diagnostic.
      const scan = spawnSync('gitleaks', ['dir', '--redact', '--no-banner', '--enable-rule', rule, '--config', join(root, '.gitleaks.toml'),
        '--report-format', 'json', '--report-path', report, '.'], { cwd: directory, encoding: 'utf8', timeout: 30000 });
      if (scan.error) throw scan.error;
      if (![0, 1].includes(scan.status)) throw new Error(`Gitleaks control failed to run (${scan.status}).`);
      const findings = JSON.parse(await readFile(report, 'utf8'));
      assert.equal(findings.some(finding => finding.RuleID === rule), expected, `${rule}: ${name}`);
      console.log(`${rule}: ${name} passed`);
    }
  }
} finally { await rm(temporary, { recursive: true, force: true }); }
