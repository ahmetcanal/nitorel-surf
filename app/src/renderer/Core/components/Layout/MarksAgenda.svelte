<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { addDays, format, isSameDay, startOfWeek } from 'date-fns'
  import { enUS, tr } from 'date-fns/locale'

  const langState = fromStore(appLanguage)
  const L = (trText: string, enText: string) => pickLang(trText, enText, langState.current)
  const dateLocale = $derived(langState.current === 'en' ? enUS : tr)

  type Task = {
    id: string
    project_id: string
    project: string
    title: string
    due_date: string | null
    done: boolean
  }
  type Project = { id: string; title: string }
  type AgendaResult =
    | { ok: true; version: number; tasks: Task[]; projects: Project[] }
    | { ok: false; reason: 'signed-out' | 'disabled' | 'failed' }
  type DoneInput = { version: number; project_id: string; id: string; done: boolean }
  type CreateProjectInput = { version: number; title: string; due_date: string | null }
  type CreateInput = { version: number; project_id: string; title: string; due_date: string | null }
  type WriteResult = 'ok' | 'conflict' | 'signed-out' | 'failed'
  type ProjectWriteResult = 'ok' | 'conflict' | 'plan-limit' | 'signed-out' | 'failed'
  type Api = {
    nitorelMarksAgenda?: () => Promise<AgendaResult>
    nitorelMarksProjectCreate?: (input: CreateProjectInput) => Promise<ProjectWriteResult>
    nitorelMarksTaskDone?: (input: DoneInput) => Promise<WriteResult>
    nitorelMarksTaskCreate?: (input: CreateInput) => Promise<WriteResult>
    nitorelOpenApp?: (app: 'dump' | 'marks' | 'day') => void
  }
  const api = () => window.api as unknown as Api

  const REFRESH_MS = 60_000

  // Son başarılı liste: ağ yokken (ya da Nitorel'e ulaşılamazken) bu gösterilir.
  // Oturum kapanınca ya da Marks kapatılınca silinir.
  const CACHE_KEY = 'nitorel-agenda-cache-v1'
  type AgendaCache = { savedAt: number; version: number; tasks: Task[]; projects: Project[] }
  const readCache = (): AgendaCache | null => {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw === null) return null
    try {
      const c = JSON.parse(raw)
      if (c && Array.isArray(c.tasks) && Array.isArray(c.projects)) return c
      throw new Error('unexpected cache shape')
    } catch (err) {
      // Corrupt cache: report it and drop it so it cannot mask fresh data.
      console.error('[MarksAgenda] dropping corrupt agenda cache', err)
      localStorage.removeItem(CACHE_KEY)
      return null
    }
  }
  const writeCache = (c: AgendaCache) => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c))
  }
  const clearCache = () => localStorage.removeItem(CACHE_KEY)
  // Önbellekten gösterilirken son başarılı güncellemenin zamanı; çevrimiçiyken null.
  let offlineSince = $state<number | null>(null)

  let state = $state<'loading' | 'ready' | 'signed-out' | 'disabled' | 'failed'>('loading')
  let tasks = $state<Task[]>([])
  let version = 0
  let weekOffset = $state(0)
  let showUndated = $state(false)
  let busy = $state<Record<string, boolean>>({})
  let projects = $state<Project[]>([])

  // Hızlı ekleme: bir günün + düğmesi o güne satır içi bir giriş açar.
  const LAST_PROJECT_KEY = 'nitorel-agenda-last-project'
  const TITLE_MAX = 300
  let addingDay = $state<string | null>(null)
  let draftTitle = $state('')
  let draftProject = $state('')
  let adding = $state(false)
  let addError = $state('')

  // Üst çubuk hızlı formları: yeni proje ve projeye görev ekleme (tarih isteğe bağlı).
  let composeMode = $state<'none' | 'project' | 'task'>('none')
  let projectTitle = $state('')
  let projectDue = $state('')
  let taskTitle = $state('')
  let taskProject = $state('')
  let taskDue = $state('')
  let composeBusy = $state(false)
  let composeError = $state('')

  const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')
  // Kenar çubuğu günlerce açık kalabilir: "bugün" her yenilemede güncellenir.
  let now = $state(new Date())
  const today = $derived(now)
  const weekStart = $derived(addDays(startOfWeek(now, { weekStartsOn: 1 }), weekOffset * 7))
  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)))
  const weekLabel = $derived(
    `${format(days[0], 'd MMM', { locale: dateLocale })} - ${format(days[6], 'd MMM', { locale: dateLocale })}`
  )

  const byDay = $derived.by(() => {
    const map = new Map<string, Task[]>()
    for (const t of tasks) {
      if (!t.due_date) continue
      const list = map.get(t.due_date) ?? []
      list.push(t)
      map.set(t.due_date, list)
    }
    for (const list of map.values()) list.sort((a, b) => Number(a.done) - Number(b.done))
    return map
  })
  // Only on the current week: open tasks from before this week. Earlier days of this
  // week already list their own tasks, so they are not repeated here.
  const overdue = $derived(
    weekOffset === 0
      ? tasks.filter((t) => !t.done && t.due_date && t.due_date < dayKey(days[0]))
      : []
  )
  const undated = $derived(tasks.filter((t) => !t.done && !t.due_date))
  const openThisWeek = $derived(
    days.reduce((n, d) => n + (byDay.get(dayKey(d)) ?? []).filter((t) => !t.done).length, 0)
  )

  async function load(quiet = false) {
    const fetcher = api().nitorelMarksAgenda
    if (!fetcher) {
      state = 'failed'
      return
    }
    now = new Date()
    if (!quiet) state = 'loading'
    const result = await fetcher().catch(() => ({ ok: false, reason: 'failed' }) as AgendaResult)
    if (result.ok) {
      tasks = result.tasks
      projects = result.projects ?? []
      version = result.version
      offlineSince = null
      state = 'ready'
      writeCache({
        savedAt: Date.now(),
        version,
        tasks: $state.snapshot(tasks),
        projects: $state.snapshot(projects)
      })
      return
    }
    if (result.reason !== 'failed') {
      clearCache()
      offlineSince = null
      if (!quiet || state !== 'ready' || result.reason === 'signed-out') state = result.reason
      return
    }
    // Ulaşılamadı: ekranda liste varsa kalır, yoksa son kayıtlı liste gösterilir.
    if (state === 'ready') {
      offlineSince ??= readCache()?.savedAt ?? Date.now()
      return
    }
    const cache = readCache()
    if (cache) {
      tasks = cache.tasks
      projects = cache.projects
      version = cache.version
      offlineSince = cache.savedAt
      state = 'ready'
    } else {
      state = 'failed'
    }
  }

  const offline = $derived(offlineSince !== null)
  const offlineLabel = $derived(
    offlineSince === null
      ? ''
      : isSameDay(new Date(offlineSince), now)
        ? format(new Date(offlineSince), 'HH:mm')
        : format(new Date(offlineSince), 'd MMM HH:mm', { locale: dateLocale })
  )

  async function toggle(task: Task) {
    const setter = api().nitorelMarksTaskDone
    if (!setter || busy[task.id] || offline) return
    const done = !task.done
    busy = { ...busy, [task.id]: true }
    task.done = done
    const send = () => setter({ version, project_id: task.project_id, id: task.id, done })
    let result = await send().catch(() => 'failed' as const)
    if (result === 'conflict') {
      // Another device changed Marks: read the new version, then try once more.
      await load(true)
      result = await send().catch(() => 'failed' as const)
    }
    if (result !== 'ok') task.done = !done
    if (result === 'signed-out') state = 'signed-out'
    busy = { ...busy, [task.id]: false }
    void load(true)
  }

  function startAdd(day: string) {
    composeMode = 'none'
    composeError = ''
    addingDay = day
    draftTitle = ''
    addError = ''
    const last = localStorage.getItem(LAST_PROJECT_KEY)
    draftProject = projects.some((p) => p.id === last) ? last! : (projects[0]?.id ?? '')
  }

  function startComposeProject() {
    addingDay = null
    addError = ''
    composeMode = 'project'
    projectTitle = ''
    projectDue = ''
    composeError = ''
  }

  function startComposeTask() {
    if (!projects.length) {
      startComposeProject()
      return
    }
    addingDay = null
    addError = ''
    composeMode = 'task'
    taskTitle = ''
    taskDue = dayKey(now)
    composeError = ''
    const last = localStorage.getItem(LAST_PROJECT_KEY)
    taskProject = projects.some((p) => p.id === last) ? last! : (projects[0]?.id ?? '')
  }

  function cancelCompose() {
    composeMode = 'none'
    composeError = ''
  }

  async function submitComposeProject() {
    const createProject = api().nitorelMarksProjectCreate
    const title = projectTitle.trim()
    if (!createProject || composeBusy || !title) return
    const due_date = projectDue.trim() || null
    composeBusy = true
    composeError = ''
    const send = () => createProject({ version, title, due_date })
    const prevIds = new Set(projects.map((p) => p.id))
    let result = await send().catch(() => 'failed' as const)
    if (result === 'conflict') {
      await load(true)
      result = await send().catch(() => 'failed' as const)
    }
    composeBusy = false
    if (result === 'ok') {
      composeMode = 'none'
      projectTitle = ''
      projectDue = ''
      await load(true)
      const created = projects.find((p) => !prevIds.has(p.id))
      if (created) localStorage.setItem(LAST_PROJECT_KEY, created.id)
    } else if (result === 'plan-limit') {
      composeError = L(
        'Ücretsiz plandaki aktif proje sınırına ulaşıldı.',
        'Active project limit for the free plan has been reached.'
      )
    } else if (result === 'signed-out') {
      composeMode = 'none'
      state = 'signed-out'
    } else {
      composeError = L('Proje oluşturulamadı. Tekrar dene.', 'Could not create project. Try again.')
    }
  }

  async function submitComposeTask() {
    const createTask = api().nitorelMarksTaskCreate
    const title = taskTitle.trim()
    if (!createTask || composeBusy || !title || !taskProject) return
    const due_date = taskDue.trim() || null
    composeBusy = true
    composeError = ''
    const send = () => createTask({ version, project_id: taskProject, title, due_date })
    let result = await send().catch(() => 'failed' as const)
    if (result === 'conflict') {
      await load(true)
      result = await send().catch(() => 'failed' as const)
    }
    composeBusy = false
    if (result === 'ok') {
      localStorage.setItem(LAST_PROJECT_KEY, taskProject)
      composeMode = 'none'
      taskTitle = ''
      void load(true)
    } else if (result === 'signed-out') {
      composeMode = 'none'
      state = 'signed-out'
    } else {
      composeError = L('Görev eklenemedi. Tekrar dene.', 'Could not add task. Try again.')
    }
  }

  function onComposeKey(e: KeyboardEvent, submit: () => void) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      submit()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      cancelCompose()
    }
  }

  function cancelAdd() {
    addingDay = null
    addError = ''
  }

  async function submitAdd() {
    const create = api().nitorelMarksTaskCreate
    const title = draftTitle.trim()
    const due = addingDay
    if (!create || adding || !due || !title || !draftProject) return
    adding = true
    addError = ''
    const send = () => create({ version, project_id: draftProject, title, due_date: due })
    let result = await send().catch(() => 'failed' as const)
    if (result === 'conflict') {
      // Başka bir cihaz Marks'ı değiştirdi: yeni sürümü oku, bir kez daha dene.
      await load(true)
      result = await send().catch(() => 'failed' as const)
    }
    adding = false
    if (result === 'ok') {
      localStorage.setItem(LAST_PROJECT_KEY, draftProject)
      addingDay = null
      void load(true)
    } else if (result === 'signed-out') {
      addingDay = null
      state = 'signed-out'
    } else {
      addError = L('Görev eklenemedi. Tekrar dene.', 'Could not add task. Try again.')
    }
  }

  function onAddKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      void submitAdd()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      cancelAdd()
    }
  }

  const focusOnMount = (node: HTMLElement) => node.focus()

  const openMarks = () => api().nitorelOpenApp?.('marks')

  onMount(() => {
    void load()
    const timer = setInterval(() => void load(true), REFRESH_MS)
    const onFocus = () => void load(true)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
    }
  })
