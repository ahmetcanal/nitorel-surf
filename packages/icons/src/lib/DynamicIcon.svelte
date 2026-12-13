<script lang="ts">
  import { Icon, type Icons } from '@deta/icons'
  import ColorIcon from './ColorIcon.svelte'
  import FileIcon from './FileIcon.svelte'
  import type { IconImage, IconEmoji, IconColors, IconIcon, IconFile } from './types.ts'

  export let name: string
  export let size: string | number = '18px'

  $: isImage = name.startsWith('image;;') // image;;https://example.com/image.jpg
  $: isFavicon = name.startsWith('favicon;;') // favicon;;https://example.com
  $: isEmoji = name.startsWith('emoji;;') // emoji;;🚀
  $: isColors = name.startsWith('colors;;') // colors;;#FF0000;;#00FF00
  $: isIcon = name.startsWith('icon;;') // icon;;check
  $: isFile = name.startsWith('file;;') // file;;document

  // The site's own favicon: no third-party favicon service sees the domain.
  const siteFaviconUrl = (raw: string) => {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`)
      return url.protocol === 'https:' || url.protocol === 'http:'
        ? `${url.origin}/favicon.ico`
        : ''
    } catch {
      return ''
    }
  }

  const getData = (name: string) => {
    if (isImage) {
      return {
        type: 'image',
        data: name.split(';;')[1]
      } as IconImage
    } else if (isFavicon) {
      return {
        type: 'image',
        data: siteFaviconUrl(name.split(';;')[1])
      } as IconImage
    } else if (isEmoji) {
      return {
        type: 'emoji',
        data: name.split(';;')[1]
      } as IconEmoji
    } else if (isColors) {
      const colors = name.split(';;')
      return {
        type: 'colors',
        data: [colors[1], colors[2]] as [string, string]
      } as IconColors
    } else if (isIcon) {
      const [_, iconName] = name.split(';;')
      return {
        type: 'icon',
        data: iconName as Icons
      } as IconIcon
    } else if (isFile) {
      const [_, iconName] = name.split(';;')
      return {
        type: 'file',
        data: iconName
      } as IconFile
    } else {
      return {
        type: 'icon',
        data: name as Icons
      } as IconIcon
    }
  }

  $: icon = getData(name)

  let imageFailed = false
  // A new image source gets a fresh chance to load.
  $: icon, (imageFailed = false)
</script>

{#if icon.type === 'image' && icon.data && !imageFailed}
  <img
    src={icon.data}
    alt="icon"
    style="width: {size}; height: {size}"
    class="image"
    on:error={() => (imageFailed = true)}
  />
{:else if icon.type === 'image'}
  <!-- Missing or broken image (e.g. a site without /favicon.ico): show a globe instead. -->
  <Icon name="world" {size} />
{:else if icon.type === 'emoji'}
  <div style="max-height: {size};" class="flex items-center justify-center">
    <span style="font-size: {size}; transfrom: scale(0.95);">{icon.data}</span>
  </div>
{:else if icon.type === 'colors'}
  <ColorIcon colors={icon.data} {size} />
{:else if icon.type === 'icon'}
  <Icon name={icon.data} {size} />
{:else if icon.type === 'file'}
  <FileIcon kind={icon.data} width={size} height={size} />
{/if}

<style lang="scss">
  .image {
    border-radius: 5px;
    object-fit: cover;
  }
</style>
