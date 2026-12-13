<div align="center">
  
![splash](./docs/assets/repo-header.png)

[**Nitorel**](https://nitorel.com) · [**Omarchy Setup (TR)**](./docs/OMARCHY.md) · [**Nitorel Integration (TR)**](./docs/NITOREL.md) · [**Web Security**](./docs/WEB_SECURITY.md)

</div>

<br>

# Nitorel Surf: PKM-Powered AI Browser

Nitorel Surf is an open-source, local-first AI notebook and browser forked from [Deta Surf](https://github.com/deta/surf) with native [Nitorel](https://nitorel.com) PKM integration and Linux/Omarchy support. It brings all your files and the web directly into your stream of thought.

It’s meant for simultaneous research and thinking that minimizes the grunt work: manually searching, opening windows & tabs, scrolling, copying and pasting into a document editor.

Nitorel Surf is primarily built in Svelte, TypeScript and Rust, runs on MacOS, Windows & Linux, stores data locally in open formats, and is open source.

![split](./docs/assets/split-note.webp)

## Motivation

Most applications are focused on a single task, or a single media type: notes, websites, or PDFs. Real thinking requires juggling media across sources to make connections and synthesize ideas. We want to help people think better, across all their media.

Nitorel Surf is built to be personal and open, in service of the user. This means local first data, open data formats, open source, and openness with respect to AI models.

## Installation

Checkout the [installation guide](./docs/INSTALL.md) for detailed instructions.

For building from source and local development, see [CONTRIBUTING.md](CONTRIBUTING.md).

## TL;DR - Things to try

- _YouTube Notes_: visit a YouTube video and ask a question
- _PDF Notes_: open a PDF and ask a question
- _Create an applet_: use the "app generation" tool and ask for an app
- _Notes that search the web_: use the "web search" tool and ask a question with "search" in it

## Features

### Multi-Media Library & Notebooks

![notebooks](./docs/assets/readme/notebook-grid.png)

Store almost any media in a private library on your computer, in an open and transparent format.

- Support for local files, sites & links from the web (YouTube, Tweets & more), or create media directly in Nitorel Surf.
- Organize this library into Notebooks.
- Open and use much of your library offline.
- Use your library to power Nitorel Surf’s AI features.

Nitorel Surf's library is built on a local storage engine called SFFS (Nitorel Surf Flat File System), which stores data in open and transparent formats.

[Details on the library](./docs/LIBRARY.md).

### Smart Notes

![smart-notes](./docs/assets/readme/smart-notes.png)

Explore and think across your digital stuff without opening up a bunch of windows, clicking, scrolling and copying & pasting into your document (or chatbot).

- `@-mention` and auto-generate from any tab, website or any resource in your [library](./docs/LIBRARY.md).
- Trigger [web searches](./docs/SMART_NOTES.md#web-search) to do research, and bring the results back in your notes.
- Integrated [citations](./docs/SMART_NOTES.md#citations) deeplinked to original sources, whether a section on a webpage, a timestamp in a video, or a page in a PDF.
- Generate interactive applications without writing code using [Surflets](./docs/SURFLETS.md).
- Paste in images, tables or data from other applications and have Nitorel Surf understand and incorporate them.
- Use rich formatting, code blocks, to-do lists and more in your notes.

[Read more](./docs/SMART_NOTES.md).

### Tabs, Split View & Sidebar

![split](./docs/assets/another-split.webp)

Nitorel Surf is built around tabs, split view and a sidebar for easy navigation.

- Open local notes, files or web pages in tabs.
- Split view allows you to view and interact with multiple resources side by side.
- The sidebar provides quick access to your Notebooks & notes.

### Surflets (App Generation)

![surflets](./docs/assets/readme/surflets.png)

Nitorel Surf can code interactive applets to help you visualize, understand or explore concepts or data that are aided with code.

[Read more](./docs/SURFLETS.md).

### AI

![models.png](./docs/assets/readme/models.png)

[Nitorel Surf’s notes](./docs/SMART_NOTES.md) and [Surflets](./docs/SURFLETS.md) are powered by large language models of your choice.

- Bring your own key for popular models
- Add a cloud model
- Use Local Language Models

[Read more](./docs/AI_MODELS.md).

### Shortcuts

Find the most common shortcuts [here](./docs/SHORTCUTS.md).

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
