# Docker Server deployment

KAROX Server packages the Web UI and the checksum-verified
[`motrixapp/aria2`](https://github.com/motrixapp/aria2) fork in a non-root,
multi-architecture container image for NAS and home-server deployments. The
fork provides the SQLite persistence contract that KAROX relies on; the image
does not install the distribution's generic aria2 package. Tagged releases
publish the image to one registry, the GitHub Container Registry:

- GitHub Container Registry: `ghcr.io/karo-02/karox-server`

There is no Docker Hub image. A `manifest unknown` or 404 before the first
image-bearing release means that no public image has been published yet; it is
not a reason to build an unverified image from a fork.

## Migrating from Motrix Server

Existing Motrix Server deployments keep their data; there is nothing to import.

1. Stop the old container and keep its `/data` (usually `./motrix-data`) and
   `/downloads` directories exactly as they are.
2. Switch to the `ghcr.io/karo-02/karox-server` image and the KAROX Compose
   files. Mount your **existing** data directory at `/data`, for example by
   renaming `motrix-data` to `karox-data` or by editing the bind-mount path in
   `compose.yaml`. For the named-volumes file, either copy the old volume into
   `karox-data` or edit the file to keep using your existing volume name.
3. Rename Compose variables in your shell, `.env` file, or NAS Project
   environment from `MOTRIX_*` to `KAROX_*`. Compose files interpolate only
   `KAROX_*` names (`KAROX_IMAGE`, `KAROX_UID`, `KAROX_GID`,
   `KAROX_PUBLIC_URL`, `KAROX_HTTP_PORT`, and the others in the
   [environment reference](#environment-reference)), so an old `MOTRIX_PUBLIC_URL`
   in a `.env` file is silently ignored by Compose. Compare with
   `docker compose config` before starting.
4. Start the service. The operator token, settings, task database, plugins, and
   aria2 state are read from the mounted data exactly as before.

Runtime environment variables inside the container keep working under their old
names: every `MOTRIX_*` variable that the Server reads is still honored as a
deprecated alias of its `KAROX_*` form, and the Server logs one deprecation
warning per alias at startup. When both names are set, `KAROX_*` wins and an
empty value counts as unset. See [Deprecated `MOTRIX_*` names](#deprecated-motrix_-names).

The operator command is now `karox-admin`; `motrix-admin` remains in the image
as a compatibility wrapper that runs the same program, so existing scripts
keep working.

A bare-metal Server (no container) that relied on the old default locations
keeps working too: if `/var/lib/karox` (Linux) or the `karox-server` user
directory (macOS and Windows) does not exist but `/var/lib/motrix` or
`motrix-turbo-server` does, the Server uses the legacy directory and logs a
warning. The same fallback applies to `/usr/share/karox/extra`. Set
`KAROX_DATA_DIR` or `KAROX_EXTRA_DIR` to pin a location explicitly, or move the
directory to the new name to silence the warning.

## Image, architecture, and tag selection

Every release image includes `linux/amd64` and `linux/arm64`. Docker selects the
matching manifest automatically. Intel and AMD NAS devices use `amd64`; ARMv8
NAS devices use `arm64`. The image does not support 32-bit ARM.

| Reference | Behavior | Recommended use |
| --- | --- | --- |
| `:2.3.4` | Immutable release | Production and rollback |
| `:2.3` | Newest stable patch in 2.3 | Automatic patch upgrades |
| `:2` | Newest stable release in major 2 | Automatic minor and patch upgrades |
| `:stable` | Newest stable release | Users who explicitly want the stable channel |
| `:latest` | Same digest as `stable` | NAS UI default |
| `:2.3.4-beta.2` | Immutable prerelease | Evaluation only |

Prereleases never update `2.3`, `2`, `stable`, or `latest`. There are no
`edge` or `nightly` images. The immutable manifest digest is published and verified before any floating
tag is advanced.

For maximum reproducibility, pin the digest shown by the release or registry:

```bash
export KAROX_IMAGE='ghcr.io/karo-02/karox-server@sha256:<manifest-digest>'
docker buildx imagetools inspect "$KAROX_IMAGE"
```

The manifest includes OCI source, revision, version, license, and documentation
labels, plus an SPDX SBOM and SLSA provenance. Tagged digests are signed through
GitHub Actions OIDC. For example:

```bash
VERSION=2.3.4
DIGEST='sha256:<manifest-digest>'
cosign verify \
  --certificate-identity "https://github.com/Karo-02/KAROX/.github/workflows/release.yml@refs/tags/v${VERSION}" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  "ghcr.io/karo-02/karox-server@${DIGEST}"
```

### TLS trust-store lifecycle

The official image installs Alpine's `ca-certificates` bundle when the image is
built and points the fork at `/etc/ssl/certs/ca-certificates.crt` through
`SSL_CERT_FILE`. KAROX therefore does not create a long-lived CA snapshot in
`/data`; recreating the container uses the trust store shipped by the new image.

An already-running immutable container cannot update that image-layer bundle.
Pull and recreate from maintained image releases as part of normal patching. A
custom deployment that needs an independent CA lifecycle may mount a refreshed
PEM bundle read-only and set `SSL_CERT_FILE` to that mounted path.

## Persistent storage contract

A usable deployment has two independent writable mounts. The container root
filesystem can and should remain read-only.

| Container path | Purpose | Back up? |
| --- | --- | --- |
| `/data` | SQLite database, settings, aria2 session and DHT state, torrent metadata, operator token, plugin packages/state/logs, and plugin secret lockbox | Yes |
| `/downloads` | Completed and in-progress HTTP, BT, and magnet resources | According to your data policy |

Do not combine these paths with the container layer. Recreating a container
without both mounts loses state or downloaded data. Keeping them separate lets
you back up the small, consistency-sensitive `/data` tree independently of
large downloads.

## Generic Docker Compose: bind mounts

The included [`compose.yaml`](../compose.yaml) pulls the GHCR image. It is
suitable for Docker Compose and NAS "Project" import: it has no local build,
fixed container name, privileged mode, or host-specific Docker behavior.

Create the directories and make their numeric owner match the non-root user
that the container will run as:

```bash
mkdir -p karox-data downloads

# Use a dedicated non-root account. These commands use the current user.
export KAROX_UID="$(id -u)"
export KAROX_GID="$(id -g)"
chown "$KAROX_UID:$KAROX_GID" karox-data downloads

export KAROX_PUBLIC_URL='http://nas.example.lan:8080'
docker compose pull server
docker compose up -d --wait
docker compose ps
```

Use `sudo chown` if the current administrator does not own the directories.
Never set the runtime UID to `0` or enable privileged mode just to bypass a
mount permission error. Docker Desktop generally handles bind-mount ownership
without an explicit `chown`.

`KAROX_IMAGE` may select a SemVer tag or a digest without editing the
Compose file:

```bash
export KAROX_IMAGE='ghcr.io/karo-02/karox-server:2.3.4'
docker compose up -d --wait
```

### Queue schedules and time zones

Download queue schedules use the container's local time. Unless you set `TZ`, the container
typically uses UTC. To use a different time zone, set the `TZ` environment variable in
your Compose file:

```yaml
services:
  server:
    image: ghcr.io/karo-02/karox-server
    environment:
      TZ: 'America/New_York'
```

Refer to the [IANA time zone database](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones)
for valid time zone identifiers.

## Generic Docker Compose: named volumes

Use [`compose.named-volumes.yaml`](../compose.named-volumes.yaml) when the NAS
should manage storage locations and backups. Docker initializes both volumes
with the image's UID/GID 1000 ownership:

```bash
export KAROX_PUBLIC_URL='http://nas.example.lan:8080'
docker compose -f compose.named-volumes.yaml pull server
docker compose -f compose.named-volumes.yaml up -d --wait
```

Do not add `--volumes` to `docker compose down`: that option deletes the named
volumes. Bind mounts are usually easier when downloads must also appear in a
NAS shared folder.

## Network publication modes

The listeners inside the container and the ports published on the Docker host
are separate boundaries. The Web/API process listens on `0.0.0.0:8080` inside
the container, and the Compose files set the internal MDXP listener to
`KAROX_MDXP_HOST=0.0.0.0` on port 16801. Those container-wide listeners let
Docker forward traffic; they do not by themselves make either service public.
The host addresses in Compose `ports` decide which host interfaces can reach
them.

The standard direct-LAN configuration keeps the existing defaults: both host
ports bind to `0.0.0.0`, so trusted LAN devices can reach the Web service on
8080 and MDXP on 16801. The publication controls are independent:

| Compose variable | Controls | Default and fallback |
| --- | --- | --- |
| `KAROX_WEB_BIND_IP` | Host address publishing container port 8080 | `KAROX_BIND_IP`, then `0.0.0.0` |
| `KAROX_MDXP_BIND_IP` | Host address publishing container port 16801 | `KAROX_BIND_IP`, then `0.0.0.0` |
| `KAROX_BIND_IP` | Compatibility fallback for both services | `0.0.0.0` |

Existing deployments that set only `KAROX_BIND_IP` keep the same behavior.
New deployments can bind the services differently, for example publishing the
Web UI on a LAN address while keeping MDXP on host loopback. Do not change the
container's `KAROX_MDXP_HOST` to `127.0.0.1`: that loopback belongs to the
container, so Docker port forwarding and other containers cannot reach it.

### Raw aria2 RPC opt-in

The aria2 engine RPC endpoint is separate from the KAROX Web/API and MDXP
services. It stays on loopback (`127.0.0.1`) by default. Set
`KAROX_ARIA2_RPC_LISTEN_ALL=true` only when an external aria2 RPC client must
reach the engine. The Server refuses this mode when the RPC secret is empty;
verify the RPC port and secret in **Settings > Advanced** before restarting.
Browser integrations should prefer the KAROX extension and MDXP.

The included Compose files pass this opt-in to the container but intentionally
do not publish port 16800. A client in the same Compose network can connect to
`http://server:16800/jsonrpc` after the opt-in is enabled. For a client on the
Docker host, save this explicit override as `compose.aria2-rpc.yaml`:

```yaml
services:
  server:
    ports:
      - "127.0.0.1:16800:16800"
```

Then recreate the service with both the listener and publication enabled:

```bash
export KAROX_ARIA2_RPC_LISTEN_ALL=true
docker compose -f compose.yaml -f compose.aria2-rpc.yaml up -d --wait
```

To reach it from a trusted LAN, replace the host-side `127.0.0.1` in the
override with the NAS's specific LAN address and permit that port in the host
firewall. If the RPC port was changed in KAROX settings, update both sides of
the mapping. Configure the external client with the same RPC secret; aria2
expects it as a `token:<secret>` authentication parameter. Raw aria2 RPC is
not governed by KAROX's operator authentication or download-path policy;
possession of the RPC secret effectively grants control of the download
engine. It is also not TLS-protected, so never publish it directly to the
public Internet. Prefer a private Docker network, host loopback, VPN, or
another authenticated encrypted tunnel.

### Torrent upload size

Torrent creation requests accept **8 MiB** by default. Set
`KAROX_TORRENT_BODY_LIMIT_MIB` to an integer from **2 to 64** and restart the
server when larger metainfo files are needed. For example, with either supplied
Compose file:

```bash
export KAROX_TORRENT_BODY_LIMIT_MIB=16
docker compose -f compose.yaml up -d --wait
```

This counts the complete UTF-8 JSON request, including Base64 and options;
an 8 MiB request holds slightly less than 6 MiB of original `.torrent` bytes.
The larger budget applies only to torrent payloads sent to
`/rpc/command/command:createTask` and `/rpc/command/command:addTorrentTask`.
Other RPC requests retain their 2 MiB limit. Oversized requests return HTTP 413.
At most two large or unknown-length torrent requests are admitted concurrently;
additional requests return HTTP 429. Request reception has a 120-second timeout.

KAROX starts its managed aria2 with the same `--rpc-max-request-size` budget.
An independently managed engine or reverse proxy needs a matching limit; for
Nginx, set [`client_max_body_size 16m;`](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)
in the `server` or `location` block serving the Web API when using the example
above. MDXP and plugin package upload limits are independent of this setting.

These are product resource limits, not torrent format requirements:
[BEP 3](https://www.bittorrent.org/beps/bep_0003.html) and
[BEP 52](https://www.bittorrent.org/beps/bep_0052.html) do not specify a universal
metainfo file size ceiling. The existing parser still caps Base64 at 50 MiB
(37.5 MiB of original bytes), even with the 64 MiB request setting.

### Reverse proxy on the Docker host

The included [`compose.reverse-proxy.env`](../compose.reverse-proxy.env) binds
both published origin ports to the Docker host's loopback. It is intended for a
reverse proxy running on that host:

```bash
export KAROX_PUBLIC_URL='https://karox.example.com'
docker compose --env-file compose.reverse-proxy.env -f compose.yaml pull server
docker compose --env-file compose.reverse-proxy.env -f compose.yaml up -d --wait
```

For named volumes, replace `-f compose.yaml` with
`-f compose.named-volumes.yaml`. Configure the host proxy with separate
upstreams for `127.0.0.1:8080` (Web UI/API) and `127.0.0.1:16801` (MDXP HTTP and
SSE), and preserve cookies, authorization headers, and streaming responses.
The environment file only restricts host publication: it does not enable TLS,
disable either service, or disable pairing. TLS certificates and proxy routing
remain operator configuration.

### Reverse proxy in another container

When the proxy is a container on the same user-defined Docker network, the
safer design is to omit `ports` from the KAROX service entirely. Route the
proxy to `server:8080` and `server:16801` over that private network, and publish
only the proxy's TLS entry point. Merely binding KAROX to host loopback still
publishes origin ports and is unnecessary for this topology.

The repository does not include a runnable container-proxy Compose example,
because certificate mounts, proxy image, hostnames, and whether MDXP uses a
separate origin are deployment-specific. Start from the base service contract,
remove its two `ports` entries in your deployment Compose, and keep both
internal listeners on `0.0.0.0` so the proxy container can reach them.

## Synology DSM 7 Container Manager

DSM labels can vary slightly between Container Manager updates, but the
deployment model is the same:

1. Install **Container Manager** from Package Center.
2. In File Station, create a project directory such as
   `/volume1/docker/karox`, with `karox-data` and `downloads` below it. You may
   instead make `downloads` a separate shared folder and replace the left side
   of that bind mount in `compose.yaml` with its absolute path.
3. Choose a dedicated, non-administrator DSM account. Determine its numeric
   UID/GID with `id <account>` over an administrator SSH session, then give that
   numeric owner write access to both directories. Set `KAROX_UID` and
   `KAROX_GID` to the same values. DSM ACL access alone does not repair a
   mismatched Unix owner inside every container setup.
4. In **Container Manager > Project**, create a project using that directory
   and import or paste `compose.yaml`. Set `KAROX_PUBLIC_URL` to the browser URL
   that other devices will use, for example `http://nas-name:8080`. Set any
   changed ports or UID/GID values in the Project environment or substitute
   literal values before import.
5. Build/start the Project. Container Manager should pull
   `ghcr.io/karo-02/karox-server:latest`; it must not display a local image build.
6. Wait for the service to become healthy, open the Web URL, and read
   `karox-data/operator-token` from an administrator shell to unlock it.

Do not enable "high privilege", mount the Docker socket, or grant access to the
whole NAS filesystem. If DSM's reverse proxy runs in the host network context,
use `compose.reverse-proxy.env` so both origins bind to host loopback. If the
proxy cannot reach host loopback, bind each required origin to a selected NAS
address with `KAROX_WEB_BIND_IP` and `KAROX_MDXP_BIND_IP`, then restrict both
ports with the DSM firewall.

## fnOS Docker/Compose

On fnOS, install Docker from the app store, then use its Compose/Project view:

1. Create an application directory with separate `karox-data` and `downloads`
   directories in Files. Do not put either directory on temporary container
   storage.
2. Give both directories to a dedicated non-root numeric UID/GID. Use those
   numbers for `KAROX_UID` and `KAROX_GID`; do not work around a mismatch by
   running as root.
3. Create a Compose project from [`compose.yaml`](../compose.yaml). The relative
   mounts resolve below the selected project directory. If fnOS only accepts
   pasted YAML, replace `${...}` entries with the desired literal values or add
   the same values through its environment editor.
4. Use `ghcr.io/karo-02/karox-server:latest` for stable automatic upgrades, or an
   immutable SemVer tag for controlled upgrades. Docker chooses `amd64` or
   `arm64` from the manifest.
5. Set `KAROX_PUBLIC_URL`, verify ports 8080 and 16801 are not already used,
   start the project, and wait for the health status before opening the Web UI.

fnOS share permissions and the container's Unix UID/GID must both allow writes.
If downloads appear in the container but not in Files, inspect the left-hand
bind path and confirm it points to the intended fnOS storage pool.

## Docker run

This is equivalent to the bind-mount Compose deployment:

```bash
mkdir -p karox-data downloads
KAROX_UID="$(id -u)"
KAROX_GID="$(id -g)"
chown "$KAROX_UID:$KAROX_GID" karox-data downloads

docker run -d \
  --name karox-server \
  --init \
  --restart unless-stopped \
  --stop-timeout 120 \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m,mode=1777 \
  --security-opt no-new-privileges:true \
  --user "$KAROX_UID:$KAROX_GID" \
  -e KAROX_PUBLIC_URL='http://nas.example.lan:8080' \
  -e KAROX_MDXP_HOST=0.0.0.0 \
  -p 8080:8080 \
  -p 16801:16801 \
  -v "$PWD/karox-data:/data" \
  -v "$PWD/downloads:/downloads" \
  ghcr.io/karo-02/karox-server:latest
```

The image already defines its health check, non-root user, data paths, and
graceful `SIGTERM` behavior. In this command,
`KAROX_MDXP_HOST=0.0.0.0` controls the listener inside the container, while
the two `-p` options publish those container ports on the Docker host.

## Web, MDXP, token, and HTTPS boundaries

The default addresses are different services:

| Address | Purpose |
| --- | --- |
| `http://NAS_HOST:8080` | Web UI, operator RPC/API, and `GET /healthz` |
| `http://NAS_HOST:16801` | MDXP client base; unary `POST /mdxp`, event stream `GET /mdxp/events`, and CLI/agent device-code pairing |

`KAROX_PUBLIC_URL` is the externally reachable **Web approval URL** returned to
device-code clients. It has no localhost default: set it explicitly whenever a
remote client must pair, and do not advertise `localhost`, `127.0.0.1`, or
`0.0.0.0` to a client on another machine. Use the Web port or its reverse-proxy
URL, not the MDXP port. Leaving it unset does not disable pairing, but the
client cannot receive a useful approval URL from the server.

`KAROX_PUBLIC_URL` also determines the accepted browser origin for the
`/rpc/events` event connection. The browser URL must match its scheme, hostname,
and port. Accessing a LAN IP after configuring an HTTPS hostname can allow HTTP
operations while rejecting live events. A reverse proxy must forward WebSocket
Upgrade requests and preserve the correct Host and protocol information.

When the event connection is unavailable, WebUI retains the task list and updates
it over HTTP every 5 seconds while the page is visible. The dashboard engine tile
and downloads engine badge show periodic updates or a connection problem; this
does not mean the download engine has stopped. For an access-address mismatch,
use the configured URL or correct `KAROX_PUBLIC_URL` and restart the container.
Browser WebSocket errors and `operator event connection rejected` in container
logs provide additional diagnostics.

On first start,
KAROX generates `/data/operator-token` at mode `0600`. With bind mounts, read
it with:

```bash
cat karox-data/operator-token
```

The same token is reused across restart and image replacement. You may set
`KAROX_OPERATOR_TOKEN` instead, but environment variables are visible in
container metadata; the generated file is the safer single-host default.

If the Web approval URL is unavailable, an operator connected over SSH can
approve the exact device code from inside the running container. The command
uses the existing operator credential over container loopback; it never prints
that credential or the client token:

```bash
docker compose exec server karox-admin pairing pending
docker compose exec server karox-admin pairing approve ABCD-EFGH
```

To reject a request instead:

```bash
docker compose exec server karox-admin pairing deny ABCD-EFGH
```

Start pairing on the client first, then enter the code shown by that client.
The command intentionally has no approve-latest, approve-all, remote endpoint,
or token argument. Web approval remains available and is the normal path; this
is an optional local operator path for headless or recovery deployments.

Plain HTTP can be appropriate for the ordinary Web UI on a trusted LAN. Remote
browser-Extension pairing is stricter because the operator UI carries a
long-lived operator token and pairing codes. To enable it with direct LAN HTTP,
set all four values explicitly:

```bash
export KAROX_REMOTE_EXTENSION_ENABLED=true
export KAROX_REMOTE_EXTENSION_PUBLIC_URL='ws://nas.example.lan:16801'
export KAROX_PUBLIC_URL='http://nas.example.lan:8080'
export KAROX_ALLOW_INSECURE_OPERATOR_HTTP=true
```

KAROX then keeps Origin/CSRF and cookie protections active, emits a startup
warning, and prints the exact Extension Server address. Do not enable this HTTP
exception on the Internet or an untrusted LAN: the operator token, pairing
codes, session cookies, and administrator traffic remain visible to an on-path
attacker. For those networks, TLS termination at a trusted reverse proxy
**and** firewall protection for the origin ports are required. Proxy port
8080 as the Web origin and preserve cookies, authorization headers, and
streaming responses. MDXP is a separate HTTP/SSE service: remote clients need a
TLS-enabled proxy/upstream to port 16801 as well. Forwarding only port 8080 does
not publish MDXP, and forwarding only 16801 does not serve the approval UI.
These protections must not be implemented by disabling pairing; remote
CLI/agent and browser-Extension pairing remain operator-approved workflows.

## Logo menu in the Web UI

Open the **KAROX** logo at the upper left for About, Settings, Task, Help,
and **Sign out**. Narrow screens show one menu level at a time; use **Back**,
Left Arrow, or Escape to return to the parent level.

- **New Task** opens links; **New BitTorrent Task** opens the torrent form.
  **Open Torrent File** reads `.torrent` files from the device running your
  browser, supports multiple files, and lets you review each before submitting.
  The download destination is a path on the Server. See [torrent upload
  size](#torrent-upload-size) for the configurable request limit.
- Pause, resume, remove, and queue commands apply to the committed selection
  in the current filtered downloads list. **Select all tasks** includes rows
  outside the visible viewport. Changing the selection or filter cancels a
  pending selection command.
- **Pause All** and **Resume All** affect the whole instance. **Clear stopped
  task records** confirms the current completed, error, and removed records
  and keeps downloaded files. Newly stopped tasks are left for a later clear.
- Closing an edited task form asks before discarding the draft. A submission
  in progress keeps its form open. Temporary disconnections preserve drafts
  and disable remote task commands until a fresh connection and snapshot return.
- **Sign out** is shown for browser cookie sessions. Confirmation ends that
  session in all tabs sharing its cookie and clears their private UI state.
  Server downloads continue; independent browser sessions and Bearer clients
  stay connected. Network failures alone do not sign you out.

Browser shortcuts such as Ctrl/Cmd+N, L, O, and B keep their browser behavior.
Task selection and removal shortcuts operate only within the focused downloads
list, and text inputs retain their editing shortcuts.

## Download paths and plugins

The image defaults are:

```text
KAROX_DATA_DIR=/data
KAROX_TEMP_DIR=/data/tmp
KAROX_PLUGIN_DIR=/data/plugins
KAROX_DEFAULT_SAVE_DIR=/downloads
KAROX_ALLOWED_SAVE_DIRS=/downloads
HOME=/data/home
TMPDIR=/data/tmp
```

Startup creates and write-tests the data, temporary, torrent, home, plugin, and
download directories. A missing, read-only, or wrongly owned mount fails with
the affected absolute path. Every task save directory is checked again when
the task is created. `KAROX_ALLOWED_SAVE_DIRS` is a colon-separated list of
absolute, mounted roots; canonical path checks reject traversal and symlink
escapes.

To add an archive root, mount and allow it together:

```yaml
services:
  server:
    environment:
      KAROX_DEFAULT_SAVE_DIR: /downloads
      KAROX_ALLOWED_SAVE_DIRS: /downloads:/archive
    volumes:
      - ./karox-data:/data
      - ./downloads:/downloads
      - /srv/archive:/archive
```

### Choosing a folder in the Web UI

The folder controls in Add links, Add torrent, and General settings open a
server folder picker. Its paths belong to the server: with the example mounts,
`/downloads/Movies` maps to `./downloads/Movies` on the Docker host. A browser
on another computer does not browse that computer’s local folders.

Single-click a folder to select it, or double-click to enter it. The list shows
only immediate child folders. Use Back, Forward, Up one level, or a breadcrumb
to navigate; use Go to folder to enter an exact absolute path. The Location sidebar
groups accessible common places, allowed roots, favorite folders and recent
folders. Common places include the default directory, the server user’s home,
existing Desktop/Documents/Downloads directories, and the filesystem root when
allowed. On narrow screens, Location becomes a grouped menu. Up stops at the
current allowed root. Open **View options → Show hidden folders** in the toolbar
to include names beginning with a dot.

The same **View options** menu sorts folders by **Name** or **Date modified**,
in ascending or descending order. Name sorting treats numbers naturally, such
as folder2 before folder10. Your browser remembers the choice. Sorting keeps
the selected folder and changes only the loaded list, without another server
request. Unknown modification times stay last; if the list is incomplete,
sorting applies to the folders currently shown.

Select folder chooses the highlighted child, or the current folder when no
child is selected. Cancelling leaves the original form value unchanged. The
selection is checked again by the server; submitting a download or applying
settings remains a separate action. Browsing and selecting do not create
folders.

Add links and Add torrent also have a Directory history button beside Browse.
Choose a favorite or recent path there to fill the form directly. This does not
start a download. The desktop App offers the same history menu and keeps its
system-native Browse dialog.

Open **Settings → General** to manage folders below the default save directory.
The compact form can add or remove favorites, promote a recent folder, delete
one recent record, or clear the displayed recent records. Save applies these
edits together with General settings; Cancel discards them. The history menu’s
Manage directories entry opens the same folder controls with Save and Cancel.
Removing records never deletes folders or downloads. Concurrently added records
are preserved when saving your edits.
If a save fails, the form keeps your edits. You can retry or change the values
and save again; a delayed response from the earlier save will not overwrite the
later choice. A failed response can follow a saved update, so Cancel does not
undo a save that the server already committed.
Favorite folders are limited to 20; the 10 most recent folders appear newest
first. AddTask folder confirmations and directories used by successful
AddTask submissions update recent history. General folder choices remain drafts
and do not themselves enter recent history. Cancelling the folder picker does
not add a record; cancelling AddTask afterward does not undo an already
confirmed folder choice. Adding a favorite in the manager does not itself add
a recent record. Headless/CLI downloads are not automatically imported into
this UI history.

Favorite and recent records belong to the KAROX instance: they persist in
app settings on Desktop and on the server for Web clients. Connected clients
receive updates, and reconnecting reloads the current records. The Web history
menu and folder sidebar only offer paths still permitted and accessible on the
server. The manager retains saved records so unavailable paths can be removed.
The star in the Web picker immediately adds or removes the folder currently being
browsed, while keeping the directory list and current position stable.
These operations do not change the default save directory.

The keyboard follows the browser computer’s operating system, independently of
the server. With focus in the list:

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Select a folder | Up / Down | Up / Down |
| First / last folder | Home / End | Home / End |
| Move by a visible page | Page Up / Page Down | Page Up / Page Down |
| Enter the selected folder | Command + Down | Enter |
| Up one level | Command + Up | Alt + Up, or Backspace |
| Confirm selection | Return | Tab to Select folder, then Enter |
| Edit the current path | `/`, or Command + Shift + G if the browser delivers it | `/` |
| Go to Home / Desktop / Documents, when available | Command + Shift + H / D / O | Use Location |

Type a folder-name prefix to select a match. Tab and Shift + Tab move between
controls. In the path editor, Enter navigates and Escape cancels editing; Escape
outside an editor closes the picker. Browser-reserved shortcuts keep their
browser behavior.

Use New folder at the bottom-left to create one folder inside the current
location. Enter a name
and press Enter or Create; Escape cancels the name editor. After creation, the
new folder is selected so it can be confirmed immediately. **A created folder
remains on the server even if you later cancel selection.** A conflict or
permission error keeps the name available for correction. If the server’s
response is lost, refresh and check the list before trying to create again.

Very large folders may show an incomplete-list notice. Enter the exact path to
reach a folder omitted from the list. Permission checks use the server process
user and may fail on a read-only mount or a NAS ACL. The allowlist rejects path
traversal and static symlink escape. As with saving downloads, portable path
checks do not protect against a hostile local process replacing directory
ancestors at the same time; restrict write access to the mounted directory
hierarchy accordingly.

Built-in plugins are read-only under `/app/builtin-plugins`. User-installed
packages, provenance, grants, configuration, logs, encrypted secrets, and
enablement state persist under `/data`. Web uploads of `.moext` packages and
normal registry/URL installs therefore survive a container replacement.

Operator-managed options are:

- `KAROX_PLUGIN_IMPORT_DIRS`: colon-separated, explicitly mounted read-only
  roots containing local packages.
- `KAROX_PLUGIN_INSTALL_URLS`: comma-separated or JSON-array HTTPS,
  `github:owner/repository`, or `registry:plugin.id` startup sources. Any failed
  source stops startup with its reason.
- `KAROX_ALLOW_UNMANAGED_PLUGINS=true`: allows manually copied plugin folders;
  it is off by default and unnecessary for normal installation.
- `KAROX_SECRETS_SEED`: optional 64-hex secret from an orchestrator secret
  store. Otherwise `/data/secrets.lockbox` is generated and persisted.

The official image does not include FFmpeg. A plugin that requires it needs a
derived image with Alpine's `ffmpeg` package and
`KAROX_FFMPEG_PATH=/usr/bin/ffmpeg`.

## Upgrade, rollback, backup, and restore

Before an upgrade, record the current image digest and back up `/data`. Stop the
service for a filesystem-level backup so SQLite and the aria2 session are
consistent:

```bash
docker compose stop server
tar -C . -czf "karox-data-$(date +%Y%m%d).tar.gz" karox-data
docker compose start server
```

Then pull and replace only the container:

```bash
docker compose pull server
docker compose up -d --wait
docker compose ps
```

The two mounts, generated operator token, downloads, aria2 state, and installed
plugins remain. For controlled upgrades, set `KAROX_IMAGE` to an immutable
SemVer tag or digest before pulling. Treat a new major version as a compatibility
boundary and read its release notes.

To roll back, select the previous immutable tag/digest and recreate the service.
If the newer version migrated persistent state, stop KAROX and restore the
matching `/data` backup before starting the older image; do not assume an older
binary can read state written by a newer release. Restore `/downloads` only when
your download backup policy requires it. Keep the database, operator token, and
`secrets.lockbox` from the same backup generation.

## Health, diagnostics, and troubleshooting

`GET /healthz` is public and succeeds only after the HTTP service and aria2 are
ready. Detailed diagnostics require the operator token:

```bash
TOKEN="$(cat karox-data/operator-token)"
curl --fail http://127.0.0.1:8080/healthz
curl --fail \
  --header "Authorization: Bearer ${TOKEN}" \
  http://127.0.0.1:8080/api/diagnostics
docker compose logs --tail=200 server
```

Diagnostics report engine status, effective storage paths, allowed download
roots, runtime UID, plugin installation/secret-store status, and FFmpeg
detection.

| Symptom | Check and correction |
| --- | --- |
| Pull returns 404 or `manifest unknown` | Confirm the repository/tag spelling and that an image-bearing release exists. Do not substitute a similarly named third-party image. |
| `no matching manifest` | Confirm the NAS is 64-bit `amd64` or `arm64` with `docker info`; 32-bit ARM is unsupported. |
| Startup reports `EACCES`, read-only, or a path failure | Compare `docker inspect ... .Config.User` with numeric ownership of both mounts. Correct ownership/ACLs; do not run privileged or as root. |
| Port is already allocated | Change `KAROX_HTTP_PORT` or `KAROX_MDXP_PUBLIC_PORT`, and update `KAROX_PUBLIC_URL` if the Web port changes. |
| Web UI is healthy but port 16801 refuses connections | Look for `bridge data ownership unavailable` and inspect its `stage` and `reason` fields. If ownership is ready, verify the MDXP publish address and all four remote Extension variables. |
| External aria2 RPC client cannot connect | Confirm `KAROX_ARIA2_RPC_LISTEN_ALL=true`, a non-empty matching RPC secret, the correct 16800 mapping (or configured RPC port), and the host firewall. The standard Compose files do not publish this port. |
| Web UI opens but unlock fails | Read the current persistent `/data/operator-token`; do not use a token copied from another deployment. Verify the file is regular, base64url text, and mode `0600`. |
| Download directory is rejected or files are missing from the NAS share | Use an absolute container path below `KAROX_ALLOWED_SAVE_DIRS`; verify the intended host directory is mounted at that exact path and writable by the runtime UID/GID. |
| Plugin install fails | Inspect `/api/diagnostics` and logs, retain `/data`, confirm package/source trust and network/TLS access, and mount any `KAROX_PLUGIN_IMPORT_DIRS` explicitly. Do not enable unmanaged plugins for a normal `.moext`, URL, or registry install. |
| Container is unhealthy after an upgrade | Inspect logs and diagnostics, verify both mounts, then roll back to the recorded immutable image and matching `/data` backup. |

### Recover an invalid bridge ownership record

The Server logs a fixed `reason` when
`/data/.motrix-server-bridge-owner.json` cannot establish process ownership.
Reasons distinguish inaccessible metadata, a non-regular or multiply linked
file, owner or write-permission problems, malformed/non-canonical content, and
stale port or bridge-directory values. The record contains no credential, but
its integrity authorizes safe recovery of a stale bridge lock, so KAROX never
silently replaces a conflicting record.

First stop every container that uses the same `/data` mount:

```bash
docker compose down
```

Inspect the record on the Docker host. It must be owned by the configured
runtime UID, must not be writable by group or other users, and normally has
mode `0600`. Read-only group/other access inherited from a NAS ACL is accepted.
For `binding-owner-mismatch` or `binding-insecure-mode`, correct the host
ownership or remove group/other write access. For a stale or malformed record,
retain it as a backup before restarting:

```bash
mv ./karox-data/.motrix-server-bridge-owner.json \
  ./karox-data/.motrix-server-bridge-owner.json.bak
docker compose up -d --wait
```

KAROX creates a new `0600` record after it owns the Web control-plane port.
Keep the backup until both `/healthz` and the MDXP `/discovery` endpoint work.
Do not manually remove files below `/data/bridge/`; stale bridge-lock recovery
uses this ownership record and the already-bound Web listener as one proof.

## Environment reference

Every application variable below is read as `KAROX_<NAME>` first. The old
`MOTRIX_<NAME>` spelling is still read as a deprecated fallback; see
[Deprecated `MOTRIX_*` names](#deprecated-motrix_-names). The Compose-only
variables (`KAROX_IMAGE`, `KAROX_UID`, `KAROX_GID`, `KAROX_HTTP_PORT`,
`KAROX_MDXP_PUBLIC_PORT`, `KAROX_WEB_BIND_IP`, `KAROX_MDXP_BIND_IP`, and
`KAROX_BIND_IP`) are interpolated by Docker Compose and accept the `KAROX_*`
names only.

| Variable | Image default | Notes |
| --- | --- | --- |
| `KAROX_IMAGE` | `ghcr.io/karo-02/karox-server:latest` | Compose only: image reference, tag, or digest |
| `KAROX_UID` / `KAROX_GID` | `1000` / `1000` | Compose only (`compose.yaml`): numeric runtime user and group |
| `KAROX_HTTP_PORT` | `8080` | Compose only: host port publishing the Web UI |
| `KAROX_MDXP_PUBLIC_PORT` | `16801` | Compose only: host port publishing MDXP |
| `PORT` | `8080` | Web/API listen port inside the container |
| `KAROX_DATA_DIR` | `/data` | Must be absolute and writable |
| `KAROX_TEMP_DIR` | `/data/tmp` | Must be absolute and writable |
| `KAROX_DEFAULT_SAVE_DIR` | `/downloads` | Default resource destination |
| `KAROX_ALLOWED_SAVE_DIRS` | `/downloads` | Colon-separated server-enforced roots |
| `KAROX_PLUGIN_DIR` | `/data/plugins` | Writable persistent user-plugin root |
| `KAROX_BUILTIN_PLUGIN_DIR` | `/app/builtin-plugins` | Read-only built-in plugin root |
| `KAROX_PLUGIN_IMPORT_DIRS` | empty | Colon-separated mounted package roots |
| `KAROX_PLUGIN_INSTALL_URLS` | empty | Declarative startup plugin sources |
| `KAROX_ALLOW_UNMANAGED_PLUGINS` | `false` | Allow plugin directories without install provenance |
| `KAROX_OPERATOR_TOKEN` | generated file | Operator control-plane credential |
| `KAROX_SECRETS_SEED` | generated lockbox | 64-hex-character plugin secret key |
| `KAROX_ARIA2_RPC_LISTEN_ALL` | `false` | Opt in to an authenticated all-interface aria2 RPC listener; Docker port publication is still separate |
| `KAROX_TORRENT_BODY_LIMIT_MIB` | `8` | Torrent JSON request limit in MiB; integer 2–64, also applied to managed aria2 RPC; restart required |
| `KAROX_WEB_BIND_IP` | Compose: `0.0.0.0` | Host address publishing Web port 8080; falls back through `KAROX_BIND_IP` |
| `KAROX_MDXP_BIND_IP` | Compose: `0.0.0.0` | Host address publishing MDXP port 16801; falls back through `KAROX_BIND_IP` |
| `KAROX_BIND_IP` | Compose: `0.0.0.0` | Backward-compatible shared host-publish fallback |
| `KAROX_MDXP_HOST` | runtime: `127.0.0.1`; Compose: `0.0.0.0` | MDXP listener inside the container, not the host publish address |
| `KAROX_MDXP_PORT` | `16801` | MDXP listen port; `0` disables a stable published port |
| `KAROX_PUBLIC_URL` | unset | Explicit externally reachable Web approval URL, not the MDXP URL; never defaults to localhost |
| `KAROX_REMOTE_EXTENSION_ENABLED` | `false` | Opt in to the four remote browser-Extension MBP1 routes |
| `KAROX_REMOTE_EXTENSION_PUBLIC_URL` | unset | Exact WS/WSS Server address entered in KAROX Extension |
| `KAROX_ALLOW_INSECURE_OPERATOR_HTTP` | `false` | Explicitly accept exposed operator credentials and traffic on a trusted-LAN HTTP deployment; never use on an untrusted network |
| `KAROX_FFMPEG_PATH` | auto-detect | Optional absolute FFmpeg path |
| `KAROX_HOST_LANGUAGE` | system setting | Server/plugin locale override |
| `LOG_LEVEL` | `info` | Pino log level written to container stdout |

`KAROX_ARIA2_BIN` (`/app/bin/aria2c`), `KAROX_EXTRA_DIR`, and
`KAROX_RENDERER_DIR` are fixed by the official image. Override them only in a
custom image that provides the corresponding artifacts.

### Deprecated `MOTRIX_*` names

Each variable above is also accepted as `MOTRIX_<NAME>` (for example
`MOTRIX_PUBLIC_URL`) so that existing deployments keep starting. Resolution
rules:

- `KAROX_<NAME>` is used when it is set to a non-empty value; otherwise
  `MOTRIX_<NAME>` is used. An empty value counts as unset.
- At startup the Server logs one warning per `MOTRIX_*` variable that is
  supplying a value (`MOTRIX_X is deprecated; use KAROX_X instead`). Only names
  are logged, never values.
- Docker Compose is the exception: the supplied Compose files interpolate only
  `KAROX_*`, so rename variables in your shell, `.env` file, or NAS Project
  environment.

The official image presets `KAROX_DATA_DIR`, `KAROX_TEMP_DIR`,
`KAROX_PLUGIN_DIR`, `KAROX_EXTRA_DIR`, `KAROX_ARIA2_BIN`,
`KAROX_FINALIZE_FS_BIN`, `KAROX_DEFAULT_SAVE_DIR`, `KAROX_ALLOWED_SAVE_DIRS`,
`KAROX_RENDERER_DIR`, and `KAROX_BUILTIN_PLUGIN_DIR` so that a plain
`docker run` works with the `/data` and `/downloads` volumes. Because `KAROX_*`
wins, an older `-e MOTRIX_DEFAULT_SAVE_DIR=/downloads/custom` (or any other
`MOTRIX_*` setting for one of these variables) is **ignored** while the image
still presets the `KAROX_*` form with a different value. The Server logs
`KAROX_X and MOTRIX_X are both set with different values; using KAROX_X`; when
you see it, rename the variable to its `KAROX_*` spelling in your container
configuration.
