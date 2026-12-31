import { defineConfig } from 'vite'
// relative paths: the game runs from any folder of any web server
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 } })
