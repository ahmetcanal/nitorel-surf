import { useTabs } from '@deta/services/tabs'
import { useViewManager } from '@deta/services/views'
import type { PreloadEvents } from './preloadEvents'
import { useBrowser } from '@deta/services/browser'

export const setupTabViewEvents = (events: PreloadEvents): void => {
  const tabsManager = useTabs()
  const viewManager = useViewManager()
  const browser = useBrowser()

  events.onNewWindowRequest((details) => {
    browser.handleNewWindowRequest(details)
  })

  events.onOpenURL((details) => {
    browser.handleOpenURLRequest(details)
  })

  window.api.localDocumentsReady()
  // Main waits for this before it opens a launch URL (link clicked while Surf was closed),
  // shows the changelog and refreshes the default-browser state. The onOpenURL handler is
  // registered above, so the URL main sends in response is not lost.
  window.api.appIsReady()

  // Ctrl/Cmd+Shift+A: kenar çubuğunu ana sayfada açar, AppSidebar orada ajandayı gösterir.
  events.onOpenAgenda(() => {
    browser.navigateToUrl('surf://surf/notebook', { target: 'sidebar' })
  })

  // Dump, Marks, Day: main sends only https://*.nitorel.com URLs here.
  events.onOpenInSidebar((url) => {
    if (!/^https:\/\/([a-z0-9-]+\.)*nitorel\.com(\/|$)/i.test(url)) return
    browser.navigateToUrl(url, { target: 'sidebar' })
  })

  events.onCopyActiveTabURL(() => {
    const activeTab = tabsManager.activeTabValue
    if (activeTab) {
      activeTab.copyURL()
    }
  })

  events.onOpenDevtools(() => {
    const activeTab = tabsManager.activeTabValue
    if (activeTab && activeTab.view.webContents) {
      activeTab.view.webContents.openDevTools()
    }
  })

  events.onCloseActiveTab(() => {
    const activeTab = tabsManager.activeTabValue
    if (activeTab) {
      tabsManager.delete(activeTab.id)
    }
  })

  events.onReloadActiveTab((force) => {
    const activeTab = tabsManager.activeTabValue
    if (activeTab && activeTab.view.webContents) {
      if (force) {
        activeTab.view.webContents.reload(true)
      } else {
        activeTab.view.webContents.reload()
      }
    }
  })

  events.onUpdateViewBounds((viewId, bounds) => {
    viewManager.updateViewBounds(viewId, bounds)
  })

  events.onSaveLink((url, notebookId) => {
    browser.saveLink(url, notebookId)
  })

  /*
  events.onCreateNewTab(() => {
    tabsManager.openNewTabPage()
  })

  events.onToggleRightSidebar(() => {
    viewManager.toggleSidebar()
  })
  */
}
