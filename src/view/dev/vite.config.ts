import { defineConfig } from 'vite'
// the test page of the picture, not part of the game:
// npx vite build src/view/dev --config src/view/dev/vite.config.ts --outDir /tmp/view-dist --emptyOutDir
export default defineConfig({ base: './', publicDir: '../../../public', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0, rollupOptions: { input: { index: 'src/view/dev/index.html', surface: 'src/view/dev/surface.html' } } } })
