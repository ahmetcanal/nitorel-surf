# Contributing to Nitorel Surf

We welcome contributions from the community to help improve Nitorel Surf! Whether you're fixing bugs, adding new features, or improving documentation, your contributions are valuable to us.

Please note that Nitorel Surf has been open-sourced for transparency and community involvement, but it is still in active development. A lot of the code has been written quickly to prototype features, so please be patient and understanding when contributing.

We encourage you to review the current issues and feature requests before contributing. If you find something you'd like to work on, please comment on the issue or create a new one to let us know you're interested.

## Code of Conduct

This project and everyone participating in it is governed by the [Nitorel Surf Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code. Please report unacceptable behavior privately as described in `CODE_OF_CONDUCT.md`.

## I need help!

If you need help getting started or have questions about the codebase, open an issue on GitHub.

## What's inside?

The Nitorel Surf codebase is structured as a monorepo with several `packages` and the core Electron application in `app`. It uses Yarn Workspaces and Turborepo to manage dependencies and build processes.

### Core App

The core Electron application is located in the `app` folder. It is built with [electron-vite](https://electron-vite.org) and uses the other packages in this monorepo as dependencies.

The core app is split into the different processes, `main`, `preload` and `renderer`.

Within the `renderer` there are several different entrypoints for the different view types in Nitorel Surf, each one essentially acts as its own web application (using Svelte):

- `Core`: main app UI
- `Resource`: notebooks and resource views like the notes
- `PDF`: custom PDF viewer
- `Overlay`: overlay window used for dialogs and other floaty UIs
- `Settings`: settings window
- `Setup`: setup window
- `Updates`: updates window
- `Announcements`: announcements window

Within the `preload` there are different scripts for the different view types, each one exposing a tailored API to the renderer process via `contextBridge`. The most important are:

- `core`: for main app UI renderer
- `resource`: for the resource renderer
- `webcontents`: for external web pages

The `main` directory is the main process of the Electron app, responsible for window management, app lifecycle, IPC handling and more. It's the entrypoint of the Electron app.

### Packages

- `@deta/backend`: a Rust backend that's compiled to a Node.js module
- `@deta/backend-server`: a Rust backend that's compiled to a standalone server, responsible for compute intensive AI tasks (embeddings)
- `@deta/services`: core services powering the application like tabs, resources, notebooks, settings, etc.
- `@deta/editor`: Tiptap based rich text editor component
- `@deta/teletype`: custom command menu library
- `@deta/dragcula`: drag and drop library
- `@deta/web-parser`: web content parsing library used for resource extraction / web clipping
- `@deta/ui`: UI component library
- `@deta/utils`: shared utilities used by multiple packages and the app
- `@deta/icons`: icon library based on [`tabler`](https://tabler.io/icons)
- `@deta/types`: shared TypeScript types used throughout the monorepo

Each package is either written in [TypeScript](https://www.typescriptlang.org/) or Rust, the UI parts are built with [Svelte](https://svelte.dev/).

## Installation

See [docs/INSTALL.md](./docs/INSTALL.md) and [docs/OMARCHY.md](./docs/OMARCHY.md) for Linux/Omarchy installation instructions, or build from source below.

## Local Setup

### Prerequisites

- [Node.js](https://nodejs.org/) (version `22.18.0` or higher)
- [Yarn](https://yarnpkg.com/) (version 1.x)
- [Rust and Cargo](https://www.rust-lang.org/tools/install)

### Install Dependencies

Run the following command to install all dependencies:

```sh
yarn install
```

### Develop

To run the app and required packages in development mode, run the following command:

```sh
yarn dev
```

### Build

To build all apps and packages, run the following command:

```sh
yarn build
```

To create the final distributable build, run the following command:

For the supported Arch Linux / Omarchy desktop, follow [docs/OMARCHY.md](./docs/OMARCHY.md) and [packaging/arch/README.md](./packaging/arch/README.md). Other platform build targets in the source tree are not supported desktop releases.

# 📌 How to Contribute

### 1. Open an Issue First (for bigger changes)

**Before starting work on significant features or changes**, please open an issue to discuss your proposal. This helps ensure:

- The change aligns with the project's direction
- You don't waste time on something that may not be accepted
- We can provide guidance and feedback early in the process

Small bug fixes and documentation improvements can skip this step.

### 2. Fork & Branch

- Fork this repository
- Create a new branch for your changes

  ```bash
  git checkout -b feature/my-feature

  ```

### 3. Make Changes

Write clean, well-documented code. Include tests when applicable.

### 4. Commit with Signed-off-by and Cryptographic Signature

This project enforces two commit requirements on `main`:

1. **GitHub Verified cryptographic commit signature** (GPG or SSH signing, checked by `Security commit signatures` and repository rules).
2. **Developer Certificate of Origin (DCO)** (`Signed-off-by` trailer).

Sign every commit with both `-S` (cryptographic signature) and `-s` (DCO sign-off):

```bash
git commit -S -s -m "feat: add new feature"
```

This adds a verified signature and the DCO trailer:

```
Signed-off-by: Your Name <you@example.com>
```

If you forgot to sign a commit, you can amend it with:

```bash
git commit --amend -S --signoff
```

---

## ✅ Developer Certificate of Origin (DCO)

By contributing, you agree to the Developer Certificate of Origin:

```
Developer Certificate of Origin
Version 1.1

By making a contribution to this project, I certify that:

(a) The contribution is my original work, and I have the right to submit it under the open source license indicated in the file; or

(b) The contribution is based upon previous work that, to the best of my knowledge, is covered under an appropriate open source license and I have the right under that license to submit that work with modifications, whether created in whole or in part by me, under the same open source license; or

(c) The contribution was provided directly to me by some other person who certified (a), (b) or (c) and I have not modified it; and

(d) I understand and agree that this project and its contributions are public and that a record of the contribution (including my name and email) is maintained indefinitely and may be redistributed consistent with this project or the open source license(s) involved.
```

---

## 🌐 Mandatory Bilingual Rule (Turkish + English)

Every user-facing change to Nitorel Surf — desktop app (`app/`, `packages/`), Android app (`android/`), and website (`site/`) — **must** be added in **both Turkish (`tr`) and English (`en`)** in the same pull request:

- **Desktop:** Use `@deta/utils/i18n` (`pickLang(tr, en)` / `t(key)` in TypeScript, `fromStore(appLanguage)` + `pickLang` in Svelte) and keep `I18N_TR` / `I18N_EN` keys in sync.
- **Android:** Add every string to both `android/app/src/main/res/values/strings.xml` (English) and `android/app/src/main/res/values-tr/strings.xml` (Turkish).
- **Website (`nitorel.surf`):** Keep `site/public/index.html` (`/`) and `site/public/en.html` (`/en`) in 1:1 visual, structural, and content parity.

See [AGENTS.md](./AGENTS.md) for full details. Automated parity tests (`app/scripts/test-i18n-parity.mjs` and `site/tests/landing.test.mjs`) enforce this rule.

---

## 📥 Pull Requests

Before submitting a pull request:

- Make sure your code builds without errors (`yarn build:frontend`)
- Run the security, i18n parity, and regression test suite (`node --test app/scripts/test-*.mjs && node --test site/tests/*.test.mjs`)
- Include both Turkish (`tr`) and English (`en`) copy for any user-facing app or website change
- Follow existing code style
- Add tests for new behavior or bug fixes
- Ensure every commit is cryptographically signed (`-S`) and DCO signed off (`-s`)
- Include a clear description of the change

### Pull Request Title Format

Use the following format for PR titles: `type: description`

**Available types:**

- `feat`: New feature or enhancement
- `fix`: Bug fixes
- `chore`: Refactors, git workflow updates, dependency updates, etc.
- `docs`: Documentation changes

---

## 🛡 License

By contributing, you agree that your contributions will be licensed under the **Apache License 2.0**, in line with this repository.

---

If you have any questions, feel free to open an issue. Thank you for your contribution!
