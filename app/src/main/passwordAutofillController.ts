import {
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents
} from 'electron'
import fs from 'node:fs/promises'
import { getUserConfig } from './config'
import { clearContactProfile, getContactProfile, saveContactProfile } from './contactProfileStore'
import { hasContactProfileData, type ContactProfile } from './contactProfilePolicy'
import { isTopFrame } from './ipcSenderPolicy'
import { getActiveViewWebContents, getMainWindow, getWebContentsViews } from './mainWindow'
import {
  detectAvailablePasswordClis,
  getExternalCliState,
  lookupExternalCliCredentials,
  type ExternalPasswordCliAvailability
} from './passwordCliBridge'
import {
  externalCliStateMessage,
  normalizeCliProvider,
  type ExternalCliCredential,
  type ExternalCliState
} from './passwordCliPolicy'
import {
  PASSWORD_CSV_MAX_BYTES,
  PASSWORD_EXPORT_MIN_PASSPHRASE,
  normalizeVaultOrigin,
  toPublicEntry,
  type PasswordVaultPublicEntry
} from './passwordVaultPolicy'
import {
  clearPendingPromptsForWebContents,
  confirmPendingSavePrompt,
  copyPasswordById,
  copySecretTemporarily,
  createStrongPassword,
  dismissPendingSavePrompt,
  exportEncryptedPasswordVaultJson,
  getPasswordEntriesForOrigin,
  getPasswordVaultStatus,
  importEncryptedPasswordVaultJson,
  importPasswordsFromCsvText,
  listPublicPasswordEntries,
  removePasswordEntry,
  revealPasswordById,
  savePasswordEntry,
  stageCredentialSavePrompt,
  touchPasswordEntryUsed,
  type PasswordVaultStatus,
  type PendingSavePromptInfo
} from './passwordVaultStore'
import { importBookmarksHtmlToStore } from './surfCollectionsStore'
import type { SurfCollectionsSnapshot } from '@deta/services/ipc'
import { pickLang } from '@deta/utils/i18n'

const AUTOFILL_FILL_CREDENTIALS_CHANNEL = 'nitorel-autofill:fill-credentials'
const AUTOFILL_FILL_GENERATED_CHANNEL = 'nitorel-autofill:fill-generated-password'
const AUTOFILL_FILL_CONTACT_CHANNEL = 'nitorel-autofill:fill-contact-profile'
const AUTOFILL_CREDENTIAL_SUBMITTED_CHANNEL = 'nitorel-autofill:credential-submitted'

export const PASSWORD_SAVE_PROMPT_EVENT = 'password-vault:save-prompt'
export const PASSWORD_OPEN_POPOVER_EVENT = 'password-vault:open-popover'
export const PASSWORD_AUTOFILL_FEEDBACK_EVENT = 'password-vault:feedback'

const MAX_BOOKMARKS_FILE_BYTES = 10 * 1024 * 1024
const CLI_CACHE_TTL_MS = 15_000

const cliLookupCache = new Map<
  string,
  { expiresAt: number; items: ExternalCliCredential[]; state: ExternalCliState }
>()
const watchedWebContentsIds = new Set<number>()

function isNormalHorizonTab(contents: WebContents | null | undefined): contents is WebContents {
  if (!contents || contents.isDestroyed()) return false
  const horizonSession = session.fromPartition('persist:horizon')
  if (contents.session !== horizonSession) return false
  return getWebContentsViews().some(
    (view) => !view.webContents.isDestroyed() && view.webContents.id === contents.id
  )
}

async function getExternalCliForOrigin(
  origin: string
): Promise<{ items: ExternalCliCredential[]; message: string | null }> {
  const provider = normalizeCliProvider(getUserConfig().settings?.external_password_cli)
  if (provider === 'off') return { items: [], message: null }
  const cacheKey = `${provider}:${origin}`
  const cached = cliLookupCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return { items: cached.items, message: null }
  }
  const { items, state } = await lookupExternalCliCredentials(provider, origin)
  // A locked vault is not cached, so unlocking it takes effect on the next try.
  if (state === 'unlocked') {
    cliLookupCache.set(cacheKey, { expiresAt: Date.now() + CLI_CACHE_TTL_MS, items, state })
  }
  // Why the selected CLI gave no logins (locked, signed out, missing), shown in the popover.
  return { items, message: items.length ? null : externalCliStateMessage(provider, state) }
}

