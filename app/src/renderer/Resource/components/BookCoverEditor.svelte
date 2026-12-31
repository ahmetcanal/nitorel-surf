<svelte:options runes={true} />

<script lang="ts">
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { SurfCollectionColor } from '@deta/services/ipc'
  import {
    COVER_ICONS,
    COVER_PATTERNS,
    type BookCover,
    type CoverPattern
  } from './researchDeskState'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  /** Name and color travel with the folder to other devices; icon and pattern stay on this one. */
  let {
    name,
    color,
    cover,
    colors,
    onRename,
    onColor,
    onCover,
    onClose
  }: {
    name: string
    color: SurfCollectionColor
    cover: BookCover
    colors: { id: SurfCollectionColor; hex: string; label: string }[]
    onRename: (name: string) => Promise<string | null>
    onColor: (color: SurfCollectionColor) => Promise<string | null>
    onCover: (cover: BookCover) => void
    onClose: () => void
  } = $props()

  const PATTERN_LABELS = $derived<Record<CoverPattern, string>>({
    plain: L('Düz', 'Plain'),
    lines: L('Çizgili', 'Lines'),
    dots: L('Noktalı', 'Dots'),
    grid: L('Kareli', 'Grid')
  })

  // svelte-ignore state_referenced_locally
  let draft = $state(name)
  let error = $state('')

  const rename = async () => {
    const clean = draft.trim()
    if (!clean) {
      draft = name
      return
    }
    if (clean !== name) error = (await onRename(clean)) ?? ''
  }
</script>

<div class="editor" data-book-cover-editor>
  <label class="field">
    <span class="caption">{L('AD', 'NAME')}</span>
    <input
      type="text"
      bind:value={draft}
      maxlength="80"
      onblur={rename}
      onkeydown={(e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          void rename()
        } else if (e.key === 'Escape') {
          draft = name
          onClose()
        }
      }}
    />
  </label>

  <div class="field">
    <span class="caption">{L('RENK', 'COLOR')}</span>
    <div class="options" role="group" aria-label={L('Kapak rengi', 'Cover color')}>
      {#each colors as c (c.id)}
        <button
          type="button"
          class="swatch"
          style:background={c.hex}
          title={c.label}
          aria-label={c.label}
          aria-pressed={color === c.id}
          onclick={async () => (error = (await onColor(c.id)) ?? '')}
        ></button>
      {/each}
    </div>
  </div>

  <div class="field">
    <span class="caption">{L('DESEN', 'PATTERN')}</span>
    <div class="options" role="group" aria-label={L('Kapak deseni', 'Cover pattern')}>
      {#each COVER_PATTERNS as pattern (pattern)}
        <button
          type="button"
          class="option"
          aria-pressed={cover.pattern === pattern}
          onclick={() => onCover({ ...cover, pattern })}
        >
          {PATTERN_LABELS[pattern]}
        </button>
      {/each}
    </div>
  </div>

  <div class="field">
    <span class="caption">{L('SİMGE', 'ICON')}</span>
    <div class="options" role="group" aria-label={L('Kapak simgesi', 'Cover icon')}>
      <button
        type="button"
        class="option"
        aria-pressed={cover.icon === ''}
        onclick={() => onCover({ ...cover, icon: '' })}
      >
        {L('Yok', 'None')}
      </button>
      {#each COVER_ICONS as icon (icon)}
        <button
          type="button"
          class="option emoji"
          aria-label={L(`Simge ${icon}`, `Icon ${icon}`)}
          aria-pressed={cover.icon === icon}
          onclick={() => onCover({ ...cover, icon })}
        >
          {icon}
        </button>
      {/each}
    </div>
  </div>

  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button type="button" class="done" onclick={onClose}>{L('Tamam', 'Done')}</button>
</div>

<style lang="scss">
  .editor {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.85rem 0.95rem;
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(239, 228, 207, 0.2));
    background: light-dark(#f8f2e6, #2b261f);
  }

  .field {
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr);
    align-items: center;
    gap: 0.6rem;
  }

  .caption {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: light-dark(#6c5234, #c9b597);
  }

  input {
    min-width: 0;
    padding: 0.4rem 0.6rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, #1e1a15);
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.85rem;
    outline: none;

    &:focus {
      border-color: var(--nt-ink, #1b1712);
    }
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .swatch {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 999px;
    border: 2px solid light-dark(#f8f2e6, #2b261f);
    cursor: pointer;

    &[aria-pressed='true'] {
      box-shadow: 0 0 0 2px var(--nt-ink, #1b1712);
    }
  }

  .option {
    padding: 0.24rem 0.6rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(239, 228, 207, 0.2));
    background: light-dark(#fffdf8, rgba(255, 255, 255, 0.05));
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.77rem;
    font-weight: 600;
    cursor: pointer;

    &.emoji {
      padding: 0.18rem 0.36rem;
      font-size: 0.95rem;
      line-height: 1.2;
    }

    &:hover,
    &[aria-pressed='true'] {
      border-color: var(--nt-ink, #1b1712);
    }

    &[aria-pressed='true'] {
      background: light-dark(#f2dcbc, rgba(242, 196, 141, 0.24));
    }
  }

  .error {
    margin: 0;
    font-size: 0.75rem;
    color: light-dark(#8a3c22, #f0a9b0);
  }

  .done {
    align-self: flex-end;
    padding: 0.34rem 0.85rem;
    border-radius: 8px;
    border: 1px solid var(--nt-ink, #1b1712);
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 2px solid var(--nt-ink, #1b1712);
    outline-offset: 2px;
  }
</style>
