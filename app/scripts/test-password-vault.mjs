import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  decryptVaultExport,
  defaultPasswordVaultSnapshot,
  deletePasswordEntry,
  encryptVaultExport,
  findEntriesForOrigin,
  generateStrongPassword,
  isExactOriginMatch,
  markPasswordUsed,
  mergeImportedPasswords,
  normalizeVaultOrigin,
  parsePasswordsCsv,
  toPublicEntry,
  upsertPasswordEntry
} from '../src/main/passwordVaultPolicy.ts'
import {
  normalizeCliProvider,
  parseBitwardenCliItems,
  parseOnePasswordItemDetail,
  selectOnePasswordMatchingIds
} from '../src/main/passwordCliPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('normalizeVaultOrigin strictly requires HTTPS and prevents subdomain or port bleed', () => {
  assert.equal(normalizeVaultOrigin('https://GitHub.com/login?next=/repo'), 'https://github.com')
  assert.equal(normalizeVaultOrigin('https://app.example.com:8443/auth'), 'https://app.example.com:8443')
  assert.equal(normalizeVaultOrigin('http://example.com/login'), null)
  assert.equal(normalizeVaultOrigin('https://user:pass@example.com/login'), null)
  assert.equal(normalizeVaultOrigin('android://com.example.app'), null)
  assert.equal(normalizeVaultOrigin('javascript:alert(1)'), null)

  assert.equal(isExactOriginMatch('https://example.com', 'https://example.com/signin'), true)
  assert.equal(isExactOriginMatch('https://example.com', 'https://sub.example.com/signin'), false)
  assert.equal(isExactOriginMatch('https://login.example.com', 'https://example.com/'), false)
  assert.equal(isExactOriginMatch('https://example.com', 'https://example.com:8443/'), false)
  assert.equal(isExactOriginMatch('https://example.com', 'http://example.com/'), false)
})

test('vault CRUD, exact origin lookup, and public redaction never expose passwords', () => {
  let snap = defaultPasswordVaultSnapshot()
  const added = upsertPasswordEntry(snap, {
    origin: 'https://github.com/login',
    username: 'ahmet',
    password: 'super-secret-password-1',
    title: 'GitHub'
  })
  assert.equal(added.status, 'added')
  snap = added.snapshot

  const pub = toPublicEntry(added.entry)
  assert.equal('password' in pub, false)
  assert.equal(pub.origin, 'https://github.com')
  assert.equal(pub.username, 'ahmet')

  const subMatches = findEntriesForOrigin(snap, 'https://gist.github.com/login')
  assert.equal(subMatches.length, 0)
  const exactMatches = findEntriesForOrigin(snap, 'https://github.com/session')
  assert.equal(exactMatches.length, 1)
  assert.equal(exactMatches[0].password, 'super-secret-password-1')

  // Updating same origin + username updates in place
  const updated = upsertPasswordEntry(snap, {
    origin: 'https://github.com',
    username: 'AHMET',
    password: 'new-secret-password-2'
  })
  assert.equal(updated.status, 'updated')
  assert.equal(updated.snapshot.entries.length, 1)
  assert.equal(updated.entry.password, 'new-secret-password-2')

  snap = markPasswordUsed(updated.snapshot, updated.entry.id, '2026-12-17T08:00:00.000Z')
  assert.equal(snap.entries[0].lastUsedAt, '2026-12-17T08:00:00.000Z')

  const deleted = deletePasswordEntry(snap, updated.entry.id)
  assert.equal(deleted.removed, true)
  assert.equal(deleted.snapshot.entries.length, 0)
})

