import type { PageMenuEntry, PageMenuIcon } from '@deta/services/ipc'

/** Everything the page menu needs to know about the right-clicked spot. */
export type PageMenuContext = {
  isWebPage: boolean
  isEditable: boolean
  selection: string
  linkURL: string
  mediaType: string
  misspelledWord: string
  suggestions: string[]
  canCut: boolean
  canCopy: boolean
  canPaste: boolean
  canGoBack: boolean
  canGoForward: boolean
  canLookUp: boolean
  spaces: { id: string; name: string; pinned: boolean; linked: boolean }[]
}

const SELECTION_LABEL_MAX = 25
const SUMMARY_MIN_SELECTION = 60

const separator: PageMenuEntry = { type: 'separator' }

const item = (
  id: string,
  label: string,
  icon?: PageMenuIcon,
  extra: { hint?: string; disabled?: boolean } = {}
): PageMenuEntry => ({ type: 'item', id, label, ...(icon ? { icon } : {}), ...extra })

export const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url)

const RESEARCH_QUESTION_MAX = 300

/**
 * Marks' paper search with the selection written into its form. The text goes after `#`, which a browser
 * never sends to a server; the search itself starts when the user presses the button in Marks.
 */
export function marksResearchUrl(selection: string): string {
  const question = [...selection.replace(/\s+/g, ' ').trim()]
    .slice(0, RESEARCH_QUESTION_MAX)
    .join('')
  const form = new URLSearchParams({ soru: question })
  return `https://marks.nitorel.com/app?view=research&bolum=kesfet#${form}`
}

