<script lang="ts">
  import { onDestroy } from 'svelte'
  import { Icon, type Icons } from '@deta/icons'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { ImportStatus } from './ImporterV2.svelte'

  export let label: string
  export let icon: Icons
  export let status: ImportStatus = 'idle'
  export let count: number = 0
  export let checked: boolean = false
  export let disabled: boolean = false

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )
</script>

<!-- svelte-ignore a11y-label-has-associated-control -->
<label class="data-item" class:data-item--disabled={disabled}>
  <div class="data-label">
    <Icon name={icon} size="22px" />
    <div class="data-name">{label}</div>
  </div>

  {#if disabled}
    <div>
      {#if status === 'idle'}
        {L('Henüz desteklenmiyor', 'Not supported yet')}
      {:else}
        {L('Atlandı', 'Skipped')}
      {/if}
    </div>
  {:else if status === 'idle'}
    <input type="checkbox" bind:checked />
  {:else if status === 'importing'}
    <Icon name="spinner" size="20px" />
  {:else if status === 'done'}
    <div class="data-label">
      <div class="data-count">
        {L(`${count} içe aktarıldı`, `${count} imported`)}
      </div>
      <Icon name="check" size="20px" />
    </div>
  {:else if status === 'error'}
    <Icon name="alert-triangle" size="20px" className="text-orange-500" />
  {/if}
</label>

<style lang="scss">
  .data-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem;
    border-radius: 12px;
    background-color: #fbf7ee;
    color: #1b1712;

    :global(.dark) & {
      color: #ebe6dd;
      background-color: #2f2b26;
    }

    &.data-item--disabled {
      opacity: 0.5;
    }

    input[type='checkbox'] {
      cursor: pointer;
      width: 20px;
      height: 20px;
      margin-left: auto;

      &:disabled {
        opacity: 0.5;
      }
    }

    .data-label {
      display: flex;
      align-items: center;
      gap: 1rem;

      .data-name {
        font-size: 1.2rem;
        font-weight: 500;
      }
    }
  }
</style>