test('generateStrongPassword respects length bounds and character classes', () => {
  const pw = generateStrongPassword({ length: 24, symbols: true })
  assert.equal(pw.length, 24)
  assert.match(pw, /[a-z]/)
  assert.match(pw, /[A-Z]/)
  assert.match(pw, /[0-9]/)
  assert.match(pw, /[!@#$%^&*\-_=+?]/)

  const noSym = generateStrongPassword({ length: 16, symbols: false })
  assert.equal(noSym.length, 16)
  assert.match(noSym, /^[A-Za-z0-9]+$/)

  assert.equal(generateStrongPassword({ length: 4 }).length, 12)
  assert.equal(generateStrongPassword({ length: 200 }).length, 64)
  assert.notEqual(generateStrongPassword(), generateStrongPassword())
})

test('CSV import parses Chrome/Brave, Firefox, and Bitwarden exports cleanly', () => {
  const chromeCsv = [
    '\uFEFFname,url,username,password,note',
    '"GitHub, Inc.",https://github.com/login,alice,"p""ass,1",work account',
    'Insecure,http://insecure.local/login,bob,secret,',
    'Android,android://com.app,bob,secret,'
  ].join('\r\n')
  const parsedChrome = parsePasswordsCsv(chromeCsv)
  assert.equal(parsedChrome.format, 'chrome')
  assert.equal(parsedChrome.rows.length, 1)
  assert.equal(parsedChrome.skippedInvalid, 2)
  assert.equal(parsedChrome.rows[0].title, 'GitHub, Inc.')
  assert.equal(parsedChrome.rows[0].password, 'p"ass,1')
  assert.equal(parsedChrome.rows[0].origin, 'https://github.com')

  const firefoxCsv = [
    '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"',
    '"https://news.ycombinator.com","pg","pass123","","https://news.ycombinator.com","{1}","1","2","3"'
  ].join('\n')
  const parsedFirefox = parsePasswordsCsv(firefoxCsv)
  assert.equal(parsedFirefox.format, 'firefox')
  assert.equal(parsedFirefox.rows.length, 1)
  assert.equal(parsedFirefox.rows[0].origin, 'https://news.ycombinator.com')

  const bitwardenCsv = [
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
    ',,note,Secret Note,not a login,,,,,,',
    ',,login,Nitorel,primary,,,https://nitorel.com/giris,user@nitorel.com,bw-pass-99,'
  ].join('\n')
  const parsedBw = parsePasswordsCsv(bitwardenCsv)
  assert.equal(parsedBw.format, 'bitwarden')
  assert.equal(parsedBw.rows.length, 1)
  assert.equal(parsedBw.skippedInvalid, 1)
  assert.equal(parsedBw.rows[0].origin, 'https://nitorel.com')

  let snap = defaultPasswordVaultSnapshot()
  const first = mergeImportedPasswords(snap, parsedChrome.rows, parsedChrome.skippedInvalid)
  assert.equal(first.added, 1)
  assert.equal(first.duplicatesSkipped, 0)
  const second = mergeImportedPasswords(first.snapshot, parsedChrome.rows, 0)
  assert.equal(second.added, 0)
  assert.equal(second.duplicatesSkipped, 1)
})

test('AES-256-GCM encrypted vault export roundtrips and rejects wrong passphrase or tampering', () => {
  let snap = defaultPasswordVaultSnapshot()
  snap = upsertPasswordEntry(snap, {
    origin: 'https://marks.nitorel.com',
    username: 'ahmet@nitorel.com',
    password: 'MyStrongPassword!2026'
  }).snapshot

  assert.throws(() => encryptVaultExport(snap, 'short'), /en az 8 karakter/)

  const envelope = encryptVaultExport(snap, 'correct-horse-battery-staple')
  assert.equal(envelope.format, 'nitorel-surf-passwords-encrypted')
  assert.equal(envelope.cipher, 'aes-256-gcm')
  assert.doesNotMatch(JSON.stringify(envelope), /MyStrongPassword/)

  const restored = decryptVaultExport(envelope, 'correct-horse-battery-staple')
  assert.equal(restored.entries.length, 1)
  assert.equal(restored.entries[0].password, 'MyStrongPassword!2026')
  assert.equal(restored.entries[0].origin, 'https://marks.nitorel.com')

  assert.throws(() => decryptVaultExport(envelope, 'wrong-passphrase'), /Parola yanlış/)

  const tampered = { ...envelope, ciphertext: Buffer.from('corrupted').toString('base64') }
  assert.throws(() => decryptVaultExport(tampered, 'correct-horse-battery-staple'), /Parola yanlış/)
})

test('external CLI parsers enforce exact HTTPS origin match and read-only structure', () => {
  assert.equal(normalizeCliProvider('bw'), 'bw')
  assert.equal(normalizeCliProvider('op'), 'op')
  assert.equal(normalizeCliProvider('other'), 'off')

  const bwJson = JSON.stringify([
    {
      id: 'item-1',
      type: 1,
      name: 'GitHub',
      login: {
        username: 'dev',
        password: 'pw1',
        uris: [{ uri: 'https://github.com/login' }]
      }
    },
    {
      id: 'item-2',
      type: 1,
      name: 'Subdomain',
      login: {
        username: 'dev',
        password: 'pw2',
        uris: [{ uri: 'https://evil.github.com/login' }]
      }
    }
  ])
  const bwMatches = parseBitwardenCliItems(bwJson, 'https://github.com')
  assert.equal(bwMatches.length, 1)
  assert.equal(bwMatches[0].id, 'bw:item-1')
  assert.equal(bwMatches[0].source, 'bw')

  const opList = JSON.stringify([
    { id: 'abc123', urls: [{ href: 'https://example.com/login' }] },
    { id: 'xyz789', urls: [{ href: 'https://sub.example.com/login' }] }
  ])
  assert.deepEqual(selectOnePasswordMatchingIds(opList, 'https://example.com'), ['abc123'])

  const opDetail = JSON.stringify({
    id: 'abc123',
    title: 'Example',
    urls: [{ href: 'https://example.com' }],
    fields: [
      { purpose: 'USERNAME', value: 'me@example.com' },
      { purpose: 'PASSWORD', value: 'op-secret' }
    ]
  })
  const parsedOp = parseOnePasswordItemDetail(opDetail, 'https://example.com')
  assert.ok(parsedOp)
  assert.equal(parsedOp.id, 'op:abc123')
  assert.equal(parsedOp.username, 'me@example.com')
  assert.equal(parsedOp.password, 'op-secret')
})

test('security invariants: vault never leaks to R2 backup, requires safeStorage, and CLI uses execFile', () => {
  const vaultStore = read('../src/main/passwordVaultStore.ts')
  assert.match(vaultStore, /safeStorage\.isEncryptionAvailable\(\)/)
  assert.match(vaultStore, /safeStorage\.encryptString/)
  assert.match(vaultStore, /mode:\s*0o600/)

  const cliBridge = read('../src/main/passwordCliBridge.ts')
  assert.match(cliBridge, /\bexecFile\b/)
  assert.doesNotMatch(cliBridge, /\bexecSync\b|\bexec\(/)

  const controller = read('../src/main/passwordAutofillController.ts')
  assert.match(controller, /persist:horizon/)
  assert.match(controller, /isTopFrame\(frame,\s*event\.sender\.mainFrame\)/)

  const surfState = read('../src/main/surfStatePolicy.ts')
  const portable = read('../src/main/portableBackupPolicy.ts')
  assert.doesNotMatch(surfState, /passwordVault|nitorel-passwords|contactProfile/i)
  assert.doesNotMatch(portable, /passwordVault|nitorel-passwords|contactProfile/i)
})
