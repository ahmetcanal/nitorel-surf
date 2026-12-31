import crypto from 'node:crypto'
import { pickLang } from '../shared/lang.mjs'

export type SurfCollectionColor = 'amber' | 'teal' | 'violet' | 'rose' | 'ink'

export interface SurfCollection {
  id: string
  name: string
  parentId: string | null
  color: SurfCollectionColor
  createdAt: string
}

export interface SurfCollectionItem {
  id: string
  collectionId: string | null
  url: string
  title: string
  addedAt: string
}

export interface SurfCollectionsSnapshot {
  version: 1
  collections: SurfCollection[]
  items: SurfCollectionItem[]
  selectedCollectionId: string | null
}

export type SurfCollectionsMutation =
  | {
      type: 'create-collection'
      name: string
      parentId?: string | null
      color?: SurfCollectionColor
    }
  | {
      type: 'edit-collection'
      id: string
      name?: string
      parentId?: string | null
      color?: SurfCollectionColor
    }
  | {
      type: 'delete-collection'
      id: string
    }
  | {
      type: 'add-links'
      collectionId: string | null
      links: Array<{ url: string; title?: string }>
    }
  | {
      type: 'edit-link'
      itemId: string
      title?: string
      url?: string
      collectionId?: string | null
    }
  | {
      type: 'remove-link'
      itemId: string
    }
  | {
      type: 'select-collection'
      collectionId: string | null
    }

export type SurfCollectionsMutationResult =
  | {
      ok: true
      snapshot: SurfCollectionsSnapshot
      collectionId?: string
      addedCount?: number
      duplicateCount?: number
    }
  | {
      ok: false
      error: string
    }

const VALID_COLORS: ReadonlySet<SurfCollectionColor> = new Set([
  'amber',
  'teal',
  'violet',
  'rose',
  'ink'
])

const COLOR_ROTATION: readonly SurfCollectionColor[] = ['amber', 'teal', 'violet', 'rose', 'ink']

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return value.slice(0, end)
}

function isIpv4Host(hostname: string): boolean {
  const parts = hostname.split('.')
  if (parts.length !== 4) return false
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false
    const num = Number(part)
    if (num < 0 || num > 255) return false
  }
  return true
}

export function normalizeCollectionUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || /\s/.test(trimmed)) return null

  const lower = trimmed.toLowerCase()
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('about:') ||
    lower.startsWith('surf:') ||
    lower.startsWith('surf-internal:')
  ) {
    return null
  }

  let parsed: URL | null = null
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      parsed = new URL(trimmed)
    } catch {
      return null
    }
  } else {
    try {
      const probe = new URL(`https://${trimmed}`)
      if (probe.hostname === 'localhost' || isIpv4Host(probe.hostname)) {
        parsed = new URL(`http://${trimmed}`)
      } else {
        const labels = probe.hostname.split('.')
        const tld = labels[labels.length - 1] ?? ''
        const validTld = /^[a-z]{2,}$/i.test(tld) || tld.startsWith('xn--')
        if (labels.length < 2 || !validTld || labels.some((label) => label.length === 0)) {
          return null
        }
        parsed = probe
      }
    } catch {
      return null
    }
  }

  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return null
  if (!parsed.hostname) return null
  return parsed.toString()
}

