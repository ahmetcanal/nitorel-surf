# Chromium / Electron Microsoft Store Readiness & Isolated Electron 46 Experiment

**Evaluation Date:** 2026-12-18 _(re-checked 2026-12-30)_  
**Branch Base Commit:** `82b9229694749f5844b25e2ea1bc72b5993c48df` (`main`, `0.2.0-39`; current `main` is `0.2.0-70`)  
**Stable Upgrade Status:** **BLOCKED** (re-verified on 2026-12-30 via `npm view electron dist-tags`: `latest` is `45.8.3`, `beta` is `46.0.0-beta.8`; Electron 46 stable GA has still not shipped).

---

## 0. Update (2027-01-01): `main` moves to Electron `45.8.3`

The decision below measured one thing only: the Microsoft Store rule (Chromium `>= 157`). That part still holds, and the Store listing stays **BLOCKED** until Electron 46 is stable.

Security is a separate question, and it cannot wait for the Store. Electron supports its latest three stable majors (43, 44 and 45), so 42 no longer gets Chromium fixes. `main` therefore moves from `42.11.16` (Chromium 148) to `45.8.3` (Chromium 156).

What changed for Surf between 42 and 45:

| Electron change                                                  | In Surf                                                                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `clipboard` is asynchronous and gone from renderers and preloads | `app/src/main/clipboard.ts`; preloads use IPC, and only Surf's own core pages may read |
| Screen sharing asks for its own permission, `display-capture`    | Surf asks the user on every request, and never remembers the answer                    |
| macOS 12 is no longer supported                                  | `minimumSystemVersion` is `13.0`                                                       |
| New permission name `geolocation-approximate`                    | Own prompt text in Turkish and English                                                 |

`electron-builder` moved from `24.13.3` to `26.18.0` in the same change, and the unused `electron-drag-click` native module was removed. Packages were built for Linux (AppImage, deb, unpacked), and unpacked for Windows x64 and macOS arm64, on Linux. The NSIS installer and the `.dmg` still need a run on their own systems.

Sections 1 to 4 are the original record and describe `42.11.16`.

---

## 1. Current Baseline (Measured, Not Assumed)

| Artifact / Target                                                                          | Measured Electron | Measured Chromium | Pin / Config Source                                                                                   |
| ------------------------------------------------------------------------------------------ | ----------------- | ----------------- | ----------------------------------------------------------------------------------------------------- |
| Installed Arch/Omarchy package (`nitorel-surf 0.2.0-39`, `/opt/nitorel-surf/nitorel-surf`) | `42.11.16`        | `148.0.7778.280`  | `app/package.json`, `yarn.lock`, `packaging/arch/PKGBUILD`                                            |
| `main` (`82b9229`) source pin                                                              | `42.11.16`        | `148.0.7778.280`  | `app/package.json` (`"electron": "42.11.16"`)                                                         |
| Windows x64 CI target                                                                      | `42.11.16`        | `148.0.7778.280`  | `.github/workflows/release.yml` (`windows-latest`, `yarn build:desktop:win:x64`, Node `24.13.1`)      |
| Arch Linux / Omarchy build target                                                          | `42.11.16`        | `148.0.7778.280`  | `packaging/arch/PKGBUILD` (`LINUX_TARGETS=dir`, `electron-builder --linux dir --x64 --publish never`) |

---

## 2. Microsoft Store Policies §10.2.1 Threshold Calculation (2026-12-18)

- **Policy rule (Microsoft Store Policies §10.2.1):** Web-browsing apps using Chromium must stay within **2 major versions** of the active open-source Chromium release and apply security patches in a timely fashion.
- **Latest Chrome Desktop Stable (`chromereleases.googleblog.com`, 2026-12-17):** **Chrome 159** (`159.0.8154.112` Linux / `159.0.8154.112/.113` Windows & macOS, 16 security fixes including `CVE-2026-155242` and `CVE-2026-155243`).
- **Required Minimum Chromium Major:** `159 - 2 =` **Chromium 157**.

### Available Electron Releases (`npm view electron dist-tags` & GitHub Releases, 2026-12-18)

| Electron Release         | Channel              | Published (UTC)        | Bundled Chromium | Store §10.2.1 Compliance (`>= 157`)        |
| ------------------------ | -------------------- | ---------------------- | ---------------- | ------------------------------------------ |
| `42.11.16` (current pin) | Stable (EOL/lagging) | —                      | `148.0.7778.280` | **NO** (`-11` majors)                      |
| `43.10.1`                | Stable               | `2026-12-18T03:25:12Z` | `150.0.7871.x`   | **NO** (`-9` majors)                       |
| `44.13.3`                | Stable               | `2026-12-18T06:04:19Z` | `152.0.7977.x`   | **NO** (`-7` majors)                       |
| `45.8.2` (`latest`)      | Stable               | `2026-12-18T04:10:59Z` | `156.0.8078.159` | **NO** (`-3` majors — below `157`)         |
| `46.0.0-beta.6` (`beta`) | **Pre-release Beta** | `2026-12-17T22:27:38Z` | `160.0.8195.45`  | Meets Chromium `>= 157`, **not stable GA** |

