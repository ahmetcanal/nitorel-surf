import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (name) =>
  readFileSync(
    new URL(`../../android/app/src/main/java/com/nitorel/surf/${name}.kt`, import.meta.url),
    'utf8'
  )

const main = read('MainActivity')
const body = (name) => {
  const start = main.indexOf(`private fun ${name}(`)
  assert.notEqual(start, -1, name)
  return main.slice(start, main.indexOf('\n    }\n', start))
}

test('Android keeps every setting on the Settings screen, one tap from the menu', () => {
  assert.match(body('showMoreMenu'), /R\.string\.settings\)[^\n]*showSettings\(\)/)
  const settings = body('buildSettings')
  for (const entry of [
    /showAccount\(\)/,
    /showLanguagePicker\(\)/,
    /showAppearance\(\)/,
    /showTextSize\(\)/,
    /askDefault\(\)/,
    /showSearchEnginePicker\(\)/,
    /searchSuggest\.setEnabled/,
    /blocker\.enabled = on/,
    /rules\.httpsFirst = on/,
    /rules\.stripTracking = on/,
    /rules\.hideCookieBanners = on/,
    /rules\.thirdPartyCookies = on/,
    /history\.clear\(\)/,
    /::clearAllSiteData/,
    /updateChecker\.check\(force = true\)/
  ]) {
    assert.match(settings, entry)
  }
})

test('Android settings survive a theme or language change', () => {
  assert.match(body('restyle'), /if \(settingsOpen\) showSettings\(\)/)
  assert.match(main, /outState\.putBoolean\(STATE_SETTINGS_OPEN/)
  assert.match(main, /savedInstanceState\.getBoolean\(STATE_SETTINGS_OPEN\)/)
})

test('Android asks for search suggestions only when they are on', () => {
  const show = body('showSuggestions')
  const guard = show.indexOf('if (!searchSuggest.isEnabled(this)) return')
  assert.ok(guard !== -1 && guard < show.indexOf('searchSuggest.fetch('))
})
