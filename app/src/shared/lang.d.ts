export type AppLanguage = 'tr' | 'en'

export function getAppLanguage(): AppLanguage
export function pickLang(tr: string, en: string, lang?: AppLanguage): string
