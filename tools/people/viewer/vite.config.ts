import { defineConfig } from 'vite'
// the test page of the people, not part of the game:
// npx vite build tools/people/viewer --config tools/people/viewer/vite.config.ts --outDir /tmp/people-dist --emptyOutDir
export default defineConfig({ base: './', publicDir: '../../../public', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 } })
