# KAROX

English | [简体中文](README.zh-CN.md)

KAROX is a download manager for the desktop and for your home server or NAS.
It downloads HTTP, HTTPS, FTP, BitTorrent, and magnet links with aria2, and
runs as an Electron desktop app or as a Node/Web server in Docker.

KAROX is based on [Motrix](https://github.com/agalwood/Motrix) by Dr_rOot.

## Features

- **Download queues with a scheduler.** Group downloads into named queues, each
  with its own schedule, speed limit, concurrency, retries, and completion
  action. See [Download queues](docs/queues.md).
- **Link capture dialog.** Links captured from the clipboard, a paste in the
  web UI, the browser extension, or a `karox://` link open a download file
  info dialog, so you can review the name, size, and destination queue before
  the download starts.
- **Link batches.** The browser extension can offer up to 2000 links at once to
  a link picker in the app, and you choose which ones to download.
- **Browser extension.** The KAROX extension in
  [`packages/extension`](packages/extension/README.md) sends downloads from
  Chromium-based browsers and Firefox. The official Motrix browser extension
  stays compatible.
- **Desktop and Docker/web server.** The same interface runs in the Electron
  app and in a browser against the Docker Server, for NAS and home-server use.
- **Plugins.** Sandboxed plugins can resolve URLs and rename files when a
  download finishes. See [Plugin Hook runtime](docs/plugin-hook-runtime.md).
- **App links.** `karox://` links open pages or prefill a new-task draft; see
  [Open KAROX from a link](docs/app-links.md).

## Install

Download the installer for your system from
[GitHub Releases](https://github.com/Karo-02/KAROX/releases). KAROX updates
itself from the same releases.

| System | Packages |
| --- | --- |
| Windows | NSIS installer, ZIP (x64) |
| macOS | Not yet available |
| Linux | AppImage, `.deb`, `.rpm`, `.pacman` (x64, arm64); see [Arch Linux](docs/arch-linux.md) |
| Flatpak | `.flatpak` bundle attached to releases; see [Flatpak installation](docs/flatpak.md) |

## Docker quick start

KAROX Server is published as `ghcr.io/karo-02/karox-server` for `linux/amd64`
and `linux/arm64`. The commands below use the bind-mount Compose file
[`compose.yaml`](compose.yaml); the full guide, including Synology DSM 7, fnOS,
reverse proxies, and HTTPS, is [Docker Server deployment](docs/docker-server.md).

```bash
curl -fsSLO https://raw.githubusercontent.com/Karo-02/KAROX/main/compose.yaml
mkdir -p karox-data downloads

# Run as a dedicated non-root user; these commands use the current user.
export KAROX_UID="$(id -u)"
export KAROX_GID="$(id -g)"
chown "$KAROX_UID:$KAROX_GID" karox-data downloads

export KAROX_PUBLIC_URL='http://nas.example.lan:8080'
docker compose pull server
docker compose up -d --wait
```

Open the address from `KAROX_PUBLIC_URL` and unlock the web UI with the
operator token in `karox-data/operator-token`. To approve a browser extension
that shows a pairing code, run:

```bash
docker compose exec server karox-admin pairing approve ABCD-EFGH
```

Existing scripts can keep calling the compatibility wrapper, for example
`docker compose exec server motrix-admin pairing approve ABCD-EFGH`.

## Migrating from Motrix

On first launch the desktop app copies your Motrix profile into its own. It
never runs while Motrix is open, never changes the Motrix data, and is skipped
for Snap, Flatpak, and Windows Store builds. The `motrix://` links, `MOTRIX_*`
environment variables, and `motrix-admin` command still work. See
[Migrating from Motrix](docs/migrate-from-motrix.md) and, for Docker,
[Migrating from Motrix Server](docs/docker-server.md#migrating-from-motrix-server).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull
request. Report security issues privately as described in
[SECURITY.md](SECURITY.md). Participation is governed by the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

KAROX is released under the [MIT License](LICENSE).

Copyright 2018-present Dr_rOot (Motrix)

Copyright 2026-present [Karo](https://github.com/Karo-02)

Based on Motrix by Dr_rOot. Third-party assets that are not covered by the MIT
license are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
