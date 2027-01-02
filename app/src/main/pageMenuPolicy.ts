import type { PageMenuEntry, PageMenuIcon } from '@deta/services/ipc'
import { pickLang } from '../shared/lang.mjs'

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
      entries.push(
        item('no-suggestion', pickLang('Yazım önerisi yok', 'No spelling suggestions'), undefined, {
          disabled: true
        })
      )
    }
    entries.push(
      item('learn-spelling', pickLang('Sözlüğe ekle', 'Add to dictionary'), 'add'),
      separator
    )
  }

  if (ctx.isEditable) {
    entries.push(
      item('cut', pickLang('Kes', 'Cut'), 'edit', {
        hint: 'Ctrl X',
        disabled: !ctx.canCut || !hasSelection
      }),
      item('copy', pickLang('Kopyala', 'Copy'), 'copy', {
        hint: 'Ctrl C',
        disabled: !ctx.canCopy || !hasSelection
      }),
      item('paste', pickLang('Yapıştır', 'Paste'), 'save', {
        hint: 'Ctrl V',
        disabled: !ctx.canPaste
      }),
      item('select-all', pickLang('Tümünü seç', 'Select all'), 'line-height', { hint: 'Ctrl A' }),
      separator
    )
  } else if (hasSelection) {
    entries.push(
      item('copy', pickLang('Kopyala', 'Copy'), 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy }),
      separator
    )
  }

  if (hasSelection) {
    entries.push(
      item(
        'selection-to-dump',
        pickLang("Seçimi Dump'a gönder", 'Send selection to Dump'),
        'message-forward'
      )
    )
    if (ctx.isWebPage) {
      entries.push(item('highlight', pickLang('Kalıcı vurgula', 'Highlight permanently'), 'marker'))
      entries.push({
        type: 'submenu',
        label: pickLang('Kaynakça olarak kopyala', 'Copy citation'),
        icon: 'book',
        items: [
          item('copy-citation:apa', pickLang('APA 7. baskı', 'APA 7th'), 'copy'),
          item('copy-citation:bibtex', 'BibTeX (@misc)', 'copy'),
          item('copy-citation:footnote', pickLang('Markdown dipnot', 'Markdown footnote'), 'copy')
        ]
      })
    }
    entries.push(item('translate', pickLang("Türkçe'ye çevir", 'Translate to Turkish'), 'language'))
    if (ctx.isWebPage && selection.length >= SUMMARY_MIN_SELECTION) {
      entries.push(
        item(
          'summarize-selection',
          pickLang('Seçimi Özetle (AI)', 'Summarize Selection (AI)'),
          'sparkles'
        )
      )
    }
    const short = shortenSelection(selection)
    entries.push(
      item(
        'search-google',
        pickLang(`Google’da ara: “${short}”`, `Search Google for “${short}”`),
        'search'
      ),
      item(
        'search-perplexity',
        pickLang(`Perplexity’de ara: “${short}”`, `Search Perplexity for “${short}”`),
        'search'
      ),
      item(
        'selection-to-research',
        pickLang(
          `Akademik kaynak ara (Marks): “${short}”`,
          `Search academic papers (Marks): “${short}”`
        ),
        'search'
      )
    )
    if (ctx.canLookUp && !hasLink) {
      entries.push(
        item('look-up', pickLang(`Sözlükte bul: “${short}”`, `Look up “${short}”`), 'book')
      )
    }
    entries.push(separator)
  }

  if (hasLink) {
    entries.push(item('open-link', pickLang('Yeni sekmede aç', 'Open in new tab'), 'add'))
    entries.push(
      item('open-link-sidebar', pickLang('Kenar çubuğunda aç', 'Open in sidebar'), 'sidebar.right')
    )
    if (hasWebLink) {
      entries.push(
        item('glance', pickLang('Önizle', 'Quick preview'), 'eye', {
          hint: pickLang('Alt Tık', 'Alt Click')
        })
      )
    }
    if (ctx.mediaType === 'none') {
      entries.push(item('copy-link', pickLang('Bağlantıyı kopyala', 'Copy link'), 'link'))
    }
    entries.push(separator)
    if (hasWebLink) {
      entries.push(
        item(
          'link-to-marks',
          pickLang("Bağlantıyı Marks'a kaydet", 'Save link to Marks'),
          'bookmark'
        )
      )
    }
    entries.push(item('save-link', pickLang('Bağlantıyı kaydet', 'Save link'), 'save'))
    const notebooks = notebookEntries(ctx.spaces)
    if (notebooks.length) {
      entries.push({
        type: 'submenu',
        label: pickLang('Deftere kaydet', 'Save to notebook'),
        icon: 'book',
        items: notebooks
      })
    }
    entries.push(separator)
  }

  if (isImage) {
    entries.push(
      item('copy-image', pickLang('Görseli kopyala', 'Copy image'), 'copy'),
      item('copy-media-address', pickLang('Görsel adresini kopyala', 'Copy image address'), 'link'),
      item('save-media', pickLang('Görseli kaydet', 'Save image'), 'download'),
      separator
    )
  }
  if (isVideo) {
    entries.push(
      item('copy-media-address', pickLang('Video adresini kopyala', 'Copy video address'), 'link'),
      item('save-media', pickLang('Videoyu kaydet', 'Save video'), 'download'),
      separator
    )
  }

  const pageActions: PageMenuEntry[] = ctx.isWebPage
    ? [
        item(
          'page-to-marks',
          pickLang("Sayfayı Marks'a ekle (.md)", 'Save page to Marks (.md)'),
          'bookmark'
        ),
        item('reading-list', pickLang('Okuma listesine ekle', 'Add to reading list'), 'list-add'),
        item('summarize-page', pickLang('Sayfayı Özetle (AI)', 'Summarize Page (AI)'), 'sparkles')
      ]
    : []
  const isSpecific = ctx.isEditable || hasSelection || hasLink || isImage || isVideo

  if (isSpecific) {
    if (pageActions.length) {
      entries.push({
        type: 'submenu',
        label: pickLang('Sayfa', 'Page'),
        icon: 'file',
        items: pageActions
      })
    }
  } else {
    if (ctx.isWebPage) {
      entries.push(
        item('back', pickLang('Geri', 'Back'), 'arrow.left', { disabled: !ctx.canGoBack }),
        item('forward', pickLang('İleri', 'Forward'), 'arrow.right', {
          disabled: !ctx.canGoForward
        }),
        item('reload', pickLang('Yenile', 'Reload'), 'reload', { hint: 'Ctrl R' }),
        separator
      )
    }
    entries.push(...pageActions, separator)
    entries.push(
      item('select-all', pickLang('Tümünü seç', 'Select all'), 'line-height', { hint: 'Ctrl A' })
    )
  }

  entries.push(separator, item('inspect', pickLang('Öğeyi incele', 'Inspect element'), 'code'))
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
    return [
      item('copy', pickLang('Kopyala', 'Copy'), 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy })
    ]
  }

  if (ctx.misspelledWord) {
    if (ctx.suggestions.length) {
      entries.push(...ctx.suggestions.map((word, i) => item(`suggestion:${i}`, word, 'check')))
    } else {
      entries.push(
        item('no-suggestion', pickLang('Yazım önerisi yok', 'No spelling suggestions'), undefined, {
          disabled: true
        })
      )
    }
    entries.push(
      item('learn-spelling', pickLang('Sözlüğe ekle', 'Add to dictionary'), 'add'),
      separator
    )
  }

  if (ctx.canUndo || ctx.canRedo) {
    entries.push(
      item('undo', pickLang('Geri al', 'Undo'), 'arrow.left', {
        hint: 'Ctrl Z',
        disabled: !ctx.canUndo
      }),
      item('redo', pickLang('Yinele', 'Redo'), 'arrow.right', {
        hint: 'Ctrl Y',
        disabled: !ctx.canRedo
      }),
      separator
    )
  }

  entries.push(
    item('cut', pickLang('Kes', 'Cut'), 'edit', {
      hint: 'Ctrl X',
      disabled: !ctx.canCut || !hasSelection
    }),
    item('copy', pickLang('Kopyala', 'Copy'), 'copy', {
      hint: 'Ctrl C',
      disabled: !ctx.canCopy || !hasSelection
    }),
    item('paste', pickLang('Yapıştır', 'Paste'), 'save', {
      hint: 'Ctrl V',
      disabled: !ctx.canPaste
    })
  )
  if (ctx.pasteAndGoLabel) {
    entries.push(item('paste-and-go', ctx.pasteAndGoLabel, 'arrow.right'))
  }
  if (hasSelection && ctx.canDelete) {
    entries.push(item('delete', pickLang('Sil', 'Delete')))
  }
  entries.push(
    separator,
    item('select-all', pickLang('Tümünü seç', 'Select all'), 'line-height', {
      hint: 'Ctrl A',
      disabled: !ctx.canSelectAll
    })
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
      item('copy', pickLang('Kopyala', 'Copy'), 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy }),
      separator
    )
  }

  if (hasLink) {
    if (ctx.canOpenLink && isWebUrl(ctx.linkURL)) {
      entries.push(item('open-link', pickLang('Bağlantıyı aç', 'Open link'), 'add'))
    }
    if (ctx.mediaType === 'none') {
      entries.push(item('copy-link', pickLang('Bağlantıyı kopyala', 'Copy link'), 'link'))
    }
    entries.push(separator)
  }

  if (isImage) {
    entries.push(
      item('copy-image', pickLang('Görseli kopyala', 'Copy image'), 'copy'),
      item('copy-media-address', pickLang('Görsel adresini kopyala', 'Copy image address'), 'link'),
      separator
    )
  }
  if (isVideo) {
    entries.push(
      item('copy-media-address', pickLang('Video adresini kopyala', 'Copy video address'), 'link'),
      separator
    )
  }

  const isSpecific = ctx.isEditable || hasSelection || hasLink || isImage || isVideo
  if (!isSpecific && ctx.isWebPage) {
    entries.push(
      item('back', pickLang('Geri', 'Back'), 'arrow.left', { disabled: !ctx.canGoBack }),
      item('forward', pickLang('İleri', 'Forward'), 'arrow.right', {
        disabled: !ctx.canGoForward
      }),
      item('reload', pickLang('Yenile', 'Reload'), 'reload', { hint: 'Ctrl R' }),
      separator,
      item('select-all', pickLang('Tümünü seç', 'Select all'), 'line-height', { hint: 'Ctrl A' })
    )
  }

  entries.push(separator, item('inspect', pickLang('Öğeyi incele', 'Inspect element'), 'code'))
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
    entries.push(
      item('copy', pickLang('Kopyala', 'Copy'), 'copy', { hint: 'Ctrl C', disabled: !ctx.canCopy })
    )
  }
  entries.push(
    item('select-all', pickLang('Tümünü seç', 'Select all'), 'line-height', { hint: 'Ctrl A' })
  )
  return tidySeparators(entries)
}
