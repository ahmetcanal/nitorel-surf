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

## 2. `.crx` Support Status: **BLOCKED**

- Electron `42.11.16` does not expose a native CRX3 protobuf signature verifier against trusted publisher keys.
- Unpacking a `.crx` archive as a plain ZIP without cryptographic CRX3 signature verification would weaken the security boundary.
- Therefore, `.crx` sources are explicitly rejected by `assertSupportedExtensionSourcePath()`, and only verified **unpacked** extension directories are supported in this MVP.

---

## 3. Real Extension Verification on Electron `42.11.16` (Omarchy Wayland)

Every extension below was downloaded from its official GitHub release and tested in an isolated `persist:nitorel-workspace-*` session against a local HTTP fixture server (zero personal accounts or credentials).

| Extension (Version)                                  | Load (`loadExtension`)                                                             | Real Runtime Function                                           | Status      | Measured Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dark Reader** (`v4.9.137`, MV3 & MV2)              | **PASS** (`iifonpkkfkegljcaegefgimljfpfedmm` / `gednnpbkfecdggdkkfaonbpcbkjmpmlp`) | **PASS (page darkening)** / **PARTIAL (popup/background APIs)** | **PARTIAL** | White `#ffffff` test page darkened to `rgb(24, 26, 27)` with `<style class="darkreader">` injected (`hasDarkReaderStyle: true`). Background script logs `TypeError: Cannot read properties of undefined (reading 'onRemoved')` because Electron omits `chrome.windows.onRemoved` / full `chrome.tabs` events.                                                                                                                                      |
| **uBlock Origin Lite** (`2026.1214.1444`, MV3)       | **PASS** (`jelhbpenlbpddmkljgblcabpfijnpjld`)                                      | **FAIL — `declarativeNetRequest` does NOT block requests**      | **BLOCKED** | Both a minimal MV3 DNR static ruleset (`/blocked-ad.js` -> `blockedHits: 1`, `adLoaded: true`) and real uBlock Origin Lite (`https://doubleclick.net/pixel.js` -> `trackerAttempted: true`, `trackerBlockedByDnr: false`) proved Electron `42.11.16` exposes `chrome.declarativeNetRequest` in JS without wiring DNR network request blocking into `WebContents`. Use Surf's built-in Ghostery adblocker (`@ghostery/adblocker-electron`) instead. |
| **Bitwarden** (`browser-v2026.11.2`, MV3 OSS Chrome) | **PASS** (`ohifddecbcacbnogmjccmjpgkodacekn`)                                      | **FAIL — blank popup & no login-form injection**                | **BLOCKED** | `popup/index.html` renders empty (`title: "Bitwarden"`, `textSample: ""`, `hasInputs: 0`) due to missing Chrome `tabs`/`windows`/MV3 service-worker extension APIs in Electron; `/login` password form showed `bwNodes: 0`. Use Surf's built-in encrypted password vault + `bw` CLI bridge instead.                                                                                                                                                |

---

## 4. A/B Workspace Isolation, Restart Persistence & Removal Verification

Verified both via unit/policy tests (`app/scripts/test-workspace-extensions.mjs`) and live Electron `42.11.16` multi-session runtime verification:

- **Workspace A (`persist:nitorel-workspace-ws-a`)** vs **Workspace B (`persist:nitorel-workspace-ws-b`)**:
  - Content script injects DOM marker only in Workspace A (`ws-a`: injected, `ws-b`: `null`).
  - Cookies & `localStorage` written in Workspace A are completely absent in Workspace B.
  - Reloading from persisted `nitorel-workspace-extensions.json` in a fresh Electron process restores the extension only into Workspace A.
  - Removing the extension unloads it from Workspace A's session, removes it from the registry, and removes its DOM effect on reload.
