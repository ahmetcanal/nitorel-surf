// XXX: https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/modules/permissions/permission_descriptor.idl

import {
  BrowserWindow,
  desktopCapturer,
  dialog,
  OpenExternalPermissionRequest,
  shell
} from 'electron'
import {
  checkPermission,
  getUrlOrigin,
  normalizePermissionType,
  shouldShortCircuit
} from './permissionPolicy'
import {
  formatExternalProtocolLabel,
  resolveExternalRequestOrigin,
  validateExternalProtocolUrl
} from './externalProtocolPolicy'
import {
  getPermissionConfig,
  updatePermissionConfig,
  removePermission,
  clearSessionPermissions,
  clearAllPermissions
} from './config'
import { attachWebAuthnAccountSelector } from './webAuthnAccountSelector'
import { pickLang } from '@deta/utils/i18n'

interface PermissionRequest {
  type: string
  details: Record<string, any>
}

interface PermissionHandler {
  getName: (req: PermissionRequest) => string
  getMessage: (req: PermissionRequest) => string
  getDialogBoxType: () => 'warning' | 'info'
}

const handlers: Partial<Record<string, PermissionHandler>> = {
  media: {
    getName: (req) => {
      const types = req.details.mediaTypes || []
      if (types.includes('audio') && types.includes('video')) {
        return pickLang('Kamera ve Mikrofon', 'Camera and Microphone')
      }
      if (types.includes('audio')) return pickLang('Mikrofon', 'Microphone')
      if (types.includes('video')) return pickLang('Kamera', 'Camera')
      return pickLang('Medya', 'Media')
    },
    getMessage: (req) => {
      const types = req.details.mediaTypes || []
      if (types.includes('audio') && types.includes('video')) {
        return pickLang(
          'Bu web sitesi kameranı ve mikrofonunu kullanmak istiyor.',
          'This website wants to use your camera and microphone.'
        )
      }
      if (types.includes('audio')) {
        return pickLang(
          'Bu web sitesi mikrofonunu kullanmak istiyor.',
          'This website wants to use your microphone.'
        )
      }
      if (types.includes('video')) {
        return pickLang(
          'Bu web sitesi kameranı kullanmak istiyor.',
          'This website wants to use your camera.'
        )
      }
      return pickLang(
        'Bu web sitesi medya cihazlarına erişmek istiyor.',
        'This website wants to access your media devices.'
      )
    },
    getDialogBoxType: () => 'info'
  },
  geolocation: {
    getName: () => pickLang('Konum', 'Location'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi konumunu öğrenmek istiyor.',
        'This website wants to know your location.'
      ),
    getDialogBoxType: () => 'info'
  },
  'geolocation-approximate': {
    getName: () => pickLang('Yaklaşık Konum', 'Approximate Location'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi yaklaşık konumunu öğrenmek istiyor.',
        'This website wants to know your approximate location.'
      ),
    getDialogBoxType: () => 'info'
  },
  notifications: {
    getName: () => pickLang('Bildirimler', 'Notifications'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi sana bildirim göndermek istiyor.',
        'This website wants to send you notifications.'
      ),
    getDialogBoxType: () => 'info'
  },
  openExternal: {
    getName: () => pickLang('Harici Uygulama', 'External Application'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi harici bir uygulama açmak istiyor.',
        'This website wants to open an external application.'
      ),
    getDialogBoxType: () => 'warning'
  },
  'clipboard-read': {
    getName: () => pickLang('Pano', 'Clipboard'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi panonu okumak istiyor.',
        'This website wants to read your clipboard.'
      ),
    getDialogBoxType: () => 'info'
  },
  'window-management': {
    getName: () => pickLang('Pencere Yönetimi', 'Window Management'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi tarayıcı pencerelerini yönetmek istiyor.',
        'This website wants to manage browser windows.'
      ),
    getDialogBoxType: () => 'info'
  },
  'persistent-storage': {
    getName: () => pickLang('Kalıcı Depolama', 'Persistent Storage'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi verilerini yerel olarak kalıcı saklamak istiyor.',
        'This website wants to store data permanently on your device.'
      ),
    getDialogBoxType: () => 'info'
  },
  'display-capture': {
    getName: () => pickLang('Ekran Paylaşımı', 'Screen Sharing'),
    getMessage: () =>
      pickLang(
        'Bu web sitesi ekranını veya bir pencereyi paylaşmak istiyor.',
        'This website wants to share your screen or a window.'
      ),
    getDialogBoxType: () => 'warning'
  },
  'storage-access': {
    getName: () => pickLang('Gömülü Oturum Erişimi', 'Embedded Session Access'),
    getMessage: () =>
      pickLang(
        'Bu sayfadaki gömülü doğrulama veya oturum bileşeni kendi çerezlerine erişmek istiyor.',
        'An embedded sign-in or session widget on this page wants to access its cookies.'
      ),
    getDialogBoxType: () => 'info'
  },
  'top-level-storage-access': {
    getName: () => pickLang('Oturum Erişimi', 'Session Access'),
    getMessage: () =>
      pickLang(
        'Bu sayfadaki gömülü doğrulama veya oturum bileşeni kendi çerezlerine erişmek istiyor.',
        'An embedded sign-in or session widget on this page wants to access its cookies.'
      ),
    getDialogBoxType: () => 'info'
  }
}

