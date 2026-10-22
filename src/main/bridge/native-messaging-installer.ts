import { execFile } from 'node:child_process'
import { chmod, lstat, mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import { BRAND } from '@shared/brand'
import writeFileAtomic from 'write-file-atomic'
import type { AppImageNativeHost } from './appimage-native-host'

const execFileAsync = promisify(execFile)

/**
 * Writes Native Messaging host manifest files for Chrome, Edge, Firefox, and
 * (on Linux) unbranded Chromium at OS-specific locations each browser scans.
 *
 * Chromium-family browsers expect `allowed_origins` with full
 * `chrome-extension://<id>/` URLs; Firefox expects a plain `allowed_extensions`
 * ID array. The host binary path is identical across browsers.
 *
 * Two host names are registered:
 *
 * - `app.karox.bridge` is KAROX's own name (the KAROX extension connects to
 *   it) and is always (re)written.
 * - `app.motrix.bridge` is shared with the official Motrix extension and a
 *   side-by-side Motrix install. KAROX claims it only while nobody else holds
 *   it: an existing registration that points at another program is reported
 *   as a conflict and left untouched, and unregister removes only KAROX's own.
 *
 * On macOS/Linux each browser reads a host manifest from its own directory.
 * On Windows discovery is registry-based: we emit the JSON files under
 * KAROX's private `<AppData>\KAROX\bridge\manifests` folder and register a
 * per-browser HKCU key whose default value points at the matching JSON file
 * (Chrome, Edge, and Firefox each use a separate registry hive, e.g.
 * Google\Chrome vs Microsoft\Edge).
 */

export type Platform = 'darwin' | 'linux' | 'win32'

/** Host name shared with the official Motrix extension and a Motrix install. */
export const SHARED_HOST_NAME = 'app.motrix.bridge'
/** KAROX's own host name, used by the KAROX browser extension. */
export const KAROX_HOST_NAME = 'app.karox.bridge'
export type NativeMessagingHostName =
  | typeof SHARED_HOST_NAME
  | typeof KAROX_HOST_NAME
const HOST_NAMES: readonly NativeMessagingHostName[] = [
  SHARED_HOST_NAME,
  KAROX_HOST_NAME,
]

export interface ManifestPaths {
  chrome: string
  firefox: string
  edge?: string
  /**
   * Unbranded Chromium (e.g. Debian/Ubuntu `chromium` packages). Linux only:
   * on Windows Chromium has no stable HKCU vendor key we register, and on
   * macOS the unbranded browser is not a supported target.
   */
  chromium?: string
}

export interface RegistryEntry {
  /** Registry hive; Native Messaging hosts are registered per-user under HKCU. */
  hive: 'HKCU'
  /** Backslash-separated key path under the hive, ending at the host name. */
  keyPath: string
  /** Default-value data: absolute path to the host manifest JSON file. */
  value: string
}

export type RegistryView = '32' | '64'

/** The current state of one registry key's default value. */
export type RegistryValue =
  | { exists: false }
  /** `value` is null when the key exists without a string default value. */
  | { exists: true; value: string | null }

export interface RegistryQuery {
  entry: RegistryEntry
  view: RegistryView
}

const MANIFEST_DESCRIPTIONS: Record<NativeMessagingHostName, string> = {
  [SHARED_HOST_NAME]: 'Motrix browser download bridge',
  [KAROX_HOST_NAME]: `${BRAND.productName} browser download bridge`,
}
const WINDOWS_REGISTRY_VIEWS: RegistryView[] = ['32', '64']
const FLATPAK_COMPANION_BINARY = 'motrix-flatpak-native-host'
// TODO(rebrand): rename together with the `motrix-native-host` binary.
export const DEVELOPMENT_HOST_CONFIG_NAME = 'motrix-native-host.dev.json'
export const MANIFEST_CONFLICT_MESSAGE = 'Native Messaging manifest conflict'
export const REGISTRY_CONFLICT_MESSAGE =
  'Native Messaging registration belongs to another program'

interface ManifestOwnership {
  allowed_extensions?: unknown
  allowed_origins?: unknown
  description?: unknown
  name?: unknown
  path?: unknown
  type?: unknown
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => typeof entry === 'string' && entry.length > 0)
  )
}

