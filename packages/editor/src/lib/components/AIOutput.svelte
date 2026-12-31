<script lang="ts">
  import { fromStore } from 'svelte/store'
  import type { NodeViewProps } from '@tiptap/core'
  import { NodeViewWrapper, NodeViewContent } from 'svelte-tiptap'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  let { node, updateAttributes } = $$props
  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
</script>

<NodeViewWrapper class="svelte-component" as="output">
  <span class="label" contenteditable="true">{L('AI Çıktısı', 'AI Output')}</span>

  <!-- Content is inserted here -->
  <NodeViewContent />
</NodeViewWrapper>
