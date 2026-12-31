import { defineConfig } from 'vite'
// npx vite build tools/pack/test --config tools/pack/test/vite.config.ts --outDir /tmp/blocks-dist --emptyOutDir, then python3 tools/pack/test/make.py /tmp/blocks-dist/blocks
export default defineConfig({ base: './', publicDir: false, build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 } })
