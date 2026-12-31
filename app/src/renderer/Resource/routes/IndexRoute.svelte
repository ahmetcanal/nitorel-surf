<script lang="ts">
  import { Icon } from '@deta/icons'
  import { useNotebookManager, type Notebook } from '@deta/services/notebooks'
  import { Button } from '@deta/ui'
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { MaskedScroll, openDialog, contextMenu, NotebookCover } from '@deta/ui'
  import { conditionalArrayItem, truncate, useDebounce, useLogScope } from '@deta/utils'
  import { openNotebook, openResource } from '../handlers/notebookOpenHandlers'
  import { type ChatPrompt, type Fn, ViewLocation } from '@deta/types'
  import { useResourceManager } from '@deta/services/resources'
  import { provideAI } from '@deta/services/ai'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { BUILT_IN_PAGE_PROMPTS, type ExamplePrompt } from '@deta/services/constants'
  import { useConfig } from '@deta/services'
  import NotebookLayout from '../layouts/NotebookLayout.svelte'
  import NotebookEditor from '../components/notebook/NotebookEditor/NotebookEditor.svelte'
  import { useTeletypeService } from '../../../../../packages/services/src/lib'
  import NotebookContents from '../components/notebook/NotebookContents.svelte'
  import { MentionItemType } from '@deta/editor'
  import NitorelStrip from '../components/NitorelStrip.svelte'
  import NitorelCapture from '../components/NitorelCapture.svelte'
  import ResearchDeskLibrary from '../components/ResearchDeskLibrary.svelte'
  import {
    normalizeDeskCustomization,
    type NormalizedDeskCustomization
  } from '../../../shared/deskCustomization'

  let {
    onopensidebar,
    resourcesPanelOpen = false
  }: { onopensidebar: Fn; resourcesPanelOpen?: boolean } = $props()

  let isCreatingNotebook = $state(false)
  let isRenamingNotebook: string | undefined = $state(undefined)
  let newNotebookName: string | undefined = $state(undefined)
  let isCustomizingNotebook = $state(null)
  let viewLocation = $state<ViewLocation | null>(null)
  let isTtyInitializing = $state(true)
  let captureBox: NitorelCapture | undefined = $state()
  let deskLibrary: ResearchDeskLibrary | undefined = $state()

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const log = useLogScope('IndexRoute')
  const resourceManager = useResourceManager()
  const notebookManager = useNotebookManager()
  const config = useConfig()
  let deskConfig = $state<NormalizedDeskCustomization>(
    normalizeDeskCustomization(config.settingsValue?.desk_customization)
  )
  const handleUpdateDeskCustomization = (next: NormalizedDeskCustomization) => {
    const plain = JSON.parse(
      JSON.stringify(normalizeDeskCustomization(next))
    ) as NormalizedDeskCustomization
    deskConfig = plain
    void config.updateSettings({ desk_customization: plain })
  }
  const ai = provideAI(resourceManager, config, false)
  const teletype = useTeletypeService()
  const messagePort = useMessagePortClient()

  const contextManager = ai.contextManager
  const { generatedPrompts, generatingPrompts } = contextManager
  const ttyQuery = teletype.query
  const mentions = teletype.mentions

  let hasMentions = $derived($mentions.length > 0)
  let hasActiveTabMention = $derived($mentions.some((m) => m.type === MentionItemType.ACTIVE_TAB))
  let mentionsHash = $derived(JSON.stringify($mentions))

  let prevMentionsHash = $state('')

  const suggestedPrompts = $derived.by(() => {
    if ($generatingPrompts) {
      return [
        {
          label: hasActiveTabMention
            ? L('Sayfa analiz ediliyor...', 'Analyzing page...')
            : hasMentions
              ? L('Bahsedilenler analiz ediliyor...', 'Analyzing mentions...')
              : L('İstemler oluşturuluyor...', 'Generating prompts...'),
          prompt: '',
          loading: true
        }
      ]
    }

    if ($generatedPrompts.length === 0) return []

    return [
      ...BUILT_IN_PAGE_PROMPTS.filter((p) =>
        $generatedPrompts.every((gp) => gp.label !== p.label && gp.label !== 'Summary')
      ),
      ...$generatedPrompts
        .slice(0, 4)
        .sort((a, b) => (a.label?.length ?? 0) - (b.label?.length ?? 0))
    ]
  })

  const shouldMentionActiveTab = () => {
    const urlParams = new URLSearchParams(window.location.search)
    return urlParams.get('mention_active_tab') === 'true'
  }

  const handleCreateNotebook = async () => {
    //if (newNotebookName === undefined || newNotebookName.length < 1) {
    //  isCreatingNotebook = false
    //  newNotebookName = undefined
    //  return
    //}

    const nb = await notebookManager.createNotebook(
      {
        name: L('Adsız Defter', 'Untitled Notebook'),
        pinned: true
      },
      true
    )

    isCreatingNotebook = false
    newNotebookName = undefined
    // Note: loadNotebooks() is already called by createNotebook()

    onopensidebar?.()
  }

  const handleDeleteNotebook = async (notebook: Notebook) => {
    const { closeType: confirmed } = await openDialog({
      title: L(
        `Sil: <i>${truncate(notebook.nameValue, 26)}</i>`,
        `Delete: <i>${truncate(notebook.nameValue, 26)}</i>`
      ),
      message: L(
        'Bu işlem geri alınamaz. <br>Kaynakların silinmeyecek.',
        'This action cannot be undone. <br>Your resources will not be deleted.'
      ),
      actions: [
        { title: L('İptal', 'Cancel'), type: 'reset' },
        { title: L('Sil', 'Delete'), type: 'submit', kind: 'danger' }
      ]
    })
    if (!confirmed) return
    notebookManager.deleteNotebook(notebook.id, true)
  }

  const handleRenameNotebook = useDebounce((notebookId: string, value: string) => {
    notebookManager.updateNotebookData(notebookId, { name: value })
  }, 175)

  const handleCancelRenameNotebook = () => {
    isRenamingNotebook = undefined
  }

  const handleCreateNote = async () => {
    const note = await resourceManager.createResourceNote(
      '',
      {
        name: L('Adsız Not', 'Untitled Note')
      },
      undefined,
      true
    )
    openResource(note.id, { target: 'active_tab' })
  }

  const handlePinNotebook = (notebookId: string) => {
    notebookManager.updateNotebookData(notebookId, { pinned: true })
  }
  const handleUnPinNotebook = (notebookId: string) => {
    notebookManager.updateNotebookData(notebookId, { pinned: false })
  }

  const handleRunPrompt = (e: CustomEvent<ChatPrompt>) => {
    const prompt = e.detail
    log.debug('Running prompt', prompt)
    teletype.ask({ query: prompt.prompt, queryLabel: prompt.label })
  }

  const handleRunExample = (example: ExamplePrompt) => {
    log.debug('Running example', example)

    if (example.id === 'search') {
      teletype.ask({ query: example.prompt, queryLabel: example.label })
    } else if (example.id === 'youtube') {
      teletype.ask({ query: example.prompt, openTabUrl: example.url })
    } else if (example.id === 'pdf') {
      teletype.promptForAndInsertFileMentions()
    } else if (example.id === 'note') {
      teletype.createNote('')
    } else if (example.id === 'mention') {
      teletype.insertMention(undefined, '@')
    } else {
      log.warn('Unknown example prompt id', example.id)
    }
  }

  $effect(() => {
    if (hasMentions && mentionsHash !== prevMentionsHash && !$generatingPrompts) {
      prevMentionsHash = mentionsHash
      contextManager.getPrompts({ mentions: $mentions })
    }
  })

  onMount(() => {
    document.title = 'Nitorel Surf'
    // notebookManager.loadNotebooks()

    if (shouldMentionActiveTab()) {
      // NOTE: we still need a timeout here to let the tty component init
      // otherwise the editor focuses at the start of the mention for some reason :)
      setTimeout(() => {
        teletype.insertMention({
          id: 'active_tab',
          label: L('Etkin Sekme', 'Active Tab'),
          type: MentionItemType.ACTIVE_TAB,
          icon: 'sparkles'
        })
        isTtyInitializing = false
      }, 50)
    } else {
      isTtyInitializing = false
    }

    let unsubs = [
      messagePort.viewMounted.handle(({ location }) => {
        log.debug('Received view-mounted event', location)
        viewLocation = location

        if (hasMentions) {
          contextManager.getPrompts({ mentions: $mentions })
        } /*else {
          contextManager.getPrompts({ text: 'kullanıcının yeni bir araştırma oturumuna başlaması için faydalı istemler üret. istemler Türkçe, içgörülü ve alakalı olsun' })
        }*/
      }),

      messagePort.activeTabChanged.handle(() => {
        log.debug('Received active-tab-changed event', viewLocation, contextManager)
        if (hasMentions) {
          contextManager.getPrompts({ mentions: $mentions })
        }
      })
    ]

    const unsubSettings = config.settings.subscribe((next) => {
      deskConfig = normalizeDeskCustomization(next?.desk_customization)
    })

    return () => {
      unsubSettings()
      unsubs.forEach((u) => u())
    }
  })

  const pinnedNotebooks = $derived(notebookManager.sortedNotebooks.filter((e) => e.data.pinned))
