import { format, formatDistanceToNow, isToday } from 'date-fns'
import { enUS, tr } from 'date-fns/locale'
import { writable } from 'svelte/store'
import { isEnglish, pickLang } from '@deta/utils/i18n'

export const diffToNow = (timestamp: number | string) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  return ms - Date.now()
}

const formatDistanceLocaleTr = {
  lessThanXSeconds: 'az önce',
  xSeconds: 'az önce',
  halfAMinute: 'az önce',
  lessThanXMinutes: '{{count}} dk',
  xMinutes: '{{count}} dk',
  aboutXHours: '{{count}} sa',
  xHours: '{{count}} sa',
  xDays: '{{count}} g',
  aboutXWeeks: '{{count}} hf',
  xWeeks: '{{count}} hf',
  aboutXMonths: '{{count}} ay',
  xMonths: '{{count}} ay',
  aboutXYears: '{{count}} yıl',
  xYears: '{{count}} yıl',
  overXYears: '{{count}} yıl',
  almostXYears: '{{count}} yıl'
}

const formatDistanceLocaleEn: Record<keyof typeof formatDistanceLocaleTr, string> = {
  lessThanXSeconds: 'just now',
  xSeconds: 'just now',
  halfAMinute: 'just now',
  lessThanXMinutes: '{{count}}m',
  xMinutes: '{{count}}m',
  aboutXHours: '{{count}}h',
  xHours: '{{count}}h',
  xDays: '{{count}}d',
  aboutXWeeks: '{{count}}w',
  xWeeks: '{{count}}w',
  aboutXMonths: '{{count}}mo',
  xMonths: '{{count}}mo',
  aboutXYears: '{{count}}y',
  xYears: '{{count}}y',
  overXYears: '{{count}}y',
  almostXYears: '{{count}}y'
}

const formatDistance = (
  token: keyof typeof formatDistanceLocaleTr,
  count: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any
) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  options = options || {}

  const en = isEnglish()
  const localeMap = en ? formatDistanceLocaleEn : formatDistanceLocaleTr
  const result = localeMap[token].replace('{{count}}', count + '')

  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
  if (options.addSuffix) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    if (options.comparison > 0) {
      return en ? 'in ' + result : result + ' sonra'
    } else if (result === 'az önce' || result === 'just now') {
      return result
    } else {
      return en ? result + ' ago' : result + ' önce'
    }
  }

  return result
}

export const getHumanDistanceToNow = (timestamp: number | string) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  if (timestamp === '0001-01-01T00:00:00Z') {
    return pickLang('uzun zaman önce', 'a long time ago')
  }

  return formatDistanceToNow(ms, {
    addSuffix: true,
    includeSeconds: true,
    locale: {
      formatDistance
    }
  })
}

export const getFormattedTime = (timestamp: number | string, exact = true) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  return format(ms, exact ? 'HH:mm:ss.SSS' : 'HH:mm')
}

export const getFormattedDate = (timestamp: number | string) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  return format(ms, 'dd MMMM yyyy', { locale: isEnglish() ? enUS : tr })
}

export const isDateToday = (timestamp: number | string) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  return isToday(ms)
}

export const getHumanFormattedDate = (timestamp: number | string) => {
  const ms = typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp

  // if the date is within the last 12 hours, return relative time
  if (diffToNow(ms) > -12 * 60 * 60 * 1000 && diffToNow(ms) < 0) {
    return getHumanDistanceToNow(ms)
  }

  if (isDateToday(ms)) {
    return getFormattedTime(ms, false)
  } else {
    return getFormattedDate(ms)
  }
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const writableAutoReset = <T>(defaultValue: T, delay = 500) => {
  const value = writable<T>(defaultValue)

  const set = (newValue: T) => {
    value.set(newValue)

    if (newValue) {
      setTimeout(() => {
        value.set(defaultValue)
      }, delay)
    }
  }

  return { set, update: value.update, subscribe: value.subscribe } as typeof value
}

export const parseTextIntoISOString = (dateString: string) => {
  try {
    return new Date(dateString).toISOString()
  } catch (e) {
    return null
  }
}
