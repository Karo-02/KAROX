# Open KAROX from a link

The KAROX desktop application supports `karox://` links. Links can open a page or prefill a new-task draft. They never create downloads, pause or resume tasks, install plugins, or access a local path automatically. Review and submit downloads inside KAROX.

The legacy `motrix://` scheme is still accepted and behaves exactly like `karox://`, so existing bookmarks, scripts, and web pages keep working. KAROX never registers `motrix://` with the operating system and never generates it, so it does not take the scheme over from an independently installed Motrix. Use `karox://` for new links.

## Supported links

| Link | Result |
| --- | --- |
| `karox://` | Show the main window without changing its page |
| `karox://downloads` | All downloads |
| `karox://downloads/active` | Active downloads |
| `karox://downloads/completed` | Completed downloads |
| `karox://downloads/error` | Failed downloads |
| `karox://task-list` | Active downloads (v1 alias) |
| `karox://task-list?status=all` | All downloads; also accepts `active`, `completed`, and `error` |
| `karox://settings` or `karox://preferences` | Settings |
| `karox://about` | About in Settings |
| `karox://new-task` | Empty Links draft |
| `karox://new-task?uri=…` | Links draft with one validated HTTP, HTTPS, FTP, or Magnet address |
| `karox://new-bt-task` | Torrent draft; choose a file inside KAROX |
| `karox://plugins/<id>` | Plugin details; installation still requires the in-app consent flow |
| `karox://tasks/<id>` | Existing task details using its KAROX task ID; unavailable tasks fall back to All downloads |

For `task-list`, the old `status=waiting` opens Active with an explanation. The old `status=stopped` opens All with an explanation that Completed and Error are now separate categories. An unknown status opens All and reports the invalid category. Opening a download list clears previous search/type filters, selection, and task details.

## Encode the nested address once

```js
const link = `karox://new-task?uri=${encodeURIComponent(downloadUrl)}`
```

Encode the full source address, including its query and fragment. KAROX decodes the wrapper once, preserving any percent encoding inside the source address. Encode task and plugin IDs with `encodeURIComponent` as well. Scheme and command names are case-insensitive; IDs and download addresses retain their case. A single trailing slash is accepted.

Only `uri` on `new-task` and `status` on `task-list` are accepted query parameters. Duplicate parameters, malformed encoding, outer URL credentials/ports/fragments, and links over 64 KiB are rejected. Source addresses must pass the existing download-source validation, including its 16 KiB limit. Links do not accept multiple source addresses, cURL commands, or local paths.

## Changes from v1

`mo://` is retired. KAROX does not register it. If a stale system association still delivers one, KAROX displays a retirement message and does not execute it. KAROX does not remove or change associations that belong to other applications.

`pause-all-task`, `resume-all-task`, and `reveal-in-folder` are retired. Use the corresponding controls inside KAROX.

Legacy parameters such as `silent`, `dir`, `out`, `allProxy`, `split`, `cookie`, `authorization`, `userAgent`, `referer`, `torrent`, `selectFile`, `type`, `path`, and `gid` are not supported. A link containing an unsupported parameter is rejected as a whole; it is not silently converted into a partial request. Unknown commands and malformed links produce a message without executing an action.

Direct `magnet:` links and `.torrent` file associations keep their existing behavior. Browser extensions and other authenticated integrations keep their existing APIs. This contract applies to desktop app links, not HTTP routes of the KAROX server.
