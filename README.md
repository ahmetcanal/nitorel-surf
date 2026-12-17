<div align="center">

![Nitorel Surf](./docs/assets/repo-header.png)

# Nitorel Surf

**Change the way you browse.**

An open-source, local-first browser for personal knowledge management (PKM).

[Website](https://nitorel.surf/) · [Nitorel](https://nitorel.com/) · [Install](./docs/INSTALL.md) · [Report a bug](https://github.com/chaoticbrainst-stack/nitorel-surf/issues)

</div>

## Close your tabs. Start thinking.

The web is full of valuable information. Nitorel Surf helps you collect what matters, organize your research and return to it later, rather than leaving everything scattered across tabs.

Designed for **Arch Linux / Omarchy (Wayland / Hyprland)** and **Windows 10/11 (x64)**. Built with Electron, Chromium, and Rust.

## Browse, capture, organize

| Feature              | What it does                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Research Desk        | Use a new tab to search, capture ideas, organize links and return to your research.                                                                                |
| Tabs and collections | Organize links into local, colored collections; manage your tabs and use split view.                                                                               |
| Local library        | Keep saved pages, files and notes in notebooks on your computer.                                                                                                   |
| Nitorel Dump         | Capture selected text with its source title and URL.                                                                                                               |
| Nitorel Marks        | Save links and source-linked quotations, with an optional comment. Collection access depends on your signed-in account and service availability.                   |
| Markdown web clipper | Extract article content into a local Markdown file with source metadata, compatible with Obsidian.                                                                 |
| Side panel           | Access Dump, Marks, Day and the weekly agenda without losing your browsing context.                                                                                |
| Nitorel vault (Pro)  | Synchronize Surf notes as Markdown; export supported saved pages, PDFs/documents (metadata & extracted text) and YouTube sources, with transcripts when available. |

These features describe the main-branch implementation. Installed packages may lag behind the source. See [Nitorel integration](./docs/NITOREL.md) for requirements and limits.

## Your computer. Your information.

- The library and local collections live on your device.
- Local Markdown clipping does not require a Nitorel account.
- Nitorel capture and online collection access require an account and connectivity; vault synchronization requires Nitorel Pro.
- Local-first does not mean all browsing or integrations are offline. See [privacy](./docs/PRIVACY.md) and [browser security](./docs/WEB_SECURITY.md) for the current behavior and limitations.

## Install on Arch Linux / Omarchy

The recommended installation uses the official signed Pacman package:

```bash
curl -fsSL https://nitorel.com/linux/install.sh | sh -s nitorel-surf
```

Update with:

```bash
sudo pacman -Syu
```

See the [Omarchy guide](./docs/OMARCHY.md) for the package repository, release signing key, manual installation and troubleshooting.

## Install on Windows (x64)

Download the latest NSIS installer (`Nitorel.Surf-<version>-setup.exe`) and verify `SHA256SUMS.txt` from [GitHub Releases](https://github.com/chaoticbrainst-stack/nitorel-surf/releases/latest).

## Code signing

See [CODE_SIGNING.md](./CODE_SIGNING.md) for our Windows and Linux code signing policy, build provenance rules, and privacy disclosures. Free Windows code signing is requested/provided via [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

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

## License and upstream attribution

The source code is licensed under Apache License 2.0, except where otherwise indicated. The patch for @ghostery/adblocker-electron is licensed under MPL-2.0; individual files and third-party components may have their own licenses. The Nitorel name and logos are not covered by the Apache 2.0 license.

Nitorel Surf is a derivative of [Deta Surf](https://github.com/deta/surf). We acknowledge its original authors and the open-source projects that make this browser possible, including Electron, Tiptap, Svelte, Rust and Defuddle.

See [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for full license and attribution details.