const defaultHandler: PermissionHandler = {
  getName: (req) => prettifyPermissionType(req.type),
  getMessage: (req) => {
    const label = prettifyPermissionType(req.type)
    return pickLang(
      `Bu web sitesi ${label} izni istiyor.`,
      `This website is requesting ${label} permission.`
    )
  },
  getDialogBoxType: () => 'info'
}

const getHandler = (type: string): PermissionHandler => {
  return handlers[type] || defaultHandler
}

const prettifyPermissionType = (type: string): string => {
  return type
    .split(/(?=[A-Z])|[-_]/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

const formatWebsiteInfo = (url: string): string => {
  try {
    const { hostname, port } = new URL(url)
    return `${hostname}${port ? ':' + port : ''}`
  } catch (error) {
    return url
  }
}

const pendingExternalPrompts = new Map<string, Promise<boolean>>()

async function askExternalProtocolConsent(
  contents: Electron.WebContents | null | undefined,
  sessionId: string,
  origin: string,
  protocol: string,
  requestingUrl: string
): Promise<boolean> {
  const permission = `openExternal:${protocol}`
  const config = getPermissionConfig()
  const cachedDecision = config[sessionId]?.[origin]?.[permission]
  if (cachedDecision !== undefined) return cachedDecision

  const key = `${sessionId}\0${origin}\0${permission}`
  const inFlight = pendingExternalPrompts.get(key)
  if (inFlight) return inFlight

  const websiteInfo = formatWebsiteInfo(requestingUrl || origin)
  const appLabel = formatExternalProtocolLabel(protocol)
  const parent =
    contents && !contents.isDestroyed() ? BrowserWindow.fromWebContents(contents) : null

  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    buttons: [pickLang('İzin Ver', 'Allow'), pickLang('Reddet', 'Deny')],
    defaultId: 1,
    cancelId: 1,
    title: pickLang('Harici Uygulama İzni', 'External Application Permission'),
    message: pickLang(`${appLabel} uygulamasını açmak istiyor musun?`, `Open ${appLabel}?`),
    detail: pickLang(
      `${websiteInfo} sitesi ${protocol}// bağlantısı ile harici bir uygulama açmak istiyor.`,
      `${websiteInfo} wants to open an external application via a ${protocol}// link.`
    ),
    checkboxLabel: pickLang('Bu kararı hatırla', 'Remember this decision'),
    checkboxChecked: false
  }

  const prompt = (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options))
    .then((response) => {
      if (contents && contents.isDestroyed()) return false
      const decision = response.response === 0
      if (response.checkboxChecked) updatePermissionConfig(sessionId, origin, permission, decision)
      return decision
    })
    .finally(() => {
      pendingExternalPrompts.delete(key)
    })

  pendingExternalPrompts.set(key, prompt)
  return prompt
}

