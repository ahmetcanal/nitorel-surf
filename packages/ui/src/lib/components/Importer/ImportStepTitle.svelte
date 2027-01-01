<script lang="ts">
  import { onDestroy } from 'svelte'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { BrowserTypeItem } from '@deta/types'
  import type { ImportStatus } from './ImporterV2.svelte'

  export let currentStepIdx: number = 0
  export let selectedBrowser: BrowserTypeItem | null = null
  export let importStatus: ImportStatus

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )
</script>

{#if currentStepIdx === 0}
  <h1>{L('Kaldığın Yerden Devam Et', 'Pick Up Where You Left Off')}</h1>
{:else if currentStepIdx === 1}
  <h1>
    {L(
      `Verilerini ${selectedBrowser?.name} Tarayıcısından İçe Aktar`,
      `Import Your Data from ${selectedBrowser?.name}`
    )}
  </h1>
{:else if currentStepIdx === 2 && (importStatus === 'idle' || importStatus === 'importing')}
  <h1>{L('Verilerin İçe Aktarılıyor...', 'Importing Your Data...')}</h1>
{:else if currentStepIdx === 2 && importStatus === 'done'}
  <h1>{L('Hazırsın! 🎉', 'You’re All Set! 🎉')}</h1>
{:else if currentStepIdx === 2 && importStatus === 'error'}
  <h1>{L('Bir şeyler ters gitti!', 'Something went wrong!')}</h1>
{:else if currentStepIdx === 3}
  <h1>{L('Sonraki Adımlar', 'Next Steps')}</h1>
{/if}

<style lang="scss">
  h1 {
    font-size: 2.5rem;
    line-height: 1.33;
    font-weight: 400;
    color: #38342e;
    margin-top: 0.75rem;
    margin-bottom: 2rem;
    text-wrap: balance;
    letter-spacing: -0.005rem;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;

    :global(.dark) & {
      color: #ffffff;
    }
  }
</style>
