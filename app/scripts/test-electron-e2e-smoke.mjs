// Runs a real Electron 42 process with an isolated temp userData dir to verify
// address-bar input selection, copy, and paste end-to-end.
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)

test('real Electron 42 runtime verifies input selection, copy, and paste', async (t) => {
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    t.skip('No DISPLAY/WAYLAND_DISPLAY available for Electron E2E smoke test')
    return
  }

  let electron
  try {
    electron = require('electron')
  } catch {
    t.skip('Electron binary not installed')
    return
  }
  if (typeof electron !== 'string') {
    t.skip('Electron binary path unavailable')
    return
  }

  const root = await mkdtemp(join(tmpdir(), 'nitorel-e2e-smoke-'))
  const worker = fileURLToPath(new URL('./electron-e2e-smoke-worker.cjs', import.meta.url))
  try {
    await new Promise((resolve, reject) => {
      const env = { ...process.env, NITOREL_E2E_SMOKE: '1' }
      delete env.ELECTRON_RUN_AS_NODE
      const child = spawn(electron, [`--user-data-dir=${join(root, 'user-data')}`, worker], {
        env,
        stdio: 'inherit'
      })
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        reject(new Error('Electron E2E smoke timed out'))
      }, 45000)
      child.once('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.once('exit', (code, signal) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`Electron E2E smoke failed: ${code ?? signal}`))
      })
    })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 })
  }
})
