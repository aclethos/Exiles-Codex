import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    // the Path of Building engine runs in its own process, from its own entry file
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), pobWorker: resolve('src/main/pob/worker.ts') } } }
  },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: { plugins: [react()] }
})