/**
 * Asks before every screen capture; the answer is never remembered. Electron asks for this one
 * permission both for getDisplayMedia(), where the user then picks a screen or window, and for the
 * legacy getUserMedia({ chromeMediaSource: 'desktop' }), which starts without any picker. So
 * "Allow" can mean the whole screen, and the text has to say so.
 */
async function askScreenCaptureConsent(
  contents: Electron.WebContents | null | undefined,
  requestingUrl: string
): Promise<boolean> {
  if (!contents || contents.isDestroyed() || getUrlOrigin(requestingUrl) === null) return false
  const parent = BrowserWindow.fromWebContents(contents)
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    buttons: [pickLang('İzin Ver', 'Allow'), pickLang('Reddet', 'Deny')],
    defaultId: 1,
    cancelId: 1,
    title: pickLang('Ekran Paylaşımı İzni', 'Screen Sharing Permission'),
    message: pickLang(
      `${formatWebsiteInfo(requestingUrl)} ekranını yakalamak istiyor.`,
      `${formatWebsiteInfo(requestingUrl)} wants to capture your screen.`
    ),
    detail: pickLang(
      'İzin verirsen bu site ekranının tamamını görebilir. Yalnızca güvendiğin sitelere izin ver.',
      'If you allow this, the site may see your entire screen. Only allow sites you trust.'
    )
  }
  const response = await (parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options))
  return response.response === 0 && !contents.isDestroyed()
}

/**
 * Handles external desktop-app links triggered via `window.open()` / `target="_blank"` or
 * popup redirects (which bypass Chromium's `openExternal` permission callback when denied).
 */
export async function openExternalProtocolWithConsent(
  contents: Electron.WebContents,
  url: string | undefined,
  requestingUrl?: string
): Promise<boolean> {
  const validated = validateExternalProtocolUrl(url)
  if (!validated.valid) return false
  if (contents.isDestroyed()) return false
  const origin = resolveExternalRequestOrigin(requestingUrl, contents.getURL())
  if (origin === null) return false
  const sessionId = contents.session.getStoragePath() || 'default'
  const allowed = await askExternalProtocolConsent(
    contents,
    sessionId,
    origin,
    validated.protocol,
    requestingUrl || origin
  )
  if (!allowed || contents.isDestroyed()) return false
  try {
    await shell.openExternal(validated.href)
    return true
  } catch {
    return false
  }
}