export interface ActivePageAutofillInfo {
  origin: string | null
  hostname: string | null
  entries: PasswordVaultPublicEntry[]
  hasContactProfile: boolean
  encryptionAvailable: boolean
  /** Why the selected password CLI gave no logins, if it could not be read. */
  cliMessage: string | null
}

export async function triggerAutofillForActiveTab(
  targetWebContents?: WebContents | null
): Promise<{ action: 'filled' | 'popover' | 'unsupported'; origin?: string; username?: string }> {
  const contents = targetWebContents ?? getActiveViewWebContents()
  const mainWin = getMainWindow()
  if (!isNormalHorizonTab(contents)) {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send(PASSWORD_OPEN_POPOVER_EVENT)
    }
    return { action: 'unsupported' }
  }

  const origin = normalizeVaultOrigin(contents.getURL())
  if (!origin) {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send(PASSWORD_OPEN_POPOVER_EVENT)
    }
    return { action: 'unsupported' }
  }

  const [localMatches, { items: cliMatches }] = await Promise.all([
    getPasswordEntriesForOrigin(origin),
    getExternalCliForOrigin(origin)
  ])
  const totalCount = localMatches.length + cliMatches.length

  if (totalCount === 1) {
    const match = localMatches[0] ?? cliMatches[0]
    contents.send(AUTOFILL_FILL_CREDENTIALS_CHANNEL, {
      expectedOrigin: origin,
      username: match.username,
      password: match.password
    })
    if (localMatches[0]) {
      void touchPasswordEntryUsed(localMatches[0].id)
    }
    if (mainWin && !mainWin.isDestroyed()) {
      const host = new URL(origin).hostname
      mainWin.webContents.send(PASSWORD_AUTOFILL_FEEDBACK_EVENT, {
        message: match.username
          ? pickLang(
              `${host} (${match.username}) dolduruldu.`,
              `Filled ${host} (${match.username}).`
            )
          : pickLang(`${host} şifresi dolduruldu.`, `Filled password for ${host}.`)
      })
    }
    return { action: 'filled', origin, username: match.username }
  }

  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.focus()
    mainWin.webContents.send(PASSWORD_OPEN_POPOVER_EVENT)
  }
  return { action: 'popover', origin }
}

