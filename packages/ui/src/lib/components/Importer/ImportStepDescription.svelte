<script lang="ts">
  import { onDestroy } from 'svelte'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { BrowserTypeItem } from '@deta/types'
  import type { ImportStatus } from './ImporterV2.svelte'

  export let currentStepIdx: number = 0
  export let selectedBrowser: BrowserTypeItem | null = null
  export let importStatus: ImportStatus
  export let initialImport: boolean = false

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )
</script>

{#if currentStepIdx === 0}
  <p>
    {L(
      'Nitorel Surf, kaldığın yerden devam edebilmen için eski tarayıcındaki geçmişi ve yer imlerini içe aktarabilir.',
      'Nitorel Surf can import history and bookmarks from your previous browser so you can pick up right where you left off.'
    )}
  </p>
  {#if initialImport}
    <p>
      {L(
        'Nitorel Surf’ten önce hangi tarayıcıyı kullanıyordun?',
        'Which browser were you using before Nitorel Surf?'
      )}
    </p>
  {/if}
{:else if currentStepIdx === 1}
  <p>
    {L(
      `${selectedBrowser?.name} tarayıcısından Nitorel Surf’e hangi verileri aktarmak istediğini seç.`,
      `Choose which data to import from ${selectedBrowser?.name} into Nitorel Surf.`
    )}
  </p>
{:else if currentStepIdx === 2 && (importStatus === 'idle' || importStatus === 'importing')}
  <p>
    {L(
      `Verilerin ${selectedBrowser?.name} tarayıcısından Nitorel Surf’e aktarılıyor. Bu birkaç saniye sürebilir.`,
      `Importing your data from ${selectedBrowser?.name} into Nitorel Surf. This may take a few seconds.`
    )}
  </p>
{:else if currentStepIdx === 2 && importStatus === 'done'}
  <p>
    {L(
      `${selectedBrowser?.name} verilerin Nitorel Surf’e başarıyla aktarıldı!`,
      `Your ${selectedBrowser?.name} data has been imported into Nitorel Surf!`
    )}
  </p>
{:else if currentStepIdx === 2 && importStatus === 'error'}
  <p>
    {L(
      `${selectedBrowser?.name} tarayıcısından içe aktarılamadı. Kurulu ve kapalı olduğundan emin olup tekrar dene.`,
      `Could not import from ${selectedBrowser?.name}. Make sure it is installed and closed, then try again.`
    )}
  </p>
  <p>
    {L('Sorun devam ederse bir kayıt aç:', 'If the problem persists, open an issue on:')}
    <a href="https://github.com/ahmetcanal/nitorel-surf/issues">GitHub</a>
  </p>
{:else if currentStepIdx === 3}
  <p>
    {L(
      'İçe aktarılan verilerin artık Nitorel Surf’ün web’den kaydettiğin her şeyin merkezi olan Kitaplık’ta kayıtlı.',
      'Your imported data is now saved in Library, the home for everything you save from the web in Nitorel Surf.'
    )}
  </p>

  <p>
    {L(
      'İçe aktarılan verileri keşfetmek için Kitaplık’ı aç ya da kısayollardan birini kullan:',
      'Open Library or use one of these shortcuts to explore your imported data:'
    )}
  </p>
{/if}

<style lang="scss">
  p {
    font-family: 'Inter', sans-serif;
    font-size: 1.25rem;
    line-height: 1.5;
    color: #6c6760;
    text-wrap: pretty;

    :global(.dark) & {
      color: #f2ede3;
    }
  }
</style>