function isFlatpakCompanionManifest(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const manifest = value as ManifestOwnership
  if (
    manifest.name === SHARED_HOST_NAME &&
    manifest.description === MANIFEST_DESCRIPTIONS[SHARED_HOST_NAME] &&
    manifest.type === 'stdio' &&
    typeof manifest.path === 'string' &&
    !manifest.path.includes('\0') &&
    posix.isAbsolute(manifest.path) &&
    posix.normalize(manifest.path) === manifest.path &&
    // KAROX's companion installs under `karox/`; a Motrix companion under
    // `motrix/` is another program's registration, not one to defer to.
    manifest.path.endsWith(
      `/karox/native-messaging/${FLATPAK_COMPANION_BINARY}`
    )
  ) {
    const keys = Object.keys(value).sort().join(',')
    const chromiumKeys = 'allowed_origins,description,name,path,type'
    const firefoxKeys = 'allowed_extensions,description,name,path,type'
    return (
      (keys === chromiumKeys &&
        isNonEmptyStringArray(manifest.allowed_origins) &&
        manifest.allowed_origins.every(
          (origin) =>
            origin.startsWith('chrome-extension://') && origin.endsWith('/')
        )) ||
      (keys === firefoxKeys &&
        isNonEmptyStringArray(manifest.allowed_extensions))
    )
  }
  return false
}

function isOwnedManifest(
  value: unknown,
  hostName: NativeMessagingHostName,
  hostBinaryPath: string,
  samePath: (left: string, right: string) => boolean = (left, right) =>
    left === right
): boolean {
  if (typeof value !== 'object' || value === null) return false
  const manifest = value as ManifestOwnership
  return (
    manifest.name === hostName &&
    typeof manifest.path === 'string' &&
    samePath(manifest.path, hostBinaryPath)
  )
}

/** Windows paths compare case-insensitively and with either separator. */
function sameWindowsPath(left: string, right: string): boolean {
  return (
    win32.normalize(left).toLowerCase() === win32.normalize(right).toLowerCase()
  )
}

export function computeManifestPaths(
  platform: Platform,
  home: string,
  windowsRoamingAppData?: string,
  env: NodeJS.ProcessEnv = {},
  hostName: NativeMessagingHostName = SHARED_HOST_NAME
): ManifestPaths {
  const manifestName = `${hostName}.json`
  if (platform === 'darwin') {
    return {
      chrome: `${home}/Library/Application Support/Google/Chrome/NativeMessagingHosts/${manifestName}`,
      firefox: `${home}/Library/Application Support/Mozilla/NativeMessagingHosts/${manifestName}`,
      edge: `${home}/Library/Application Support/Microsoft Edge/NativeMessagingHosts/${manifestName}`,
    }
  }
  if (platform === 'linux') {
    const config =
      env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
        ? env.XDG_CONFIG_HOME
        : `${home}/.config`
    const chromeConfig =
      env.CHROME_CONFIG_HOME && isAbsolute(env.CHROME_CONFIG_HOME)
        ? env.CHROME_CONFIG_HOME
        : config
    return {
      chrome: `${chromeConfig}/google-chrome/NativeMessagingHosts/${manifestName}`,
      chromium: `${chromeConfig}/chromium/NativeMessagingHosts/${manifestName}`,
      firefox: `${home}/.mozilla/native-messaging-hosts/${manifestName}`,
      edge: `${config}/microsoft-edge/NativeMessagingHosts/${manifestName}`,
    }
  }
  // win32: registry-based discovery. Use the resolved Roaming AppData known
  // folder when available because enterprise folder redirection can move it
  // outside the user's home directory. The files live in KAROX's own profile
  // (`BRAND.productName`, as pinned by platform/services.ts), never in the
  // `Motrix` folder a side-by-side Motrix writes its manifests to.
  const roamingAppData = windowsRoamingAppData ?? `${home}/AppData/Roaming`
  const manifestDir = join(
    roamingAppData,
    BRAND.productName,
    'bridge',
    'manifests'
  )
  return {
    chrome: join(manifestDir, `${hostName}.chrome.json`),
    edge: join(manifestDir, `${hostName}.edge.json`),
    firefox: join(manifestDir, `${hostName}.firefox.json`),
  }
}

