# Per-Workspace Extensions (MVP & Electron Compatibility Matrix)

**Evaluation Date:** 2026-12-18  
**Runtime Tested:** Electron `42.11.16` / Chromium `148.0.7778.280` (Arch Linux / Omarchy native Wayland)

---

## 1. Architecture & Isolation Guarantees

- Each workspace's extensions load **exclusively** into that workspace's dedicated persistent Chromium partition (`persist:nitorel-workspace-<id>`), managed by `app/src/main/workspaceExtensions.ts` and `app/src/main/workspaceExtensionsPolicy.ts`.
- Extensions are **never** loaded into `persist:horizon` (protecting `.nitorel.com` session cookies and built-in Nitorel Surf internals), `persist:nitorel-extension-lab`, or `nitorel-local-document-*`.
- Installations require explicit user permission review (manifest permissions, host permissions, content-script matches), run with `{ allowFileAccess: false }`, reject `nativeMessaging` and `debugger`, persist across restarts in `userData/nitorel-workspace-extensions.json` (`0o600`, excluded from R2 sync), and can be inspected/removed per workspace from the **Profiller** popover or the isolated workspace window's **Eklentiler** menu.
- Built-in encrypted password vault (`nitorel-passwords.vault` + `bw`/`op` CLI bridges) and built-in Ghostery adblocker (`@ghostery/adblocker-electron`) remain untouched and operational.

---

## 2. `.crx` Support Status

| Where                                                       | `.crx` and Chrome Web Store | How                                                                                                                                                               |
| ----------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main profile (**Settings → Extensions**, **+ Add to Surf**) | **Supported**               | `app/src/main/crx3Verifier.ts` checks the CRX3 publisher signature before anything is unpacked; `app/src/main/browserExtensions.ts` installs the verified content |
| Isolated workspaces (this document)                         | **Not connected**           | `assertSupportedExtensionSourcePath()` refuses `.crx`; only **unpacked** folders are accepted                                                                     |

Electron itself still has no CRX3 signature check, which is why Surf brings its own.

---

## 3. Real Extension Verification on Electron `42.11.16` (Omarchy Wayland)

Every extension below was downloaded from its official GitHub release and tested in an isolated `persist:nitorel-workspace-*` session against a local HTTP fixture server (zero personal accounts or credentials).

| Extension (Version)                                  | Load (`loadExtension`)                                                             | Real Runtime Function                                           | Status      | Measured Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dark Reader** (`v4.9.137`, MV3 & MV2)              | **PASS** (`iifonpkkfkegljcaegefgimljfpfedmm` / `gednnpbkfecdggdkkfaonbpcbkjmpmlp`) | **PASS (page darkening)** / **PARTIAL (popup/background APIs)** | **PARTIAL** | White `#ffffff` test page darkened to `rgb(24, 26, 27)` with `<style class="darkreader">` injected (`hasDarkReaderStyle: true`). Background script logs `TypeError: Cannot read properties of undefined (reading 'onRemoved')` because Electron omits `chrome.windows.onRemoved` / full `chrome.tabs` events.                                                                                                                                      |
| **uBlock Origin Lite** (`2026.1214.1444`, MV3)       | **PASS** (`jelhbpenlbpddmkljgblcabpfijnpjld`)                                      | **FAIL — `declarativeNetRequest` does NOT block requests**      | **BLOCKED** | Both a minimal MV3 DNR static ruleset (`/blocked-ad.js` -> `blockedHits: 1`, `adLoaded: true`) and real uBlock Origin Lite (`https://doubleclick.net/pixel.js` -> `trackerAttempted: true`, `trackerBlockedByDnr: false`) proved Electron `42.11.16` exposes `chrome.declarativeNetRequest` in JS without wiring DNR network request blocking into `WebContents`. Use Surf's built-in Ghostery adblocker (`@ghostery/adblocker-electron`) instead. |
| **Bitwarden** (`browser-v2026.11.2`, MV3 OSS Chrome) | **PASS** (`ohifddecbcacbnogmjccmjpgkodacekn`)                                      | **FAIL — blank popup & no login-form injection**                | **BLOCKED** | `popup/index.html` renders empty (`title: "Bitwarden"`, `textSample: ""`, `hasInputs: 0`) due to missing Chrome `tabs`/`windows`/MV3 service-worker extension APIs in Electron; `/login` password form showed `bwNodes: 0`. Use Surf's built-in encrypted password vault + `bw` CLI bridge instead.                                                                                                                                                |

### Re-check on Electron `45.8.3` (2027-01-01)

Measured on Linux x64 in plain Electron, `42.11.16` next to `45.8.3`, with local pages only. Both packages came from the Chrome Web Store and passed `crx3Verifier.ts` before they were unpacked. Dark Reader was not run again.

| Extension                               | Result on both versions                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **uBlock Origin Lite** `2026.1228.1533` | **Does not block.** `doubleclick.net`, `criteo.net` and `googlesyndication.com` scripts all load; `getEnabledRulesets()` is empty. Its service worker does not start (it stops on a missing API) |
| **Bitwarden** `2026.11.3`               | **Does not work.** The popup stays on its loading spinner, the login form gets no Bitwarden elements. Its service worker does not start (`webNavigation` is missing)                             |

A small Manifest V3 test extension shows why:

| Capability                                                                                                                                      | `42.11.16`      | `45.8.3`        |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | --------------- |
| Service worker, content script, popup page, `runtime.sendMessage`                                                                               | Works           | Works           |
| `declarativeNetRequest`, **static** rules from the manifest (`rule_resources`)                                                                  | **Not applied** | **Not applied** |
| `declarativeNetRequest`, **dynamic** rules (`updateDynamicRules`)                                                                               | Blocks          | Blocks          |
| Dynamic rules stay inside their own session                                                                                                     | Yes             | Yes             |
| `chrome.windows`, `tabs.create`, `webRequest`, `cookies`, `contextMenus`, `webNavigation`, `notifications`, `sidePanel`, `commands`, `identity` | Missing         | Missing         |
| `permissions.request`                                                                                                                           | Missing         | Present         |

What this means:

- uBlock Origin Lite ships its filter lists as static rules, so the Electron upgrade does not make it block ads. Use the built-in Ghostery ad blocker.
- Bitwarden relies on several of the missing APIs. Use the built-in password vault or the `bw` bridge.
- Extensions that only need a content script, storage or messages are the ones to expect to work.

---

## 4. A/B Workspace Isolation, Restart Persistence & Removal Verification

Verified both via unit/policy tests (`app/scripts/test-workspace-extensions.mjs`) and live Electron `42.11.16` multi-session runtime verification:

- **Workspace A (`persist:nitorel-workspace-ws-a`)** vs **Workspace B (`persist:nitorel-workspace-ws-b`)**:
  - Content script injects DOM marker only in Workspace A (`ws-a`: injected, `ws-b`: `null`).
  - Cookies & `localStorage` written in Workspace A are completely absent in Workspace B.
  - Reloading from persisted `nitorel-workspace-extensions.json` in a fresh Electron process restores the extension only into Workspace A.
  - Removing the extension unloads it from Workspace A's session, removes it from the registry, and removes its DOM effect on reload.
