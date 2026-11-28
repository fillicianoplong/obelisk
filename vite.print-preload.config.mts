import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    outDir: path.join(rootDir, 'dist/preload'),
    emptyOutDir: false,
    sourcemap: true,
    minify: false,
    lib: {
      entry: path.join(rootDir, 'src/preload/print.ts'),
      formats: ['cjs'],
      fileName: () => 'print.js',
    },
    rollupOptions: {
      external: ['electron'],
    },
  },
});