// Real Electron E2E smoke worker: verifies address-bar style <input> selection,
// clipboard copy/paste, selectAll, and focus stability without touching real user data.
const { app, BrowserWindow, clipboard } = require('electron')
const assert = require('node:assert/strict')

if (process.env.NITOREL_E2E_SMOKE !== '1') {
  console.error('Refusing to run outside test-electron-e2e-smoke.mjs')
  process.exit(1)
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 640,
    height: 360,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  })

  const html = `<!doctype html>
<html><body>
  <div class="location-bar">
    <input id="addr" type="text" value="https://nitorel.surf/yenilikler" />
    <button id="copy-btn" type="button">Copy</button>
  </div>
</body></html>`

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)

  // 1. Focus input, select all, and copy using native webContents.copy()
  const prevClip = await clipboard.readText()
  try {
    await clipboard.writeText('sentinel-before-copy')
    await win.webContents.executeJavaScript(`(() => {
      const el = document.getElementById('addr');
      el.focus();
      el.select();
      return { start: el.selectionStart, end: el.selectionEnd, value: el.value };
    })()`, true)

    win.webContents.copy()
    await new Promise((r) => setTimeout(r, 120))
    assert.equal(await clipboard.readText(), 'https://nitorel.surf/yenilikler')

    // 2. Paste a new URL into the focused input and verify value replaces cleanly
    await clipboard.writeText('https://nitorel.com/marks')
    win.webContents.paste()
    await new Promise((r) => setTimeout(r, 120))
    const afterPaste = await win.webContents.executeJavaScript(
      `document.getElementById('addr').value`,
      true
    )
    assert.equal(afterPaste, 'https://nitorel.com/marks')

    // 3. Partial selection copy preserves range and copies exact substring
    await win.webContents.executeJavaScript(`(() => {
      const el = document.getElementById('addr');
      el.focus();
      el.setSelectionRange(8, 19);
    })()`, true)
    win.webContents.copy()
    await new Promise((r) => setTimeout(r, 120))
    assert.equal(await clipboard.readText(), 'nitorel.com')

    console.log('PASS: Electron E2E address input copy/paste/selection verified')
  } finally {
    await clipboard.writeText(prevClip || '')
    win.destroy()
    app.quit()
  }
}).catch((err) => {
  console.error(err)
  app.exit(1)
})
