import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  emptyContactProfile,
  hasContactProfileData,
  sanitizeContactProfile
} from '../src/main/contactProfilePolicy.ts'
import {
  classifyContactField,
  pickLoginFieldIndices,
  resolveContactFieldValue
} from '../src/preload/helpers/autofillDomPolicy.ts'
import {
  SPLIT_LAYOUT_STORAGE_KEY,
  SPLIT_RATIO_STORAGE_KEY,
  loadSplitViewState,
  reconcileSplitState,
  saveSplitViewState
} from '../src/renderer/Core/stores/splitViewModel.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  }
}

function field(overrides) {
  return {
    type: 'text',
    name: '',
    id: '',
    autocomplete: '',
    placeholder: '',
    ariaLabel: '',
    value: '',
    disabled: false,
    readOnly: false,
    visible: true,
    ...overrides
  }
}

test('pickLoginFieldIndices selects visible username and password fields accurately', () => {
  const fields = [
    field({ type: 'hidden', name: 'csrf', visible: false }),
    field({ type: 'email', name: 'email', autocomplete: 'username' }),
    field({ type: 'password', name: 'password', autocomplete: 'current-password', value: 'abc' })
  ]
  assert.deepEqual(pickLoginFieldIndices(fields, false), { usernameIndex: 1, passwordIndex: 2 })
  assert.deepEqual(pickLoginFieldIndices(fields, true), { usernameIndex: 1, passwordIndex: 2 })

  const emptyPw = [
    field({ type: 'text', name: 'user' }),
    field({ type: 'password', name: 'pass', value: '' })
  ]
  assert.deepEqual(pickLoginFieldIndices(emptyPw, true), { usernameIndex: -1, passwordIndex: -1 })
  assert.deepEqual(pickLoginFieldIndices(emptyPw, false), { usernameIndex: 0, passwordIndex: 1 })
})

test('contact profile sanitizes input, maps fields, and strictly ignores credit card / OTP / password inputs', () => {
  const profile = sanitizeContactProfile({
    fullName: 'Ahmet Canal\x00',
    email: 'ahmet@nitorel.com',
    phone: '+90 555 000 00 00',
    address: 'Atatürk Cad. No:10',
    city: 'İstanbul',
    postalCode: '34000',
    country: 'Türkiye'
  })
  assert.equal(hasContactProfileData(profile), true)
  assert.equal(hasContactProfileData(emptyContactProfile()), false)
  assert.equal(profile.fullName, 'Ahmet Canal')

  assert.equal(classifyContactField(field({ type: 'email', name: 'email' })), 'email')
  assert.equal(classifyContactField(field({ autocomplete: 'given-name' })), 'givenName')
  assert.equal(classifyContactField(field({ autocomplete: 'family-name' })), 'familyName')
  assert.equal(classifyContactField(field({ autocomplete: 'street-address' })), 'address')
  assert.equal(classifyContactField(field({ autocomplete: 'postal-code' })), 'postalCode')

  assert.equal(resolveContactFieldValue('givenName', profile), 'Ahmet')
  assert.equal(resolveContactFieldValue('familyName', profile), 'Canal')
  assert.equal(resolveContactFieldValue('email', profile), 'ahmet@nitorel.com')

  // Payment / card / OTP / password fields must NEVER be classified for contact autofill
  assert.equal(classifyContactField(field({ autocomplete: 'cc-number', name: 'card' })), null)
  assert.equal(classifyContactField(field({ autocomplete: 'cc-csc', name: 'cvv' })), null)
  assert.equal(classifyContactField(field({ autocomplete: 'one-time-code', name: 'otp' })), null)
  assert.equal(classifyContactField(field({ type: 'password', name: 'password' })), null)
})

test('Split View layout persists and reconciles losslessly across restarts', () => {
  const storage = createMemoryStorage()
  saveSplitViewState(
    { secondaryTabId: 'tab-2', extraTabIds: ['tab-3'], ratio: 62.5 },
    storage
  )
  assert.ok(storage.getItem(SPLIT_LAYOUT_STORAGE_KEY))
  assert.equal(storage.getItem(SPLIT_RATIO_STORAGE_KEY), '62.5')

  const restored = loadSplitViewState(storage)
  assert.deepEqual(restored, {
    secondaryTabId: 'tab-2',
    extraTabIds: ['tab-3'],
    ratio: 62.5
  })

  // Reconciling against restored tabs keeps valid split panes and prunes only missing tabs
  const reconciled = reconcileSplitState(restored, ['tab-1', 'tab-2', 'tab-3'], 'tab-1')
  assert.deepEqual(reconciled, {
    secondaryTabId: 'tab-2',
    extraTabIds: ['tab-3'],
    ratio: 62.5
  })

  const afterClose = reconcileSplitState(restored, ['tab-1', 'tab-2'], 'tab-1')
  assert.deepEqual(afterClose, {
    secondaryTabId: 'tab-2',
    ratio: 62.5
  })
})

test('session durability guards prevent pre-hydration wiping of workspace maps and Split View', () => {
  const tabsSrc = read('../../packages/services/src/lib/tabs/tabs.svelte.ts')
  assert.match(tabsSrc, /hydrated = \$state<boolean>\(false\)/)
  assert.match(tabsSrc, /this\.ready = this\.init\(\)/)
  assert.match(tabsSrc, /nitorel-active-tab-v1/)

  const coreSrc = read('../src/renderer/Core/Core.svelte')
  assert.match(coreSrc, /if \(!tabsService\.hydrated\) return[\s\S]*pruneWorkspacesClosedTabs/)
  assert.match(coreSrc, /reconcileSplitView\(currentIds/)
})

test('Settings unifies HTML bookmarks and CSV passwords in one Başka tarayıcıdan aktar card', () => {
  const migrationSrc = read('../src/renderer/Settings/components/PasswordsAndMigrationSettings.svelte')
  assert.match(migrationSrc, /Başka tarayıcıdan aktar/)
  assert.match(migrationSrc, /browserMigrationImportBookmarksHtml/)
  assert.match(migrationSrc, /passwordVaultImportCsv/)
  assert.match(migrationSrc, /passwordVaultExportEncrypted/)
  assert.match(migrationSrc, /Yerel İletişim Profili/)
  assert.match(migrationSrc, /kredi kartı bilgisi kapsam dışıdır/i)
})
