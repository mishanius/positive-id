import { defineConfig } from 'vite'
// relative paths: the game runs from any folder of any web server; one program file: a phone waits a third of a second for every answer
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0, rollupOptions: { output: { inlineDynamicImports: true } } },
})
