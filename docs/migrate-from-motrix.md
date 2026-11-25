# Migrating from Motrix

[简体中文](migrate-from-motrix.zh-CN.md)

KAROX is based on [Motrix](https://github.com/agalwood/Motrix) by Dr_rOot and
is released under the same MIT license. It is a separate application: it
installs next to Motrix, uses its own profile directory, and never changes your
Motrix installation. This guide explains what carries over, what is skipped,
and which Motrix names KAROX still understands.

## Desktop: automatic profile copy

On first launch, KAROX copies your Motrix profile (settings, download tasks,
queues, and installed plugins) into its own profile directory. There is nothing
to export or import by hand.

| Platform | Motrix profile read | KAROX profile written |
| --- | --- | --- |
| Windows | `%APPDATA%\Motrix` | `%APPDATA%\KAROX` |
| macOS | `~/Library/Application Support/Motrix` | `~/Library/Application Support/KAROX` |
| Linux | `~/.config/Motrix` (or `~/.config/motrix`) | `~/.config/KAROX` |

The copy follows these rules:

- **Your Motrix data is never modified.** KAROX only reads the Motrix profile.
  When the copy succeeds, KAROX may add one small note file,
  `MIGRATED_TO_KAROX.txt`, to the Motrix folder; Motrix keeps working with the
  folder as before.
- **It never runs while Motrix is running.** KAROX starts normally, tells you
  that Motrix is still running, and imports nothing. Quit Motrix, then restart
  KAROX to import your downloads and settings.
- **It runs once, into an unused profile.** If the KAROX profile already holds
  data, KAROX never merges Motrix data into it. Start KAROX before you create
  downloads of your own, or keep using the KAROX data you already have.
- **A failed copy leaves no half-imported profile.** KAROX assembles the copy
  in a staging directory and switches to it in one step.

### When the copy is skipped

KAROX does not import a Motrix profile in these cases:

- the Snap package, because confinement keeps the profile under the snap's own
  data directory and another app's data is out of reach;
- the Flatpak package (`io.github.Karo_02.KAROX`), for the same reason; see
  [Flatpak installation](flatpak.md);
- the Windows Store (MSIX) build, which uses a per-package data container;
- a custom profile directory selected with `KAROX_USER_DATA` (or the deprecated
  `MOTRIX_USER_DATA`).

In these cases KAROX starts with a fresh profile. Re-add your downloads or
copy the files you need by hand.

## Server and Docker

The Server does not import anything; it reads your existing `/data` directory
as-is. Follow [Migrating from Motrix Server](docker-server.md#migrating-from-motrix-server)
for the image, Compose files, and variable renames.

## Names KAROX still accepts

| Motrix name | Status in KAROX |
| --- | --- |
| `motrix://` links | Still accepted and handled like `karox://`. KAROX never registers or generates `motrix://`. See [Open KAROX from a link](app-links.md). |
| `MOTRIX_*` environment variables | Read as deprecated aliases of `KAROX_*`. When both are set, `KAROX_*` wins. |
| `motrix-admin` (Server CLI) | Kept in the image as a wrapper for `karox-admin`. |
| `.motrix` partial-download suffix | Existing partial files are still recognized when resuming, finishing, and cleaning up; new partial files use `.karox`. |
| Official Motrix browser extension | Still supported. The KAROX extension in [`packages/extension`](../packages/extension/README.md) is also available. Pairing protocol identifiers keep their `motrix-bridge` names; see [bridge-pairing-protocol.md](bridge-pairing-protocol.md). |
| Plugins (`motrix-plugin.json`, `@motrix/*` packages, `engines.motrix`) | Unchanged. Existing plugins and the plugin registry keep working. |

## Updates and downloads

KAROX updates come from the
[GitHub Releases of Karo-02/KAROX](https://github.com/Karo-02/KAROX/releases).
It does not update from, or install over, Motrix. Uninstall Motrix only after
you have checked that your downloads and settings appear in KAROX.
