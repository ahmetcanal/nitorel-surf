<script lang="ts">
  import { tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import {
    workspacesStore,
    WORKSPACE_COLORS,
    createNewWorkspace,
    renameWorkspace,
    deleteWorkspace,
    getTabWorkspaceId,
    type WorkspaceColor
  } from '../../stores/workspaces'
  import { useTabs } from '@deta/services/tabs'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const tabsService = useTabs()
  const COLOR_ORDER = Object.keys(WORKSPACE_COLORS) as WorkspaceColor[]

  let editingId = $state<string | null>(null)
  let editingName = $state('')
  let editInput: HTMLInputElement | undefined = $state()

  interface WorkspaceExtensionItem {
    id: string
    name: string
    version: string
    manifestVersion: 2 | 3
    permissions: string[]
    loaded: boolean
    popupPath: string | null
    optionsPath: string | null
  }

  let workspaceExtensions = $state<WorkspaceExtensionItem[]>([])
  let extBusy = $state(false)
  let extMessage = $state('')

  const activeWorkspace = $derived(
    $workspacesStore.workspaces.find((w) => w.id === $workspacesStore.activeWorkspaceId) ??
      $workspacesStore.workspaces[0]
  )

  async function refreshWorkspaceExtensions() {
    const ws = activeWorkspace
    const api = window.api as unknown as {
      workspaceExtensionsList?: (w: {
        id: string
        name: string
      }) => Promise<WorkspaceExtensionItem[]>
    }
    if (!ws || !api?.workspaceExtensionsList) {
      workspaceExtensions = []
      return
    }
    try {
      workspaceExtensions = await api.workspaceExtensionsList({ id: ws.id, name: ws.name })
    } catch {
      workspaceExtensions = []
    }
  }

  $effect(() => {
    const wsId = activeWorkspace?.id
    if (!wsId) return
    void refreshWorkspaceExtensions()
  })

  async function handleInstallWorkspaceExtension() {
    const ws = activeWorkspace
    const api = window.api as unknown as {
      workspaceExtensionsInstall?: (w: { id: string; name: string }) => Promise<{
        ok: boolean
        cancelled?: boolean
        error?: string
        extensions: WorkspaceExtensionItem[]
      }>
    }
    if (!ws || extBusy || !api?.workspaceExtensionsInstall) return
    extBusy = true
    extMessage = ''
    try {
      const res = await api.workspaceExtensionsInstall({ id: ws.id, name: ws.name })
      workspaceExtensions = res.extensions ?? []
      if (res.error) extMessage = res.error
      else if (res.ok)
        extMessage = L(`${ws.name} oturumuna yüklendi.`, `Loaded into ${ws.name} session.`)
    } finally {
      extBusy = false
    }
  }

  async function handleRemoveWorkspaceExtension(extensionId: string) {
    const ws = activeWorkspace
    const api = window.api as unknown as {
      workspaceExtensionsRemove?: (
        w: { id: string; name: string },
        id: string
      ) => Promise<{ ok: boolean; extensions: WorkspaceExtensionItem[] }>
    }
    if (!ws || extBusy || !api?.workspaceExtensionsRemove) return
    extBusy = true
    extMessage = ''
    try {
      const res = await api.workspaceExtensionsRemove({ id: ws.id, name: ws.name }, extensionId)
      workspaceExtensions = res.extensions ?? []
    } finally {
      extBusy = false
    }
  }

  async function handleOpenWorkspaceExtensionPage(extensionId: string, relPath: string) {
    const ws = activeWorkspace
    const api = window.api as unknown as {
      workspaceExtensionsOpenPage?: (
        w: { id: string; name: string },
        id: string,
        path: string
      ) => Promise<boolean>
    }
    if (!ws || !api?.workspaceExtensionsOpenPage) return
    await api.workspaceExtensionsOpenPage({ id: ws.id, name: ws.name }, extensionId, relPath)
  }

  const tabCounts = $derived.by(() => {
    const counts: Record<string, number> = {}
    for (const tab of tabsService.tabs) {
      if (tab.pinned) continue
      const wsId = getTabWorkspaceId($workspacesStore, tab.id)
      counts[wsId] = (counts[wsId] ?? 0) + 1
    }
    return counts
  })

  // Core owns the switch so it can also pick the workspace's remembered tab.
  function switchTo(workspaceId: string) {
    if (editingId) return
    window.dispatchEvent(new CustomEvent('surf:switch-workspace', { detail: workspaceId }))
  }

  function addWorkspace() {
    const used = new Set($workspacesStore.workspaces.map((w) => w.color))
    const color = COLOR_ORDER.find((c) => !used.has(c)) ?? 'plum'
    const created = createNewWorkspace(
      L(
        `Alan ${$workspacesStore.workspaces.length + 1}`,
        `Space ${$workspacesStore.workspaces.length + 1}`
      ),
      color
    )
    if (!created) return
    switchTo(created.id)
    void startRename(created.id, created.name)
  }

  async function startRename(id: string, name: string) {
    editingId = id
    editingName = name
    await tick()
    editInput?.focus()
    editInput?.select()
  }

  function commitRename() {
    if (editingId && editingName.trim()) renameWorkspace(editingId, editingName)
    editingId = null
  }

  function cycleColor(id: string, current: WorkspaceColor) {
    const next = COLOR_ORDER[(COLOR_ORDER.indexOf(current) + 1) % COLOR_ORDER.length]
    const ws = $workspacesStore.workspaces.find((w) => w.id === id)
    if (ws) renameWorkspace(id, ws.name, next)
  }

  function removeWorkspace(id: string, name: string) {
    if ($workspacesStore.workspaces.length <= 1) return
    const count = tabCounts[id] ?? 0
    const message =
      count > 0
        ? L(
            `"${name}" çalışma alanı silinsin mi? İçindeki ${count} sekme ilk çalışma alanına taşınır.`,
            `Delete workspace "${name}"? Its ${count} tabs will be moved to the first workspace.`
          )
        : L(`"${name}" çalışma alanı silinsin mi?`, `Delete workspace "${name}"?`)
    if (!window.confirm(message)) return
    deleteWorkspace(id)
    switchTo($workspacesStore.activeWorkspaceId)
  }
</script>

<div
  class="workspace-switcher"
  role="tablist"
  aria-label={L('Çalışma alanları', 'Workspaces')}
  data-workspace-switcher
>
  {#each $workspacesStore.workspaces as ws, idx (ws.id)}
    {@const active = ws.id === $workspacesStore.activeWorkspaceId}
    {#if editingId === ws.id}
      <input
        bind:this={editInput}
        class="ws-edit"
        style:--ws-color={WORKSPACE_COLORS[ws.color].hex}
        maxlength="32"
        aria-label={L('Çalışma alanı adı', 'Workspace name')}
        bind:value={editingName}
        onblur={commitRename}
        onkeydown={(e) => {
          if (e.key === 'Enter') commitRename()
          if (e.key === 'Escape') editingId = null
        }}
      />
    {:else}
      <button
        type="button"
        role="tab"
        aria-selected={active}
        class="ws-chip"
        class:active
        style:--ws-color={WORKSPACE_COLORS[ws.color].hex}
        title={L(
          `${ws.name}${idx < 4 ? ` (Ctrl+Alt+${idx + 1})` : ''} · çift tık: yeniden adlandır · sağ tık: renk · orta tık: sil`,
          `${ws.name}${idx < 4 ? ` (Ctrl+Alt+${idx + 1})` : ''} · double-click: rename · right-click: color · middle-click: delete`
        )}
        onclick={() => switchTo(ws.id)}
        ondblclick={() => void startRename(ws.id, ws.name)}
        oncontextmenu={(e) => {
          e.preventDefault()
          cycleColor(ws.id, ws.color)
        }}
        onauxclick={(e) => {
          if (e.button === 1) removeWorkspace(ws.id, ws.name)
        }}
      >
        <span class="ws-dot" aria-hidden="true"></span>
        <span class="ws-name">{ws.name}</span>
        {#if tabCounts[ws.id]}
          <span class="ws-count">{tabCounts[ws.id]}</span>
        {/if}
      </button>
    {/if}
  {/each}
  {#if $workspacesStore.workspaces.length < 9}
    <button
      type="button"
      class="ws-add"
      title={L('Yeni çalışma alanı', 'New workspace')}
      aria-label={L('Yeni çalışma alanı', 'New workspace')}
      onclick={addWorkspace}
    >
      +
    </button>
  {/if}
</div>

{#if activeWorkspace}
  <div class="ws-ext-panel" data-workspace-extensions>
    <div class="ws-ext-head">
      <span class="ws-ext-title">{activeWorkspace.name} · {L('Eklentiler', 'Extensions')}</span>
      <button
        type="button"
        class="ws-ext-btn"
        disabled={extBusy}
        onclick={() => void handleInstallWorkspaceExtension()}
      >
        {L('+ Klasör yükle', '+ Load folder')}
      </button>
    </div>
    {#if extMessage}
      <small class="ws-ext-note" role="status">{extMessage}</small>
    {/if}
    {#each workspaceExtensions as ext (ext.id)}
      <div class="ws-ext-row">
        <div class="ws-ext-info">
          <strong title={ext.permissions.join(', ') || L('İzin yok', 'No permissions')}>
            {ext.name} <small>v{ext.version} · MV{ext.manifestVersion}</small>
          </strong>
          <small class="ws-ext-perms">
            {ext.permissions.length
              ? L(
                  `İzinler (${ext.permissions.length}): ${ext.permissions.slice(0, 3).join(', ')}${ext.permissions.length > 3 ? '…' : ''}`,
                  `Permissions (${ext.permissions.length}): ${ext.permissions.slice(0, 3).join(', ')}${ext.permissions.length > 3 ? '…' : ''}`
                )
              : L('İzin bildirimi yok', 'No permissions declared')}
          </small>
        </div>
        <div class="ws-ext-actions">
          {#if ext.popupPath && ext.loaded}
            <button
              type="button"
              class="ws-ext-mini"
              title={L('Eklenti sayfasını aç', 'Open extension page')}
              onclick={() => void handleOpenWorkspaceExtensionPage(ext.id, ext.popupPath!)}
            >
              {L('Aç', 'Open')}
            </button>
          {/if}
          <button
            type="button"
            class="ws-ext-mini ws-ext-remove"
            title={L(
              'Eklentiyi bu çalışma alanından kaldır',
              'Remove extension from this workspace'
            )}
            disabled={extBusy}
            onclick={() => void handleRemoveWorkspaceExtension(ext.id)}
          >
            {L('Kaldır', 'Remove')}
          </button>
        </div>
      </div>
    {:else}
      <small class="ws-ext-note">
        {L(
          'Yalnız bu alanın yalıtılmış kalıcı oturumunda çalışır (.crx engelli; açık klasör).',
          'Runs only in this workspace’s isolated persistent session (.crx blocked; unpacked folder).'
        )}
      </small>
    {/each}
  </div>
{/if}

<style lang="scss">
  .workspace-switcher {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 6px 10px 2px;
    app-region: no-drag;
  }

  .ws-chip,
  .ws-add,
  .ws-edit {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
    background: transparent;
    color: inherit;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    max-width: 100%;
  }

  .ws-chip {
    opacity: 0.78;

    &:hover {
      opacity: 1;
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.07));
    }

    &.active {
      opacity: 1;
      border-color: color-mix(in srgb, var(--ws-color) 55%, transparent);
      background: color-mix(in srgb, var(--ws-color) 16%, transparent);
    }
  }

  .ws-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--ws-color);
  }

  .ws-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 96px;
  }

  .ws-count {
    font-size: 0.66rem;
    opacity: 0.6;
  }

  .ws-ext-panel {
    margin: 6px 10px 6px;
    padding: 8px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.12));
    display: flex;
    flex-direction: column;
    gap: 6px;
    app-region: no-drag;
  }

  .ws-ext-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .ws-ext-title {
    font-size: 0.72rem;
    font-weight: 650;
  }

  .ws-ext-btn,
  .ws-ext-mini {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
    background: transparent;
    color: inherit;
    border-radius: 6px;
    padding: 2px 7px;
    font-size: 0.68rem;
    cursor: pointer;
  }

  .ws-ext-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 0.72rem;
  }

  .ws-ext-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ws-ext-perms,
  .ws-ext-note {
    font-size: 0.66rem;
    opacity: 0.72;
    line-height: 1.35;
  }

  .ws-ext-actions {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .ws-add {
    width: 24px;
    justify-content: center;
    padding: 0;
    font-size: 0.9rem;
    opacity: 0.6;

    &:hover {
      opacity: 1;
    }
  }

  .ws-edit {
    width: 110px;
    cursor: text;
    outline: none;
    border-color: var(--ws-color);
  }
</style>