export function canonicalUrlKey(url: string): string {
  try {
    const parsed = new URL(url)
    const pathname = stripTrailingSlashes(parsed.pathname) || '/'
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`
  } catch {
    return stripTrailingSlashes(url.trim().toLowerCase())
  }
}

export function extractCollectionHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function defaultSurfCollectionsSnapshot(): SurfCollectionsSnapshot {
  return {
    version: 1,
    collections: [],
    items: [],
    selectedCollectionId: null
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`
}

function normalizeColor(value: unknown, fallbackIndex = 0): SurfCollectionColor {
  if (typeof value === 'string' && VALID_COLORS.has(value as SurfCollectionColor)) {
    return value as SurfCollectionColor
  }
  return COLOR_ROTATION[Math.abs(fallbackIndex) % COLOR_ROTATION.length]
}

function wouldCreateCycle(
  collections: readonly SurfCollection[],
  id: string,
  candidateParentId: string | null
): boolean {
  if (!candidateParentId) return false
  if (candidateParentId === id) return true
  const byId = new Map(collections.map((c) => [c.id, c]))
  let current: string | null = candidateParentId
  const seen = new Set<string>([id])
  while (current) {
    if (seen.has(current)) return true
    seen.add(current)
    current = byId.get(current)?.parentId ?? null
  }
  return false
}

export function sanitizeSurfCollectionsSnapshot(input: unknown): SurfCollectionsSnapshot {
  if (!input || typeof input !== 'object') {
    return defaultSurfCollectionsSnapshot()
  }
  const raw = input as Partial<SurfCollectionsSnapshot>
  const rawCollections = Array.isArray(raw.collections) ? raw.collections : []
  const rawItems = Array.isArray(raw.items) ? raw.items : []

  const seenCollectionIds = new Set<string>()
  const collections: SurfCollection[] = []
  for (let i = 0; i < rawCollections.length; i++) {
    const entry = rawCollections[i]
    if (!entry || typeof entry !== 'object') continue
    const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : ''
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    if (!id || !name || seenCollectionIds.has(id)) continue
    seenCollectionIds.add(id)
    collections.push({
      id,
      name: name.slice(0, 80),
      parentId:
        typeof entry.parentId === 'string' && entry.parentId.trim() ? entry.parentId.trim() : null,
      color: normalizeColor(entry.color, i),
      createdAt:
        typeof entry.createdAt === 'string' && entry.createdAt
          ? entry.createdAt
          : new Date().toISOString()
    })
  }

  for (const col of collections) {
    if (
      col.parentId &&
      (!seenCollectionIds.has(col.parentId) || wouldCreateCycle(collections, col.id, col.parentId))
    ) {
      col.parentId = null
    }
  }

  const seenItemIds = new Set<string>()
  const items: SurfCollectionItem[] = []
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue
    const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : ''
    const rawCollectionId =
      entry.collectionId === null || entry.collectionId === undefined
        ? null
        : typeof entry.collectionId === 'string'
          ? entry.collectionId.trim() || null
          : ''
    if (
      !id ||
      rawCollectionId === '' ||
      (rawCollectionId !== null && !seenCollectionIds.has(rawCollectionId)) ||
      seenItemIds.has(id)
    ) {
      continue
    }
    const collectionId = rawCollectionId
    const normalizedUrl = normalizeCollectionUrl(entry.url)
    if (!normalizedUrl) continue
    seenItemIds.add(id)
    const rawTitle = typeof entry.title === 'string' ? entry.title.trim() : ''
    items.push({
      id,
      collectionId,
      url: normalizedUrl,
      title: (rawTitle || extractCollectionHost(normalizedUrl)).slice(0, 200),
      addedAt:
        typeof entry.addedAt === 'string' && entry.addedAt
          ? entry.addedAt
          : new Date().toISOString()
    })
  }

  const selectedCollectionId =
    typeof raw.selectedCollectionId === 'string' && seenCollectionIds.has(raw.selectedCollectionId)
      ? raw.selectedCollectionId
      : (collections[0]?.id ?? null)

  return {
    version: 1,
    collections,
    items,
    selectedCollectionId
  }
}

