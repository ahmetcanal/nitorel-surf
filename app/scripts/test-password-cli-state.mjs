import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  classifyOnePasswordError,
  externalCliStateMessage,
  parseBitwardenStatus
} from '../src/main/passwordCliPolicy.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

// The bridge imports sibling modules without extensions (bundler style); load it as CommonJS.
async function loadBridge() {
  const { createRequire } = await import('node:module')
  const vm = await import('node:vm')
  const ts = (await import('typescript')).default
  const mainDir = new URL('../src/main/', import.meta.url)
  const { outputText } = ts.transpileModule(read('../src/main/passwordCliBridge.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const require = createRequire(import.meta.url)
  const scopedRequire = (name) =>
    name.startsWith('./') ? require(new URL(`${name.slice(2)}.ts`, mainDir).pathname) : require(name)
  const module = { exports: {} }
  vm.runInThisContext('(function(require, module, exports) {' + outputText + '\n})')(
    scopedRequire,
    module,
    module.exports
  )
  return module.exports
}

test('bw status is read as unlocked, locked or signed out', () => {
  assert.equal(parseBitwardenStatus('{"serverUrl":null,"status":"unlocked"}'), 'unlocked')
  assert.equal(parseBitwardenStatus('{"status":"locked"}'), 'locked')
  assert.equal(parseBitwardenStatus('{"status":"unauthenticated"}'), 'signed-out')
  assert.equal(parseBitwardenStatus('? Master password:'), 'unknown')
  assert.equal(parseBitwardenStatus('null'), 'unknown')
})

test('op errors are classified without guessing', () => {
  assert.equal(classifyOnePasswordError('[ERROR] You are not currently signed in.'), 'signed-out')
  assert.equal(classifyOnePasswordError('authorization prompt dismissed'), 'locked')
  assert.equal(classifyOnePasswordError('network down'), 'unknown')
  assert.equal(classifyOnePasswordError(undefined), 'unknown')
})

test('the user gets a reason instead of a silent empty list', () => {
  assert.equal(externalCliStateMessage('off', 'locked'), null)
  assert.equal(externalCliStateMessage('bw', 'unlocked'), null)
  assert.match(externalCliStateMessage('bw', 'locked'), /bw unlock/)
  assert.match(externalCliStateMessage('bw', 'signed-out'), /bw login/)
  assert.match(externalCliStateMessage('op', 'signed-out'), /op signin/)
  assert.match(externalCliStateMessage('op', 'missing'), /bulunamadı/)
  assert.match(externalCliStateMessage('bw', 'unknown'), /okunamadı/)
})

test('a locked Bitwarden vault is reported and never listed (fake bw on PATH)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-bw-'))
  const log = join(dir, 'calls.log')
  const bw = join(dir, 'bw')
  writeFileSync(
    bw,
    `#!/bin/sh\necho "$*" >> "${log}"\nif [ "$1" = "status" ]; then echo '{"status":"locked"}'; exit 0; fi\necho '[]'\n`
  )
  chmodSync(bw, 0o755)
  const oldPath = process.env.PATH
  process.env.PATH = `${dir}:${oldPath}`
  try {
    const { lookupExternalCliCredentials, getExternalCliState } = await loadBridge()
    assert.deepEqual(await lookupExternalCliCredentials('bw', 'https://example.com/login'), {
      state: 'locked',
      items: []
    })
    assert.equal(await getExternalCliState('bw'), 'locked')
    assert.equal(await getExternalCliState('off'), 'off')
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    assert.ok(calls.every((c) => c === 'status'), `bw list must not run on a locked vault: ${calls}`)
  } finally {
    process.env.PATH = oldPath
  }
})

function withFakeCli(name, script) {
  const dir = mkdtempSync(join(tmpdir(), `fake-${name}-`))
  const bin = join(dir, name)
  writeFileSync(bin, `#!/bin/sh\n${script}\n`)
  chmodSync(bin, 0o755)
  const oldPath = process.env.PATH
  process.env.PATH = `${dir}:${oldPath}`
  return () => (process.env.PATH = oldPath)
}

test('a signed-out 1Password CLI is reported, matching logins are read when signed in', async () => {
  const { lookupExternalCliCredentials } = await loadBridge()
  let restore = withFakeCli('op', 'echo "[ERROR] You are not currently signed in." >&2; exit 1')
  try {
    assert.deepEqual(await lookupExternalCliCredentials('op', 'https://example.com/'), {
      state: 'signed-out',
      items: []
    })
  } finally {
    restore()
  }
  const list = JSON.stringify([
    { id: 'a1', urls: [{ href: 'https://example.com/login' }] },
    { id: 'b2', urls: [{ href: 'https://other.example/' }] }
  ])
  const item = JSON.stringify({
    id: 'a1',
    title: 'Example',
    urls: [{ href: 'https://example.com/' }],
    fields: [
      { purpose: 'USERNAME', value: 'ayse' },
      { purpose: 'PASSWORD', value: 'not-a-real-secret' }
    ]
  })
  restore = withFakeCli(
    'op',
    `if [ "$2" = "list" ]; then echo '${list}'; else echo '${item}'; fi`
  )
  try {
    const result = await lookupExternalCliCredentials('op', 'https://example.com/')
    assert.equal(result.state, 'unlocked')
    assert.deepEqual(
      result.items.map((i) => [i.id, i.username]),
      [['op:a1', 'ayse']]
    )
  } finally {
    restore()
  }
})

test('autofill explains an empty CLI result and the settings page shows the state', () => {
  const controller = read('../src/main/passwordAutofillController.ts')
  assert.match(controller, /if \(cliMatches\.length === 0\) explainExternalCliState\(mainWin\)/)
  assert.match(controller, /if \(state === 'unlocked'\) \{\s*cliLookupCache\.set/)
  assert.match(controller, /cliMessage: externalCliStateMessage\(provider, cliState\)/)
  const settings = read('../src/renderer/Settings/components/PasswordsAndMigrationSettings.svelte')
  assert.match(settings, /\{#if status\.cliMessage\}/)
})
