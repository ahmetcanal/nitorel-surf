// Executed only by the isolated QA launcher; not the Nitorel application.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, session } = require('electron')
const root = process.env.NITOREL_SESSION_QA_ROOT
const stage = process.env.NITOREL_SESSION_QA_STAGE
const origin = process.env.NITOREL_SESSION_QA_ORIGIN
if (!root || !['write','read','reset'].includes(stage) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin || '')) throw Error('Use QA launcher')
if (!fs.existsSync(path.join(root, '.nitorel-session-qa'))) throw Error('Missing QA directory marker')
const userData = path.join(root, 'user-data')
const sessionData = path.join(root, 'session-data')
fs.mkdirSync(userData, { recursive: true }); fs.mkdirSync(sessionData, { recursive: true })
app.setPath('userData', userData); app.setPath('sessionData', sessionData)
const partitions = JSON.parse(process.env.NITOREL_SESSION_QA_PARTITIONS)
const names = ['a','b','shared','ephemeral']
let windows = []
async function open(name) {
  const ses = session.fromPartition(partitions[name])
  const win = new BrowserWindow({ show: false, webPreferences: { session: ses, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } })
  windows.push(win)
  await win.loadURL(origin)
  return { win, ses }
}
async function pageValue(win) {
  return win.webContents.executeJavaScript(`(async () => {
    const idb = await new Promise((resolve,reject) => {
      const r = indexedDB.open('nitorel-qa',1);
      r.onupgradeneeded = () => r.result.createObjectStore('values');
      r.onerror = () => reject(r.error);
      r.onsuccess = () => { const db = r.result; const g = db.transaction('values').objectStore('values').get('identity'); g.onsuccess = () => { db.close(); resolve(g.result ?? null); }; g.onerror = () => { db.close(); reject(g.error); }; };
    });
    return {cookie: document.cookie, local: localStorage.getItem('identity'), idb};
  })()`)
}
async function writeValue(ctx, name) {
  await ctx.ses.cookies.set({url: origin, name: 'qa_identity', value: name, expirationDate: Date.now()/1000 + 3600})
  await ctx.win.webContents.executeJavaScript(`(async () => {
    const value = ${JSON.stringify(name)}; localStorage.setItem('identity', value);
    await new Promise((resolve,reject) => { const r = indexedDB.open('nitorel-qa',1); r.onupgradeneeded = () => r.result.createObjectStore('values'); r.onerror = () => reject(r.error); r.onsuccess = () => { const db = r.result; const tx = db.transaction('values','readwrite'); tx.objectStore('values').put(value,'identity'); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); }; }; });
  })()`)
  ctx.ses.flushStorageData(); await ctx.ses.cookies.flushStore()
}
async function expectValue(ctx, name) {
  const actual = await pageValue(ctx.win)
  assert.deepEqual(actual, {cookie: name ? `qa_identity=${name}` : '', local: name, idb: name})
}
function close(ctx) { if (!ctx.win.isDestroyed()) ctx.win.destroy() }
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  const profiles = {}
  for (const n of names) profiles[n] = await open(n)
  const paths = ['a','b','shared'].map(n => profiles[n].ses.getStoragePath())
  assert.ok(paths.every(p => p && path.resolve(p).startsWith(path.resolve(root)+path.sep)))
  assert.equal(new Set(paths).size,3)
  assert.equal(profiles.ephemeral.ses.getStoragePath(),null)
  if (stage === 'write') {
    for (const n of names) await expectValue(profiles[n],null)
    for (const n of names) await writeValue(profiles[n],n)
    for (const n of names) await expectValue(profiles[n],n)
    close(profiles.a); profiles.a = await open('a'); await expectValue(profiles.a,'a')
    console.log('PASS: four partitions isolated; reopening a window retains identity')
  } else if (stage === 'read') {
    for (const n of ['a','b','shared']) await expectValue(profiles[n],n)
    await expectValue(profiles.ephemeral,null)
    console.log('PASS: persistent sessions survive process restart; ephemeral storage does not')
  } else {
    close(profiles.a)
    await profiles.a.ses.closeAllConnections()
    await profiles.a.ses.clearStorageData()
    await profiles.a.ses.clearCache()
    await profiles.a.ses.clearAuthCache()
    profiles.a = await open('a')
    await expectValue(profiles.a,null)
    await expectValue(profiles.b,'b'); await expectValue(profiles.shared,'shared')
    console.log('PASS: resetting one partition leaves the other two untouched')
  }
  for (const w of windows) if (!w.isDestroyed()) w.destroy()
  app.quit()
}).catch(error => { console.error('FAIL:', error); app.exit(1) })
