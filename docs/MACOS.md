# macOS builds

Ad-hoc signed preview `.dmg` builds (Apple Silicon + Intel) are published on [GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest) (`0.2.0-78` requires macOS 13+ on Electron 45), accompanied by Nitorel Release GPG detached signatures (`.sig`) and `SHA256SUMS.txt.asc`. Apple Developer ID signing and notarization are not active yet.

| Step                                   | State                                                            |
| -------------------------------------- | ---------------------------------------------------------------- |
| Apple silicon and Intel `.dmg` builds  | Live (preview, ad-hoc + GPG `.sig`, `macos-15`/`macos-15-intel`) |
| Open links and files, Dock icon        | Ready                                                            |
| Update check (`macos` in version.json) | Active (`0.2.0-78`)                                              |
| Developer ID signing and notarization  | Ready, needs an Apple Developer Program membership               |
| Test on a real Mac                     | To do (checklist below)                                          |

Release `0.2.0-78` moves to Electron `45.8.3` (Chromium `156.0.8078.159`) and requires macOS 13 (Ventura) or newer. Earlier `0.2.0-76` / `0.2.0-77` previews ran on macOS 12+.

## Test build

Add the label `pr-build-mac` (Apple silicon) or `pr-build-mac-intel` to a pull request. The `.dmg` is attached to the workflow run; nothing is published.

On a Mac:

```bash
yarn install
yarn build:desktop:mac:arm   # Intel: yarn build:desktop:mac:x64
```

Build each architecture on its own kind of Mac: the Rust backend is compiled for the machine it runs on.

Without a Developer ID the app is signed ad hoc. macOS blocks the first launch of a downloaded copy; open **System Settings → Privacy & Security** and choose **Open Anyway**. macOS asks for Keychain access again after each such build; choose **Always Allow**, because saved passwords and sign-ins cannot be read without it. Notifications need a properly signed app.

## Signed release

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) (99 USD a year).
2. Create a **Developer ID Application** certificate and export it with its key as a `.p12` file.
3. Create an [app-specific password](https://support.apple.com/102654) for the Apple Account.
4. Add these repository secrets (Settings → Secrets and variables → Actions):

   | Secret                        | Value                              |
   | ----------------------------- | ---------------------------------- |
   | `MAC_CSC_LINK`                | The `.p12` file as base64          |
   | `MAC_CSC_KEY_PASSWORD`        | Password of the `.p12` file        |
   | `APPLE_ID`                    | Email address of the Apple Account |
   | `APPLE_APP_SPECIFIC_PASSWORD` | The app-specific password          |
   | `APPLE_TEAM_ID`               | Team ID from the developer account |

5. Run the **Release** workflow with the macOS builds and `sign_macos` on. It stops if a secret is missing, so an unsigned build cannot pass for a signed one.

## After the first release

Add a `macos` section to `site/public/version.json`; macOS copies look only there for updates:

```json
"macos": {
  "version": "0.2.0-78",
  "url": "https://github.com/ahmetcanal/nitorel-surf/releases/tag/0.2.0-78",
  "sha256": "<sha256 of the .dmg>",
  "notes": "…",
  "notes_en": "…"
}
```

Then update the download sections of the Turkish and English pages, `INSTALL.md` and `CODE_SIGNING.md`.

## Checklist on a real Mac

- [ ] The app opens after a download, on Apple silicon and on Intel
- [ ] Traffic lights do not cover the sidebar or the tab bar
- [ ] Close the window, then click the Dock icon: the window comes back
- [ ] Open a link from Mail and a PDF from Finder, with Surf closed and with Surf open
- [ ] Camera and microphone prompts show Surf's text; a call works
- [ ] Screen sharing: Surf asks every time, macOS asks for Screen Recording once, "Don't allow" stops it
- [ ] Password vault and import from Chrome, Firefox and Arc
- [ ] ⌘T, ⌘K, ⌘W, ⌘Q and the menu bar
