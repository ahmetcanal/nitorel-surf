import { app, BrowserWindow, dialog, WebContents } from 'electron'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { appendFile, mkdir, rename, stat } from 'fs/promises'
import { join } from 'path'

// TODO: better config
interface CrashHandlerConfig {}

export class CrashHandler {
  private static instance: CrashHandler
  private log = useLogScope('Crash Handler')
  private mainWindow: BrowserWindow | null = null
  private config: Required<CrashHandlerConfig>
  private mainContentsId: number | null = null
  private isQuitting = false
  private childErrorDialogOpen = false
  private childLogWrites: Promise<void> = Promise.resolve()

  private recordChildProcessExit(details: Electron.Details): string {
    const directory = app.getPath('logs')
    const logPath = join(directory, 'child-process-exits.jsonl')
    // Keep process metadata only: page URLs and user content do not belong in this log.
    const record =
      JSON.stringify({
        timestamp: new Date().toISOString(),
        appVersion: app.getVersion(),
        electronVersion: process.versions.electron,
        chromiumVersion: process.versions.chrome,
        platform: process.platform,
        pid: process.pid,
        quitting: this.isQuitting,
        type: details.type,
        reason: details.reason,
        exitCode: details.exitCode,
        serviceName: details.serviceName,
        name: details.name
      }) + '\n'

    // Serialize writes so simultaneous service exits cannot race log rotation.
    this.childLogWrites = this.childLogWrites
      .then(async () => {
        await mkdir(directory, { recursive: true })
        const size = await stat(logPath)
          .then((entry) => entry.size)
          .catch((error) => {
            if (error.code === 'ENOENT') return 0
            throw error
          })
        if (size + Buffer.byteLength(record) > 512 * 1024) {
          await rename(logPath, `${logPath}.1`)
        }
        await appendFile(logPath, record, { mode: 0o600 })
      })
      .catch((error) => {
        this.log.warn('Could not write child process diagnostic log:', error)
      })

    return logPath
  }

  private constructor() {
    this.config = {}
  }

  public static getInstance(): CrashHandler {
    if (!CrashHandler.instance) {
      CrashHandler.instance = new CrashHandler()
    }
    return CrashHandler.instance
  }

  private shouldShowError(details: Electron.RenderProcessGoneDetails): boolean {
    if (!details || !details.reason) {
      return false
    }
    return details.reason !== 'clean-exit'
  }

  private async showErrorMessage(
    browserWindow: BrowserWindow,
    message: string,
    detail?: string,
    buttons: string[] = ['OK'],
    type: 'error' | 'warning' = 'error'
  ): Promise<{ response: number }> {
    return dialog.showMessageBox(browserWindow, {
      title: type === 'error' ? 'Error' : 'Warning',
      type,
      message,
      detail,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1
    })
  }

  private logRendererError(
    msg: string,
    details: Electron.RenderProcessGoneDetails,
    webContents?: WebContents
  ) {
    this.log.error(msg, {
      reason: details.reason,
      exitCode: details.exitCode,
      webContentsId: webContents?.id,
      url: webContents?.getURL(),
      title: webContents?.getTitle(),
      isDestroyed: webContents?.isDestroyed(),
      memory: process.memoryUsage(),
      timestamp: new Date().toISOString()
    })
  }

  private async handleWebviewCrash(webContents: WebContents) {
    if (this.mainWindow) {
      const response = await this.showErrorMessage(
        this.mainWindow,
        pickLang('Web Sitesi Yüklenemedi', 'Website Failed to Load'),
        pickLang(
          'Web sayfası çöktü. Kapatmak mı yoksa yeniden yüklemek mi istersin?',
          'The web page crashed. Would you like to close or reload it?'
        ),
        [pickLang('Sayfayı Kapat', 'Close Page'), pickLang('Yeniden Yükle', 'Reload')],
        'warning'
      )
      if (!webContents.isDestroyed()) {
        switch (response.response) {
          // TODO: send an IPC event to the tabs manager to close the tab with the webContentsId
          // NOTE: what if webview is a surflet or an embedded webview etc?
          case 0:
            webContents.close()
            break
          case 1:
            webContents.reload()
            break
        }
      }
    }
  }

  private isWebviewContents(webContents: WebContents): boolean {
    return webContents.getType() === 'webview'
  }

  private isMainUIContents(webContents: WebContents): boolean {
    return webContents.id === this.mainContentsId
  }

