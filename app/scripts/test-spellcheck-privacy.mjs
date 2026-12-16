import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSpellcheckDictionaryDownloadUrl } from '../src/main/spellcheckPolicy.ts'

test('blocks silent Chromium spellcheck dictionary downloads from gvt1 and dl.google.com', () => {
  for (const blocked of [
    'https://redirector.gvt1.com/edgedl/chrome/dict/tr-tr-4-0.bdic',
    'https://r2---sn-abc.gvt1.com/edgedl/chrome/dict/en-us-10-1.bdic',
    'https://dl.google.com/edgedl/chrome/dict/tr-tr-4-0.bdic',
    'http://redirector.gvt1.com/foo/bar.bdic'
  ]) {
    assert.equal(isSpellcheckDictionaryDownloadUrl(blocked), true, blocked)
  }
})

test('does not block normal browsing or non-dictionary hosts', () => {
  for (const allowed of [
    'https://google.com/',
    'https://www.google.com/search?q=bdic',
    'https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb',
    'https://example.com/edgedl/chrome/dict/tr-tr-4-0.bdic',
    'https://nitorel.com/profil',
    'not a url',
    ''
  ]) {
    assert.equal(isSpellcheckDictionaryDownloadUrl(allowed), false, allowed)
  }
})
