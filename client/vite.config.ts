import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // so it also works under a path, such as /office/
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { chunkSizeWarningLimit: 1500 }, // Three.js and LiveKit are most of it
})
