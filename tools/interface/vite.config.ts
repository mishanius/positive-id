import { defineConfig } from 'vite'
// builds only the bench of the interface: npx vite build --config tools/interface/vite.config.ts --outDir /tmp/bench
export default defineConfig({ base: './', build: { target: 'es2022', assetsInlineLimit: 0, rollupOptions: { input: 'src/ui/dev.html' } } })
