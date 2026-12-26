import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  build: {
    assetsDir: '',
    target: 'chrome76',
    lib: {
      entry: 'src/app.tsx',
      name: 'BlackPearl',
      formats: ['iife'],
      fileName: () => 'tv.js',
      cssFileName: 'tv'
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
    cssTarget: 'chrome76'
  }
});
