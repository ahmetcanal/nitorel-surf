<script lang="ts">
  import { useBrowser } from '@deta/services/browser'
  import { useTabs } from '@deta/services/tabs'
  import { useViewManager } from '@deta/services/views'
  import {
    GITHUB_VIEWS,
    GITHUB_REPOS_KEY,
    isGitHubUrl,
    normalizeGitHubRepo,
    normalizeGitHubRepos,
    loadGitHubRepos,
    repoPullsUrl
  } from '../../stores/githubPanel'

  import { SURF_PREFS_RESTORED } from '../../stores/cloudPreferencesRestore'
  let { url }: { url: string } = $props()
  const browser = useBrowser()
  const tabs = useTabs()
  const viewManager = useViewManager()
  let repos = $state(loadGitHubRepos(localStorage))
  $effect(() => {
    const refresh = () => {
      repos = loadGitHubRepos(localStorage)
      if (selected && !repos.includes(selected)) selected = ''
    }
    window.addEventListener(SURF_PREFS_RESTORED, refresh)
    return () => window.removeEventListener(SURF_PREFS_RESTORED, refresh)
  })
  let selected = $state('')
  let adding = $state(false)
  let input = $state('')
  let error = $state('')
  let busy = $state(false)

  async function open(target: string) {
    if (!isGitHubUrl(target) || busy) return
    error = ''
    busy = true
    try {
      await browser.navigateToUrl(target, { target: 'sidebar' })
    } catch {
      error = 'GitHub açılamadı. Tekrar deneyin.'
    } finally {
      busy = false
    }
  }

  function persist(next: string[]) {
    try {
      localStorage.setItem(GITHUB_REPOS_KEY, JSON.stringify(next))
      repos = next
      return true
    } catch {
      error = 'Depo listesi kaydedilemedi.'
      return false
    }
  }

  function addRepo(e: SubmitEvent) {
    e.preventDefault()
    error = ''
    const repo = normalizeGitHubRepo(input)
    if (!repo) {
      error = 'owner/repo veya GitHub depo adresi girin.'
      return
    }
    const existing = repos.find((r) => r.toLowerCase() === repo.toLowerCase())
    if (!existing && repos.length >= 20) {
      error = 'En fazla 20 depo eklenebilir.'
      return
    }
    if (!existing && !persist(normalizeGitHubRepos([...repos, repo]))) return
    selected = existing ?? repo
    adding = false
    input = ''
    const target = repoPullsUrl(selected)
    if (target) void open(target)
  }

  function chooseRepo(value: string) {
    selected = value
    const target = repoPullsUrl(value)
    if (target) void open(target)
  }

  function removeRepo() {
    if (!selected) return
    error = ''
    if (persist(repos.filter((r) => r !== selected))) selected = ''
  }

  async function openTab() {
    if (busy || !isGitHubUrl(url)) return
    busy = true
    error = ''
    try {
      await tabs.openOrCreate(url, { active: true, activate: true }, true)
    } catch {
      error = 'GitHub sekmede açılamadı.'
    } finally {
      busy = false
    }
  }
</script>

<section class="github-tools" aria-label="GitHub hızlı görünümleri">
  <div class="actions">
    {#each GITHUB_VIEWS as view (view.id)}
      <button
        type="button"
        disabled={busy}
        aria-pressed={url === view.url}
        onclick={() => void open(view.url)}>{view.label}</button
      >
    {/each}
    <button
      type="button"
      title="GitHub sayfasını yenile"
      aria-label="GitHub sayfasını yenile"
      onclick={() => viewManager.activeSidebarView?.webContents?.reload()}>↻</button
    >
    <button
      type="button"
      disabled={busy}
      title="Bu GitHub sayfasını sekmede aç"
      aria-label="Bu GitHub sayfasını sekmede aç"
      onclick={() => void openTab()}>↗</button
    >
  </div>
  <div class="repos">
    <select
      aria-label="Kayıtlı GitHub depoları"
      value={selected}
      onchange={(e) => chooseRepo(e.currentTarget.value)}
      disabled={busy}
    >
      <option value="">Depo PR klasörleri</option>
      {#each repos as repo (repo)}<option value={repo}>{repo}</option>{/each}
    </select>
    <button
      type="button"
      aria-expanded={adding}
      onclick={() => {
        adding = !adding
        error = ''
      }}>+ Depo</button
    >
    {#if selected}<button
        type="button"
        title="Depoyu kısayollardan kaldır"
        aria-label="Depoyu kısayollardan kaldır"
        onclick={removeRepo}>×</button
      >{/if}
  </div>
  {#if adding}
    <form onsubmit={addRepo}>
      <input
        bind:value={input}
        maxlength="300"
        required
        placeholder="owner/repo"
        aria-label="GitHub depo adresi"
      />
      <button type="submit" disabled={busy}>Kaydet</button>
      <button
        type="button"
        onclick={() => {
          adding = false
          error = ''
        }}>İptal</button
      >
    </form>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>

<style>
  .github-tools {
    flex-shrink: 0;
    min-width: 0;
    padding: 4px 6px;
    border-bottom: 1px solid light-dark(#1b17121a, #ffffff1a);
    app-region: no-drag;
  }
  .actions,
  .repos,
  form {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .actions {
    overflow-x: auto;
    padding-bottom: 4px;
  }
  button,
  select,
  input {
    min-height: 28px;
    font: inherit;
    font-size: 12px;
    color: inherit;
    border: 1px solid light-dark(#1b171226, #ffffff26);
    border-radius: 6px;
    background: transparent;
    padding: 3px 6px;
  }
  button {
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
  }
  button:hover,
  button[aria-pressed='true'] {
    background: light-dark(#c9853e22, #d4924d33);
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button:focus-visible,
  select:focus-visible,
  input:focus-visible {
    outline: 2px solid #c9853e;
    outline-offset: -2px;
  }
  select,
  input {
    flex: 1;
    min-width: 0;
    background: light-dark(#fffdf9, #29251f);
  }
  form {
    margin-top: 4px;
  }
  p {
    font-size: 12px;
    color: light-dark(#9b2929, #ffb4b4);
    margin: 4px 0;
  }
</style>
