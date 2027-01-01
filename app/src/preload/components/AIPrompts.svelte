<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte'

  import { Icon } from '@deta/icons'
  import { tooltip } from '@deta/utils/dom'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { WebViewEventTransform } from '@deta/types'

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )

  const dispatch = createEventDispatcher<{ click: WebViewEventTransform['type'] }>()

  const runAIAction = (action: WebViewEventTransform['type']) => {
    dispatch('click', action)
  }
</script>

<div class="actions">
  <button
    on:click|preventDefault|stopPropagation={() => runAIAction('summarize')}
    use:tooltip={{
      text: L('Özetle', 'Summarize'),
      position: 'top'
    }}
  >
    <!-- <div>Summarize</div> -->
    <Icon name="circle-dot" />
  </button>

  <!-- <button
    on:click|preventDefault|stopPropagation={() => runAIAction('explain')}
    use:tooltip={{
      text: L('Açıkla', 'Explain'),
      position: 'top'
    }}
  >
    <div>{L('Açıkla', 'Explain')}</div>
    <Icon name="search" />
  </button> -->

  <button
    on:click|preventDefault|stopPropagation={() => runAIAction('grammar')}
    use:tooltip={{
      text: L('Yazımı İyileştir', 'Improve Writing'),
      position: 'top'
    }}
  >
    <!-- <div>Improve Writing</div> -->
    <Icon name="grammar" />
  </button>

  <button
    on:click|preventDefault|stopPropagation={() => runAIAction('translate')}
    use:tooltip={{
      text: L('Çevir', 'Translate'),
      position: 'top'
    }}
  >
    <!-- <div>Translate</div> -->
    <Icon name="language" />
  </button>
</div>

<style lang="scss">
  .actions {
    display: flex;
    flex-direction: row;

    button {
      pointer-events: auto;
      appearance: none;
      padding: 8px;
      border: none;
      border-radius: 8px;

      background: none;
      color: #333;
      font-size: 17px;
      font-weight: 500;
      transition: background-color 0.2s;
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
      justify-content: space-between;
      width: fit-content;
      opacity: 0.75;
      font-size: 15px !important;
    }

    button:hover {
      opacity: 1;
    }
  }
</style>
