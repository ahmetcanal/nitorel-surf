import { type MentionItem } from '@deta/editor'
import type { ActionProvider, TeletypeAction } from '../types'
import { generateUUID, useLogScope, parseStringIntoBrowserLocation } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { type TeletypeService } from '../teletypeService'

export class CurrentQueryProvider implements ActionProvider {
  readonly name = 'current-query'
  readonly isLocal = true // Instant, no async operations
  private readonly log = useLogScope('CurrentQueryProvider')
  private readonly service: TeletypeService

  constructor(service: TeletypeService) {
    this.service = service
  }

  canHandle(query: string): boolean {
    const trimmedQuery = query.trim()
    if (trimmedQuery.length < 2) return false

    const url = parseStringIntoBrowserLocation(trimmedQuery)
    return !url
  }

  async getActions(query: string, _mentions: MentionItem[]): Promise<TeletypeAction[]> {
    const trimmedQuery = query.trim()
    if (trimmedQuery.length < 2) return []
    // Return only the current query as instant search action
    return [this.createSearchAction(trimmedQuery)]
  }

  private createSearchAction(query: string): TeletypeAction {
    return {
      id: `search-${generateUUID()}`,
      name: query,
      icon: 'search',
      section: pickLang('Arama Önerileri', 'Search Suggestions'),
      priority: 90, // Highest priority to appear at top
      keywords: ['search', 'current', 'query'],
      description: ``,
      buttonText: pickLang('Web’de Ara', 'Search the Web'),
      handler: async () => {
        await this.service.navigateToUrlOrSearch(query)
      }
    }
  }
}
