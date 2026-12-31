<script lang="ts">
  import { fromStore } from 'svelte/store'
  import { useClipboard } from '@deta/utils/browser'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'

  import Button, { type ButtonKind } from './Button.svelte'

  export let text = ''
  export let tooltip: string | undefined = undefined
  export let kind: ButtonKind = 'standard'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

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
