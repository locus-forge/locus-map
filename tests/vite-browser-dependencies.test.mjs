import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { BROWSER_DEPENDENCIES } from '../scripts/vite-browser-dependencies.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('explicit Vite dependencies exactly match imports reachable from every browser entry', async () => {
  const htmlEntries = execFileSync('git', ['ls-files', '-z', '--', '*.html'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.ok(htmlEntries.includes('index.html'));
  const dependencies = new Set();
  await build({
    absWorkingDir: root,
    entryPoints: [...htmlEntries, 'src/authoring/browserBuildClient.js'],
    bundle: true, write: false, outdir: 'unused-browser-import-scan', format: 'esm', logLevel: 'silent',
    loader: { '.svg': 'file' },
    plugins: [{
      name: 'browser-import-inventory',
      setup(build) {
        build.onLoad({ filter: /\.html$/ }, async ({ path }) => {
          const html = await readFile(path, 'utf8'), modules = [];
          for (const [, attributes, contents] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/giu)) {
            const attrs = Object.fromEntries([...attributes.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gu)]
              .map(([, key, double, single, unquoted]) => [key.toLowerCase(), double ?? single ?? unquoted ?? '']));
            if (attrs.type !== 'module') continue;
            modules.push(attrs.src ? `import ${JSON.stringify(attrs.src)};` : contents);
          }
          return { contents: modules.join('\n'), loader: 'js', resolveDir: dirname(path) };
        });
        build.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return;
          if (/\.css(?:\?|$)/u.test(args.path)) return { external: true };
          if (args.path.startsWith('/')) return { path: resolve(root, `.${args.path}`) };
          if (args.path.startsWith('.')) return;
          dependencies.add(args.path);
          return { external: true };
        });
      },
    }],
  });
  const missing = [...dependencies].filter(name => !BROWSER_DEPENDENCIES.includes(name)).sort();
  const extra = BROWSER_DEPENDENCIES.filter(name => !dependencies.has(name)).sort();
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, `Update BROWSER_DEPENDENCIES: missing ${missing.join(', ') || '(none)'}; extra ${extra.join(', ') || '(none)'}`);
  assert.equal(new Set(BROWSER_DEPENDENCIES).size, BROWSER_DEPENDENCIES.length, 'Duplicate optimized dependency');
});
