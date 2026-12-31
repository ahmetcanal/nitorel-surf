import { pickLang } from '@deta/utils/i18n'
import type { SlashMenuItem } from './types'

export const BUILT_IN_SLASH_COMMANDS = [
  {
    id: 'plain-text',
    icon: 'paragraph',
    get title(): string {
      return pickLang('Düz Metin', 'Plain Text')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['plain', 'text', 'paragraph', 'p'],
    command: (_, editor, range) => {
      editor.chain().focus().deleteRange(range).setParagraph().run()
    }
  },
  {
    id: 'heading-1',
    icon: 'h1',
    get title(): string {
      return pickLang('Başlık 1', 'Heading 1')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['1', 'first', 'heading', 'title', 'header', '#'],
    tagline: '#',
    command: (_, editor, range) => {
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 1 }).run()
    }
  },
  {
    id: 'heading-2',
    icon: 'h2',
    get title(): string {
      return pickLang('Başlık 2', 'Heading 2')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['2', 'second', 'heading', 'title', 'header', '##'],
    tagline: '##',
    command: (_, editor, range) => {
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 2 }).run()
    }
  },
  {
    id: 'heading-3',
    icon: 'h3',
    get title(): string {
      return pickLang('Başlık 3', 'Heading 3')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['3', 'third', 'heading', 'title', 'header', '###'],
    tagline: '###',
    command: (_, editor, range) => {
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 3 }).run()
    }
  },
  {
    id: 'list-bulleted',
    icon: 'list',
    get title(): string {
      return pickLang('Madde İşaretli Liste', 'Bulleted List')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['list', 'bullet', '-', 'unordered', '•'],
    tagline: '‒',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().toggleBulletList().run()
    }
  },
  {
    id: 'list-numbered',
    icon: 'list-numbered',
    get title(): string {
      return pickLang('Numaralı Liste', 'Numbered List')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: [
      'list',
      'numbered',
      'ordered',
      '1.',
      '2.',
      '3.',
      '4.',
      '5.',
      '6.',
      '7.',
      '8.',
      '9.',
      '10.'
    ],
    tagline: '1.',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().toggleOrderedList().run()
    }
  },
  {
    id: 'list-tasks',
    icon: 'list-check',
    get title(): string {
      return pickLang('Yapılacaklar Listesi', 'Task List')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['list', 'tasks', 'to do', 'checked', 'unchecked', '[]'],
    tagline: '[]',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().toggleTaskList().run()
    }
  },
  {
    id: 'details-block',
    icon: 'list-details',
    get title(): string {
      return pickLang('Açılır Liste', 'Toggle List')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['list', 'block', '>', 'details', 'summary'],
    tagline: '>',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().setDetails().run()
    }
  },
  {
    id: 'table-block',
    icon: 'table',
    get title(): string {
      return pickLang('Tablo', 'Table')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['table', 'grid', '|'],
    tagline: '',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().insertTable().run()
    }
  },
  {
    id: 'blockquote',
    icon: 'quote',
    get title(): string {
      return pickLang('Alıntı', 'Quote')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['quote', '|'],
    tagline: '|',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().toggleBlockquote().run()
    }
  },
  {
    id: 'code-block',
    icon: 'code-block',
    get title(): string {
      return pickLang('Kod Bloğu', 'Code Block')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['code', 'block', '```'],
    tagline: '```',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().toggleCodeBlock().run()
    }
  },
  {
    id: 'divider',
    icon: 'minus',
    get title(): string {
      return pickLang('Ayırıcı', 'Divider')
    },
    get section(): string {
      return pickLang('Ekle', 'Insert')
    },
    keywords: ['divider', 'horizontal rule', 'line', '---'],
    tagline: '---',
    command: (_, editor, range) => {
      editor.chain().deleteRange(range).focus().setHorizontalRule().run()
    }
  }
] as SlashMenuItem[]
