import { clipboard, ClipboardItem } from 'electron'
import { useLogScope } from '@deta/utils'

const log = useLogScope('Clipboard')

/** Longest clipboard text the address bar looks at for "Paste and go". */
const MAX_LOCATION_TEXT = 4096

export function readClipboardText(): Promise<string> {
  return clipboard.readText()
}

/** One-line clipboard text for the address bar; empty if the clipboard cannot be read. */
export async function readClipboardLocationText(): Promise<string> {
  try {
    const text = await clipboard.readText()
    return text
      .trim()
      .replace(/[\r\n]+/g, ' ')
      .slice(0, MAX_LOCATION_TEXT)
  } catch (error) {
    log.warn('could not read the clipboard', error)
    return ''
  }
}

export function writeClipboardText(text: string): Promise<void> {
  return clipboard.writeText(text)
}

/** For callers that have no one to report to, such as keyboard shortcuts. */
export function copyTextInBackground(text: string): void {
  clipboard.writeText(text).catch((error) => log.error('could not copy text', error))
}

/** Copies a link as plain text, and with its title for apps that read bookmarks. */
export function writeClipboardLink(title: string, url: string): Promise<void> {
  return clipboard.write([
    new ClipboardItem({
      'electron application/bookmark': { title, url },
      'text/plain': url
    })
  ])
}

export function writeClipboardPng(png: Buffer): Promise<void> {
  return clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })
  ])
}

/** Clears the clipboard only while it still holds `text`. */
export async function clearClipboardIfUnchanged(text: string): Promise<void> {
  if ((await clipboard.readText()) === text) clipboard.clear()
}
