import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  build: { outDir: 'tests/viewer/.build', emptyOutDir: true, rollupOptions: { input: fileURLToPath(new URL('./browser.html', import.meta.url)) } },
});
