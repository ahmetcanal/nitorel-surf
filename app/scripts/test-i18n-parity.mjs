import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_APP_LANGUAGE,
  I18N_EN,
  I18N_TR,
  SUPPORTED_APP_LANGUAGES,
  detectSystemLanguage,
  getAppLanguage,
  normalizeAppLanguage,
  pickLang,
  setAppLanguage,
  t
} from '../../packages/utils/src/i18n/index.ts'
import { resolvePlatformUpdateStatus } from '../src/main/updateVersionPolicy.ts'
import {
  WEB_CONTENTS_ERRORS,
  WEB_CONTENTS_ERRORS_EN,
  WEB_CONTENTS_ERRORS_TR
} from '../../packages/types/src/webContentsError.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('Desktop i18n catalog (I18N_TR and I18N_EN) maintains 100% key and placeholder parity', () => {
  assert.deepEqual([...SUPPORTED_APP_LANGUAGES], ['tr', 'en'])
  assert.equal(DEFAULT_APP_LANGUAGE, 'tr')

  const trKeys = Object.keys(I18N_TR).sort()
  const enKeys = Object.keys(I18N_EN).sort()
  assert.deepEqual(enKeys, trKeys, 'I18N_EN keys must match I18N_TR keys exactly')

  const placeholders = (str) =>
    [...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort()

  for (const key of trKeys) {
    assert.ok(I18N_TR[key].trim().length > 0, `Empty TR translation for ${key}`)
    assert.ok(I18N_EN[key].trim().length > 0, `Empty EN translation for ${key}`)
    assert.deepEqual(
      placeholders(I18N_EN[key]),
      placeholders(I18N_TR[key]),
      `Placeholder mismatch for key ${key}`
    )
  }
})

test('Desktop i18n runtime switches cleanly between Turkish and English and syncs global bridge', () => {
  const previous = getAppLanguage()
  try {
    assert.equal(normalizeAppLanguage('en-US'), 'en')
    assert.equal(normalizeAppLanguage('tr_TR'), 'tr')
    assert.equal(normalizeAppLanguage('fr-FR', 'en'), 'en')
    assert.equal(detectSystemLanguage('tr-TR'), 'tr')
    assert.equal(detectSystemLanguage('en-GB'), 'en')

    setAppLanguage('tr')
    assert.equal(getAppLanguage(), 'tr')
    assert.equal(pickLang('Ayarlar', 'Settings'), 'Ayarlar')
    assert.equal(t('settings.language.saved', { language: 'Türkçe' }), 'Dil güncellendi: Türkçe')
    assert.equal(globalThis.__NITOREL_APP_LANG__, 'tr')

    setAppLanguage('en')
    assert.equal(getAppLanguage(), 'en')
    assert.equal(pickLang('Ayarlar', 'Settings'), 'Settings')
    assert.equal(t('settings.language.saved', { language: 'English' }), 'Language updated: English')
    assert.equal(globalThis.__NITOREL_APP_LANG__, 'en')
  } finally {
    setAppLanguage(previous)
  }
})

test('WebContents error catalog maintains 100% TR/EN parity and switches dynamically', () => {
  const trCodes = Object.keys(WEB_CONTENTS_ERRORS_TR).sort()
  const enCodes = Object.keys(WEB_CONTENTS_ERRORS_EN).sort()
  assert.deepEqual(enCodes, trCodes, 'WEB_CONTENTS_ERRORS_EN codes must match TR codes')
  assert.ok(trCodes.length >= 150)

  const previous = getAppLanguage()
  try {
    setAppLanguage('tr')
    assert.equal(WEB_CONTENTS_ERRORS['-106'].title, WEB_CONTENTS_ERRORS_TR['-106'].title)
    setAppLanguage('en')
    assert.equal(WEB_CONTENTS_ERRORS['-106'].title, WEB_CONTENTS_ERRORS_EN['-106'].title)
    assert.notEqual(WEB_CONTENTS_ERRORS_TR['-106'].title, WEB_CONTENTS_ERRORS_EN['-106'].title)
  } finally {
    setAppLanguage(previous)
  }
})

test('Fresh desktop install prompts for language setup and exposes Settings language picker + NSIS selector', () => {
  const configSrc = read('app/src/main/config.ts')
  assert.match(configSrc, /language_selected:\s*false/)
  assert.match(configSrc, /app_language:\s*detectedLanguage/)

  const coreSrc = read('app/src/renderer/Core/Core.svelte')
  assert.match(coreSrc, /LanguageSetupModal/)
  assert.match(coreSrc, /language_selected\s*===\s*false/)

  const setupSrc = read('app/src/renderer/Core/components/NavigationBar/LanguageSetupModal.svelte')
  assert.match(setupSrc, /data-language-setup-modal/)
  assert.match(setupSrc, /data-lang-option="tr"/)
  assert.match(setupSrc, /data-lang-option="en"/)

  const settingsSrc = read('app/src/renderer/Settings/Settings.svelte')
  assert.match(settingsSrc, /data-settings-app-language/)
  assert.match(settingsSrc, /<option value="tr">Türkçe<\/option>/)
  assert.match(settingsSrc, /<option value="en">English<\/option>/)

  const builderCfg = read('app/build/electron-builder-config.js')
  assert.match(builderCfg, /displayLanguageSelector:\s*true/)
  assert.match(builderCfg, /installerLanguages:\s*\['en_US',\s*'tr_TR'\]/)

  assert.ok(fs.existsSync(path.join(ROOT, 'packages/services/src/lib/constants/onboarding/00.welcome.md')))
  assert.ok(fs.existsSync(path.join(ROOT, 'packages/services/src/lib/constants/onboarding/00.welcome.en.md')))
  assert.ok(fs.existsSync(path.join(ROOT, 'packages/services/src/lib/constants/onboarding/01.manual.md')))
  assert.ok(fs.existsSync(path.join(ROOT, 'packages/services/src/lib/constants/onboarding/01.manual.en.md')))
})

