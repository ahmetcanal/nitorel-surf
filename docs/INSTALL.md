# Installing Nitorel Surf

Nitorel Surf is an open-source personal knowledge management (PKM) browser. Official desktop packages are available for Arch Linux / Omarchy (Wayland / Hyprland) and Windows 10/11 (x64).

## Arch Linux / Omarchy

Follow the [Omarchy installation guide](OMARCHY.md) for the official GPG-signed Pacman package, repository setup, signing key, updates, and troubleshooting.

## Windows 10/11 (x64)

1. Open [GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest).
2. Download the `Nitorel.Surf-<version>-setup.exe` installer and `SHA256SUMS.txt` from the same release.
3. In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath .\Nitorel.Surf-<version>-setup.exe` (replace `<version>` with the published version). Compare the hash to the installer entry in `SHA256SUMS.txt` before opening the file. Do not install if the hashes differ.

SHA-256 checks the download against the release checksum; it is not an Authenticode signature. See the [code-signing policy](../CODE_SIGNING.md).

## macOS 13+ (Apple Silicon & Intel, preview)

Release `0.2.0-78` and later run on Electron 45 and require macOS 13 (Ventura) or newer. Earlier `0.2.0-76` / `0.2.0-77` builds ran on macOS 12+.

1. Open [GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest).
2. Download `Nitorel.Surf-<version>.arm64.dmg` (Apple Silicon) or `Nitorel.Surf-<version>.x64.dmg` (Intel), along with its `.sig` and `SHA256SUMS.txt.asc`.
3. Verify the checksum (`shasum -a 256 Nitorel.Surf-<version>.arm64.dmg`) and/or Nitorel Release GPG signature (`EE580BE2D108B1D70D12A7C57F626B84181AA3E1`).
4. These `.dmg` builds are currently ad-hoc signed without Apple Developer ID notarization. macOS blocks the first launch of a downloaded copy; open **System Settings → Privacy & Security** and choose **Open Anyway**. See [macOS builds](MACOS.md) and [CODE_SIGNING.md](../CODE_SIGNING.md) for details.

## Building from source

See the [contribution guide](../CONTRIBUTING.md) and the [Omarchy development instructions](OMARCHY.md). A source build does not imply an official release for additional platforms.

## Nitorel integration

See [NITOREL.md](NITOREL.md) for account connection, Dump and Marks capture, Markdown clipping, and optional vault sync (free with a Nitorel account). Local Markdown clipping does not require an account.
