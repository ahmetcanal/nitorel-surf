import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSearchSuggestionEngine, SEARCH_ENGINES } from '@deta/utils/browser'

describe('getSearchSuggestionEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends nothing while search suggestions are off (the default)', () => {
    expect(getSearchSuggestionEngine(undefined)).toBeNull()
    expect(getSearchSuggestionEngine({ search_engine: 'google' })).toBeNull()
    expect(
      getSearchSuggestionEngine({ search_engine: 'google', search_suggestions: false })
    ).toBeNull()
  })

  it('asks Google when suggestions are on and Google is the engine', async () => {
    const engine = getSearchSuggestionEngine({ search_engine: 'google', search_suggestions: true })
    expect(engine?.key).toBe('google')

    const fetchJSON = vi.fn(async () => ['kedi', ['kedi maması', 'kedi kumu']])
    vi.stubGlobal('window', { api: { fetchJSON } })
    await expect(engine!.getCompletions!('kedi')).resolves.toEqual(['kedi maması', 'kedi kumu'])
    expect(fetchJSON).toHaveBeenCalledTimes(1)
    expect(String((fetchJSON.mock.calls[0] as unknown[])[0])).toMatch(
      /^https:\/\/suggestqueries\.google\.com\//
    )
  })

  it('never falls back to Google for engines without suggestions', () => {
    for (const e of SEARCH_ENGINES.filter((e) => !e.getCompletions)) {
      expect(
        getSearchSuggestionEngine({ search_engine: e.key, search_suggestions: true })
      ).toBeNull()
    }
    expect(
      getSearchSuggestionEngine({ search_engine: 'duckduckgo', search_suggestions: true })
    ).toBeNull()
  })
})