export function shortenSelection(text: string, max = SELECTION_LABEL_MAX): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`
}

/** Drops leading, trailing and doubled separators left behind by hidden groups. */
export function tidySeparators(entries: PageMenuEntry[]): PageMenuEntry[] {
  const out: PageMenuEntry[] = []
  for (const entry of entries) {
    if (entry.type === 'separator' && (!out.length || out[out.length - 1].type === 'separator')) {
      continue
    }
    out.push(entry)
  }
  while (out.length && out[out.length - 1].type === 'separator') out.pop()
  return out
}

/** Pinned notebooks first, then the rest; linked ones are only offered while they are pinned. */
function notebookEntries(spaces: PageMenuContext['spaces']): PageMenuEntry[] {
  const pinned = spaces.filter((space) => space.pinned)
  const others = pinned.length
    ? spaces.filter((space) => !space.pinned && !space.linked)
    : spaces.filter((space) => !space.pinned)
  const toEntry = (space: { id: string; name: string }) =>
    item(`save-link-to:${space.id}`, space.name, 'book')
  return tidySeparators([...pinned.map(toEntry), separator, ...others.map(toEntry)])
}

/**
 * The right-click menu, ordered by what was clicked: spelling, editing, selection, link, media,
 * then the page. Page actions fold into a submenu once something more specific was clicked.
 */
export function buildPageMenu(ctx: PageMenuContext): PageMenuEntry[] {
  const selection = ctx.selection.trim()
  const hasSelection = selection.length > 0
  const hasLink = ctx.linkURL.length > 0
  const hasWebLink = isWebUrl(ctx.linkURL)
  const isImage = ctx.mediaType === 'image'
  const isVideo = ctx.mediaType === 'video'
  const entries: PageMenuEntry[] = []

  if (ctx.isEditable && ctx.misspelledWord) {
    if (ctx.suggestions.length) {
      entries.push(...ctx.suggestions.map((word, i) => item(`suggestion:${i}`, word, 'check')))
    } else {
      entries.push(item('no-suggestion', 'Yazım önerisi yok', undefined, { disabled: true }))
    }
    entries.push(item('learn-spelling', 'Sözlüğe ekle', 'add'), separator)
  }

  if (ctx.isEditable) {
    entries.push(
      item('cut', 'Kes', 'edit', { hint: 'Ctrl X', disabled: !ctx.canCut || !hasSelection }),
      item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy || !hasSelection }),
      item('paste', 'Yapıştır', 'save', { hint: 'Ctrl V', disabled: !ctx.canPaste }),
      item('select-all', 'Tümünü seç', 'line-height', { hint: 'Ctrl A' }),
      separator
    )
  } else if (hasSelection) {
    entries.push(
      item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy }),
      separator
    )
  }

  if (hasSelection) {
    entries.push(item('selection-to-dump', "Seçimi Dump'a gönder", 'message-forward'))
    if (ctx.isWebPage) entries.push(item('highlight', 'Kalıcı vurgula', 'marker'))
    entries.push(item('translate', "Türkçe'ye çevir", 'language'))
    if (ctx.isWebPage && selection.length >= SUMMARY_MIN_SELECTION) {
      entries.push(item('summarize-selection', 'Seçimi Özetle (AI)', 'sparkles'))
    }
    const short = shortenSelection(selection)
    entries.push(
      item('search-google', `Google’da ara: “${short}”`, 'search'),
      item('search-perplexity', `Perplexity’de ara: “${short}”`, 'search'),
      item('selection-to-research', `Akademik kaynak ara (Marks): “${short}”`, 'search')
    )
    if (ctx.canLookUp && !hasLink) entries.push(item('look-up', `Sözlükte bul: “${short}”`, 'book'))
    entries.push(separator)
  }

  if (hasLink) {
    entries.push(item('open-link', 'Yeni sekmede aç', 'add'))
    entries.push(item('open-link-sidebar', 'Kenar çubuğunda aç', 'sidebar.right'))
    if (hasWebLink) entries.push(item('glance', 'Önizle', 'eye', { hint: 'Alt Tık' }))
    if (ctx.mediaType === 'none') entries.push(item('copy-link', 'Bağlantıyı kopyala', 'link'))
    entries.push(separator)
    if (hasWebLink) entries.push(item('link-to-marks', "Bağlantıyı Marks'a kaydet", 'bookmark'))
    entries.push(item('save-link', 'Bağlantıyı kaydet', 'save'))
    const notebooks = notebookEntries(ctx.spaces)
    if (notebooks.length) {
      entries.push({
        type: 'submenu',
        label: 'Deftere kaydet',
        icon: 'book',
        items: notebooks
      })
    }
    entries.push(separator)
  }

  if (isImage) {
    entries.push(
      item('copy-image', 'Görseli kopyala', 'copy'),
      item('copy-media-address', 'Görsel adresini kopyala', 'link'),
      item('save-media', 'Görseli kaydet', 'download'),
      separator
    )
  }
  if (isVideo) {
    entries.push(
      item('copy-media-address', 'Video adresini kopyala', 'link'),
      item('save-media', 'Videoyu kaydet', 'download'),
      separator
    )
  }

  const pageActions: PageMenuEntry[] = ctx.isWebPage
    ? [
        item('page-to-marks', "Sayfayı Marks'a ekle (.md)", 'bookmark'),
        item('reading-list', 'Okuma listesine ekle', 'list-add'),
        item('summarize-page', 'Sayfayı Özetle (AI)', 'sparkles')
      ]
    : []
  const isSpecific = ctx.isEditable || hasSelection || hasLink || isImage || isVideo

  if (isSpecific) {
    if (pageActions.length) {
      entries.push({ type: 'submenu', label: 'Sayfa', icon: 'file', items: pageActions })
    }
  } else {
    if (ctx.isWebPage) {
      entries.push(
        item('back', 'Geri', 'arrow.left', { disabled: !ctx.canGoBack }),
        item('forward', 'İleri', 'arrow.right', { disabled: !ctx.canGoForward }),
        item('reload', 'Yenile', 'reload', { hint: 'Ctrl R' }),
        separator
      )
    }
    entries.push(...pageActions, separator)
    entries.push(item('select-all', 'Tümünü seç', 'line-height', { hint: 'Ctrl A' }))
  }

  entries.push(separator, item('inspect', 'Öğeyi incele', 'code'))
  return tidySeparators(entries)
}

/** Ids the menu may run: an answer from the menu surface is checked against what it was sent. */
export function isSelectablePageMenuId(entries: PageMenuEntry[], id: string): boolean {
  return entries.some((entry) => {
    if (entry.type === 'item') return entry.id === id && !entry.disabled
    if (entry.type === 'submenu') return isSelectablePageMenuId(entry.items, id)
    return false
  })
}

export type ChromeEditMenuContext = {
  isEditable: boolean
  selection: string
  misspelledWord: string
  suggestions: string[]
  canUndo: boolean
  canRedo: boolean
  canCut: boolean
  canCopy: boolean
  canPaste: boolean
  canDelete: boolean
  canSelectAll: boolean
  pasteAndGoLabel?: string
}

/**
 * Right-click menu for app chrome inputs (address bar, find bar, settings, dialogs) and
 * selectable UI text. Returns an empty list on non-editable spots with no selection so empty
 * chrome does not pop up an unwanted menu.
 */
export function buildChromeEditMenu(ctx: ChromeEditMenuContext): PageMenuEntry[] {
  const hasSelection = ctx.selection.length > 0
  const entries: PageMenuEntry[] = []

  if (!ctx.isEditable) {
    if (!hasSelection) return []
    return [item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy })]
  }

  if (ctx.misspelledWord) {
    if (ctx.suggestions.length) {
      entries.push(...ctx.suggestions.map((word, i) => item(`suggestion:${i}`, word, 'check')))
    } else {
      entries.push(item('no-suggestion', 'Yazım önerisi yok', undefined, { disabled: true }))
    }
    entries.push(item('learn-spelling', 'Sözlüğe ekle', 'add'), separator)
  }

  if (ctx.canUndo || ctx.canRedo) {
    entries.push(
      item('undo', 'Geri al', 'arrow.left', { hint: 'Ctrl Z', disabled: !ctx.canUndo }),
      item('redo', 'Yinele', 'arrow.right', { hint: 'Ctrl Y', disabled: !ctx.canRedo }),
      separator
    )
  }

  entries.push(
    item('cut', 'Kes', 'edit', { hint: 'Ctrl X', disabled: !ctx.canCut || !hasSelection }),
    item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy || !hasSelection }),
    item('paste', 'Yapıştır', 'save', { hint: 'Ctrl V', disabled: !ctx.canPaste })
  )
  if (ctx.pasteAndGoLabel) {
    entries.push(item('paste-and-go', ctx.pasteAndGoLabel, 'arrow.right'))
  }
  if (hasSelection && ctx.canDelete) {
    entries.push(item('delete', 'Sil'))
  }
  entries.push(
    separator,
    item('select-all', 'Tümünü seç', 'line-height', { hint: 'Ctrl A', disabled: !ctx.canSelectAll })
  )

  return tidySeparators(entries)
}

export type IsolatedPageMenuContext = {
  isWebPage: boolean
  isEditable: boolean
  selection: string
  linkURL: string
  mediaType: string
  misspelledWord: string
  suggestions: string[]
  canUndo: boolean
  canRedo: boolean
  canCut: boolean
  canCopy: boolean
  canPaste: boolean
  canDelete: boolean
  canSelectAll: boolean
  canGoBack: boolean
  canGoForward: boolean
  canOpenLink: boolean
}

/**
 * Right-click menu for incognito, isolated workspace and guest popup pages: keeps every action
 * inside the isolated window and never leaks URLs or selections to the main profile.
 */
export function buildIsolatedPageMenu(ctx: IsolatedPageMenuContext): PageMenuEntry[] {
  const hasSelection = ctx.selection.length > 0
  const hasLink = ctx.linkURL.length > 0
  const isImage = ctx.mediaType === 'image'
  const isVideo = ctx.mediaType === 'video'
  const entries: PageMenuEntry[] = []

  if (ctx.isEditable) {
    entries.push(...buildChromeEditMenu(ctx), separator)
  } else if (hasSelection) {
    entries.push(
      item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy }),
      separator
    )
  }

  if (hasLink) {
    if (ctx.canOpenLink && isWebUrl(ctx.linkURL)) {
      entries.push(item('open-link', 'Bağlantıyı aç', 'add'))
    }
    if (ctx.mediaType === 'none') {
      entries.push(item('copy-link', 'Bağlantıyı kopyala', 'link'))
    }
    entries.push(separator)
  }

  if (isImage) {
    entries.push(
      item('copy-image', 'Görseli kopyala', 'copy'),
      item('copy-media-address', 'Görsel adresini kopyala', 'link'),
      separator
    )
  }
  if (isVideo) {
    entries.push(item('copy-media-address', 'Video adresini kopyala', 'link'), separator)
  }

  const isSpecific = ctx.isEditable || hasSelection || hasLink || isImage || isVideo
  if (!isSpecific && ctx.isWebPage) {
    entries.push(
      item('back', 'Geri', 'arrow.left', { disabled: !ctx.canGoBack }),
      item('forward', 'İleri', 'arrow.right', { disabled: !ctx.canGoForward }),
      item('reload', 'Yenile', 'reload', { hint: 'Ctrl R' }),
      separator,
      item('select-all', 'Tümünü seç', 'line-height', { hint: 'Ctrl A' })
    )
  }

  entries.push(separator, item('inspect', 'Öğeyi incele', 'code'))
  return tidySeparators(entries)
}

/**
 * Read-only copy/select menu for isolated local documents (Markdown, local HTML, PDF): no
 * navigation, network or external profile actions.
 */
export function buildLocalDocumentMenu(ctx: {
  selection: string
  canCopy: boolean
}): PageMenuEntry[] {
  const hasSelection = ctx.selection.trim().length > 0
  const entries: PageMenuEntry[] = []
  if (hasSelection) {
    entries.push(item('copy', 'Kopyala', 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy }))
  }
  entries.push(item('select-all', 'Tümünü seç', 'line-height', { hint: 'Ctrl A' }))
  return tidySeparators(entries)
}
