import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    // the Path of Building engine and the skill videos run in their own processes, from their own entry files
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), pobWorker: resolve('src/main/pob/worker.ts'), skillVideo: resolve('src/main/skills/videoWorker.ts') } } }
  },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: { plugins: [react()] }
})