</script>

<svelte:head>
  <title>Nitorel Surf</title>
</svelte:head>

{#if isCustomizingNotebook}
  <NotebookEditor bind:notebook={isCustomizingNotebook} />
{/if}

<NotebookLayout>
  <main class="research-desk">
    <div class="desk-top">
      {#if viewLocation !== ViewLocation.Sidebar && $ttyQuery.length <= 0}
        <NitorelStrip
          customization={deskConfig}
          onUpdateCustomization={handleUpdateDeskCustomization}
        />
      {/if}
      {#if deskConfig.show_capture}
        <div class="tty-wrapper">
          <NitorelCapture
            bind:this={captureBox}
            {viewLocation}
            onCaptured={(target) => {
              if (target === 'marks') void deskLibrary?.refreshMarksLibrary()
            }}
          />
        </div>
      {/if}
    </div>

    {#if $ttyQuery.length <= 0 && deskConfig.show_bookmarks}
      <section class="desk-contents">
        <ResearchDeskLibrary
          bind:this={deskLibrary}
          showMedia={deskConfig.show_media}
          onFocusCapture={() => captureBox?.focusInput()}
        />
      </section>
    {/if}
  </main>
</NotebookLayout>

<style lang="scss">
  main.research-desk {
    width: 100%;
    min-height: 100%;
    max-width: 1100px;
    margin: 0 auto;
    position: relative;
    z-index: 1;

    display: flex;
    flex-direction: column;
    gap: 1.6rem;
    padding-bottom: 2.5rem;
  }

  .desk-top {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .tty-wrapper {
    width: 100%;
  }

  .desk-contents {
    width: 100%;
  }
</style>
