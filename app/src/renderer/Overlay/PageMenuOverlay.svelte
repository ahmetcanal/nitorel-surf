<svelte:options runes={true} />

<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { Icon } from '@deta/icons'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { PageMenuActionPayload, PageMenuEntry, PageMenuPayload } from '@deta/services/ipc'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const api = window.api as unknown as {
    sendPageMenuAction: (payload: PageMenuActionPayload) => void
  }
  const events = window.preloadEvents as unknown as {
    onPageMenuUpdate: (cb: (payload: PageMenuPayload) => void) => () => void
  }

  const EDGE = 8

  let menu = $state<Extract<PageMenuPayload, { visible: true }> | null>(null)
  let position = $state({ x: 0, y: 0 })
  let placed = $state(false)
  let menuEl = $state<HTMLDivElement>()
  let subEl = $state<HTMLDivElement>()
  let openSub = $state<number | null>(null)
  let subPosition = $state({ x: 0, y: 0 })

  const subEntries = $derived.by<PageMenuEntry[]>(() => {
    const entry = menu && openSub !== null ? menu.entries[openSub] : null
    return entry?.type === 'submenu' ? entry.items : []
  })

  const clamp = (value: number, size: number, viewport: number) =>
    Math.max(EDGE, Math.min(value, viewport - size - EDGE))

  const apply = async (payload: PageMenuPayload) => {
    openSub = null
    placed = false
    if (!payload.visible) {
      menu = null
      return
    }
    menu = payload
    await tick()
    if (!menuEl || menu?.token !== payload.token) return
    const { offsetWidth: w, offsetHeight: h } = menuEl
    position = {
      x: clamp(payload.x, w, window.innerWidth),
      // Like a system menu: open upwards when there is no room below the pointer.
      y: clamp(
        payload.y + h + EDGE > window.innerHeight ? payload.y - h : payload.y,
        h,
        window.innerHeight
      )
    }
    placed = true
    menuEl.focus()
  }

  onMount(() => {
    const off = events.onPageMenuUpdate((payload) => void apply(payload))
    // The view is resized to the window after this document loaded: place the menu again.
    const onResize = () => {
      if (menu) void apply(menu)
    }
    window.addEventListener('resize', onResize)
    api.sendPageMenuAction({ type: 'ready' })
    return () => {
      off()
      window.removeEventListener('resize', onResize)
    }
  })

  const close = () => {
    if (menu) api.sendPageMenuAction({ type: 'close', token: menu.token })
  }

  const select = (id: string) => {
    if (menu) api.sendPageMenuAction({ type: 'select', token: menu.token, id })
  }

  const showSub = async (index: number, focusFirst = false) => {
    openSub = index
    await tick()
    const row = menuEl?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    if (!row || !subEl || !menuEl) return
    const rect = row.getBoundingClientRect()
    const box = menuEl.getBoundingClientRect()
    const fitsRight = box.right + subEl.offsetWidth + EDGE <= window.innerWidth
    subPosition = {
      x: fitsRight ? box.right - 4 : Math.max(EDGE, box.left - subEl.offsetWidth + 4),
      y: clamp(rect.top - 6, subEl.offsetHeight, window.innerHeight)
    }
    if (focusFirst) rowsOf(subEl)[0]?.focus()
  }

  const rowsOf = (root: HTMLElement | undefined) =>
    root ? [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')] : []

  const onKeydown = (e: KeyboardEvent) => {
    if (!menu) return
    const inSub = Boolean(subEl?.contains(document.activeElement))
    const rows = rowsOf(inSub ? subEl : menuEl)
    const current = rows.indexOf(document.activeElement as HTMLButtonElement)

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1
      const next = current < 0 ? (step > 0 ? 0 : rows.length - 1) : current + step
      rows[(next + rows.length) % rows.length]?.focus()
    } else if (e.key === 'Home') {
      rows[0]?.focus()
    } else if (e.key === 'End') {
      rows[rows.length - 1]?.focus()
    } else if (e.key === 'ArrowRight' && !inSub) {
      const index = Number(rows[current]?.dataset.index)
      if (menu.entries[index]?.type === 'submenu') void showSub(index, true)
    } else if (inSub && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
      menuEl?.querySelector<HTMLElement>(`[data-index="${openSub}"]`)?.focus()
      openSub = null
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      close()
    } else {
      return
    }
    e.preventDefault()
  }

  const onBackdropDown = (e: MouseEvent) => {
    const target = e.target as Node
    if (!menuEl?.contains(target) && !subEl?.contains(target)) close()
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet row(entry: PageMenuEntry, index: number, root: boolean)}
  {#if entry.type === 'separator'}
    <hr />
  {:else}
    <button
      type="button"
      role="menuitem"
      tabindex="-1"
      data-index={index}
      aria-haspopup={entry.type === 'submenu' ? 'menu' : undefined}
      aria-expanded={entry.type === 'submenu' ? openSub === index : undefined}
      class:open={root && entry.type === 'submenu' && openSub === index}
      disabled={entry.type === 'item' && entry.disabled}
      onmouseenter={(e) => {
        e.currentTarget.focus()
        if (!root) return
        if (entry.type === 'submenu') void showSub(index)
        else openSub = null
      }}
      onclick={() => {
        if (entry.type === 'submenu') void showSub(index, true)
        else select(entry.id)
      }}
    >
      <span class="icon" aria-hidden="true">
        {#if entry.icon}<Icon name={entry.icon} size="15px" />{/if}
      </span>
      <span class="label">{entry.label}</span>
      {#if entry.type === 'submenu'}
        <span class="chevron" aria-hidden="true"><Icon name="chevron.right" size="13px" /></span>
      {:else if entry.hint}
        <kbd>{entry.hint}</kbd>
      {/if}
    </button>
  {/if}
{/snippet}

{#if menu}
  <div
    class="backdrop"
    role="presentation"
    onmousedown={onBackdropDown}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <div
      bind:this={menuEl}
      class="menu"
      class:placed
      role="menu"
      tabindex="-1"
      aria-label={L('Sayfa menüsü', 'Page menu')}
      style:left={`${position.x}px`}
      style:top={`${position.y}px`}
    >
      {#each menu.entries as entry, index (index)}
        {@render row(entry, index, true)}
      {/each}
    </div>
    {#if subEntries.length > 0}
      <div
        bind:this={subEl}
        class="menu placed"
        role="menu"
        tabindex="-1"
        aria-label={L('Alt menü', 'Submenu')}
        style:left={`${subPosition.x}px`}
        style:top={`${subPosition.y}px`}
      >
        {#each subEntries as entry, index (index)}
          {@render row(entry, index, false)}
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style lang="scss">
  .backdrop {
    position: fixed;
    inset: 0;
  }

  .menu {
    position: fixed;
    box-sizing: border-box;
    min-width: 236px;
    max-width: 340px;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 5px;
    border-radius: 13px;
    border: 1.5px solid light-dark(#1b1712, rgba(239, 228, 207, 0.42));
    background: light-dark(#fbf6ec, #26221c);
    color: light-dark(#1b1712, #f4efe5);
    box-shadow: 3px 3px 0 light-dark(#1b1712, rgba(0, 0, 0, 0.55));
    font-family: 'Inter', system-ui, sans-serif;
    user-select: none;
    outline: none;
    visibility: hidden;

    &.placed {
      visibility: visible;
    }
  }

  button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 9px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    font-weight: 550;
    line-height: 1.3;
    text-align: left;
    cursor: pointer;
    outline: none;

    &:focus,
    &.open {
      background: light-dark(#f2dcbc, rgba(242, 196, 141, 0.2));
    }

    &:disabled {
      opacity: 0.42;
      cursor: default;
    }
  }

  .icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    color: light-dark(#7c5c36, #e4bd8c);

    /* A few icons carry their own size. */
    :global(svg) {
      width: 15px;
      height: 15px;
    }
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    display: grid;
    opacity: 0.6;
  }

  kbd {
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    color: light-dark(#6d655b, #b5ab9c);
  }

  hr {
    margin: 4px 9px;
    border: none;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
  }
</style>