  private registerWebContentsEvents(webContents: WebContents) {
    webContents.on('unresponsive', async () => {
      this.log.warn('WebContents unresponsive:', {
        id: webContents.id,
        url: webContents.getURL(),
        title: webContents.getTitle()
      })

      if (this.mainWindow) {
        const response = await this.showErrorMessage(
          this.mainWindow,
          pickLang('Web Sayfası Yanıt Vermiyor', 'Web Page Unresponsive'),
          pickLang(
            'Web sayfası yanıt vermiyor. Beklemek mi yoksa kapatmak mı istersin?',
            'The web page is not responding. Would you like to wait or close it?'
          ),
          [
            pickLang('Bekle', 'Wait'),
            pickLang('Sekmeyi Kapat', 'Close Tab'),
            pickLang('Yeniden Yükle', 'Reload')
          ],
          'warning'
        )
        if (!webContents.isDestroyed()) {
          switch (response.response) {
            case 1:
              webContents.close()
              break
            case 2:
              webContents.reload()
              break
          }
        }
      }
    })

    webContents.on('responsive', () => {
      this.log.info('WebContents recovered:', {
        id: webContents.id,
        url: webContents.getURL()
      })
    })

    // Renderer crashes are already handled by the app render-process-gone listener.
  }

  public initialize(mainWindow: BrowserWindow, config?: CrashHandlerConfig) {
    this.mainWindow = mainWindow
    this.mainContentsId = mainWindow.webContents.id

    this.config = { ...this.config, ...config }

    app.once('before-quit', () => {
      this.isQuitting = true
    })

    // uncaught exceptions in the main process
    process.on('uncaughtException', (error: Error) => {
      this.log.error('Uncaught Exception:', {
        error: error.toString(),
        stack: error.stack,
        timestamp: new Date().toISOString()
      })
    })

    // unhandled promise rejections
    process.on('unhandledRejection', (reason: any) => {
      this.log.error('Unhandled Rejection:', {
        reason: reason?.toString(),
        stack: reason?.stack,
        timestamp: new Date().toISOString()
      })
    })

    // renderer process crashes
    app.on('render-process-gone', async (_event, webContents, details) => {
      if (!this.shouldShowError(details)) return

      if (this.isMainUIContents(webContents)) {
        // main UI crash
        this.logRendererError('Main Window Renderer crash', details, webContents)
        if (this.mainWindow) {
          const { response } = await this.showErrorMessage(
            this.mainWindow,
            pickLang('Uygulama Hatası', 'Application Error'),
            pickLang(
              'Nitorel Surf kritik bir hatayla karşılaştı. Uygulamayı yeniden yüklemek ister misin?',
              'Nitorel Surf encountered a critical error. Would you like to reload the app?'
            ),
            [pickLang('Yeniden Yükle', 'Reload'), pickLang('Uygulamayı Kapat', 'Quit App')],
            'error'
          )

          if (response === 0 && !webContents.isDestroyed()) {
            webContents.reload()
          } else {
            app.quit()
          }
        }
      } else if (this.isWebviewContents(webContents)) {
        this.logRendererError('Webview Crash', details, webContents)
        await this.handleWebviewCrash(webContents)
      }
    })

    // child process crashes
    app.on('child-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit') return

      this.log.error('Child process exited unexpectedly:', details)
      const logPath = this.recordChildProcessExit(details)
      // A runtime SIGTERM is still an error. Only expected shutdown and overlapping
      // dialogs are suppressed; all abnormal exits remain in the diagnostic log.
      if (
        !this.isQuitting &&
        this.mainWindow &&
        !this.mainWindow.isDestroyed() &&
        !this.childErrorDialogOpen
      ) {
        this.childErrorDialogOpen = true
        let msgDetail = pickLang(
          `Alt süreç hatası\nTür: ${details.type}\nNeden: ${details.reason}\nÇıkış Kodu: ${details.exitCode}`,
          `Child process error\nType: ${details.type}\nReason: ${details.reason}\nExit Code: ${details.exitCode}`
        )
        if (details.serviceName) {
          msgDetail += pickLang(
            `\nServis Adı: ${details.serviceName}`,
            `\nService Name: ${details.serviceName}`
          )
        }
        if (details.name) {
          msgDetail += pickLang(`\nAd: ${details.name}`, `\nName: ${details.name}`)
        }
        msgDetail += pickLang(
          `\n\nGezinme veya ses etkilendiyse çalışmanı kaydet ve Nitorel Surf’ü yeniden başlat.\nTanılama günlüğü: ${logPath}`,
          `\n\nIf browsing or audio is affected, save your work and restart Nitorel Surf.\nDiagnostic log: ${logPath}`
        )
        void this.showErrorMessage(
          this.mainWindow,
          pickLang('Arka Plan Servisi Kesildi', 'Background Service Interrupted'),
          msgDetail
        )
          .catch((error) => {
            this.log.warn('Could not show child process error:', error)
          })
          .finally(() => {
            this.childErrorDialogOpen = false
          })
      }
    })

    app.on('web-contents-created', (_event, webContents) => {
      this.registerWebContentsEvents(webContents)
    })
  }
}
