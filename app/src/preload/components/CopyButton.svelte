<script lang="ts">
  import { onDestroy } from 'svelte'
  import { useClipboard } from '@deta/utils/browser'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'

  import Button, { type ButtonKind } from './Button.svelte'

  export let text = ''
  export let tooltip: string | undefined = undefined
  export let kind: ButtonKind = 'standard'

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )

  const { copy, copied } = useClipboard()
</script>

<Button
  on:click={() => copy(text)}
  tooltip={tooltip ?? L('Panoya kopyala', 'Copy to clipboard')}
  {kind}
  {...$$restProps}
>
  {#if $copied}
    <Icon name="check" />
  {:else}
    <Icon name="copy" />
  {/if}
</Button>

<style lang="scss">
</style>
