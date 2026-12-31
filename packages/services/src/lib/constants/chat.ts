import { MentionItemType, type MentionItem } from '@deta/editor'
import { pickLang } from '@deta/utils/i18n'

export enum ContextItemTypes {
  RESOURCE = 'resource',
  SCREENSHOT = 'screenshot',
  SPACE = 'space',
  PAGE_TAB = 'page-tab',
  ACTIVE_TAB = 'active-tab',
  ACTIVE_SPACE = 'active-context',
  INBOX = 'inbox',
  EVERYTHING = 'everything',
  WIKIPEDIA = 'wikipedia',
  WEB_SEARCH = 'web-search',
  BROWSING_HISTORY = 'browsing-history'
}

export const NO_CONTEXT_MENTION = {
  id: 'general',
  get label(): string {
    return pickLang('Bağlam Yok', 'No Context')
  },
  get suggestionLabel(): string {
    return pickLang('Bağlam Yok', 'No Context')
  },
  aliases: ['general', 'none', 'no context'],
  icon: 'icon;;circle',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const EVERYTHING_MENTION = {
  id: ContextItemTypes.EVERYTHING,
  label: 'Nitorel Surf',
  get suggestionLabel(): string {
    return pickLang('Tüm Kitaplığım', 'All My Library')
  },
  aliases: ['everything', 'all my stuff', 'all your stuff', 'surf'],
  icon: 'icon;;save',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const INBOX_MENTION = {
  id: ContextItemTypes.INBOX,
  get label(): string {
    return pickLang('Gelen Kutusu', 'Inbox')
  },
  get suggestionLabel(): string {
    return pickLang('Gelen Kutusu', 'Inbox')
  },
  aliases: ['inbox', 'home', 'stuff', 'surf', 'recent'],
  icon: 'icon;;circle-dot',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const ACTIVE_CONTEXT_MENTION = {
  id: ContextItemTypes.ACTIVE_SPACE,
  get label(): string {
    return pickLang('Etkin', 'Active')
  },
  get suggestionLabel(): string {
    return pickLang('Etkin Defter', 'Active Notebook')
  },
  icon: 'icon;;sparkles',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const ACTIVE_TAB_MENTION = {
  id: ContextItemTypes.ACTIVE_TAB,
  get label(): string {
    return pickLang('Etkin Sekme', 'Active Tab')
  },
  get suggestionLabel(): string {
    return pickLang('Etkin Sekme', 'Active Tab')
  },
  aliases: ['tab', 'active'],
  icon: 'icon;;sparkles',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const TABS_MENTION = {
  id: 'tabs',
  get label(): string {
    return pickLang('Sekmeler', 'Tabs')
  },
  get suggestionLabel(): string {
    return pickLang('Açık Sekmeler', 'Open Tabs')
  },
  aliases: ['tabs', 'context', 'active'],
  icon: 'icon;;world',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const WIKIPEDIA_SEARCH_MENTION = {
  id: ContextItemTypes.WIKIPEDIA,
  label: 'Wikipedia',
  get suggestionLabel(): string {
    return pickLang('Wikipedia’ya Sor', 'Ask Wikipedia')
  },
  aliases: ['wiki'],
  icon: 'image;;https://en.wikipedia.org/static/favicon/wikipedia.ico',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const BROWSER_HISTORY_MENTION = {
  id: ContextItemTypes.BROWSING_HISTORY,
  get label(): string {
    return pickLang('Gezinme Geçmişi', 'Browsing History')
  },
  get suggestionLabel(): string {
    return pickLang('Gezinme Geçmişi', 'Browsing History')
  },
  aliases: ['history', 'browser history', 'tabs'],
  icon: 'icon;;history',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const WEB_SEARCH_MENTION = {
  id: ContextItemTypes.WEB_SEARCH,
  get label(): string {
    return pickLang('Web Araması', 'Web Search')
  },
  get suggestionLabel(): string {
    return pickLang('Web Araması', 'Web Search')
  },
  aliases: ['web', 'web search'],
  icon: 'icon;;world',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const MODEL_CLAUDE_MENTION = {
  id: 'model-anthropic',
  label: 'Claude',
  get suggestionLabel(): string {
    return pickLang('Claude’a Sor', 'Ask Claude')
  },
  aliases: ['anthropic', 'claude', 'sonnet'],
  icon: 'icon;;claude',
  type: MentionItemType.MODEL,
  hideInSearch: false
} as MentionItem

export const MODEL_GPT_MENTION = {
  id: 'model-openai',
  label: 'ChatGPT',
  get suggestionLabel(): string {
    return pickLang('ChatGPT’ye Sor', 'Ask ChatGPT')
  },
  aliases: ['openai', 'gpt', 'gpt-4o'],
  icon: 'icon;;open-ai',
  type: MentionItemType.MODEL,
  hideInSearch: false
} as MentionItem

export const MODEL_GEMINI_MENTION = {
  id: 'model-gemini',
  label: 'Gemini',
  get suggestionLabel(): string {
    return pickLang('Gemini’ye Sor', 'Ask Gemini')
  },
  aliases: ['gemini', 'flash'],
  icon: 'icon;;gemini',
  type: MentionItemType.MODEL,
  hideInSearch: false
} as MentionItem

export const NOTE_MENTION = {
  id: 'note',
  get label(): string {
    return pickLang('Not', 'Note')
  },
  get suggestionLabel(): string {
    return pickLang('Bu Not', 'This Note')
  },
  aliases: ['this', 'myself', 'active'],
  icon: 'icon;;docs',
  type: MentionItemType.BUILT_IN
} as MentionItem

export const BUILT_IN_MENTIONS_BASE = [
  TABS_MENTION,
  EVERYTHING_MENTION,
  MODEL_CLAUDE_MENTION,
  MODEL_GPT_MENTION,
  MODEL_GEMINI_MENTION
  //NO_CONTEXT_MENTION
  // WIKIPEDIA_SEARCH_MENTION // This is a conditional mention, depends on user settings
]
