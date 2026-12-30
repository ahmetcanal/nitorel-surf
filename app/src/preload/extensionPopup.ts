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

  // 0) Map chrome.storage.sync -> chrome.storage.local (Electron does not implement sync storage).
  if (c.storage && c.storage.local) {
    const local = c.storage.local;
    const syncProxy = {
      QUOTA_BYTES: 102400,
      QUOTA_BYTES_PER_ITEM: 8192,
      MAX_ITEMS: 512,
      MAX_WRITE_OPERATIONS_PER_HOUR: 1800,
      MAX_WRITE_OPERATIONS_PER_MINUTE: 120,
      get: (...args) => local.get(...args),
      set: (...args) => local.set(...args),
      remove: (...args) => local.remove(...args),
      clear: (...args) => local.clear(...args),
      getBytesInUse: (...args) =>
        typeof local.getBytesInUse === 'function' ? local.getBytesInUse(...args) : Promise.resolve(0),
      setAccessLevel: (...args) =>
        typeof local.setAccessLevel === 'function' ? local.setAccessLevel(...args) : Promise.resolve(),
      onChanged: local.onChanged || makeEvent()
    };
    try {
      Object.defineProperty(c.storage, 'sync', {
        value: syncProxy,
        configurable: true,
        enumerable: true
      });
    } catch {
      try { c.storage.sync = syncProxy; } catch {}
    }
  }

  // 1) Patch chrome.tabs so active/currentWindow queries, create, update, and remove work on Nitorel Surf.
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

    if (typeof c.tabs.update !== 'function') {
      c.tabs.update = function updateTab(tabIdOrProps, maybeProps, maybeCb) {
        const props = typeof tabIdOrProps === 'object' ? tabIdOrProps : maybeProps;
        const cb = typeof maybeProps === 'function' ? maybeProps : maybeCb;
        const url = props && typeof props.url === 'string' ? props.url : '';
        const promise = url
          ? bridge.openTab(url, true).then((res) => res || { id: -1, url, active: true, windowId: 1 })
          : Promise.resolve({ id: typeof tabIdOrProps === 'number' ? tabIdOrProps : -1, active: true, windowId: 1 });
        if (typeof cb === 'function') {
          promise.then((res) => cb(res), () => cb(undefined));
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
    const wrap = (fn) => (arg1, arg2, arg3) => {
      const cb = [arg1, arg2, arg3].find((a) => typeof a === 'function') || null;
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
      update: wrap(getWin),
      onCreated: makeEvent(),
      onRemoved: makeEvent(),
      onFocusChanged: makeEvent(),
      onBoundsChanged: makeEvent()
    };
  }

  // 3) Safe no-op chrome.permissions / chrome.action / chrome.contextMenus shims when absent.
  if (!c.permissions) {
    c.permissions = {
      contains: (_p, cb) => { if (typeof cb === 'function') { cb(false); return; } return Promise.resolve(false); },
      request: (_p, cb) => { if (typeof cb === 'function') { cb(false); return; } return Promise.resolve(false); },
      getAll: (cb) => { const v = { permissions: [], origins: [] }; if (typeof cb === 'function') { cb(v); return; } return Promise.resolve(v); },
      remove: (_p, cb) => { if (typeof cb === 'function') { cb(true); return; } return Promise.resolve(true); },
      onAdded: makeEvent(),
      onRemoved: makeEvent()
    };
  }
  if (!c.action) {
    const noop = (...args) => { const cb = args.find((a) => typeof a === 'function'); if (cb) { cb(); return; } return Promise.resolve(); };
    c.action = { setIcon: noop, setBadgeText: noop, setBadgeBackgroundColor: noop, setTitle: noop, enable: noop, disable: noop, onClicked: makeEvent() };
  }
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
