export function getAppLanguage() {
  return globalThis.__NITOREL_APP_LANG__ === 'en' ? 'en' : 'tr'
}

export function pickLang(tr, en, lang) {
  return (lang ?? getAppLanguage()) === 'en' ? en : tr
}