export function setupPermissionHandlers(session: Electron.Session) {
  const sessionId = session.getStoragePath() || 'default'

  // Register multi-account discoverable passkey chooser for roaming FIDO2 keys.
  attachWebAuthnAccountSelector(session)

  // Do not grant device access without a dedicated device chooser and consent flow.
  session.setDevicePermissionHandler(() => false)
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) =>
    checkPermission(permission, requestingOrigin, details, getPermissionConfig()[sessionId])
  )

  session.setPermissionRequestHandler(async (_contents, originalPermission, callback, details) => {
    const request: PermissionRequest = { type: originalPermission, details }
    const permission = normalizePermissionType(request.type, request.details)
    if (permission === 'media') {
      callback(false)
      return
    }
    if (permission === 'display-capture') {
      callback(await askScreenCaptureConsent(_contents, details.requestingUrl))
      return
    }
    const shortCircuit = shouldShortCircuit(permission)
    if (shortCircuit !== null) {
      callback(shortCircuit)
      return
    }

    if (request.type === 'openExternal') {
      const validated = validateExternalProtocolUrl(
        (details as OpenExternalPermissionRequest).externalURL
      )
      if (!validated.valid) {
        callback(false)
        return
      }
      const fallbackUrl = _contents && !_contents.isDestroyed() ? _contents.getURL() : undefined
      const origin = resolveExternalRequestOrigin(details.requestingUrl, fallbackUrl)
      if (origin === null) {
        callback(false)
        return
      }
      const allowed = await askExternalProtocolConsent(
        _contents,
        sessionId,
        origin,
        validated.protocol,
        details.requestingUrl || origin
      )
      callback(allowed)
      return
    }

    const origin = getUrlOrigin(details.requestingUrl)
    if (origin === null) {
      callback(false)
      return
    }

    const websiteInfo = formatWebsiteInfo(details.requestingUrl)
    const config = getPermissionConfig()
    const cachedDecision = config[sessionId]?.[origin]?.[permission]

    if (cachedDecision !== undefined) {
      callback(cachedDecision)
      return
    }
    const handler = getHandler(request.type)
    const parent =
      _contents && !_contents.isDestroyed() ? BrowserWindow.fromWebContents(_contents) : null
    const dialogOptions: Electron.MessageBoxOptions = {
      type: handler.getDialogBoxType(),
      buttons: [pickLang('İzin Ver', 'Allow'), pickLang('Reddet', 'Deny')],
      defaultId: 1,
      cancelId: 1,
      title: pickLang(`${handler.getName(request)} İzni`, `${handler.getName(request)} Permission`),
      message: handler.getMessage(request),
      detail: `${websiteInfo}`,
      checkboxLabel: pickLang('Bu kararı hatırla', 'Remember this decision'),
      checkboxChecked: false
    }
    const response = await (parent
      ? dialog.showMessageBox(parent, dialogOptions)
      : dialog.showMessageBox(dialogOptions))

    // A pending permission dialog can outlive an isolated window. Never
    // recreate its saved permission after the window closes or is reset.
    if (!_contents || _contents.isDestroyed()) {
      callback(false)
      return
    }
    const decision = response.response === 0
    if (response.checkboxChecked) updatePermissionConfig(sessionId, origin, permission, decision)
    callback(decision)
  })

  // Screen sharing (getDisplayMedia) always asks the user per request and is never persisted.
  session.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const origin = getUrlOrigin(request.frame?.url || request.securityOrigin || '')
      if (!origin) {
        callback({})
        return
      }

      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] })
      if (!sources.length) {
        callback({})
        return
      }

      const visibleSources = sources.slice(0, 6)
      const labels = visibleSources.map((src) => {
        const prefix = src.id.startsWith('screen:')
          ? pickLang('Ekran', 'Screen')
          : pickLang('Pencere', 'Window')
        const name = src.name.length > 48 ? `${src.name.slice(0, 45)}…` : src.name
        return `${prefix}: ${name}`
      })
      const cancelIndex = labels.length
      labels.push(pickLang('İptal', 'Cancel'))

      const picked = await dialog.showMessageBox({
        type: 'warning',
        title: pickLang('Ekran Paylaşımı İzni', 'Screen Sharing Permission'),
        message: pickLang(
          `${formatWebsiteInfo(origin)} ekranını veya bir pencereyi paylaşmak istiyor.`,
          `${formatWebsiteInfo(origin)} wants to share your screen or a window.`
        ),
        detail: pickLang(
          'Paylaşmak istediğin ekranı veya pencereyi seç. İstemiyorsan İptal’e bas.',
          'Choose the screen or window you want to share, or press Cancel to decline.'
        ),
        buttons: labels,
        defaultId: cancelIndex,
        cancelId: cancelIndex
      })

      if (picked.response < 0 || picked.response >= visibleSources.length) {
        callback({})
        return
      }

      const chosen = visibleSources[picked.response]
      const streams: Electron.Streams = { video: chosen }
      if (request.audioRequested && process.platform !== 'linux') {
        streams.audio = 'loopback'
      }
      callback(streams)
    } catch {
      callback({})
    }
  })

  return {
    clearSessionPermissions: () => clearSessionPermissions(sessionId),
    removePermission: (origin: string, permission: string) =>
      removePermission(sessionId, origin, permission),
    clearAllPermissions
  }
}