/**
 * Native Messaging host registry entries to register on Windows. Returns an
 * empty list on macOS/Linux (which use file-based discovery). Each entry's
 * default value points at the host manifest JSON the installer writes, so the
 * Chrome and Edge keys resolve to their own files independently — Edge does not
 * read Chrome's registry key reliably (only the first key found is honoured).
 */
export function computeRegistryEntries(
  platform: Platform,
  paths: ManifestPaths,
  hostName: NativeMessagingHostName = SHARED_HOST_NAME
): RegistryEntry[] {
  if (platform !== 'win32') return []
  // Chrome, Firefox, and Edge each discover the host through their own HKCU
  // key; only the vendor segment and the target JSON file differ per browser.
  const hosts: Array<[vendor: string, manifest: string | undefined]> = [
    ['Google\\Chrome', paths.chrome],
    ['Mozilla', paths.firefox],
    ['Microsoft\\Edge', paths.edge],
  ]
  return hosts.flatMap(([vendor, manifest]): RegistryEntry[] =>
    manifest
      ? [
          {
            hive: 'HKCU',
            keyPath: `SOFTWARE\\${vendor}\\NativeMessagingHosts\\${hostName}`,
            value: manifest,
          },
        ]
      : []
  )
}

/**
 * Default registry writer: sets the key's default value via `reg.exe add`.
 * Injectable through InstallerOptions.registryWriter so tests can record
 * entries without touching the real registry.
 */
async function regAddDefaultValue(
  entry: RegistryEntry,
  view: RegistryView
): Promise<void> {
  await execFileAsync('reg', [
    'add',
    `${entry.hive}\\${entry.keyPath}`,
    '/ve',
    '/t',
    'REG_SZ',
    '/d',
    entry.value,
    '/f',
    `/reg:${view}`,
  ])
}

function quotePowerShellLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function powerShellRegistryView(view: RegistryView): string {
  return view === '32' ? 'Registry32' : 'Registry64'
}

async function runPowerShell(script: string): Promise<string> {
  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ])
  return String(stdout)
}

/**
 * Deletes a Native Messaging registry key through the .NET registry API.
 * DeleteSubKeyTree(..., false) is idempotent for a missing key while access
 * and other real failures remain terminating PowerShell errors.
 */
async function regDeleteKey(
  entry: RegistryEntry,
  view: RegistryView
): Promise<void> {
  const keyPath = quotePowerShellLiteral(entry.keyPath)
  await runPowerShell(
    [
      "$ErrorActionPreference = 'Stop'",
      `$baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser, [Microsoft.Win32.RegistryView]::${powerShellRegistryView(view)})`,
      'try {',
      `  $baseKey.DeleteSubKeyTree(${keyPath}, $false)`,
      '} finally {',
      '  $baseKey.Dispose()',
      '}',
    ].join('\n')
  )
}

/**
 * Reads the default value of every queried key in one PowerShell process.
 * The comma-separated results are `-` (no key), `?` (key without a string
 * default value), or `+` followed by the UTF-8 value in base64, so console
 * code pages cannot corrupt a non-ASCII path. Access and other failures
 * reject the whole read.
 */
