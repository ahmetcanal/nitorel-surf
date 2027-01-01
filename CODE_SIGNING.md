# Code Signing Policy

This document describes the code signing policy for **Nitorel Surf** (`ahmetcanal/nitorel-surf`).

## Windows Code Signing (SignPath Foundation)

Free code signing on Windows is provided by [SignPath.io](https://signpath.io/), with a certificate issued by the [SignPath Foundation](https://signpath.org/) _(application/onboarding in progress for upcoming Windows releases; release artifacts also ship with `SHA256SUMS.txt`)_.

### Scope of Signed Artifacts

Only official Windows release artifacts produced by this repository's public GitHub Actions workflow (`.github/workflows/release.yml`) on GitHub-hosted `windows-latest` runners are eligible for Windows Authenticode signing:

- `Nitorel.Surf-<version>-setup.exe` (NSIS x64 installer)

**Locally built binaries are never submitted for SignPath signing.**

Every Windows GitHub Release also publishes `SHA256SUMS.txt` generated directly in CI so users can independently verify installer integrity.

## Linux Package Signing

Official Arch Linux / Omarchy packages (`nitorel-surf-*.pkg.tar.zst`), generic Linux release packages (`.AppImage`, `.deb`), and Pacman repository indexes (`nitorel.db`, `nitorel.files`) are GPG-signed using the Nitorel Release key documented in [docs/OMARCHY.md](./docs/OMARCHY.md).

## macOS Package Signing

Preview macOS `.dmg` releases (`Nitorel.Surf-<version>.arm64.dmg` and `Nitorel.Surf-<version>.x64.dmg`) are built on GitHub-hosted `macos-15` / `macos-15-intel` runners with ad-hoc bundle signing (`codesign --sign -`), and ship with detached Nitorel Release GPG signatures (`.sig`) and GPG-signed `SHA256SUMS.txt.asc`. They are **not** Apple Developer ID signed or notarized yet; users must approve the first launch via **System Settings → Privacy & Security → Open Anyway**. See [docs/MACOS.md](./docs/MACOS.md).

## Team Roles and Security Controls

- **Maintainers / Committers / Reviewers / Approvers:** Repository maintainers under `ahmetcanal` (`@ahmetcanal`).
- **Commit and PR integrity:** Changes to `main` are merged via Pull Requests with cryptographically signed commits (`git commit -S -s`, SSH signature + Developer Certificate of Origin).
- **Multi-Factor Authentication (MFA):** MFA is required on both GitHub and SignPath accounts for all maintainers and signing approvers.
- **Signing approval:** Release signing requests require explicit approval in SignPath before signed installers are published to GitHub Releases.

## Privacy and Network Behavior

Nitorel Surf is local-first and does not collect telemetry, analytics, or crash reports without explicit user action.

- Local library, collections, Markdown clipping, and encrypted password vault stay on the user's device.
- Network requests are limited to user-initiated web browsing, optional opt-in Nitorel account/vault integrations, and read-only update checks against `https://nitorel.surf/version.json` and official GitHub Releases (`ahmetcanal/nitorel-surf`).
- Full details are documented in [docs/PRIVACY.md](./docs/PRIVACY.md) and [docs/WEB_SECURITY.md](./docs/WEB_SECURITY.md).
