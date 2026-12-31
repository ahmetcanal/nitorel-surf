<script lang="ts">
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Dropdown, type DropdownItem } from '@deta/ui'

  let {
    disabled = false,
    onFileSelect,
    onMentionSelect,
    side = 'bottom',
    align = 'start',
  }: {
    disabled?: boolean
    onFileSelect: () => void
    onMentionSelect?: () => void,
    side?: 'top' | 'right' | 'bottom' | 'left',
    align?: 'start' | 'center' | 'end',
  } = $props()

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const items = $derived([
    {
      id: 'add-file',
      label: L('Yerel Dosya İçe Aktar (PDF, Görsel)', 'Import Local File (PDF, Image)'),
      icon: 'folder.open',
      action: onFileSelect
    },
    { type: 'separator' },
    {
      id: 'mentions',
      label: L(
        'Sekmelerden, Defterlerden ve Kaynaklardan Bahset',
        'Mention Tabs, Notebooks, and Resources'
      ),
      icon: 'note',
      description: L(
        'Sekmelerinden, defterlerinden ya da kayıtlı kaynaklarından bahsetmek ve onları bağlamda kullanmak için @ yaz.',
        'Type @ to mention your tabs, notebooks, or saved resources and use them as context.'
      ),
      action: onMentionSelect
    }
  ] as DropdownItem[])
</script>

<Dropdown
  {items}
  triggerText={L('Bağlam Ekle', 'Add Context')}
  triggerIcon="add"
  {side}
  {align}
  {disabled}
/>
