#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { checkInstalledDraw } from '../src/authoring/runtimeIdentity.mjs';

try {
  const { claimLevel, status, declaredRevision, installedRevision, declaredVersion, installedVersion } = await checkInstalledDraw(
    fileURLToPath(new URL('../', import.meta.url)), { localDraw: process.env.LOCUS_MAP_LOCAL_DRAW === '1' });
  const installed = installedRevision ?? installedVersion;
  console.log(`check-installed-draw: ${claimLevel}: ${status}; declared ${declaredRevision ?? declaredVersion}${installed ? `; installed ${installed}` : ''}.`);
} catch (error) {
  console.error(`check-installed-draw: ${error.code ?? 'RUNTIME_LIBRARY_UNAVAILABLE'}: ${error.message}`);
  process.exitCode = 2;
}