</script>

{#snippet taskRow(task: Task, showDate = false)}
  <li class="task" class:done={task.done}>
    <button
      class="check"
      aria-label={task.done
        ? L('Yapılmadı olarak işaretle', 'Mark as incomplete')
        : L('Yapıldı olarak işaretle', 'Mark as complete')}
      aria-pressed={task.done}
      disabled={busy[task.id] || offline}
      title={offline
        ? L(
            'Çevrimdışı: bağlantı gelince işaretleyebilirsin',
            'Offline: you can check this off when back online'
          )
        : undefined}
      onclick={() => toggle(task)}
    >
      {#if task.done}<Icon name="check" size="0.8rem" />{/if}
    </button>
    <div class="task-text">
      <span class="title">{task.title}</span>
      <span class="meta">
        {task.project}{#if showDate && task.due_date}
          · {format(new Date(task.due_date + 'T00:00'), 'd MMM', { locale: dateLocale })}{/if}
      </span>
    </div>
  </li>
{/snippet}

<section class="agenda">
  <header>
    <div class="heading">
      <h2>{L('Haftalık ajanda', 'Weekly agenda')}</h2>
      <span class="sub">{L('Marks görevleri', 'Marks tasks')}</span>
    </div>
    <div class="actions">
      <button class="icon" aria-label={L('Yenile', 'Refresh')} onclick={() => load()}>
        <Icon name="reload" size="0.95rem" />
      </button>
      <button class="link" onclick={openMarks}>{L("Marks'ı aç", 'Open Marks')}</button>
    </div>
  </header>

  <nav class="week">
    <button
      class="icon"
      aria-label={L('Önceki hafta', 'Previous week')}
      onclick={() => (weekOffset -= 1)}
    >
      <Icon name="chevron.left" size="1rem" />
    </button>
    <button
      class="week-label"
      onclick={() => (weekOffset = 0)}
      title={L('Bu haftaya dön', 'Return to this week')}
    >
      {weekOffset === 0 ? L('Bu hafta', 'This week') : weekLabel}
      {#if state === 'ready'}<span class="count"
          >{L(`${openThisWeek} açık`, `${openThisWeek} open`)}</span
        >{/if}
    </button>
    <button
      class="icon"
      aria-label={L('Sonraki hafta', 'Next week')}
      onclick={() => (weekOffset += 1)}
    >
      <Icon name="chevron.right" size="1rem" />
    </button>
  </nav>

  {#if state === 'ready' && !offline}
    <div class="compose-toolbar" data-agenda-compose-bar>
      <button
        type="button"
        class="compose-btn"
        class:active={composeMode === 'project'}
        data-agenda-new-project
        onclick={() => (composeMode === 'project' ? cancelCompose() : startComposeProject())}
      >
        <Icon name="add" size="0.8rem" />
        <span>{L('Yeni proje', 'New project')}</span>
      </button>
      <button
        type="button"
        class="compose-btn primary-tint"
        class:active={composeMode === 'task'}
        data-agenda-new-task
        onclick={() => (composeMode === 'task' ? cancelCompose() : startComposeTask())}
      >
        <Icon name="add" size="0.8rem" />
        <span>{L('Yeni görev', 'New task')}</span>
      </button>
    </div>
  {/if}

  <div class="body">
    {#if state === 'ready' && composeMode === 'project'}
      <div class="compose-card" data-agenda-project-form>
        <span class="compose-label">{L('Yeni proje', 'New project')}</span>
        <input
          type="text"
          placeholder={L('Proje adı', 'Project name')}
          maxlength={TITLE_MAX}
          bind:value={projectTitle}
          onkeydown={(e) => onComposeKey(e, () => void submitComposeProject())}
          disabled={composeBusy}
          use:focusOnMount
        />
        <div class="quick-add-row">
          <input
            type="date"
            aria-label={L('Proje bitiş tarihi', 'Project due date')}
            bind:value={projectDue}
            disabled={composeBusy}
          />
          <button
            type="button"
            class="primary"
            onclick={submitComposeProject}
            disabled={composeBusy || !projectTitle.trim()}
          >
            {composeBusy ? L('Oluşturuluyor…', 'Creating…') : L('Oluştur', 'Create')}
          </button>
          <button type="button" class="link" onclick={cancelCompose} disabled={composeBusy}>
            {L('Vazgeç', 'Cancel')}
          </button>
        </div>
        {#if composeError}<p class="add-error">{composeError}</p>{/if}
      </div>
    {:else if state === 'ready' && composeMode === 'task'}
      <div class="compose-card" data-agenda-task-form>
        <span class="compose-label">{L('Projeye görev ekle', 'Add task to project')}</span>
        <input
          type="text"
          placeholder={L('Görev adı', 'Task name')}
          maxlength={TITLE_MAX}
          bind:value={taskTitle}
          onkeydown={(e) => onComposeKey(e, () => void submitComposeTask())}
          disabled={composeBusy}
          use:focusOnMount
        />
        <div class="quick-add-row">
          <select
            bind:value={taskProject}
            disabled={composeBusy}
            aria-label={L('Proje', 'Project')}
          >
            {#each projects as p (p.id)}
              <option value={p.id}>{p.title}</option>
            {/each}
          </select>
          <input
            type="date"
            aria-label={L('Görev tarihi', 'Task date')}
            bind:value={taskDue}
            disabled={composeBusy}
          />
        </div>
        <div class="quick-add-row end">
          {#if taskDue}
            <button
              type="button"
              class="link subtle"
              onclick={() => (taskDue = '')}
              disabled={composeBusy}
            >
              {L('Tarihsiz', 'No date')}
            </button>
          {/if}
          <button
            type="button"
            class="primary"
            onclick={submitComposeTask}
            disabled={composeBusy || !taskTitle.trim() || !taskProject}
          >
            {composeBusy ? L('Ekleniyor…', 'Adding…') : L('Ekle', 'Add')}
          </button>
          <button type="button" class="link" onclick={cancelCompose} disabled={composeBusy}>
            {L('Vazgeç', 'Cancel')}
          </button>
        </div>
        {#if composeError}<p class="add-error">{composeError}</p>{/if}
      </div>
    {/if}

    {#if state === 'loading'}
      <p class="empty">{L('Görevler yükleniyor…', 'Loading tasks…')}</p>
    {:else if state === 'signed-out'}
      <div class="notice">
        <p>
          {L(
            'Görevlerini görmek için Nitorel hesabına giriş yap.',
            'Sign in to your Nitorel account to view your tasks.'
          )}
        </p>
        <button class="primary" onclick={openMarks}>{L('Giriş yap', 'Sign in')}</button>
      </div>
    {:else if state === 'disabled'}
      <div class="notice">
        <p>
          {L(
            'Marks projeleri hesabında açık değil.',
            'Marks projects are not enabled on your account.'
          )}
        </p>
        <button class="primary" onclick={openMarks}>{L("Marks'ı aç", 'Open Marks')}</button>
      </div>
    {:else if state === 'failed'}
      <div class="notice">
        <p>{L('Görevler alınamadı.', 'Could not load tasks.')}</p>
        <button class="primary" onclick={() => load()}>{L('Tekrar dene', 'Try again')}</button>
      </div>
    {:else}
      {#if offline}
        <div class="offline">
          <span>
            {L(
              `Çevrimdışı · son güncelleme ${offlineLabel}`,
              `Offline · last updated ${offlineLabel}`
            )}
          </span>
          <button class="link" onclick={() => load(true)}>{L('Tekrar dene', 'Try again')}</button>
        </div>
      {/if}
      {#if !projects.length && composeMode === 'none' && !offline}
        <div class="no-projects">
          <span>
            {L(
              'Henüz açık proje yok. Görev eklemek için önce bir proje oluştur.',
              'No open projects yet. Create a project first to add tasks.'
            )}
          </span>
          <button type="button" class="primary" onclick={startComposeProject}>
            {L('Yeni proje oluştur', 'Create new project')}
          </button>
        </div>
      {/if}
      {#if overdue.length}
        <div class="day overdue">
          <h3>{L('Gecikmiş', 'Overdue')} <span>{overdue.length}</span></h3>
          <ul>
            {#each overdue as task (task.id)}{@render taskRow(task, true)}{/each}
          </ul>
        </div>
      {/if}

      {#each days as day (dayKey(day))}
        {@const key = dayKey(day)}
        {@const list = byDay.get(key) ?? []}
        <div class="day" class:today={isSameDay(day, today)}>
          <h3>
            {format(day, 'EEEE', { locale: dateLocale })}
            <span>{format(day, 'd MMMM', { locale: dateLocale })}</span>
            {#if projects.length && addingDay !== key && !offline}
              <button
                class="add"
                aria-label={L(
                  `${format(day, 'd MMMM', { locale: dateLocale })} için görev ekle`,
                  `Add task for ${format(day, 'd MMMM', { locale: dateLocale })}`
                )}
                title={L('Görev ekle', 'Add task')}
                onclick={() => startAdd(key)}
              >
                <Icon name="add" size="0.85rem" />
              </button>
            {/if}
          </h3>
          {#if addingDay === key}
            <div class="quick-add">
              <input
                type="text"
                placeholder={L('Yeni görev', 'New task')}
                maxlength={TITLE_MAX}
                bind:value={draftTitle}
                onkeydown={onAddKey}
                disabled={adding}
                use:focusOnMount
              />
              <div class="quick-add-row">
                <select
                  bind:value={draftProject}
                  disabled={adding}
                  aria-label={L('Proje', 'Project')}
                >
                  {#each projects as p (p.id)}
                    <option value={p.id}>{p.title}</option>
                  {/each}
                </select>
                <button class="primary" onclick={submitAdd} disabled={adding || !draftTitle.trim()}>
                  {adding ? L('Ekleniyor…', 'Adding…') : L('Ekle', 'Add')}
                </button>
                <button class="link" onclick={cancelAdd} disabled={adding}
                  >{L('Vazgeç', 'Cancel')}</button
                >
              </div>
              {#if addError}<p class="add-error">{addError}</p>{/if}
            </div>
          {/if}
          {#if list.length}
            <ul>
              {#each list as task (task.id)}{@render taskRow(task)}{/each}
            </ul>
          {:else if addingDay !== key}
            <p class="none">{L('Görev yok', 'No tasks')}</p>
          {/if}
        </div>
      {/each}

      {#if undated.length}
        <div class="day undated">
          <button class="toggle" onclick={() => (showUndated = !showUndated)}>
            <Icon name={showUndated ? 'chevron.down' : 'chevron.right'} size="0.9rem" />
            {L('Tarihsiz', 'Undated')} <span>{undated.length}</span>
          </button>
          {#if showUndated}
            <ul>
              {#each undated as task (task.id)}{@render taskRow(task)}{/each}
            </ul>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</section>

<style lang="scss">
  .agenda {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    color: light-dark(#1b1712, #ebe6dd);
    background: light-dark(#fbf6ec, #1d1914);
    border-radius: 12px;
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1rem 0.5rem;

    h2 {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 600;
    }
    .sub {
      font-size: 0.8rem;
      opacity: 0.6;
    }
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  button {
    font: inherit;
    color: inherit;
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 8px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.07));
    }
  }

  .link,
  .primary {
    padding: 0.3rem 0.65rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(255, 255, 255, 0.18));
    font-size: 0.82rem;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.06));
    }
  }

  .offline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    padding: 0.45rem 0.6rem;
    border-radius: 8px;
    font-size: 0.78rem;
    background: light-dark(#f9eedc, rgba(231, 187, 135, 0.14));
    border: 1px solid light-dark(rgba(201, 133, 62, 0.35), rgba(231, 187, 135, 0.3));
  }

  .week {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.25rem 0.75rem 0.5rem;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.08));
  }

  .week-label {
    display: inline-flex;
    align-items: baseline;
    gap: 0.5rem;
    font-weight: 600;
    font-size: 0.9rem;

    .count {
      font-weight: 400;
      font-size: 0.78rem;
      opacity: 0.6;
    }
  }

  .compose-toolbar {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.5rem 0.75rem 0.25rem;
  }

  .compose-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.65rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(255, 255, 255, 0.16));
    font-size: 0.78rem;
    font-weight: 600;

    &:hover,
    &.active {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }

    &.primary-tint {
      background: light-dark(#f9eedc, rgba(231, 187, 135, 0.16));
      border-color: light-dark(rgba(156, 104, 51, 0.35), rgba(231, 187, 135, 0.32));
    }
  }

  .compose-card {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin: 0.15rem 0 0.6rem;
    padding: 0.6rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.16));
    background: light-dark(#fffdf8, rgba(255, 255, 255, 0.04));

    input,
    select {
      font: inherit;
      font-size: 0.84rem;
      color: inherit;
      background: light-dark(#fff, rgba(255, 255, 255, 0.05));
      border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(255, 255, 255, 0.18));
      border-radius: 8px;
      padding: 0.34rem 0.5rem;
      min-width: 0;
    }

    input:focus,
    select:focus {
      outline: 2px solid light-dark(#9c6833, #d49d63);
      outline-offset: -1px;
    }
  }

  .compose-label {
    font-size: 0.74rem;
    font-weight: 600;
    opacity: 0.7;
  }

  .no-projects {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.45rem;
    margin-bottom: 0.5rem;
    padding: 0.55rem 0.65rem;
    border-radius: 8px;
    font-size: 0.8rem;
    background: light-dark(#f9eedc, rgba(231, 187, 135, 0.12));
    border: 1px dashed light-dark(rgba(156, 104, 51, 0.35), rgba(231, 187, 135, 0.3));
  }

  .quick-add-row.end {
    justify-content: flex-end;
  }

  .link.subtle {
    margin-right: auto;
    border-color: transparent;
    opacity: 0.75;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0.5rem 0.75rem 1.5rem;
  }

  .day {
    padding: 0.55rem 0.25rem;
    border-bottom: 1px dashed light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.07));

    h3 {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      margin: 0 0 0.3rem;
      font-size: 0.85rem;
      font-weight: 600;
      text-transform: capitalize;

      span {
        font-weight: 400;
        font-size: 0.78rem;
        opacity: 0.55;
      }
    }

    &.today h3 {
      color: light-dark(#9c6833, #d49d63);
    }

    &.overdue h3 {
      color: light-dark(#b91c1c, #f87171);
    }
  }

  .add {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.4rem;
    height: 1.4rem;
    border-radius: 6px;
    opacity: 0.45;

    &:hover,
    &:focus-visible {
      opacity: 1;
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.07));
    }
  }

  .quick-add {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin: 0.2rem 0 0.4rem;

    input,
    select {
      font: inherit;
      font-size: 0.85rem;
      color: inherit;
      background: light-dark(#fff, rgba(255, 255, 255, 0.05));
      border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(255, 255, 255, 0.18));
      border-radius: 8px;
      padding: 0.35rem 0.5rem;
    }

    input:focus,
    select:focus {
      outline: 2px solid light-dark(#9c6833, #d49d63);
      outline-offset: -1px;
    }
  }

  .quick-add-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;

    select {
      flex: 1;
      min-width: 0;
    }

    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }

  .add-error {
    margin: 0;
    font-size: 0.78rem;
    color: light-dark(#b91c1c, #f87171);
  }

  .toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.85rem;
    font-weight: 600;

    span {
      font-weight: 400;
      opacity: 0.55;
    }
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .task {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.3rem 0.25rem;
    border-radius: 8px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.04), rgba(255, 255, 255, 0.04));
    }

    &.done .title {
      text-decoration: line-through;
      opacity: 0.5;
    }
  }

  .check {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.05rem;
    height: 1.05rem;
    margin-top: 0.1rem;
    border-radius: 5px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.5), rgba(255, 255, 255, 0.4));

    .done & {
      background: light-dark(#1b1712, #ebe6dd);
      color: light-dark(#fbf6ec, #1d1914);
      border-color: transparent;
    }

    &:disabled {
      opacity: 0.5;
      cursor: progress;
    }
  }

  .task-text {
    display: flex;
    flex-direction: column;
    min-width: 0;

    .title {
      font-size: 0.88rem;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .meta {
      font-size: 0.74rem;
      opacity: 0.55;
    }
  }

  .none,
  .empty {
    margin: 0;
    font-size: 0.8rem;
    opacity: 0.45;
  }

  .notice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 1rem 0.25rem;

    p {
      margin: 0;
      font-size: 0.88rem;
    }
  }
</style>
