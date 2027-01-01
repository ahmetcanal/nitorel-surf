<script lang="ts">
  import { getAllContexts, mount, onMount, onDestroy, unmount } from 'svelte'
  import { useOverlayManager, type Overlay } from '@deta/services/views'
  import type { Fn } from '@deta/types'
  import { copyStyles } from '@deta/utils/src/dom/copy-styles.svelte'

  import OverlayConsumer from './OverlayConsumer.svelte'
  import type { OverlayProps } from './types.js'

  let {
    bounds,
    children,
    disabled,
    autofocus = false,
    dismissOnWindowClick = true,
    onReady,
    onDismiss
  }: OverlayProps = $props()

  const overlayManager = useOverlayManager()

  let overlay: Overlay | null = null
  let instance: ReturnType<typeof mount> | null = null
  let destroyed = false
  let focusTimers: ReturnType<typeof setTimeout>[] = []

  function unmountInstance() {
    for (const timer of focusTimers) clearTimeout(timer)
    focusTimers = []

    if (overlay) {
      overlayManager.destroy(overlay.id)
      overlay = null
    }

    if (instance) {
      unmount(instance)
      instance = null
    }
  }

  let unsubs: Fn[] = []

  $effect(() => {
    if (bounds) overlay?.saveBounds(bounds)
  })

  onMount(async () => {
    const created = await overlayManager.create({
      bounds,
      dismissOnWindowClick,
      preserveMainFocus: !autofocus,
      onDismiss
    })
    if (destroyed) {
      overlayManager.destroy(created.id)
      return
    }
    overlay = created

    const target = overlay.wrapperElement
    if (!target) {
      overlayManager.destroy(created.id)
      overlay = null
      return
    }

    instance = mount(OverlayConsumer, {
      target,
      props: { children }
    })

    unsubs.push(copyStyles(overlay.window))

    if (autofocus) {
      overlay.focus()

      // sue me
      for (const delay of [100, 300, 400]) {
        focusTimers.push(
          setTimeout(() => {
            if (!destroyed) overlay?.focus()
          }, delay)
        )
      }
    } else {
      onReady?.()
    }
  })

  onDestroy(() => {
    destroyed = true
    unsubs.forEach((unsub) => unsub())

    unmountInstance()
  })
</script>

{#if disabled}
  {@render children?.()}
{/if}
