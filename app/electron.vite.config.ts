import { resolve } from 'node:path'
import { copyFileSync, mkdirSync } from 'node:fs'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// The Copilot SDK sidecar runs under SYSTEM Node (not Electron), so it is not
// part of the Vite bundle. Copy it next to the built main entry (out/main) so
// it is present in both dev and packaged builds.
function copyCopilotHost() {
  return {
    name: 'copy-copilot-host',
    closeBundle(): void {
      const destDir = resolve('out/main')
      mkdirSync(destDir, { recursive: true })
      copyFileSync(resolve('src/main/copilot-host.mjs'), resolve(destDir, 'copilot-host.mjs'))
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), copyCopilotHost()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()]
  }
})
