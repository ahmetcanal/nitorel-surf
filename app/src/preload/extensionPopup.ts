import { contextBridge, ipcRenderer, webFrame } from 'electron'

const bridge = {
  getActiveTabId: (): Promise<number | null> => ipcRenderer.invoke('ext-popup:active-tab'),
  openTab: (
    url: string,
    active = true
  ): Promise<{ id: number; url: string; active: boolean } | null> =>
    ipcRenderer.invoke('ext-popup:open-tab', { url, active }),
  closeTab: (tabId: number): Promise<boolean> => ipcRenderer.invoke('ext-popup:close-tab', tabId),
  getWindowInfo: (): Promise<{
    id: number
    focused: boolean
    top: number
    left: number
    width: number
    height: number
    state: string
    type: string
  }> => ipcRenderer.invoke('ext-popup:window-info')
}

contextBridge.exposeInMainWorld('__nitorelExtBridge', bridge)

const MAIN_WORLD_SHIM = `(() => {
  if (window.__nitorelChromeApiShimmed) return;
  window.__nitorelChromeApiShimmed = true;
  const bridge = window.__nitorelExtBridge;
  if (!bridge) return;
  const c = (window.chrome = window.chrome || {});

  const makeEvent = () => {
    const listeners = new Set();
    return {
      addListener: (fn) => { if (typeof fn === 'function') listeners.add(fn); },
      removeListener: (fn) => { listeners.delete(fn); },
      hasListener: (fn) => listeners.has(fn),
      hasListeners: () => listeners.size > 0
    };
  };

  // 1) Patch chrome.tabs so active/currentWindow queries, create, and remove work on Nitorel Surf.
  if (c.tabs) {
    const origQuery = typeof c.tabs.query === 'function' ? c.tabs.query.bind(c.tabs) : null;
    if (origQuery) {
      c.tabs.query = function patchedTabsQuery(queryInfo, callback) {
        const q = queryInfo && typeof queryInfo === 'object' ? queryInfo : {};
        const run = async () => {
          const [rawTabs, activeId] = await Promise.all([
            new Promise((resolve) => {
              try {
                const res = origQuery({}, (items) => resolve(Array.isArray(items) ? items : []));
                if (res && typeof res.then === 'function') {
                  res.then((items) => resolve(Array.isArray(items) ? items : []), () => resolve([]));
                }
              } catch {
                resolve([]);
              }
            }),
            bridge.getActiveTabId().catch(() => null)
          ]);
          const webTabs = rawTabs
            .filter((t) => t && typeof t.url === 'string' && !t.url.startsWith('chrome-extension://') && !t.url.startsWith('surf-internal://'))
            .map((t, index) => ({
              ...t,
              index,
              windowId: 1,
              active: activeId !== null ? t.id === activeId : index === 0,
              highlighted: activeId !== null ? t.id === activeId : index === 0
            }));

          const filtered = webTabs.filter((t) => {
            if (typeof q.active === 'boolean' && t.active !== q.active) return false;
            if (typeof q.highlighted === 'boolean' && t.highlighted !== q.highlighted) return false;
            if (typeof q.url === 'string' && q.url !== '<all_urls>') {
              const rx = new RegExp('^' + q.url.replace(/[.+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\*/g, '.*') + '$');
              if (!rx.test(t.url || '')) return false;
            }
            return true;
          });
          return filtered;
        };
        const promise = run();
        if (typeof callback === 'function') {
          promise.then((res) => callback(res), () => callback([]));
          return;
        }
        return promise;
      };
    }

    if (typeof c.tabs.create !== 'function') {
      c.tabs.create = function createTab(createProps, callback) {
        const url = createProps && typeof createProps.url === 'string' ? createProps.url : '';
        const active = createProps && typeof createProps.active === 'boolean' ? createProps.active : true;
        const promise = bridge.openTab(url, active).then((res) => res || { id: -1, url, active, windowId: 1 });
        if (typeof callback === 'function') {
          promise.then((res) => callback(res), () => callback(undefined));
          return;
        }
        return promise;
      };
    }

    if (typeof c.tabs.remove !== 'function') {
      c.tabs.remove = function removeTabs(tabIds, callback) {
        const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
        const promise = Promise.all(ids.map((id) => bridge.closeTab(Number(id)).catch(() => false))).then(() => undefined);
        if (typeof callback === 'function') {
          promise.then(() => callback(), () => callback());
          return;
        }
        return promise;
      };
    }
  }

  // 2) Provide chrome.windows so extensions referencing chrome.windows.* do not throw.
  if (!c.windows) {
    const getWin = async () => {
      try {
        return await bridge.getWindowInfo();
      } catch {
        return { id: 1, focused: true, top: 0, left: 0, width: 1280, height: 800, state: 'normal', type: 'normal' };
      }
    };
    const wrap = (fn) => (arg1, arg2) => {
      const cb = typeof arg1 === 'function' ? arg1 : typeof arg2 === 'function' ? arg2 : null;
      const p = fn();
      if (cb) {
        p.then((res) => cb(res), () => cb(undefined));
        return;
      }
      return p;
    };
    c.windows = {
      WINDOW_ID_NONE: -1,
      WINDOW_ID_CURRENT: -2,
      getCurrent: wrap(getWin),
      getLastFocused: wrap(getWin),
      get: wrap(getWin),
      getAll: wrap(async () => [await getWin()]),
      onCreated: makeEvent(),
      onRemoved: makeEvent(),
      onFocusChanged: makeEvent(),
      onBoundsChanged: makeEvent()
    };
  }

  // 3) Safe no-op chrome.contextMenus shim when absent.
  if (!c.contextMenus) {
    c.contextMenus = {
      create: (_props, cb) => { if (typeof cb === 'function') cb(); return 'nitorel-ctx'; },
      update: (_id, _props, cb) => { if (typeof cb === 'function') cb(); },
      remove: (_id, cb) => { if (typeof cb === 'function') cb(); },
      removeAll: (cb) => { if (typeof cb === 'function') cb(); },
      onClicked: makeEvent()
    };
  }
})()`

void webFrame.executeJavaScript(MAIN_WORLD_SHIM, true).catch(() => {})
