import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  MAX_WEBAUTHN_ACCOUNTS,
  buildWebAuthnAccountDialogPlan,
  formatWebAuthnAccountLabel,
  resolveWebAuthnDialogResponse,
  sanitizeWebAuthnText
} from '../src/main/webAuthnAccountPolicy.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('sanitizes control characters, collapses whitespace, and truncates long WebAuthn labels', () => {
  assert.equal(sanitizeWebAuthnText('  alice\r\n\t@example.com  ', 80), 'alice @example.com')
  assert.equal(sanitizeWebAuthnText('\u0000\u001f', 80), '')
  assert.equal(sanitizeWebAuthnText('a'.repeat(100), 10), 'aaaaaaaaa…')
})

test('formats passkey account labels cleanly with deduplicated display/user names', () => {
  assert.equal(
    formatWebAuthnAccountLabel({ displayName: 'Ada Lovelace', name: 'ada@example.com' }, 0),
    'Ada Lovelace (ada@example.com)'
  )
  assert.equal(
    formatWebAuthnAccountLabel({ displayName: 'ada@example.com', name: 'ADA@example.com' }, 0),
    'ada@example.com'
  )
  assert.equal(formatWebAuthnAccountLabel({ name: 'work-key' }, 1), 'work-key')
  assert.equal(formatWebAuthnAccountLabel({}, 2), 'Geçiş anahtarı #3')
})

test('cancels cleanly when no valid credential IDs exist', () => {
  assert.deepEqual(buildWebAuthnAccountDialogPlan({ relyingPartyId: 'github.com', accounts: [] }), {
    kind: 'cancel'
  })
  assert.deepEqual(
    buildWebAuthnAccountDialogPlan({
      relyingPartyId: 'github.com',
      accounts: [{ credentialId: '   ' }, { credentialId: null }]
    }),
    { kind: 'cancel' }
  )
})

test('builds deterministic chooser plan, deduplicates credentialIds, and resolves button responses', () => {
  const plan = buildWebAuthnAccountDialogPlan({
    relyingPartyId: 'github.com',
    accounts: [
      { credentialId: 'cred-1', displayName: 'Ahmet', name: 'ahmet@example.com' },
      { credentialId: 'cred-1', displayName: 'Duplicate', name: 'dup@example.com' },
      { credentialId: 'cred-2', name: 'work@example.com' }
    ]
  })

  assert.equal(plan.kind, 'prompt')
  if (plan.kind !== 'prompt') return
  assert.equal(plan.cancelId, 0)
  assert.equal(plan.defaultId, 1)
  assert.deepEqual(plan.buttons, ['Vazgeç', 'Ahmet (ahmet@example.com)', 'work@example.com'])
  assert.deepEqual(plan.credentialIds, ['cred-1', 'cred-2'])
  assert.equal(plan.truncatedCount, 0)

  assert.equal(resolveWebAuthnDialogResponse(plan, 0), null)
  assert.equal(resolveWebAuthnDialogResponse(plan, -1), null)
  assert.equal(resolveWebAuthnDialogResponse(plan, 1), 'cred-1')
  assert.equal(resolveWebAuthnDialogResponse(plan, 2), 'cred-2')
  assert.equal(resolveWebAuthnDialogResponse(plan, 3), null)
})

test('caps displayed accounts at MAX_WEBAUTHN_ACCOUNTS and notes hidden count', () => {
  const accounts = Array.from({ length: MAX_WEBAUTHN_ACCOUNTS + 3 }, (_, idx) => ({
    credentialId: `cred-${idx}`,
    name: `user-${idx}@example.com`
  }))
  const plan = buildWebAuthnAccountDialogPlan({ relyingPartyId: 'webauthn.io', accounts })
  assert.equal(plan.kind, 'prompt')
  if (plan.kind !== 'prompt') return
  assert.equal(plan.credentialIds.length, MAX_WEBAUTHN_ACCOUNTS)
  assert.equal(plan.buttons.length, MAX_WEBAUTHN_ACCOUNTS + 1)
  assert.equal(plan.truncatedCount, 3)
  assert.match(plan.detail, /3 ek kayıt gizlendi/)
})

test('permissionHandler wires select-webauthn-account chooser for browser sessions', () => {
  const permSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/permissionHandler.ts'), 'utf8')
  const selectorSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/main/webAuthnAccountSelector.ts'),
    'utf8'
  )
  assert.match(permSrc, /attachWebAuthnAccountSelector\(session\)/)
  assert.match(selectorSrc, /targetSession\.on\('select-webauthn-account'/)
  assert.match(selectorSrc, /WeakSet/)
})
