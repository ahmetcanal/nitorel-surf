# Widevine DRM Readiness (castLabs Electron for Content Security)

**Evaluation Date:** 2026-12-18 _(re-checked 2026-12-30: `castlabs/electron-releases` latest stable is still `v45.5.0+wvcus`, Electron 46 remains pre-release `v46.0.0-alpha.15+wvcus`, and no EVS signing secrets are configured in CI)_  
**Runtime Playback Status:** **BLOCKED** (on both Arch/Omarchy and Windows x64)

---

## 1. Compatibility With Engine Decision (Package 3)

Per `docs/CHROMIUM_STORE_EVALUATION.md`, Microsoft Store Policies §10.2.1 requires **Chromium >= 157** (Chrome Stable is `159` on 2026-12-17), which requires **Electron 46**. We do **not** downgrade Chromium or adopt a sub-threshold Electron release to enable DRM.

Live check of `castlabs/electron-releases` on 2026-12-18:

| castLabs ECS Release     | Channel               | Published (UTC)        | Status vs. Electron 46 Stable Target                                   |
| ------------------------ | --------------------- | ---------------------- | ---------------------------------------------------------------------- |
| `v46.0.0-alpha.15+wvcus` | **Pre-release Alpha** | `2026-12-03T16:25:51Z` | Alpha only; lags upstream `v46.0.0-beta.6`, not stable GA              |
| `v45.5.0+wvcus`          | Stable                | `2026-12-03T16:12:51Z` | Chromium 156 — **below Store §10.2.1 threshold (`157`)**; not selected |
| `v42.11.18+wvcus`        | Stable (legacy)       | `2026-10-24T09:42:20Z` | Chromium 148 — legacy engine; do not ship DRM on outdated Chromium     |

**Blockers:**

1. No stable castLabs ECS release for Electron 46 exists as of 2026-12-18.
2. No castLabs EVS account/credentials exist in CI for Windows production VMP signing, and this Linux host cannot build or run Windows x64 packages.
3. No unofficial CDM binaries are copied or bundled, and sandbox/DRM controls remain strictly intact.

---

## 2. Official ECS CDM Initialization Flow (Implemented)

`app/src/main/widevineCdm.ts` integrates the official castLabs ECS `components.whenReady()` flow and is invoked non-blockingly from `app/src/main/index.ts` after `app.whenReady()`:

- On stock Electron (current `42.11.16` pin), `electron.components` is undefined and `prepareWidevineCdm()` returns `{ status: 'unsupported-runtime' }` immediately.
- On ECS builds, `components.whenReady()` triggers Widevine CDM preparation asynchronously with a bounded timeout (`15s`).
- Network errors, timeouts, or CDM failures are caught and logged without blocking or crashing normal browser startup.
- Covered by `app/scripts/test-widevine-cdm.mjs`.

---

## 3. Licensing, User Disclosure & Windows VMP Signing Steps

Before shipping an ECS-based release (once stable Electron 46 ECS is published):

### User Disclosure & Privacy

- Update `docs/PRIVACY.md` and `/gizlilik` to explicitly disclose that ECS builds contact Google's component update servers (`update.googleapis.com` / Widevine CDM CDN) to download and update the proprietary **Google Widevine Content Decryption Module (CDM)**.
- Note that the Widevine CDM is proprietary software distributed under Google's terms (not Apache-2.0) and executes sandboxed on Linux in ECS 46+.

### License & Distribution Terms

- castLabs ECS binaries are published under the [castLabs Electron for Content Security](https://github.com/castlabs/electron-releases) terms; Widevine CDM redistribution/signing for commercial or production license servers requires VMP authorization (either via castLabs EVS as a Google-certified 3PL or a direct Widevine agreement with Google).
- Persistent offline Widevine licenses are deprecated/unsupported by Chromium and the Widevine browser CDM.

### Windows Production VMP Signing Steps (No Keys in Repo)

On Windows, Widevine enforces **Verified Media Path (VMP)** and packaging (`electron-builder` NSIS) invalidates development signatures. Production Windows builds must follow this CI order (credentials stored strictly as CI secrets, never committed):

1. Build unpacked Windows app (`electron-builder --win --x64 --dir` or via `afterPack` / `afterSign` hook).
2. Apply Windows Authenticode code signing (SignPath Foundation / release workflow) to executables and DLLs **before** VMP signing so the VMP digest covers the final signed binaries.
3. Run castLabs EVS VMP signing in CI using maintainer-managed EVS credentials:
   ```bash
   python3 -m castlabs_evs.vmp sign-pkg app/dist/win-unpacked
   ```
4. Package the final NSIS installer and generate `SHA256SUMS.txt`.
5. Verify Widevine playback on a real Windows 10/11 x64 machine and on Arch/Omarchy using a public test stream (e.g., Bitmovin Widevine DRM demo).

### Streaming Services Disclaimer

- **No support claim is made** for Netflix, Disney+, Spotify, or Amazon Prime Video; each service enforces its own DRM/VMP/platform policy and must be individually verified after stable ECS 46 + VMP signing is live.