test('Android string resources maintain 100% EN/TR key parity and wire in-app + first-run language picker', () => {
  const extractKeys = (xml) => {
    const strings = [...xml.matchAll(/<string\s+name="([^"]+)"([^>]*)>/g)]
      .filter((m) => !/translatable="false"/.test(m[2]))
      .map((m) => m[1])
      .sort()
    const plurals = [...xml.matchAll(/<plurals\s+name="([^"]+)"/g)].map((m) => m[1]).sort()
    return { strings, plurals }
  }

  const en = extractKeys(read('android/app/src/main/res/values/strings.xml'))
  const tr = extractKeys(read('android/app/src/main/res/values-tr/strings.xml'))
  assert.deepEqual(tr.strings, en.strings, 'Android values-tr/strings.xml must match values/strings.xml')
  assert.deepEqual(tr.plurals, en.plurals, 'Android values-tr plurals must match values plurals')
  assert.ok(en.strings.length >= 300)

  const appLangKt = read('android/app/src/main/java/com/nitorel/surf/AppLanguage.kt')
  assert.match(appLangKt, /setApplicationLocales/)
  const mainAct = read('android/app/src/main/java/com/nitorel/surf/MainActivity.kt')
  assert.match(mainAct, /showLanguagePicker/)
  assert.match(mainAct, /showFirstRunLanguagePrompt/)
})

test('Mandatory bilingual (TR + EN) rule is documented in AGENTS.md, CONTRIBUTING.md, and site/README.md', () => {
  const agents = read('AGENTS.md')
  assert.match(agents, /Mandatory Bilingual Policy \(Turkish \+ English\)/)
  assert.match(agents, /test-i18n-parity\.mjs/)

  const contributing = read('CONTRIBUTING.md')
  assert.match(contributing, /Mandatory Bilingual Rule \(Turkish \+ English\)/)

  const siteReadme = read('site/README.md')
  assert.match(siteReadme, /Zorunlu çift dil kuralı \(TR \+ EN\)/)
})

test('Legacy-mode Svelte components never use non-reactive fromStore(appLanguage)', () => {
  const walkSvelte = (dir) => {
    const out = []
    if (!fs.existsSync(dir)) return out
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.svelte-kit') {
        continue
      }
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) out.push(...walkSvelte(full))
      else if (entry.name.endsWith('.svelte')) out.push(full)
    }
    return out
  }

  const roots = [path.join(ROOT, 'app/src')]
  const packagesDir = path.join(ROOT, 'packages')
  for (const pkg of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (pkg.isDirectory()) roots.push(path.join(packagesDir, pkg.name, 'src'))
  }

  const offenders = []
  for (const dir of roots) {
    for (const file of walkSvelte(dir)) {
      const src = fs.readFileSync(file, 'utf8')
      const usesRunes = /\$(state|derived|effect|props|bindable)\b/.test(src)
      if (!usesRunes && /fromStore\s*\(\s*appLanguage\s*\)/.test(src)) {
        offenders.push(path.relative(ROOT, file))
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `Legacy-mode Svelte components must subscribe via $appLanguage (fromStore(appLanguage) is wrapped in $.untrack in legacy mode): ${offenders.join(', ')}`
  )

  for (const rel of [
    'app/src/renderer/Settings/Settings.svelte',
    'app/src/renderer/Settings/components/ChromeExtensionsSettings.svelte',
    'app/src/renderer/Settings/components/PasswordsAndMigrationSettings.svelte'
  ]) {
    const src = read(rel)
    assert.match(
      src,
      /appLanguage\.subscribe\s*\(|\$appLanguage\b/,
      `${rel} must reactively subscribe to appLanguage`
    )
  }
})

test('release notes in version.json come in Turkish and English for every platform', () => {
  const data = JSON.parse(read('site/public/version.json'))
  for (const [name, section] of Object.entries({
    linux: data,
    windows: data.windows,
    macos: data.macos,
    android: data.android
  })) {
    for (const key of ['notes', 'notes_en']) {
      const text = section[key]
      assert.ok(typeof text === 'string' && text.trim(), `${name}.${key} is missing`)
      assert.ok(text.length <= 240, `${name}.${key} would be cut off`)
    }
  }
  for (const platform of ['linux', 'win32', 'darwin']) {
    const status = resolvePlatformUpdateStatus('0.0.1', data, platform)
    const source = { linux: data, win32: data.windows, darwin: data.macos }[platform]
    assert.equal(status.notes, source.notes)
    assert.equal(status.notesEn, source.notes_en)
  }
  const settings = read('app/src/renderer/Settings/Settings.svelte')
  assert.match(settings, /L\(updateStatus\.notes, updateStatus\.notesEn \?\? updateStatus\.notes\)/)
})
