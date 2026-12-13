<div align="center">

![Nitorel Surf](./docs/assets/repo-header.png)

[**Website**](https://surf.nitorel.com/) · [**Nitorel**](https://nitorel.com) · [**Installation**](./docs/INSTALL.md) · [**Omarchy Setup (TR)**](./docs/OMARCHY.md) · [**Nitorel Integration (TR)**](./docs/NITOREL.md)

</div>

# Nitorel Surf — The open-source PKM browser

**Turn browsing into knowledge.**

Nitorel Surf is an open-source, local-first browser designed around personal knowledge management (PKM). Built on [Deta Surf](https://github.com/deta/surf), it brings browsing, collecting, organizing and revisiting information into a single workspace connected to the [Nitorel](https://nitorel.com) ecosystem.

Our current supported desktop is Linux (Arch Linux / Omarchy / Hyprland).

## Why Nitorel Surf?

Useful information should not disappear into forgotten tabs and bookmarks. Nitorel Surf is designed to help you capture ideas and sources while browsing, organize research, and turn what you find into knowledge you can use again.

## Features

| Feature | What it does |
| --- | --- |
| Tabs, split view and sidebar | Work with multiple resources side by side and navigate your workspace. |
| Local library and notebooks | Organize saved resources into notebooks on your computer. |
| Nitorel Dump | Send selected text with its source title and URL to your Dump inbox. |
| Nitorel Marks | Save links to your Marks inbox or clip web articles into Markdown. |
| Markdown web clipper | Extract the main content of a page and save it locally as an Obsidian-compatible Markdown file, including source metadata. |
| Nitorel account integration | Connect your Nitorel account and access the Nitorel ecosystem. |
| Day shortcuts | Open Nitorel Day from the new-tab experience. |
| Vault synchronization (Nitorel Pro) | Synchronize Surf notes as Markdown with your Nitorel vault. |

See [Nitorel integration](./docs/NITOREL.md) for account requirements, capture limits, synchronization behavior and configuration. Local Markdown clipping does not require a Nitorel account. Online capture and vault synchronization have separate account and connectivity requirements.

## Local-first and open source

The local library uses open data formats. Markdown export keeps clipped content portable. Optional Nitorel account features communicate with Nitorel services; local-first does not mean every network operation is offline.

## Installation

On Arch Linux and Omarchy, the recommended installation is the signed Pacman package. Follow the [Omarchy installation guide](./docs/OMARCHY.md) for the official repository, signing key and installation instructions.

For building from source, see [INSTALL.md](./docs/INSTALL.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Other platforms are not currently advertised as supported desktop releases.

## Get involved

Nitorel Surf is actively developed. Try it, report reproducible bugs through [GitHub Issues](https://github.com/chaoticbrainst-stack/nitorel-surf/issues), and share your PKM workflow and feature suggestions.

- [Library and notebooks](./docs/LIBRARY.md)
- [Nitorel integration](./docs/NITOREL.md)
- [Keyboard shortcuts](./docs/SHORTCUTS.md)

## Security

- To understand Nitorel Surf's browser security model and current limitations, see [docs/WEB_SECURITY.md](./docs/WEB_SECURITY.md).
- To report a security vulnerability privately, please see [SECURITY.md](./SECURITY.md) or https://github.com/chaoticbrainst-stack/nitorel-surf/security/policy.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for details on contributing to the project and an overview of the codebase.

## Code of Conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for details on our code of conduct.

## License

The source code for this project is licensed under the Apache 2.0 license, with the following exceptions:

1. Our patch for the @ghostery/adblocker-electron package is licensed under the Mozilla Public License 2.0 (MPL-2.0), consistent with the upstream project's licensing.
2. Select files may contain their own specific license headers that override the default license.

Unless otherwise specified in the file or directory, all code defaults to the Apache 2.0 license.

See [LICENSE](LICENSE) and [NOTICE](NOTICE) for full license and attribution details.

**Note:** The Nitorel name and logos are **not** covered by the Apache 2.0 license.

## Acknowledgements

Nitorel Surf is forked from [Deta Surf](https://github.com/deta/surf) (Apache 2.0) and builds on the following open source projects (not a comprehensive list):

- [Deta Surf](https://github.com/deta/surf)
- [Electron](https://www.electronjs.org/)
- [Tiptap](https://tiptap.dev/)
- [Svelte](https://svelte.dev/)
- [Rust](https://www.rust-lang.org/)
- [Defuddle](https://github.com/kepano/defuddle)
