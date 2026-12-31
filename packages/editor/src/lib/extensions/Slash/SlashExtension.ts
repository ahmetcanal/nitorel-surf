import { Extension } from '@tiptap/core'
import { pickLang } from '@deta/utils/i18n'
import Suggestion from '../../utilities/Suggestion'

export default Extension.create({
  name: 'slash',

  addOptions() {
    return {
      suggestion: {
        char: '/',
        allowSpaces: true,
        preventReTrigger: true,
        dismissOnSpace: true,
        get placeholder(): string {
          return pickLang('Ekle…', 'Insert…')
        }
      }
    }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion
      })
    ]
  }
})