### Decision

- **Do NOT bump `main` / merge-candidate branch to `45.8.2`:** Chromium 156 still fails Microsoft Store §10.2.1 (`156 < 157`).
- **Do NOT pin `46.0.0-beta.6` on the merge-candidate branch:** Beta builds are unsuitable as the production pin.
- **Status:** **BLOCKED** pending Electron 46 stable GA (`46.0.0` or latest `46.x` patch).

---

## 3. Isolated Local Electron `46.0.0-beta.6` Experiment (Omarchy Native Wayland)

Executed outside the repository in `/tmp/nitorel-surf-e46-exp` (zero edits to `app/package.json` or `yarn.lock`).

### Measured Runtime Versions & Binary Hash

- `process.versions.electron`: **`46.0.0-beta.6`**
- `process.versions.chrome`: **`160.0.8195.45`**
- `process.versions.node`: **`26.15.0`**
- `process.versions.v8`: **`16.0.141.27-electron.27ffcd7390799f67`**
- `process.versions.modules` (ABI): **`154`**
- Linux x64 Electron binary SHA-256: `e27ad899db216e584ebf13e6132aee667fe77d6bde1993d6de48bb3d276a9166`

### Native Module ABI & Tooling Checks

| Component                      | Current Pin          | Electron 46 (`ABI 154`) Result    | Notes                                                                                |
| ------------------------------ | -------------------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| `sharp`                        | `^0.35.5` (`0.35.6`) | **PASS** (loads cleanly)          | Prebuilt N-API binary (`libvips 8.18.8`) works without rebuild                       |
| `@deta/backend` (`index.node`) | workspace Rust/Neon  | **PASS** (loads cleanly)          | N-API ABI-stable; all exports loaded without rebuild                                 |
| `electron-drag-click`          | `^1.0.5`             | **Needs removal or rebuild**      | Legacy native `.node` addon; currently commented out in `app/src/main/mainWindow.ts` |
| `electron-builder`             | `^24.13.3`           | **Upgrade candidate (`26.18.0`)** | Validate packaging with Electron 46 GA when stable ships                             |
| `@electron/fuses`              | `^1.7.0`             | **Upgrade candidate (`2.1.3`)**   | Verify fuse layout compatibility on Electron 46 GA                                   |

### Live Wayland Smoke Findings (Isolated Profile)

- **PASS:** Native Wayland (`--ozone-platform=wayland`), sandboxed `BrowserWindow` (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`), Core UI boot, local preview dedup (3 `window.open` + HTTP 302 -> 1 tab), workspace switching (`Genel` <-> `İş`), and active/inactive tab closing.
- **BLOCKING COMPATIBILITY FINDING FOR ELECTRON 46 GA:**
  - Electron 46 enforces stricter `window.open()` sandbox parity:
    > `window.open(): the new window's sandbox setting differs from the sandbox state of the opener's renderer process, so it was created in a separate process without an opener relationship and window.open() returned null.`
  - This causes `OverlayManager.createOverlay()` (`app/src/main/mainWindow.ts` `setWindowOpenHandler` for `Core` internal overlay views) to throw `Error: Failed to create overlay web contents`.
  - **Action required when Electron 46 hits GA:** Explicitly align internal `Core` overlay `webPreferences` in `setupMainWindowWebContentsHandlers` while keeping all external web page `WebContentsView`s strictly `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- **Windows x64 NSIS build & runtime smoke:** **BLOCKED** (no Windows 10/11 host or `makensis`/Wine toolchain on this Omarchy Linux host; CI Windows runner dispatch is out of scope for unsigned/unreleased drafts).

---

## 4. Rollback Path (Once Electron 46 GA Upgrade Is Applied)

Because profile paths (`userData`), `appId` (`com.nitorel.surf`), `sffs_backend` SQLite schema, updater endpoints, and signing configs remain unchanged:

1. Revert the single Electron 46 upgrade commit (`git revert <sha>`) to restore `app/package.json` (`"electron": "45.8.3"`) and `yarn.lock`.
2. Rebuild with `yarn install --frozen-lockfile && yarn build`.
3. On Arch/Omarchy, users can downgrade to the previous signed package in `/var/cache/pacman/pkg/` or the `packages.nitorel.com` archive; on Windows, reinstall the prior verified `Nitorel.Surf-0.2.0-39-setup.exe` (`SHA-256: b8297fb1df66e562815523fc3a7ff005e8f8d3b9f9cb9c65ce86ceae4d555ad5`).
