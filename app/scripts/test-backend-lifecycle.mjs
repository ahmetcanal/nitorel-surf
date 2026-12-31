import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'

// Load the actual manager source without requiring the bundled workspace utilities.
const source = await readFile(new URL('../src/main/surfBackend.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
})
const require = createRequire(import.meta.url)
const module = { exports: {} }
const scopedRequire = (name) => name === '@deta/utils'
  ? { isWindows: () => process.platform === 'win32' }
  : require(name)
vm.runInThisContext('(function(require, module, exports) {' + outputText + '\n})')(
  scopedRequire, module, module.exports
)
const { SurfBackendServerManager } = module.exports

function manager(source, binary = process.execPath) {
  const server = new SurfBackendServerManager(binary, ['-e', source])
  // Use real disposable child processes; never invoke the legacy name-based cleanup.
  server.killExistingProcess = () => {}
  server.on('error', () => {})
  server.restartDelay = 30
  server.startTimeout = 1500
  return server
}

test('stop cancels a queued restart even after the child has exited', async () => {
  const server = manager('process.exit(1)')
  let starts = 0
  server.on('start', () => starts++)
  try {
    const closed = once(server, 'close')
    server.start()
    await assert.rejects(server.waitForStart())
    await closed
    server.stop()
    await sleep(100)
    assert.equal(starts, 1)
    assert.equal(server.isHealthy, false)
  } finally { server.stop() }
})

test('restart ignores the previous child close and clears the previous startup timer', async () => {
  const server = manager('setTimeout(() => console.log("NITOREL_BACKEND_READY_V1"), 100); setInterval(() => {}, 1000)')
  try {
    server.startTimeout = 50
    server.start()
    const first = server.waitForStart()
    server.startTimeout = 1500
    server.restart()
    await assert.rejects(first, /stopped/)
    await server.waitForStart()
    assert.equal(server.isHealthy, true)
    await sleep(100)
    assert.equal(server.isHealthy, true)
    server.stop()
    assert.equal(server.isHealthy, false)
  } finally { server.stop() }
})

test('spawn failure clears the current child and permits a bounded retry', async () => {
  const server = manager('', '/nonexistent-nitorel-test-binary')
  try {
    const retry = new Promise(resolve => {
      let starts = 0
      server.on('start', () => { if (++starts === 2) resolve() })
    })
    server.start()
    await assert.rejects(server.waitForStart(), /ENOENT/)
    await Promise.race([retry, sleep(1000).then(() => { throw new Error('retry not observed') })])
  } finally { server.stop() }
})


test('only the complete versioned readiness line marks the backend ready', async () => {
  const server = manager(`
    console.log('unhealthy')
    console.log('log mentions NITOREL_BACKEND_READY_V1')
    process.stdout.write('NITOREL_BACKEND_')
    setTimeout(() => {
      process.stdout.write('READY_V1\\nNITOREL_BACKEND_READY_V1\\n')
    }, 50)
    setInterval(() => {}, 1000)
  `)
  const states = []
  let ready = 0
  server.on('ready', () => ready++)
  server.on('stdout', (line) => states.push([line, server.isHealthy]))
  try {
    server.start()
    await server.waitForStart()
    await sleep(50)
    assert.deepEqual(states, [
      ['unhealthy', false],
      ['log mentions NITOREL_BACKEND_READY_V1', false],
      ['NITOREL_BACKEND_READY_V1', true],
      ['NITOREL_BACKEND_READY_V1', true]
    ])
    assert.equal(ready, 1)
  } finally { server.stop() }
})

test('the backend stops itself when the app that started it is gone', async () => {
  // Electron already quits through will-quit (which stops the backend) on SIGTERM, SIGINT and
  // SIGHUP. A killed or crashed app never runs will-quit, so the backend watches its parent.
  const rust = await readFile(new URL('../../packages/backend-server/src/main.rs', import.meta.url), 'utf8')
  assert.match(rust, /#\[cfg\(unix\)\]\s*fn exit_when_parent_exits\(\)/)
  assert.match(rust, /std::os::unix::process::parent_id\(\) != parent/)
  assert.match(rust, /std::process::exit\(0\)/)
  assert.match(rust, /exit_when_parent_exits\(\);\s*\n\s*\/\/ Machine-readable readiness/)
})

test('the backend folder exists before the first start on a new profile', async () => {
  const main = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  const setup = main.slice(main.indexOf('const setupBackendServer ='), main.indexOf('const initializeApp ='))
  const created = setup.indexOf('mkdirSync(backendRootPath, { recursive: true })')
  const started = setup.indexOf('surfBackendManager.start()')
  assert.ok(created !== -1 && started !== -1)
  assert.ok(created < started)
})
