export type WebSelectionLocation = {
  exact: string
  prefix: string
  suffix: string
  unambiguous: boolean
}

export type WebSelectionRect = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type WebSelectionPayload = {
  text: string
  rect: WebSelectionRect
  viewport: { width: number; height: number }
  location: WebSelectionLocation
}

const MIN_SELECTION_LENGTH = 3
const MAX_SELECTION_LENGTH = 2000
const CONTEXT_WINDOW = 32

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let pos = 0
  while (true) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) break
    count += 1
    pos = idx + 1
    if (count > 2) return count
  }
  return count
}

/**
 * Checks whether a DOM element or selection endpoint is an editable control or password field.
 * Works both in real DOM and minimal test fixtures.
 */
export function isEditableElement(el: unknown): boolean {
  let curr = el as {
    nodeType?: number
    tagName?: string
    type?: string
    isContentEditable?: boolean
    getAttribute?: (name: string) => string | null
    parentElement?: unknown
    parentNode?: unknown
  } | null

  while (curr) {
    if (curr.nodeType === 1 || typeof curr.tagName === 'string') {
      const tag = (curr.tagName ?? '').toUpperCase()
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
      if (curr.isContentEditable === true) return true
      const ce = curr.getAttribute?.('contenteditable')
      if (ce !== null && ce !== undefined && ce.toLowerCase() !== 'false') return true
      const role = curr.getAttribute?.('role')?.toLowerCase()
      if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true
    }
    curr = (curr.parentElement ?? curr.parentNode ?? null) as typeof curr
  }
  return false
}

export function isSelectionDisallowed(params: {
  activeElement?: unknown
  anchorNode?: unknown
  focusNode?: unknown
  protocol?: string
  isPdfViewer?: boolean
}): boolean {
  if (params.isPdfViewer) return true
  const proto = (params.protocol ?? '').toLowerCase()
  if (proto !== 'http:' && proto !== 'https:') return true
  if (isEditableElement(params.activeElement)) return true
  if (isEditableElement(params.anchorNode)) return true
  if (isEditableElement(params.focusNode)) return true
  return false
}

/**
 * Computes a web text location anchor and determines whether it uniquely identifies a single
 * occurrence in `documentText`. If the quote appears multiple times and cannot be disambiguated
 * by surrounding context, `unambiguous` is `false` so return-to-source never scrolls to a wrong match.
 */
export function computeWebTextLocation(
  documentText: string,
  selectedText: string,
  startOffsetHint?: number
): WebSelectionLocation {
  const normalizedDoc = normalizeSpaces(documentText)
  const exact = normalizeSpaces(selectedText)
  if (!exact || !normalizedDoc) {
    return { exact, prefix: '', suffix: '', unambiguous: false }
  }

  const exactCount = countOccurrences(normalizedDoc, exact)
  if (exactCount === 1) {
    const idx = normalizedDoc.indexOf(exact)
    const prefix = normalizedDoc.slice(Math.max(0, idx - CONTEXT_WINDOW), idx)
    const suffix = normalizedDoc.slice(idx + exact.length, idx + exact.length + CONTEXT_WINDOW)
    return { exact, prefix, suffix, unambiguous: true }
  }

  if (exactCount > 1 && typeof startOffsetHint === 'number' && startOffsetHint >= 0) {
    const clamped = Math.min(startOffsetHint, documentText.length)
    const before = normalizeSpaces(
      documentText.slice(Math.max(0, clamped - CONTEXT_WINDOW * 2), clamped)
    )
    const afterStart = Math.min(documentText.length, clamped + selectedText.length)
    const after = normalizeSpaces(documentText.slice(afterStart, afterStart + CONTEXT_WINDOW * 2))
    const prefix = before.slice(-CONTEXT_WINDOW)
    const suffix = after.slice(0, CONTEXT_WINDOW)
    const composite = [prefix, exact, suffix].filter(Boolean).join(' ')
    const compositeCount = countOccurrences(normalizedDoc, composite)
    return {
      exact,
      prefix,
      suffix,
      unambiguous: compositeCount === 1
    }
  }

  return { exact, prefix: '', suffix: '', unambiguous: false }
}