export function applySurfCollectionsMutation(
  current: SurfCollectionsSnapshot,
  mutation: SurfCollectionsMutation,
  nowIso = new Date().toISOString()
): SurfCollectionsMutationResult {
  const base = sanitizeSurfCollectionsSnapshot(current)

  if (mutation.type === 'create-collection') {
    const name = typeof mutation.name === 'string' ? mutation.name.trim().slice(0, 80) : ''
    if (!name) {
      return {
        ok: false,
        error: pickLang('Koleksiyon adı boş olamaz.', 'Collection name cannot be empty.')
      }
    }
    const parentId =
      mutation.parentId && base.collections.some((c) => c.id === mutation.parentId)
        ? mutation.parentId
        : null
    const id = makeId('col')
    const created: SurfCollection = {
      id,
      name,
      parentId,
      color: normalizeColor(mutation.color, base.collections.length),
      createdAt: nowIso
    }
    const snapshot: SurfCollectionsSnapshot = {
      version: 1,
      collections: [...base.collections, created],
      items: base.items,
      selectedCollectionId: id
    }
    return { ok: true, snapshot, collectionId: id }
  }

  if (mutation.type === 'edit-collection') {
    const target = base.collections.find((c) => c.id === mutation.id)
    if (!target)
      return { ok: false, error: pickLang('Koleksiyon bulunamadı.', 'Collection not found.') }
    const nextName = mutation.name !== undefined ? mutation.name.trim().slice(0, 80) : target.name
    if (!nextName) {
      return {
        ok: false,
        error: pickLang('Koleksiyon adı boş olamaz.', 'Collection name cannot be empty.')
      }
    }

    let nextParentId = target.parentId
    if (mutation.parentId !== undefined) {
      if (mutation.parentId === null) {
        nextParentId = null
      } else if (
        base.collections.some((c) => c.id === mutation.parentId) &&
        !wouldCreateCycle(base.collections, target.id, mutation.parentId)
      ) {
        nextParentId = mutation.parentId
      } else {
        return { ok: false, error: pickLang('Geçersiz üst klasör.', 'Invalid parent folder.') }
      }
    }

    const nextColor = mutation.color !== undefined ? normalizeColor(mutation.color) : target.color

    const snapshot: SurfCollectionsSnapshot = {
      ...base,
      collections: base.collections.map((c) =>
        c.id === target.id ? { ...c, name: nextName, parentId: nextParentId, color: nextColor } : c
      )
    }
    return { ok: true, snapshot, collectionId: target.id }
  }

  if (mutation.type === 'delete-collection') {
    const target = base.collections.find((c) => c.id === mutation.id)
    if (!target)
      return { ok: false, error: pickLang('Koleksiyon bulunamadı.', 'Collection not found.') }
    const nextCollections = base.collections
      .filter((c) => c.id !== target.id)
      .map((c) => (c.parentId === target.id ? { ...c, parentId: target.parentId } : c))
    const nextItems = base.items.filter((item) => item.collectionId !== target.id)
    const nextSelected =
      base.selectedCollectionId === target.id
        ? (nextCollections[0]?.id ?? null)
        : base.selectedCollectionId
    return {
      ok: true,
      snapshot: {
        version: 1,
        collections: nextCollections,
        items: nextItems,
        selectedCollectionId: nextSelected
      }
    }
  }

  if (mutation.type === 'add-links') {
    const targetCollectionId =
      mutation.collectionId === null || mutation.collectionId === undefined
        ? null
        : typeof mutation.collectionId === 'string'
          ? mutation.collectionId.trim() || null
          : ''
    if (targetCollectionId === '') {
      return { ok: false, error: pickLang('Hedef klasör bulunamadı.', 'Target folder not found.') }
    }
    const target =
      targetCollectionId === null
        ? null
        : (base.collections.find((c) => c.id === targetCollectionId) ?? null)
    if (targetCollectionId !== null && !target) {
      return { ok: false, error: pickLang('Hedef klasör bulunamadı.', 'Target folder not found.') }
    }
    const rawLinks = Array.isArray(mutation.links) ? mutation.links : []
    if (rawLinks.length === 0) {
      return {
        ok: false,
        error: pickLang('Eklenecek geçerli bağlantı yok.', 'No valid links to add.')
      }
    }

    const existingKeys = new Set(
      base.items
        .filter((item) => item.collectionId === targetCollectionId)
        .map((item) => canonicalUrlKey(item.url))
    )

    const added: SurfCollectionItem[] = []
    let duplicateCount = 0

    for (const rawLink of rawLinks) {
      const normalized = normalizeCollectionUrl(rawLink.url)
      if (!normalized) continue
      const key = canonicalUrlKey(normalized)
      if (existingKeys.has(key)) {
        duplicateCount += 1
        continue
      }
      existingKeys.add(key)
      const cleanTitle =
        typeof rawLink.title === 'string' && rawLink.title.trim()
          ? rawLink.title.trim().slice(0, 200)
          : extractCollectionHost(normalized)
      added.push({
        id: makeId('lnk'),
        collectionId: targetCollectionId,
        url: normalized,
        title: cleanTitle,
        addedAt: nowIso
      })
    }

    if (added.length === 0 && duplicateCount === 0) {
      return {
        ok: false,
        error: pickLang(
          'Geçerli bir web adresi girin (ör. x.com).',
          'Enter a valid web address (e.g. x.com).'
        )
      }
    }

    return {
      ok: true,
      snapshot: {
        ...base,
        items: [...added, ...base.items],
        selectedCollectionId: targetCollectionId ?? base.selectedCollectionId
      },
      collectionId: targetCollectionId ?? undefined,
      addedCount: added.length,
      duplicateCount
    }
  }

  if (mutation.type === 'edit-link') {
    const target = base.items.find((item) => item.id === mutation.itemId)
    if (!target) return { ok: false, error: pickLang('Bağlantı bulunamadı.', 'Link not found.') }

    const nextTitle =
      mutation.title !== undefined ? mutation.title.trim().slice(0, 200) : target.title
    if (!nextTitle)
      return {
        ok: false,
        error: pickLang('Bağlantı adı boş olamaz.', 'Link title cannot be empty.')
      }

    let nextUrl = target.url
    if (mutation.url !== undefined) {
      const normalized = normalizeCollectionUrl(mutation.url)
      if (!normalized) {
        return {
          ok: false,
          error: pickLang(
            'Geçerli bir web adresi girin (ör. x.com).',
            'Enter a valid web address (e.g. x.com).'
          )
        }
      }
      nextUrl = normalized
    }

    let nextCollectionId = target.collectionId
    if (mutation.collectionId !== undefined) {
      if (mutation.collectionId === null) {
        nextCollectionId = null
      } else if (!base.collections.some((c) => c.id === mutation.collectionId)) {
        return {
          ok: false,
          error: pickLang('Hedef klasör bulunamadı.', 'Target folder not found.')
        }
      } else {
        nextCollectionId = mutation.collectionId
      }
    }

    const nextKey = canonicalUrlKey(nextUrl)
    const duplicate = base.items.some(
      (item) =>
        item.id !== target.id &&
        item.collectionId === nextCollectionId &&
        canonicalUrlKey(item.url) === nextKey
    )
    if (duplicate) {
      return {
        ok: false,
        error:
          nextCollectionId === null
            ? pickLang(
                'Bu bağlantı kök yer imlerinde zaten var.',
                'This link already exists in root bookmarks.'
              )
            : pickLang(
                'Bu bağlantı hedef klasörde zaten var.',
                'This link already exists in the target folder.'
              )
      }
    }

    return {
      ok: true,
      snapshot: {
        ...base,
        items: base.items.map((item) =>
          item.id === target.id
            ? { ...item, title: nextTitle, url: nextUrl, collectionId: nextCollectionId }
            : item
        )
      },
      collectionId: nextCollectionId ?? undefined
    }
  }

  if (mutation.type === 'remove-link') {
    const exists = base.items.some((item) => item.id === mutation.itemId)
    if (!exists) return { ok: false, error: pickLang('Bağlantı bulunamadı.', 'Link not found.') }
    return {
      ok: true,
      snapshot: {
        ...base,
        items: base.items.filter((item) => item.id !== mutation.itemId)
      }
    }
  }

  if (mutation.type === 'select-collection') {
    const nextSelected =
      mutation.collectionId && base.collections.some((c) => c.id === mutation.collectionId)
        ? mutation.collectionId
        : null
    return {
      ok: true,
      snapshot: {
        ...base,
        selectedCollectionId: nextSelected
      },
      collectionId: nextSelected ?? undefined
    }
  }

  return { ok: false, error: pickLang('Bilinmeyen işlem.', 'Unknown operation.') }
}
