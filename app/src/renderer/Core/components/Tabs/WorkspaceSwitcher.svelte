<script lang="ts">
  import { tick } from 'svelte'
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

  const tabsService = useTabs()
  const COLOR_ORDER = Object.keys(WORKSPACE_COLORS) as WorkspaceColor[]

  let editingId = $state<string | null>(null)
  let editingName = $state('')
  let editInput: HTMLInputElement | undefined = $state()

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
    const created = createNewWorkspace(`Alan ${$workspacesStore.workspaces.length + 1}`, color)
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
        ? `"${name}" çalışma alanı silinsin mi? İçindeki ${count} sekme ilk çalışma alanına taşınır.`
        : `"${name}" çalışma alanı silinsin mi?`
    if (!window.confirm(message)) return
    deleteWorkspace(id)
    switchTo($workspacesStore.activeWorkspaceId)
  }
</script>

<div
  class="workspace-switcher"
  role="tablist"
  aria-label="Çalışma alanları"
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
        aria-label="Çalışma alanı adı"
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
        title={`${ws.name}${idx < 4 ? ` (Ctrl+Alt+${idx + 1})` : ''} · çift tık: yeniden adlandır · sağ tık: renk · orta tık: sil`}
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
      title="Yeni çalışma alanı"
      aria-label="Yeni çalışma alanı"
      onclick={addWorkspace}
    >
      +
    </button>
  {/if}
</div>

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
