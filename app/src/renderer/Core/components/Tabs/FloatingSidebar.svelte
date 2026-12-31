<script lang="ts">
  import type { Rectangle } from 'electron'
  import { getAllContexts, mount, onMount, unmount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useOverlayManager, type Overlay } from '@deta/services/views'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { copyStyles } from '@deta/utils/src/dom/copy-styles.svelte'
  import OverlayConsumer from '../Overlays/OverlayConsumer.svelte'
  import VerticalTabsList from './VerticalTabsList.svelte'

  let {
    anchor,
    onenter,
    onleave,
    onclose,
    onpin
  }: {
    anchor: HTMLElement
    onenter: () => void
    onleave: () => void
    onclose: () => void
    onpin: () => void
  } = $props()

  const manager = useOverlayManager()
  const contexts = getAllContexts()

  function getBounds(): Rectangle {
    const rect = anchor.getBoundingClientRect()
    const stored = Number(localStorage.getItem('nitorel-vertical-sidebar-width') || '276')
    const width = Number.isFinite(stored) ? Math.max(220, Math.min(420, stored)) : 276

    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(1, Math.min(width + 16, Math.floor(rect.width))),
      height: Math.max(1, Math.floor(rect.height))
    }
  }

  onMount(() => {
    let disposed = false
    let overlay: Overlay | undefined
    let instance: ReturnType<typeof mount> | undefined
    let cleanupStyles: (() => void) | undefined
    let cleanupEvents: (() => void) | undefined

    const observer = new ResizeObserver(() => {
      if (!disposed && overlay) void overlay.saveBounds(getBounds())
    })

    observer.observe(anchor)

    const open = async () => {
      const created = await manager.create({
        bounds: getBounds(),
        dismissOnWindowClick: false
      })

      if (disposed) {
        await manager.destroy(created.id)
        return
      }

      overlay = created
      const target = created.wrapperElement
      if (!target) throw new Error('Floating sidebar overlay has no mount target')

      cleanupStyles = copyStyles(created.window)
      instance = mount(OverlayConsumer, {
        target,
        context: contexts,
        props: { children: panel }
      })

      const owner = created.window
      const root = owner.document.documentElement
      const keydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') onclose()
      }

      root.addEventListener('mouseenter', onenter)
      root.addEventListener('mouseleave', onleave)
      owner.addEventListener('mousemove', onenter)
      owner.addEventListener('keydown', keydown)
      window.addEventListener('click', onclose)

      cleanupEvents = () => {
        root.removeEventListener('mouseenter', onenter)
        root.removeEventListener('mouseleave', onleave)
        owner.removeEventListener('mousemove', onenter)
        owner.removeEventListener('keydown', keydown)
        window.removeEventListener('click', onclose)
      }
    }

    void open().catch((error) => {
      console.error('Floating sidebar failed:', error)
      if (!disposed) onclose()
    })

    return () => {
      disposed = true
      observer.disconnect()
      cleanupEvents?.()
      cleanupStyles?.()
      if (instance) void unmount(instance)
      if (overlay) void manager.destroy(overlay.id)
    }
  })
</script>

{#snippet panel()}
  <div class="floating-sidebar">
    <header class="floating-header">
      <span>{L('Sekmeler', 'Tabs')}</span>
      <button type="button" onclick={onpin}>{L('Sabitle', 'Pin')}</button>
    </header>

    <div class="floating-content">
      <VerticalTabsList floating />
    </div>
  </div>
{/snippet}

<style lang="scss">
  .floating-sidebar {
    position: fixed;
    inset: 8px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(#f6f0e3, #24211e);
    color: light-dark(#38342e, #f4efe5);
    box-shadow:
      0 0 0 1px light-dark(#ded5c3, #49413a),
      0 4px 12px #00000026;
  }

  .floating-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    font-size: 12px;
    font-weight: 600;
    flex-shrink: 0;
  }

  .floating-header button {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid light-dark(#c8bdac, #514a42);
    border-radius: 6px;
    padding: 4px 8px;
    cursor: pointer;
  }

  .floating-content {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
</style>