/**
 * Pure locator check used before scrolling/highlighting on a returned web page.
 * Returns the unique character offset in `normalizedDocumentText`, or `-1` if ambiguous or missing.
 */
export function findUnambiguousMatchOffset(
  documentText: string,
  location: Pick<WebSelectionLocation, 'exact' | 'prefix' | 'suffix' | 'unambiguous'>
): number {
  if (!location.unambiguous) return -1
  const exact = normalizeSpaces(location.exact)
  if (!exact) return -1
  const normalizedDoc = normalizeSpaces(documentText)
  if (!normalizedDoc) return -1

  const exactCount = countOccurrences(normalizedDoc, exact)
  if (exactCount === 1) {
    return normalizedDoc.indexOf(exact)
  }
  if (exactCount > 1) {
    const prefix = normalizeSpaces(location.prefix ?? '')
    const suffix = normalizeSpaces(location.suffix ?? '')
    if (!prefix && !suffix) return -1
    const composite = [prefix, exact, suffix].filter(Boolean).join(' ')
    if (countOccurrences(normalizedDoc, composite) === 1) {
      const compIdx = normalizedDoc.indexOf(composite)
      const exactInComp = composite.indexOf(exact)
      return exactInComp >= 0 ? compIdx + exactInComp : -1
    }
  }
  return -1
}

/**
 * Attempts to highlight & scroll to a verified unambiguous quote in the live DOM.
 * If the match cannot be verified uniquely, does nothing (leaves the page open cleanly).
 */
export function highlightVerifiedWebQuote(doc: Document, location: WebSelectionLocation): boolean {
  if (!doc.body || !location.unambiguous || !location.exact) return false

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const segments: { node: Text; start: number; end: number; raw: string }[] = []
  let combined = ''
  let current = walker.nextNode()
  while (current) {
    const textNode = current as Text
    const parent = textNode.parentElement
    if (
      parent &&
      !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName) &&
      textNode.data.length > 0
    ) {
      const start = combined.length
      combined += textNode.data
      segments.push({ node: textNode, start, end: combined.length, raw: textNode.data })
    }
    current = walker.nextNode()
  }

  // First check uniqueness in normalized text (fail closed if ambiguous).
  const verifiedOffset = findUnambiguousMatchOffset(combined, location)
  if (verifiedOffset < 0) return false

  // Find the exact substring in raw combined text (case-exact, unique or context-matched).
  const exact = location.exact.trim()
  let matchIndex = -1
  const rawCount = countOccurrences(combined, exact)
  if (rawCount === 1) {
    matchIndex = combined.indexOf(exact)
  } else if (rawCount > 1 && (location.prefix || location.suffix)) {
    const pre = location.prefix.slice(-16)
    const suf = location.suffix.slice(0, 16)
    let pos = 0
    let found = -1
    let hits = 0
    while (true) {
      const idx = combined.indexOf(exact, pos)
      if (idx === -1) break
      const before = combined.slice(Math.max(0, idx - 48), idx)
      const after = combined.slice(idx + exact.length, idx + exact.length + 48)
      const preOk = !pre || before.includes(pre)
      const sufOk = !suf || after.includes(suf)
      if (preOk && sufOk) {
        hits += 1
        found = idx
      }
      pos = idx + exact.length
    }
    if (hits === 1) matchIndex = found
  }

  if (matchIndex < 0) return false

  const matchEnd = matchIndex + exact.length
  const startSeg = segments.find((s) => matchIndex >= s.start && matchIndex < s.end)
  const endSeg = segments.find((s) => matchEnd > s.start && matchEnd <= s.end)
  if (!startSeg || !endSeg) return false

  const range = doc.createRange()
  range.setStart(startSeg.node, matchIndex - startSeg.start)
  range.setEnd(endSeg.node, matchEnd - endSeg.start)

  const targetEl =
    startSeg.node.parentElement ??
    (range.commonAncestorContainer.nodeType === 1
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement)

  // Highlight via CSS Custom Highlight API when available (non-destructive to page DOM).
  const cssHighlights = (
    globalThis.CSS as unknown as
      | {
          highlights?: Map<string, unknown>
        }
      | undefined
  )?.highlights
  const HighlightCtor = (
    globalThis as unknown as {
      Highlight?: new (...ranges: Range[]) => unknown
    }
  ).Highlight
  if (cssHighlights && HighlightCtor) {
    let style = doc.getElementById('nitorel-surf-quote-highlight-style')
    if (!style) {
      style = doc.createElement('style')
      style.id = 'nitorel-surf-quote-highlight-style'
      style.textContent =
        '::highlight(nitorel-surf-quote){background-color:rgba(242,196,141,0.55);color:inherit;}'
      doc.head?.appendChild(style)
    }
    cssHighlights.set('nitorel-surf-quote', new HighlightCtor(range))
  }

  targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
  return true
}

