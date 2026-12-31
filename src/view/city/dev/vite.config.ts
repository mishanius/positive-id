import { defineConfig } from 'vite'
// the test page of ground and buildings, not part of the game:
// npx vite build src/view/city/dev --config src/view/city/dev/vite.config.ts --outDir /tmp/city-dist --emptyOutDir
export default defineConfig({ base: './', publicDir: false, build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 } })
