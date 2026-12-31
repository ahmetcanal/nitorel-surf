import type { AITool } from '@deta/types'
import { pickLang } from '@deta/utils/i18n'

export const AI_TOOLS = [
  {
    id: 'websearch',
    get name(): string {
      return pickLang('Web Araması', 'Web Search')
    },
    icon: 'world',
    active: true,
    disabled: false
  },
  {
    id: 'surflet',
    get name(): string {
      return pickLang('Uygulama Oluşturma', 'App Generation')
    },
    icon: 'code',
    active: true,
    disabled: false
  },
  {
    id: 'image-generation',
    get name(): string {
      return pickLang('Görsel Oluşturma', 'Image Generation')
    },
    icon: 'screenshot',
    active: false,
    disabled: true
  }
] as AITool[]