async function regReadDefaultValues(
  queries: readonly RegistryQuery[]
): Promise<RegistryValue[]> {
  if (queries.length === 0) return []
  // `<view>|<key path>` strings split at the first `|` (the view never holds
  // one); a flat string array avoids PowerShell unrolling a nested array.
  const items = queries
    .map(({ entry, view }) =>
      quotePowerShellLiteral(`${powerShellRegistryView(view)}|${entry.keyPath}`)
    )
    .join(',\n  ')
  const stdout = await runPowerShell(
    [
      "$ErrorActionPreference = 'Stop'",
      `$queries = @(\n  ${items}\n)`,
      '$lines = foreach ($query in $queries) {',
      "  $parts = $query.Split([char]'|', 2)",
      '  $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser, [Microsoft.Win32.RegistryView]($parts[0]))',
      '  try {',
      '    $key = $baseKey.OpenSubKey($parts[1])',
      "    if ($null -eq $key) { '-' } else {",
      '      try {',
      "        $value = $key.GetValue('', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
      "        if ($value -is [string]) { '+' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($value)) } else { '?' }",
      '      } finally { $key.Dispose() }',
      '    }',
      '  } finally { $baseKey.Dispose() }',
      '}',
      "[Console]::Out.Write(($lines -join ','))",
    ].join('\n')
  )
  const results = stdout.trim().split(',')
  if (results.length !== queries.length) {
    throw new Error('Unexpected Native Messaging registry read result')
  }
  return results.map((line): RegistryValue => {
    if (line === '-') return { exists: false }
    if (line === '?') return { exists: true, value: null }
    if (line.startsWith('+')) {
      return {
        exists: true,
        value: Buffer.from(line.slice(1), 'base64').toString('utf8'),
      }
    }
    throw new Error('Unexpected Native Messaging registry read result')
  })
}

export interface InstallerOptions {
  appImage?: AppImageNativeHost | null
  env?: NodeJS.ProcessEnv
  /** Absolute path to the Native Messaging host executable. */
  hostBinaryPath: string
  /**
   * Root used when resolving manifest output locations. In production this is
   * `os.homedir()`; tests inject a temp dir to avoid touching the real home.
   */
  manifestRoot: string
  platform: Platform
  /**
   * Resolved Windows Roaming AppData known folder. Production passes
   * `app.getPath('appData')`; tests may inject a redirected location.
   */
  windowsRoamingAppData?: string
  /**
   * Writes one Windows registry entry and view. Defaults to `reg.exe`; tests
   * inject a recorder to avoid touching the registry. Only invoked on win32.
   */
  registryWriter?: (entry: RegistryEntry, view: RegistryView) => Promise<void>
  /**
   * Deletes one Windows registry entry and view. Defaults to the PowerShell
   * .NET registry API; tests inject a recorder to avoid touching the registry.
   */
  registryDeleter?: (entry: RegistryEntry, view: RegistryView) => Promise<void>
  /**
   * Reads the current default value of each shared-host key and view before
   * KAROX writes or deletes it. Defaults to one PowerShell .NET registry read;
   * tests inject a fake registry. Only invoked on win32.
   */
  registryReader?: (
    queries: readonly RegistryQuery[]
  ) => Promise<RegistryValue[]>
  /**
   * Whether KAROX owns the host browser manifests. Flatpak uses `external`:
   * `/app` is not executable by a host browser, and a separate host-side
   * companion must own both the launcher and manifests.
   */
  registrationMode?: 'managed' | 'external'
  /**
   * Development-only bridge directory selected by Electron. When present,
   * sync writes an owner-only sidecar beside the development host executable
   * so a browser-spawned host resolves the same isolated user-data profile.
   */
  developmentBridgeDataDir?: string
}

export interface SyncArgs {
  /** Chromium-family extension IDs (Chrome / Edge). */
  chromium: string[]
  /** Firefox extension IDs (typically `name@vendor` form). */
  firefox: string[]
}

