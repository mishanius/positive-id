import { defineConfig } from 'vite'
// npx vite build tools/models/viewer --config tools/models/viewer/vite.config.ts --outDir /tmp/models-dist --emptyOutDir
export default defineConfig({ base: './', publicDir: '../../../public', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 } })
