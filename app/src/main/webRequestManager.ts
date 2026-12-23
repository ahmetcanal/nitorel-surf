import { runBeforeRequestPolicy } from './requestPolicy'

let webRequestManager: WebRequestManager | null = null

export function getWebRequestManager(): WebRequestManager {
  if (!webRequestManager) webRequestManager = new WebRequestManager()
  return webRequestManager
}

type BeforeRequestCallback = (
  details: Electron.OnBeforeRequestListenerDetails,
  callback: (response: Electron.CallbackResponse) => void
) => void

type BeforeSendHeadersCallback = (
  details: Electron.OnBeforeSendHeadersListenerDetails,
  callback: (response: Electron.BeforeSendResponse) => void
) => void

type HeadersReceivedCallback = (
  details: Electron.OnHeadersReceivedListenerDetails,
  callback: (response: Electron.HeadersReceivedResponse) => void
) => void

class WebRequestManager {
  private beforeRequest = new Map<Electron.Session, BeforeRequestCallback[]>()
  private beforeSendHeaders = new Map<Electron.Session, BeforeSendHeadersCallback[]>()
  private headersReceived = new Map<Electron.Session, HeadersReceivedCallback[]>()

  register(session: Electron.Session) {
    if (this.beforeRequest.has(session)) return

    this.beforeRequest.set(session, [])
    this.beforeSendHeaders.set(session, [])
    this.headersReceived.set(session, [])

    session.webRequest.onBeforeRequest((details, callback) => {
      const handlers = this.beforeRequest.get(session)!
      if (handlers.length === 0) return callback({})

      void runBeforeRequestPolicy(details, handlers.slice()).then(callback, () =>
        callback({ cancel: true })
      )
    })

    session.webRequest.onBeforeSendHeaders((details, callback) => {
      const handlers = this.beforeSendHeaders.get(session)!
      if (handlers.length === 0) return callback({})

      const currentDetails = { ...details }
      let modifiedHeaders: Record<string, string | string[]> | undefined
      let cancel = false

      for (const handler of handlers) {
        handler(currentDetails, (res) => {
          if (res.requestHeaders) {
            modifiedHeaders = { ...res.requestHeaders }
          }
          cancel = Boolean(res.cancel) || cancel
          if (currentDetails.requestHeaders && modifiedHeaders) {
            currentDetails.requestHeaders = Object.fromEntries(
              Object.entries(modifiedHeaders).map(([k, v]) => [k, [v].flat().join(' ')])
            )
          }
        })
        if (cancel) break
      }
      if (cancel) return callback({ cancel: true })
      callback(modifiedHeaders ? { requestHeaders: modifiedHeaders } : {})
    })

    session.webRequest.onHeadersReceived((details, callback) => {
      const handlers = this.headersReceived.get(session)!
      if (handlers.length === 0) return callback({})

      const currentDetails = { ...details }
      let modifiedHeaders: Record<string, string | string[]> | undefined
      let statusLine: string | undefined
      let cancel = false

      for (const handler of handlers) {
        handler(currentDetails, (res) => {
          if (res.responseHeaders) {
            const base: Record<string, string | string[]> = modifiedHeaders
              ? { ...modifiedHeaders }
              : details.responseHeaders
                ? { ...details.responseHeaders }
                : {}
            for (const [k, v] of Object.entries(res.responseHeaders)) {
              const lower = k.toLowerCase()
              for (const existingKey of Object.keys(base)) {
                if (existingKey !== k && existingKey.toLowerCase() === lower) {
                  delete base[existingKey]
                }
              }
              base[k] = v
            }
            modifiedHeaders = base
          }
          statusLine = res.statusLine || statusLine
          cancel = Boolean(res.cancel) || cancel
          if (currentDetails.responseHeaders && modifiedHeaders) {
            currentDetails.responseHeaders = Object.fromEntries(
              Object.entries(modifiedHeaders).map(([k, v]) => [k, [v].flat()])
            )
          }
          if (statusLine) {
            currentDetails.statusLine = statusLine
          }
        })
        if (cancel) break
      }
      if (cancel) return callback({ cancel: true })
      if (!modifiedHeaders && !statusLine) return callback({})
      callback({
        ...(modifiedHeaders ? { responseHeaders: modifiedHeaders } : {}),
        ...(statusLine ? { statusLine } : {})
      })
    })
  }

  addBeforeRequest(session: Electron.Session, handler: BeforeRequestCallback) {
    this.register(session)
    this.beforeRequest.get(session)!.push(handler)
    return () => this.removeBeforeRequest(session, handler)
  }

  addBeforeSendHeaders(session: Electron.Session, handler: BeforeSendHeadersCallback) {
    this.register(session)
    this.beforeSendHeaders.get(session)!.push(handler)
    return () => this.removeBeforeSendHeaders(session, handler)
  }

  addHeadersReceived(session: Electron.Session, handler: HeadersReceivedCallback) {
    this.register(session)
    this.headersReceived.get(session)!.push(handler)
    return () => this.removeHeadersReceived(session, handler)
  }

  private removeBeforeRequest(session: Electron.Session, handler: BeforeRequestCallback) {
    const handlers = this.beforeRequest.get(session)
    if (handlers) {
      const index = handlers.indexOf(handler)
      if (index !== -1) handlers.splice(index, 1)
    }
  }

  private removeBeforeSendHeaders(session: Electron.Session, handler: BeforeSendHeadersCallback) {
    const handlers = this.beforeSendHeaders.get(session)
    if (handlers) {
      const index = handlers.indexOf(handler)
      if (index !== -1) handlers.splice(index, 1)
    }
  }

  private removeHeadersReceived(session: Electron.Session, handler: HeadersReceivedCallback) {
    const handlers = this.headersReceived.get(session)
    if (handlers) {
      const index = handlers.indexOf(handler)
      if (index !== -1) handlers.splice(index, 1)
    }
  }
}