export interface NativeMessagingRegistrationFailure {
  host: NativeMessagingHostName
  browser: keyof ManifestPaths
  path: string
  operation: 'manifest' | 'registry'
  registryView?: RegistryView
  error: unknown
}

export interface NativeMessagingSyncResult {
  failures: NativeMessagingRegistrationFailure[]
}

interface ChromiumManifest {
  name: NativeMessagingHostName
  description: string
  path: string
  type: 'stdio'
  allowed_origins: string[]
}

interface FirefoxManifest {
  name: NativeMessagingHostName
  description: string
  path: string
  type: 'stdio'
  allowed_extensions: string[]
}

type SharedRegistration =
  | { state: 'claimable' }
  | { state: 'foreign' }
  | { state: 'unreadable'; error: unknown }

const BROWSERS = ['chrome', 'chromium', 'edge', 'firefox'] as const

function registryQueryKey(entry: RegistryEntry, view: RegistryView): string {
  return `${view}:${entry.keyPath}`
}

export class NativeMessagingInstaller {
  constructor(private readonly opts: InstallerOptions) {}

  get preserveOnStartupFailure(): boolean {
    return this.opts.appImage != null
  }

  async syncManifests(args: SyncArgs): Promise<NativeMessagingSyncResult> {
    if (this.opts.appImage) {
      // TODO(rebrand): the AppImage receipt format (at most four manifests)
      // carries only the shared host; register `app.karox.bridge` there too.
      await this.opts.appImage.sync(args)
      return { failures: [] }
    }
    if (this.opts.registrationMode === 'external') return { failures: [] }

    await this.writeDevelopmentHostConfig()

    const failures: NativeMessagingRegistrationFailure[] = []
    const writeRegistry = this.opts.registryWriter ?? regAddDefaultValue
    const hosts = HOST_NAMES.map((host) => {
      const paths = this.manifestPaths(host)
      return {
        host,
        paths,
        registryEntries: computeRegistryEntries(
          this.opts.platform,
          paths,
          host
        ),
      }
    })
    const shared = await this.inspectSharedRegistrations(
      hosts.find(({ host }) => host === SHARED_HOST_NAME)?.registryEntries ?? []
    )

    // Each browser and host owns an independent registration. A denied
    // directory or conflicting manifest must not disable the others or the
    // bridge.
    for (const browser of BROWSERS) {
      for (const { host, paths, registryEntries } of hosts) {
        const path = paths[browser]
        if (!path) continue
        try {
          await this.writeJson(path, this.manifest(host, browser, args))
        } catch (error) {
          failures.push({ host, browser, path, operation: 'manifest', error })
          // Never advertise a manifest that this attempt could not update.
          continue
        }
        for (const entry of registryEntries.filter(
          (item) => item.value === path
        )) {
          // Both registry views are independent, too. A failed 32-bit update
          // must not prevent the 64-bit view or later browsers from updating.
          for (const registryView of WINDOWS_REGISTRY_VIEWS) {
            const failure = (error: unknown) =>
              failures.push({
                host,
                browser,
                path: `${entry.hive}\\${entry.keyPath}`,
                operation: 'registry',
                registryView,
                error,
              })
            if (host === SHARED_HOST_NAME) {
              const registration = shared.get(
                registryQueryKey(entry, registryView)
              )
              if (registration?.state === 'foreign') {
                // A side-by-side Motrix (or another program) holds the shared
                // name; overwriting it would hijack that app's extension.
                failure(new Error(REGISTRY_CONFLICT_MESSAGE))
                continue
              }
              if (registration?.state === 'unreadable') {
                failure(registration.error)
                continue
              }
            }
            try {
              await writeRegistry(entry, registryView)
            } catch (error) {
              failure(error)
            }
          }
        }
      }
    }
    return { failures }
  }