/**
 * Isolated-world selection observer attached in `webcontents.ts`.
 * Never exposes any API on `window` and never makes any network request.
 */
export function observeWebSelection(opts: {
  isPdfViewer: () => boolean
  onShow: (payload: WebSelectionPayload) => void
  onHide: () => void
  onEscape: () => void
}): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastShown = false

  const hide = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (lastShown) {
      lastShown = false
      opts.onHide()
    }
  }

  const evaluate = () => {
    timer = null
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      hide()
      return
    }
    if (
      isSelectionDisallowed({
        activeElement: document.activeElement,
        anchorNode: sel.anchorNode,
        focusNode: sel.focusNode,
        protocol: window.location.protocol,
        isPdfViewer: opts.isPdfViewer()
      })
    ) {
      hide()
      return
    }

    const text = sel.toString().trim()
    if (text.length < MIN_SELECTION_LENGTH || text.length > MAX_SELECTION_LENGTH) {
      hide()
      return
    }

    const range = sel.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hide()
      return
    }

    // Avoid document.body.innerText which forces a synchronous full-page layout reflow.
    const bodyText = document.body?.textContent ?? ''
    const startHint = bodyText ? bodyText.indexOf(text) : undefined
    const location = computeWebTextLocation(bodyText, text, startHint)

    lastShown = true
    opts.onShow({
      text,
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight
      },
      location
    })
  }

  const scheduleCheck = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(evaluate, 40)
  }

  // A right click opens the page menu; the toolbar must not come back on top of it.
  const onMouseUp = (e: MouseEvent) => {
    if (e.button !== 2) scheduleCheck()
  }
  const onPointerDown = () => hide()
  const onScroll = () => hide()
  const onVisibility = () => {
    if (document.hidden) hide()
  }
  const onSelectionChange = () => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      hide()
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && lastShown) {
      lastShown = false
      opts.onEscape()
    }
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.shiftKey || e.key === 'a' || e.key === 'A') {
      scheduleCheck()
    }
  }

  document.addEventListener('mouseup', onMouseUp, { passive: true })
  document.addEventListener('keyup', onKeyUp, { passive: true })
  document.addEventListener('keydown', onKeyDown, { passive: true })
  document.addEventListener('pointerdown', onPointerDown, { passive: true })
  document.addEventListener('selectionchange', onSelectionChange, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true, capture: true })
  document.addEventListener('visibilitychange', onVisibility, { passive: true })

  return () => {
    if (timer) clearTimeout(timer)
    document.removeEventListener('mouseup', onMouseUp)
    document.removeEventListener('keyup', onKeyUp)
    document.removeEventListener('keydown', onKeyDown)
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('selectionchange', onSelectionChange)
    window.removeEventListener('scroll', onScroll, { capture: true })
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
