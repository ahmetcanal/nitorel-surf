import { pickLang, type AppLanguage } from '../../../shared/lang.mjs'

export const GITHUB_ORIGIN = 'https://github.com'
export const GITHUB_REPOS_KEY = 'nitorel-github-panel-repos-v1'

export function isGitHubUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    const url = new URL(raw)
    return url.origin === GITHUB_ORIGIN && !url.username && !url.password
  } catch {
    return false
  }
}

function pullSearch(query: string): string {
  const url = new URL('/pulls', GITHUB_ORIGIN)
  url.searchParams.set('q', query)
  return url.href
}

export type GitHubView = {
  readonly id: 'mine' | 'review' | 'failed' | 'notifications'
  readonly label: string
  readonly url: string
}

export const GITHUB_VIEWS: readonly GitHubView[] = [
  {
    id: 'mine',
    get label(): string {
      return pickLang('PR’larım', 'My PRs')
    },
    url: pullSearch('is:open is:pr author:@me')
  },
  {
    id: 'review',
    get label(): string {
      return pickLang('İnceleme', 'Review')
    },
    url: pullSearch('is:open is:pr user-review-requested:@me')
  },
  {
    id: 'failed',
    get label(): string {
      return pickLang('Başarısız durumlar', 'Failed checks')
    },
    url: pullSearch('is:open is:pr author:@me status:failure')
  },
  {
    id: 'notifications',
    get label(): string {
      return pickLang('Bildirimler', 'Notifications')
    },
    url: GITHUB_ORIGIN + '/notifications'
  }
]

export function getGitHubViewLabel(id: GitHubView['id'], lang?: AppLanguage): string {
  switch (id) {
    case 'mine':
      return pickLang('PR’larım', 'My PRs', lang)
    case 'review':
      return pickLang('İnceleme', 'Review', lang)
    case 'failed':
      return pickLang('Başarısız durumlar', 'Failed checks', lang)
    case 'notifications':
      return pickLang('Bildirimler', 'Notifications', lang)
  }
}

export function normalizeGitHubRepo(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null
  const value = raw.trim()
  let slug = value
  if (isGitHubUrl(value)) {
    const url = new URL(value)
    if (url.search || url.hash) return null
    slug = url.pathname.replace(/^\/|\/$/g, '')
  }
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})\/[a-zA-Z0-9_.-]{1,100}$/.test(slug)) return null
  const [owner, repo] = slug.split('/')
  if (owner.endsWith('-') || repo === '.' || repo === '..') return null
  return slug
}

export function repoPullsUrl(raw: unknown): string | null {
  const repo = normalizeGitHubRepo(raw)
  return repo ? GITHUB_ORIGIN + '/' + repo + '/pulls' : null
}

export function normalizeGitHubRepos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const results: string[] = []
  const seen = new Set<string>()
  for (const item of raw.slice(0, 100)) {
    const repo = normalizeGitHubRepo(item)
    if (!repo || seen.has(repo.toLowerCase())) continue
    seen.add(repo.toLowerCase())
    results.push(repo)
    if (results.length === 20) break
  }
  return results
}

export function loadGitHubRepos(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    return normalizeGitHubRepos(JSON.parse(storage.getItem(GITHUB_REPOS_KEY) ?? '[]'))
  } catch {
    return []
  }
}