  async unregister(): Promise<void> {
    if (this.opts.appImage) return this.opts.appImage.suspend()
    if (this.opts.registrationMode === 'external') return

    const deleteRegistry = this.opts.registryDeleter ?? regDeleteKey
    const errors: unknown[] = []
    const removals: Promise<void>[] = []
    for (const host of HOST_NAMES) {
      const paths = this.manifestPaths(host)
      const registryEntries = computeRegistryEntries(
        this.opts.platform,
        paths,
        host
      )
      const deletable: RegistryQuery[] = []
      if (host === SHARED_HOST_NAME) {
        // Delete only the shared keys that still name KAROX's registration;
        // a side-by-side Motrix may have reclaimed them since.
        const shared = await this.inspectSharedRegistrations(registryEntries)
        for (const entry of registryEntries) {
          for (const view of WINDOWS_REGISTRY_VIEWS) {
            const registration = shared.get(registryQueryKey(entry, view))
            if (registration?.state === 'claimable') {
              deletable.push({ entry, view })
            } else if (registration?.state === 'unreadable') {
              errors.push(registration.error)
            }
          }
        }
      } else {
        for (const entry of registryEntries) {
          for (const view of WINDOWS_REGISTRY_VIEWS) {
            deletable.push({ entry, view })
          }
        }
      }
      removals.push(
        ...deletable.map(({ entry, view }) => deleteRegistry(entry, view)),
        ...[paths.chrome, paths.chromium, paths.edge, paths.firefox]
          .filter((filePath): filePath is string => filePath !== undefined)
          .map((filePath) => this.removeOwnedManifest(filePath, host))
      )
    }
    // Drain every removal before reporting failures so disable/re-enable
    // cannot race a removal left running by a rejected Promise.all.
    const results = await Promise.allSettled([
      ...removals,
      this.removeDevelopmentHostConfig(),
    ])
    errors.push(
      ...results.flatMap((result) =>
        result.status === 'rejected' ? [result.reason] : []
      )
    )
    if (errors.length > 0) {
      throw new AggregateError(errors, 'Native Messaging cleanup failed')
    }
  }

  private manifestPaths(host: NativeMessagingHostName): ManifestPaths {
    return computeManifestPaths(
      this.opts.platform,
      this.opts.manifestRoot,
      this.opts.windowsRoamingAppData,
      this.opts.env,
      host
    )
  }

  private manifest(
    host: NativeMessagingHostName,
    browser: (typeof BROWSERS)[number],
    args: SyncArgs
  ): ChromiumManifest | FirefoxManifest {
    const common = {
      name: host,
      description: MANIFEST_DESCRIPTIONS[host],
      path: this.opts.hostBinaryPath,
      type: 'stdio' as const,
    }
    return browser === 'firefox'
      ? { ...common, allowed_extensions: args.firefox }
      : {
          ...common,
          allowed_origins: args.chromium.map(
            (id) => `chrome-extension://${id}/`
          ),
        }
  }

  /**
   * Classifies each shared-host Windows registration. A key is claimable when
   * it is absent, names KAROX's own manifest, or names a manifest whose host
   * is this KAROX executable (an earlier KAROX build registered from the
   * Motrix folder). Anything else belongs to another program.
   */
  private async inspectSharedRegistrations(
    entries: readonly RegistryEntry[]
  ): Promise<Map<string, SharedRegistration>> {
    const registrations = new Map<string, SharedRegistration>()
    if (this.opts.platform !== 'win32' || entries.length === 0) {
      return registrations
    }
    const queries = entries.flatMap((entry) =>
      WINDOWS_REGISTRY_VIEWS.map((view) => ({ entry, view }))
    )
    let values: RegistryValue[]
    try {
      values = await (this.opts.registryReader ?? regReadDefaultValues)(queries)
      if (values.length !== queries.length) {
        throw new Error('Unexpected Native Messaging registry read result')
      }
    } catch (error) {
      for (const { entry, view } of queries) {
        registrations.set(registryQueryKey(entry, view), {
          state: 'unreadable',
          error,
        })
      }
      return registrations
    }
    for (const [index, { entry, view }] of queries.entries()) {
      registrations.set(
        registryQueryKey(entry, view),
        await this.classifySharedRegistration(entry, values[index])
      )
    }
    return registrations
  }

