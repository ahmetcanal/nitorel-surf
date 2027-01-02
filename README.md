<p align="center">
  <img src="./docs/assets/repo-header.png" width="360" alt="Köpük, the Nitorel Surf mascot, above a blue wave" />
</p>

<h1 align="center">Nitorel Surf</h1>

<p align="center"><strong>Close the tab. Keep the source.</strong></p>
<p align="center">An open-source, local-first browser for turning what you read into research you can pick up again.</p>

<p align="center">
  <a href="./docs/INSTALL.md#arch-linux--omarchy">Install on Linux</a> ·
  <a href="https://github.com/ahmetcanal/nitorel-surf/releases/latest">Download for Windows</a> ·
  <a href="https://nitorel.surf/android">Android (beta)</a> ·
  <a href="https://nitorel.surf/">Explore the browser</a>
</p>

## From open tab to reusable note

Say you're comparing three articles for a project. Keep them together in a local collection, save the paragraph you need with its source, then close the tabs. When you return, you have both the passage and where it came from.

1. **Collect.** Use the Research Desk and local collections to keep related links together. Open two views side by side when you need to compare them.
2. **Capture.** Clip a readable article to a local Markdown file with source metadata. If you connect Nitorel, send a quick capture to [Dump](https://dump.nitorel.com/) or save a link or source-linked quotation to [Marks](https://marks.nitorel.com/).
3. **Pick it back up.** Reopen the source from your notes, organize saved pages and files in local notebooks, or take your Markdown into Obsidian.

**No account required** for local notebooks, collections, or Markdown clipping. Nitorel capture and online collections require sign-in and connectivity. Optional vault sync needs only a free Nitorel account; Surf has no paid tier. Features on the main branch may be newer than the installers; see [integration details](./docs/NITOREL.md).

## Install

| Platform             | Official download                                                                                                                                                     | Verification                                                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arch Linux / Omarchy | [Pacman setup and updates](./docs/OMARCHY.md)                                                                                                                         | GPG-signed Pacman package                                                                                                                                                                                     |
| Linux (AppImage/deb) | [Download `.AppImage` or `.deb` from GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest)                                                     | GPG detached `.sig` and `SHA256SUMS.txt.asc` (`EE580BE2D108B1D70D12A7C57F626B84181AA3E1`)                                                                                                                     |
| Windows 10/11 (x64)  | [Download the .exe from GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest)                                                                  | Verify the installer against the release’s `SHA256SUMS.txt`. Do not assume it has an Authenticode signature.                                                                                                  |
| macOS 13+ (preview)  | [Download `.arm64.dmg` (Apple Silicon) or `.x64.dmg` (Intel)](https://github.com/ahmetcanal/nitorel-surf/releases/latest)                                             | Ad-hoc signed (not Apple notarized yet) + GPG `.sig` / `SHA256SUMS.txt.asc`. On first launch, use **System Settings → Privacy & Security → Open Anyway**; see [`docs/MACOS.md`](./docs/MACOS.md).             |
| Android 10+ (beta)   | [nitorel.surf/android](https://nitorel.surf/android), APK from the [`android-0.1.25` release](https://github.com/ahmetcanal/nitorel-surf/releases/tag/android-0.1.25) | Signing certificate SHA-256 `EA:BE:F7:E4:7E:9F:3B:28:5E:5F:67:29:3B:D0:1B:12:5E:AA:72:76:23:2B:83:7F:4C:F5:19:47:F9:51:FD:9A` (changed from 0.1.9; uninstall 0.1.9 first); source in [`android/`](./android/) |

Built with Electron, Chromium, and Rust. Local-first does not make ordinary web browsing or connected services offline. See the [privacy notes](./docs/PRIVACY.md), [browser security model](./docs/WEB_SECURITY.md), and [code-signing policy](./CODE_SIGNING.md).

## Documentation

- [Installation](./docs/INSTALL.md)
- [Code signing policy](./CODE_SIGNING.md)
- [Local library and collections](./docs/LIBRARY.md)
- [Nitorel integration (TR)](./docs/NITOREL.md)
- [Keyboard shortcuts](./docs/SHORTCUTS.md)
- [Privacy](./docs/PRIVACY.md)
- [Browser security model](./docs/WEB_SECURITY.md)
- [Contributing](./CONTRIBUTING.md)

Nitorel Surf is in active development. Feedback and reproducible bug reports are welcome. For security vulnerabilities, please follow [SECURITY.md](./SECURITY.md) rather than opening a public issue. Contributions are governed by our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Support the project

Nitorel Surf is free, ad-free and has no paid tier. If it saves you time, you can [sponsor it on GitHub](https://github.com/sponsors/ahmetcanal) (monthly or one-time). See [nitorel.surf/destek](https://nitorel.surf/destek) for where the money goes, the sponsor goals, and ways to help without paying (a star, a reproducible bug report, a contribution). Sponsors get a thank-you here, never a say in what the browser does with your data.

## License and upstream attribution

The source code is licensed under Apache License 2.0, except where otherwise indicated. The patch for @ghostery/adblocker-electron is licensed under MPL-2.0; individual files and third-party components may have their own licenses. The Nitorel name and logos are not covered by the Apache 2.0 license.

Nitorel Surf is a derivative of [Deta Surf](https://github.com/deta/surf). We acknowledge its original authors and the open-source projects that make this browser possible, including Electron, Tiptap, Svelte, Rust and Defuddle.

See [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for full license and attribution details.
