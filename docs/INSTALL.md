# Installing Nitorel Surf

Nitorel Surf is an open-source personal knowledge management (PKM) browser. Official desktop packages are available for Arch Linux / Omarchy (Wayland / Hyprland) and Windows 10/11 (x64).

## Arch Linux / Omarchy

Follow the [Omarchy installation guide](OMARCHY.md) for the official GPG-signed Pacman package, repository setup, signing key, updates, and troubleshooting.

## Windows 10/11 (x64)

1. Open [GitHub Releases](https://github.com/ahmetcanal/nitorel-surf/releases/latest).
2. Download the `Nitorel.Surf-<version>-setup.exe` installer and `SHA256SUMS.txt` from the same release.
3. In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath .\Nitorel.Surf-<version>-setup.exe` (replace `<version>` with the published version). Compare the hash to the installer entry in `SHA256SUMS.txt` before opening the file. Do not install if the hashes differ.

SHA-256 checks the download against the release checksum; it is not an Authenticode signature. See the [code-signing policy](../CODE_SIGNING.md).

## macOS

There is no public macOS release yet. See [macOS builds](MACOS.md) for test builds and what is left to do.

## Building from source

See the [contribution guide](../CONTRIBUTING.md) and the [Omarchy development instructions](OMARCHY.md). A source build does not imply an official release for additional platforms.

## Nitorel integration

See [NITOREL.md](NITOREL.md) for account connection, Dump and Marks capture, Markdown clipping, and optional vault sync (free with a Nitorel account). Local Markdown clipping does not require an account.