  private async classifySharedRegistration(
    entry: RegistryEntry,
    current: RegistryValue
  ): Promise<SharedRegistration> {
    if (!current.exists) return { state: 'claimable' }
    if (current.value === null) return { state: 'foreign' }
    if (sameWindowsPath(current.value, entry.value)) {
      return { state: 'claimable' }
    }
    if (!win32.isAbsolute(current.value)) return { state: 'foreign' }
    // Reading another program's manifest is safe; KAROX never rewrites it.
    const referenced = await this.readManifest(current.value)
    return isOwnedManifest(
      referenced,
      SHARED_HOST_NAME,
      this.opts.hostBinaryPath,
      sameWindowsPath
    )
      ? { state: 'claimable' }
      : { state: 'foreign' }
  }

  private developmentHostConfigPath(): string | null {
    return this.opts.developmentBridgeDataDir
      ? join(dirname(this.opts.hostBinaryPath), DEVELOPMENT_HOST_CONFIG_NAME)
      : null
  }

  private async writeDevelopmentHostConfig(): Promise<void> {
    const filePath = this.developmentHostConfigPath()
    if (!filePath) return

    await mkdir(dirname(filePath), { recursive: true })
    await writeFileAtomic(
      filePath,
      JSON.stringify({
        bridgeDataDir: this.opts.developmentBridgeDataDir,
      }),
      { mode: 0o600 }
    )
    if (this.opts.platform !== 'win32') {
      await chmod(filePath, 0o600)
    }
  }

  private async removeDevelopmentHostConfig(): Promise<void> {
    const filePath = this.developmentHostConfigPath()
    if (filePath) await rm(filePath, { force: true })
  }

  private async writeJson(
    filePath: string,
    manifest: ChromiumManifest | FirefoxManifest
  ): Promise<void> {
    // The shared name's browser-wide manifest file may belong to a
    // side-by-side Motrix (or its Flatpak companion). Windows keeps its files
    // in KAROX's own folder and guards the registry key instead.
    if (manifest.name === SHARED_HOST_NAME && this.opts.platform !== 'win32') {
      try {
        const stat = await lstat(filePath)
        if (!stat.isFile() || stat.isSymbolicLink())
          throw new Error(MANIFEST_CONFLICT_MESSAGE)
        const existing = await this.readManifest(filePath)
        if (isFlatpakCompanionManifest(existing)) return
        if (!isOwnedManifest(existing, manifest.name, this.opts.hostBinaryPath))
          throw new Error(MANIFEST_CONFLICT_MESSAGE)
      } catch (error) {
        if (
          !(
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'ENOENT'
          )
        )
          throw error
      }
    }
    await mkdir(dirname(filePath), { recursive: true })
    await writeFileAtomic(filePath, JSON.stringify(manifest, null, 2), {
      mode: 0o600,
    })
  }

  private async removeOwnedManifest(
    filePath: string,
    host: NativeMessagingHostName
  ): Promise<void> {
    if (this.opts.platform === 'win32') {
      // KAROX's private manifests folder; nothing else writes these files.
      await rm(filePath, { force: true })
      return
    }
    try {
      if (!(await lstat(filePath)).isFile()) return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    const manifest = await this.readManifest(filePath)
    if (isOwnedManifest(manifest, host, this.opts.hostBinaryPath)) {
      await rm(filePath, { force: true })
    }
  }

  private async readManifest(filePath: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(filePath, 'utf-8'))
    } catch {
      // Missing, malformed, or unreadable files are never treated as owned:
      // unregister keeps them and sync reports a conflict.
      return null
    }
  }
}
