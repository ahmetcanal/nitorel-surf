import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  classifyOnePasswordError,
  externalCliStateMessage,
  parseBitwardenStatus,
  parseOnePasswordAccounts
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

test('1Password settings never claim "signed out" when desktop integration may be on', () => {
  // `op whoami` fails under app integration even though `op item list` would work.
  assert.equal(parseOnePasswordAccounts('[]'), 'signed-out')
  assert.equal(parseOnePasswordAccounts('[{"url":"my.1password.com","email":"x"}]'), 'unchecked')
  assert.equal(parseOnePasswordAccounts('not json'), 'unchecked')
  assert.equal(externalCliStateMessage('op', 'unchecked'), null)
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

test('the autofill popover and the settings page show the reason', () => {
  const controller = read('../src/main/passwordAutofillController.ts')
  // The reason travels with the popover's own data (no event nobody listens to).
  assert.match(controller, /message: items\.length \? null : externalCliStateMessage\(provider, state\)/)
  assert.match(controller, /encryptionAvailable: status\.encryptionAvailable,\s*cliMessage\s*\}/)
  assert.doesNotMatch(controller, /explainExternalCliState|lastExternalCliState/)
  assert.match(controller, /if \(state === 'unlocked'\) \{\s*cliLookupCache\.set/)
  assert.match(controller, /cliMessage: externalCliStateMessage\(provider, cliState\)/)
  const popover = read('../src/renderer/Core/components/NavigationBar/PasswordAutofillModal.svelte')
  assert.match(popover, /cliMessage = info\.cliMessage \?\? null/)
  assert.match(popover, /\{#if cliMessage\}/)
  // Only the newest read writes, and a failed read never shows the HTTPS-only note.
  assert.match(popover, /const seq = \+\+refreshSeq[\s\S]*?if \(seq !== refreshSeq\) return\s*origin = info\.origin/)
  assert.match(popover, /catch \{\s*if \(seq !== refreshSeq\) return/)
  assert.match(popover, /finally \{\s*if \(seq === refreshSeq\) loading = false/)
  assert.match(popover, /\{:else if readFailed\}[\s\S]*?\{:else if !origin\}/)
  // A failed read clears the earlier page's entries and CLI warning.
  assert.match(popover, /catch \{[\s\S]*?entries = \[\][\s\S]*?cliMessage = null[\s\S]*?errorMsg = /)
  const settings = read('../src/renderer/Settings/components/PasswordsAndMigrationSettings.svelte')
  assert.match(settings, /\{#if status\.cliMessage\}/)
  // An older, slower status read must not overwrite the newer one.
  assert.match(settings, /const seq = \+\+refreshSeq[\s\S]*if \(seq !== refreshSeq\) return\s*status = s/)
  // Only the newest refresh ends the loading state.
  assert.match(settings, /finally \{[\s\S]*?if \(seq === refreshSeq\) loading = false/)
})

test('1Password state comes from the account list, not op whoami (fake op on PATH)', async () => {
  const restore = withFakeCli(
    'op',
    `if [ "$1" = "account" ]; then echo '[{"url":"my.1password.com"}]'; exit 0; fi\necho "unexpected $*" >&2; exit 9`
  )
  try {
    const { getExternalCliState } = await loadBridge()
    assert.equal(await getExternalCliState('op'), 'unchecked')
  } finally {
    restore()
  }
  const bridge = read('../src/main/passwordCliBridge.ts')
  assert.doesNotMatch(bridge, /'whoami'/)
})