export function registerPasswordAndMigrationIpc(
  validateIPCSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean,
  onCollectionsChanged: (snapshot: SurfCollectionsSnapshot) => void
): void {
  // Page preload -> Main: login form submission detection (HTTPS main frame only)
  ipcMain.on(AUTOFILL_CREDENTIAL_SUBMITTED_CHANNEL, async (event, payload: unknown) => {
    try {
      if (getUserConfig().settings?.password_autofill_enabled === false) return
      const frame = event.senderFrame
      if (!frame || event.sender.isDestroyed() || !isTopFrame(frame, event.sender.mainFrame)) {
        return
      }
      if (!isNormalHorizonTab(event.sender)) return
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return

      const rec = payload as Record<string, unknown>
      const username = typeof rec.username === 'string' ? rec.username : ''
      const password = typeof rec.password === 'string' ? rec.password : ''
      if (!password) return

      const senderId = event.sender.id
      if (!watchedWebContentsIds.has(senderId)) {
        watchedWebContentsIds.add(senderId)
        event.sender.once('destroyed', () => {
          watchedWebContentsIds.delete(senderId)
          clearPendingPromptsForWebContents(senderId)
        })
      }

      const promptInfo: PendingSavePromptInfo | null = await stageCredentialSavePrompt({
        pageUrl: frame.url,
        username,
        password,
        webContentsId: senderId
      })
      if (!promptInfo) return

      const mainWin = getMainWindow()
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send(PASSWORD_SAVE_PROMPT_EVENT, promptInfo)
      }
    } catch {
      // never leak credentials in logs
    }
  })

  ipcMain.handle(
    'password-vault:status',
    async (
      event
    ): Promise<
      | (PasswordVaultStatus & {
          clis: ExternalPasswordCliAvailability
          cliState: ExternalCliState
          cliMessage: string | null
        })
      | null
    > => {
      if (!validateIPCSender(event)) return null
      const provider = normalizeCliProvider(getUserConfig().settings?.external_password_cli)
      const [status, clis, cliState] = await Promise.all([
        getPasswordVaultStatus(),
        detectAvailablePasswordClis(),
        getExternalCliState(provider)
      ])
      return { ...status, clis, cliState, cliMessage: externalCliStateMessage(provider, cliState) }
    }
  )

  ipcMain.handle('password-vault:list', async (event): Promise<PasswordVaultPublicEntry[]> => {
    if (!validateIPCSender(event)) return []
    try {
      return await listPublicPasswordEntries()
    } catch {
      return []
    }
  })

  ipcMain.handle(
    'password-vault:save',
    async (
      event,
      input: unknown
    ): Promise<
      | { ok: true; entry: PasswordVaultPublicEntry; status: 'added' | 'updated' }
      | { ok: false; error: string }
    > => {
      if (!validateIPCSender(event)) {
        return { ok: false, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
      }
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return { ok: false, error: pickLang('Geçersiz kayıt verisi.', 'Invalid entry data.') }
      }
      const rec = input as Record<string, unknown>
      try {
        const saved = await savePasswordEntry({
          id: typeof rec.id === 'string' ? rec.id : undefined,
          origin: typeof rec.origin === 'string' ? rec.origin : '',
          username: typeof rec.username === 'string' ? rec.username : '',
          password: typeof rec.password === 'string' ? rec.password : '',
          title: typeof rec.title === 'string' ? rec.title : undefined,
          note: typeof rec.note === 'string' ? rec.note : undefined
        })
        return { ok: true, entry: saved.entry, status: saved.status }
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : pickLang('Kayıt kaydedilemedi.', 'Could not save entry.')
        }
      }
    }
  )

  ipcMain.handle('password-vault:delete', async (event, id: unknown): Promise<boolean> => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    try {
      return await removePasswordEntry(id)
    } catch {
      return false
    }
  })

  ipcMain.handle('password-vault:reveal', async (event, id: unknown): Promise<string | null> => {
    if (!validateIPCSender(event) || typeof id !== 'string') return null
    try {
      return await revealPasswordById(id)
    } catch {
      return null
    }
  })

  ipcMain.handle('password-vault:copy', async (event, id: unknown): Promise<boolean> => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    try {
      return await copyPasswordById(id)
    } catch {
      return false
    }
  })

  ipcMain.handle('password-vault:generate', (event, opts?: unknown): string | null => {
    if (!validateIPCSender(event)) return null
    const rec = opts && typeof opts === 'object' ? (opts as Record<string, unknown>) : undefined
    return createStrongPassword({
      length: typeof rec?.length === 'number' ? rec.length : 20,
      symbols: typeof rec?.symbols === 'boolean' ? rec.symbols : true
    })
  })

  ipcMain.handle(
    'password-vault:confirm-prompt',
    async (
      event,
      payload: unknown
    ): Promise<{ ok: boolean; status?: 'added' | 'updated'; error?: string }> => {
      if (!validateIPCSender(event)) {
        return { ok: false, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
      }
      const rec = payload as Record<string, unknown>
      if (typeof rec.promptId !== 'string') return { ok: false }
      try {
        const res = await confirmPendingSavePrompt(
          rec.promptId,
          typeof rec.username === 'string' ? rec.username : undefined
        )
        return { ok: res.ok, status: res.status }
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : pickLang('Şifre kaydedilemedi.', 'Could not save password.')
        }
      }
    }
  )

  ipcMain.handle('password-vault:dismiss-prompt', (event, promptId: unknown): void => {
    if (!validateIPCSender(event) || typeof promptId !== 'string') return
    dismissPendingSavePrompt(promptId)
  })

  ipcMain.handle(
    'password-vault:for-active-page',
    async (event): Promise<ActivePageAutofillInfo> => {
      if (!validateIPCSender(event)) {
        return {
          origin: null,
          hostname: null,
          entries: [],
          hasContactProfile: false,
          encryptionAvailable: false,
          cliMessage: null
        }
      }
      const [status, profile] = await Promise.all([getPasswordVaultStatus(), getContactProfile()])
      const active = getActiveViewWebContents()
      if (!isNormalHorizonTab(active)) {
        return {
          origin: null,
          hostname: null,
          entries: [],
          hasContactProfile: hasContactProfileData(profile),
          encryptionAvailable: status.encryptionAvailable,
          cliMessage: null
        }
      }
      const origin = normalizeVaultOrigin(active.getURL())
      if (!origin) {
        return {
          origin: null,
          hostname: null,
          entries: [],
          hasContactProfile: hasContactProfileData(profile),
          encryptionAvailable: status.encryptionAvailable,
          cliMessage: null
        }
      }

      const [localMatches, { items: cliMatches, message: cliMessage }] = await Promise.all([
        getPasswordEntriesForOrigin(origin),
        getExternalCliForOrigin(origin)
      ])
      const entries: PasswordVaultPublicEntry[] = [
        ...localMatches.map((entry) => toPublicEntry(entry, 'local')),
        ...cliMatches.map((entry) => ({
          id: entry.id,
          origin: entry.origin,
          username: entry.username,
          title: entry.title,
          note: '',
          createdAt: '',
          updatedAt: '',
          source: entry.source
        }))
      ]
      return {
        origin,
        hostname: new URL(origin).hostname,
        entries,
        hasContactProfile: hasContactProfileData(profile),
        encryptionAvailable: status.encryptionAvailable,
        cliMessage
      }
    }
  )

  ipcMain.handle('password-vault:trigger-autofill', async (event) => {
    if (!validateIPCSender(event)) return { action: 'unsupported' as const }
    return triggerAutofillForActiveTab()
  })

  ipcMain.handle(
    'password-vault:fill-entry',
    async (event, payload: unknown): Promise<{ ok: boolean; error?: string }> => {
      if (!validateIPCSender(event)) {
        return { ok: false, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
      }
      const rec = payload as Record<string, unknown>
      const entryId = typeof rec.entryId === 'string' ? rec.entryId : ''
      const source = rec.source === 'bw' || rec.source === 'op' ? rec.source : 'local'
      if (!entryId) return { ok: false, error: pickLang('Kayıt seçilmedi.', 'No entry selected.') }

      const active = getActiveViewWebContents()
      if (!isNormalHorizonTab(active)) {
        return {
          ok: false,
          error: pickLang(
            'Aktif normal web sekmesi bulunamadı.',
            'No active standard web tab found.'
          )
        }
      }
      const origin = normalizeVaultOrigin(active.getURL())
      if (!origin) {
        return {
          ok: false,
          error: pickLang(
            'Otomatik doldurma yalnızca HTTPS sayfalarda çalışır.',
            'Autofill only works on HTTPS pages.'
          )
        }
      }

      if (source === 'local') {
        const matches = await getPasswordEntriesForOrigin(origin)
        const entry = matches.find((item) => item.id === entryId)
        if (!entry) {
          return {
            ok: false,
            error: pickLang(
              'Bu adresle birebir eşleşen kayıt bulunamadı.',
              'No entry exactly matching this address was found.'
            )
          }
        }
        active.send(AUTOFILL_FILL_CREDENTIALS_CHANNEL, {
          expectedOrigin: origin,
          username: entry.username,
          password: entry.password
        })
        void touchPasswordEntryUsed(entry.id)
        return { ok: true }
      }

      const { items: cliItems } = await getExternalCliForOrigin(origin)
      const cliMatch = cliItems.find((item) => item.id === entryId)
      if (!cliMatch) {
        return {
          ok: false,
          error: pickLang(
            'Harici kasada bu adresle eşleşen kayıt bulunamadı.',
            'No matching entry found in the external vault for this address.'
          )
        }
      }
      active.send(AUTOFILL_FILL_CREDENTIALS_CHANNEL, {
        expectedOrigin: origin,
        username: cliMatch.username,
        password: cliMatch.password
      })
      return { ok: true }
    }
  )

  ipcMain.handle(
    'password-vault:fill-generated',
    async (event, opts?: unknown): Promise<{ ok: boolean; copied?: boolean; error?: string }> => {
      if (!validateIPCSender(event)) {
        return { ok: false, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
      }
      const active = getActiveViewWebContents()
      if (!isNormalHorizonTab(active)) {
        return {
          ok: false,
          error: pickLang(
            'Aktif normal web sekmesi bulunamadı.',
            'No active standard web tab found.'
          )
        }
      }
      const origin = normalizeVaultOrigin(active.getURL())
      if (!origin) {
        return {
          ok: false,
          error: pickLang(
            'Şifre üretici yalnızca HTTPS sayfalarda doldurur.',
            'Password generator only fills on HTTPS pages.'
          )
        }
      }
      const rec = opts && typeof opts === 'object' ? (opts as Record<string, unknown>) : undefined
      const password = createStrongPassword({
        length: typeof rec?.length === 'number' ? rec.length : 20,
        symbols: typeof rec?.symbols === 'boolean' ? rec.symbols : true
      })
      active.send(AUTOFILL_FILL_GENERATED_CHANNEL, {
        expectedOrigin: origin,
        password
      })
      await copySecretTemporarily(password)
      return { ok: true, copied: true }
    }
  )

  ipcMain.handle('password-vault:import-csv', async (event) => {
    if (!validateIPCSender(event)) {
      return { canceled: true, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const csvDialogOptions: Electron.OpenDialogOptions = {
      title: pickLang(
        'Şifreleri CSV Dosyasından Aktar (Chrome / Brave / Firefox / Bitwarden)',
        'Import Passwords from CSV File (Chrome / Brave / Firefox / Bitwarden)'
      ),
      properties: ['openFile'],
      filters: [
        { name: pickLang('CSV Şifre Dosyası', 'CSV Password File'), extensions: ['csv', 'txt'] }
      ]
    }
    const picked = await (win
      ? dialog.showOpenDialog(win, csvDialogOptions)
      : dialog.showOpenDialog(csvDialogOptions))
    if (picked.canceled || !picked.filePaths[0]) {
      return { canceled: true }
    }
    try {
      const filePath = picked.filePaths[0]
      const stat = await fs.stat(filePath)
      if (stat.size > PASSWORD_CSV_MAX_BYTES) {
        return {
          canceled: false,
          error: pickLang(
            'Seçilen CSV dosyası 10 MB sınırını aşıyor.',
            'The selected CSV file exceeds the 10 MB limit.'
          )
        }
      }
      const csvText = await fs.readFile(filePath, 'utf8')
      const summary = await importPasswordsFromCsvText(csvText)
      return { canceled: false, summary }
    } catch (error) {
      return {
        canceled: false,
        error:
          error instanceof Error
            ? error.message
            : pickLang('CSV dosyası içe aktarılamadı.', 'Could not import CSV file.')
      }
    }
  })

  ipcMain.handle('password-vault:export-encrypted', async (event, passphrase: unknown) => {
    if (!validateIPCSender(event)) {
      return { canceled: true, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
    }
    if (typeof passphrase !== 'string' || passphrase.length < PASSWORD_EXPORT_MIN_PASSPHRASE) {
      return {
        canceled: false,
        error: pickLang(
          `Dışa aktarma parolası en az ${PASSWORD_EXPORT_MIN_PASSPHRASE} karakter olmalı.`,
          `Export passphrase must be at least ${PASSWORD_EXPORT_MIN_PASSPHRASE} characters.`
        )
      }
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const exportDialogOptions: Electron.SaveDialogOptions = {
      title: pickLang('Şifre Kasasını Şifreli Dışa Aktar', 'Export Encrypted Password Vault'),
      defaultPath: 'nitorel-surf-sifreler.nitorel-passwords.json',
      filters: [
        {
          name: pickLang('Şifreli Nitorel Şifre Yedeği', 'Encrypted Nitorel Password Backup'),
          extensions: ['json']
        }
      ]
    }
    const picked = await (win
      ? dialog.showSaveDialog(win, exportDialogOptions)
      : dialog.showSaveDialog(exportDialogOptions))
    if (picked.canceled || !picked.filePath) {
      return { canceled: true }
    }
    try {
      const { json, count } = await exportEncryptedPasswordVaultJson(passphrase)
      await fs.writeFile(picked.filePath, json, { encoding: 'utf8', mode: 0o600 })
      return { canceled: false, count }
    } catch (error) {
      return {
        canceled: false,
        error:
          error instanceof Error
            ? error.message
            : pickLang('Şifreli yedek kaydedilemedi.', 'Could not save encrypted backup.')
      }
    }
  })

  ipcMain.handle('password-vault:import-encrypted', async (event, passphrase: unknown) => {
    if (!validateIPCSender(event)) {
      return { canceled: true, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
    }
    if (typeof passphrase !== 'string' || passphrase.length === 0) {
      return {
        canceled: false,
        error: pickLang(
          'Şifreli yedeği açmak için parola gerekli.',
          'Passphrase is required to unlock the encrypted backup.'
        )
      }
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const importDialogOptions: Electron.OpenDialogOptions = {
      title: pickLang('Şifreli Şifre Yedeğini İçe Aktar', 'Import Encrypted Password Backup'),
      properties: ['openFile'],
      filters: [
        {
          name: pickLang('Şifreli Nitorel Şifre Yedeği', 'Encrypted Nitorel Password Backup'),
          extensions: ['json']
        }
      ]
    }
    const picked = await (win
      ? dialog.showOpenDialog(win, importDialogOptions)
      : dialog.showOpenDialog(importDialogOptions))
    if (picked.canceled || !picked.filePaths[0]) {
      return { canceled: true }
    }
    try {
      const filePath = picked.filePaths[0]
      const stat = await fs.stat(filePath)
      if (stat.size > PASSWORD_CSV_MAX_BYTES) {
        return {
          canceled: false,
          error: pickLang(
            'Seçilen yedek dosyası 10 MB sınırını aşıyor.',
            'The selected backup file exceeds the 10 MB limit.'
          )
        }
      }
      const raw = await fs.readFile(filePath, 'utf8')
      const summary = await importEncryptedPasswordVaultJson(raw, passphrase)
      return { canceled: false, summary }
    } catch (error) {
      return {
        canceled: false,
        error:
          error instanceof Error
            ? error.message
            : pickLang('Şifreli yedek açılamadı.', 'Could not unlock encrypted backup.')
      }
    }
  })

  // --- Faz 2: Simple Local Contact Profile ---
  ipcMain.handle('contact-profile:get', async (event): Promise<ContactProfile | null> => {
    if (!validateIPCSender(event)) return null
    return getContactProfile()
  })

  ipcMain.handle(
    'contact-profile:save',
    async (event, input: unknown): Promise<ContactProfile | null> => {
      if (!validateIPCSender(event)) return null
      return saveContactProfile(input)
    }
  )

  ipcMain.handle('contact-profile:clear', async (event): Promise<ContactProfile | null> => {
    if (!validateIPCSender(event)) return null
    return clearContactProfile()
  })

  ipcMain.handle(
    'contact-profile:fill-active',
    async (event): Promise<{ ok: boolean; error?: string }> => {
      if (!validateIPCSender(event)) {
        return { ok: false, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
      }
      const active = getActiveViewWebContents()
      if (!isNormalHorizonTab(active)) {
        return {
          ok: false,
          error: pickLang(
            'Aktif normal web sekmesi bulunamadı.',
            'No active standard web tab found.'
          )
        }
      }
      const origin = normalizeVaultOrigin(active.getURL())
      if (!origin) {
        return {
          ok: false,
          error: pickLang(
            'İletişim profili yalnızca HTTPS sayfalarda doldurulur.',
            'Contact profile can only be filled on HTTPS pages.'
          )
        }
      }
      const profile = await getContactProfile()
      if (!hasContactProfileData(profile)) {
        return {
          ok: false,
          error: pickLang(
            'Önce Ayarlar → Şifreler bölümünden iletişim profilini kaydet.',
            'Save your contact profile in Settings → Passwords first.'
          )
        }
      }
      active.send(AUTOFILL_FILL_CONTACT_CHANNEL, {
        expectedOrigin: origin,
        profile
      })
      return { ok: true }
    }
  )

  // --- Faz 2: Unified Browser Migration (HTML Bookmarks from Settings) ---
  ipcMain.handle('browser-migration:import-bookmarks-html', async (event) => {
    if (!validateIPCSender(event)) {
      return { canceled: true, error: pickLang('Yetkisiz istek.', 'Unauthorized request.') }
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const bookmarksDialogOptions: Electron.OpenDialogOptions = {
      title: pickLang(
        'Yer İmlerini İçe Aktar (Chrome / Brave / Firefox HTML)',
        'Import Bookmarks (Chrome / Brave / Firefox HTML)'
      ),
      properties: ['openFile'],
      filters: [
        { name: pickLang('HTML Yer İmleri', 'HTML Bookmarks'), extensions: ['html', 'htm'] }
      ]
    }
    const picked = await (win
      ? dialog.showOpenDialog(win, bookmarksDialogOptions)
      : dialog.showOpenDialog(bookmarksDialogOptions))
    if (picked.canceled || !picked.filePaths[0]) {
      return { canceled: true }
    }
    try {
      const filePath = picked.filePaths[0]
      const stat = await fs.stat(filePath)
      if (stat.size > MAX_BOOKMARKS_FILE_BYTES) {
        return {
          canceled: false,
          error: pickLang(
            'Seçilen HTML dosyası 10 MB sınırını aşıyor.',
            'The selected HTML file exceeds the 10 MB limit.'
          )
        }
      }
      const html = await fs.readFile(filePath, 'utf8')
      const summary = await importBookmarksHtmlToStore(html, onCollectionsChanged)
      return {
        canceled: false,
        foldersCreated: summary.foldersCreated,
        linksAdded: summary.linksAdded,
        duplicatesSkipped: summary.duplicatesSkipped
      }
    } catch {
      return {
        canceled: false,
        error: pickLang(
          'HTML yer imi dosyası okunurken bir hata oluştu.',
          'An error occurred while reading the HTML bookmarks file.'
        )
      }
    }
  })
}
