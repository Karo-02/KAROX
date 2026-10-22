import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeManifestPaths,
  computeRegistryEntries,
  DEVELOPMENT_HOST_CONFIG_NAME,
  KAROX_HOST_NAME,
  MANIFEST_CONFLICT_MESSAGE,
  NativeMessagingInstaller,
  REGISTRY_CONFLICT_MESSAGE,
  type RegistryEntry,
  type RegistryQuery,
  type RegistryValue,
  type RegistryView,
  SHARED_HOST_NAME,
} from './native-messaging-installer'

const IDS = {
  chromium: ['lggbokfckofcgjndaboioakcmincinpo'],
  firefox: ['motrix-extension@motrix.app'],
}

/** In-memory HKCU keyed by `<view>:<key path>`, standing in for reg/PowerShell. */
function fakeRegistry(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  const key = (entry: RegistryEntry, view: RegistryView) =>
    `${view}:${entry.keyPath}`
  return {
    values,
    registryReader: vi.fn(
      async (queries: readonly RegistryQuery[]): Promise<RegistryValue[]> =>
        queries.map(({ entry, view }) => {
          const value = values.get(key(entry, view))
          return value === undefined
            ? { exists: false }
            : { exists: true, value }
        })
    ),
    registryWriter: vi.fn(async (entry: RegistryEntry, view: RegistryView) => {
      values.set(key(entry, view), entry.value)
    }),
    registryDeleter: vi.fn(async (entry: RegistryEntry, view: RegistryView) => {
      values.delete(key(entry, view))
    }),
  }
}

describe('computeManifestPaths', () => {
  it('returns correct macOS Chrome path', () => {
    const paths = computeManifestPaths('darwin', '/Users/me')
    expect(paths.chrome).toContain(
      '/Users/me/Library/Application Support/Google/Chrome/NativeMessagingHosts/app.motrix.bridge.json'
    )
    expect(paths.firefox).toContain(
      '/Users/me/Library/Application Support/Mozilla/NativeMessagingHosts/app.motrix.bridge.json'
    )
    expect(paths.chromium).toBeUndefined()
  })

  it('returns correct Linux paths', () => {
    const paths = computeManifestPaths('linux', '/home/me')
    expect(paths.chrome).toContain(
      '/home/me/.config/google-chrome/NativeMessagingHosts/app.motrix.bridge.json'
    )
    expect(paths.chromium).toContain(
      '/home/me/.config/chromium/NativeMessagingHosts/app.motrix.bridge.json'
    )
    expect(paths.firefox).toContain(
      '/home/me/.mozilla/native-messaging-hosts/app.motrix.bridge.json'
    )
  })

  it('names the KAROX host manifests after app.karox.bridge', () => {
    expect(
      computeManifestPaths('linux', '/home/me', undefined, {}, KAROX_HOST_NAME)
        .firefox
    ).toBe('/home/me/.mozilla/native-messaging-hosts/app.karox.bridge.json')
    expect(
      computeManifestPaths(
        'darwin',
        '/Users/me',
        undefined,
        {},
        KAROX_HOST_NAME
      ).chrome
    ).toBe(
      '/Users/me/Library/Application Support/Google/Chrome/NativeMessagingHosts/app.karox.bridge.json'
    )
  })
})

describe('NativeMessagingInstaller.syncManifests', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'motrix-nm-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('writes Chrome manifest with correct allowed_origins', async () => {
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/path/to/motrix-bridge-host',
      manifestRoot: dir,
      platform: 'darwin',
    })
    await installer.syncManifests(IDS)
    const chromeContent = JSON.parse(
      await readFile(
        join(
          dir,
          'Library/Application Support/Google/Chrome/NativeMessagingHosts/app.motrix.bridge.json'
        ),
        'utf-8'
      )
    )
    expect(chromeContent.name).toBe('app.motrix.bridge')
    expect(chromeContent.path).toBe('/path/to/motrix-bridge-host')
    expect(chromeContent.allowed_origins).toContain(
      'chrome-extension://lggbokfckofcgjndaboioakcmincinpo/'
    )
  })

  it.each(['darwin', 'linux'] as const)(
    'registers the KAROX host name beside the shared one on %s',
    async (platform) => {
      const hostBinaryPath = '/opt/KAROX/resources/bin/motrix-native-host'
      const installer = new NativeMessagingInstaller({
        hostBinaryPath,
        manifestRoot: dir,
        platform,
      })
      expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })

      const paths = computeManifestPaths(
        platform,
        dir,
        undefined,
        {},
        KAROX_HOST_NAME
      )
      expect(JSON.parse(await readFile(paths.chrome, 'utf-8'))).toEqual({
        name: 'app.karox.bridge',
        description: 'KAROX browser download bridge',
        path: hostBinaryPath,
        type: 'stdio',
        allowed_origins: [
          'chrome-extension://lggbokfckofcgjndaboioakcmincinpo/',
        ],
      })
      expect(
        JSON.parse(await readFile(paths.firefox, 'utf-8')).allowed_extensions
      ).toEqual(['motrix-extension@motrix.app'])

      await installer.unregister()
      for (const path of Object.values(paths)) {
        await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
      }
    }
  )

  it("binds a development host to Electron's selected bridge directory", async () => {
    const hostBinaryPath = join(dir, 'native-host', 'motrix-native-host')
    const developmentBridgeDataDir = join(dir, 'KAROX-dev', 'bridge')
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'darwin',
      developmentBridgeDataDir,
    })

    await installer.syncManifests(IDS)

    const configPath = join(
      dirname(hostBinaryPath),
      DEVELOPMENT_HOST_CONFIG_NAME
    )
    expect(JSON.parse(await readFile(configPath, 'utf-8'))).toEqual({
      bridgeDataDir: developmentBridgeDataDir,
    })
    if (process.platform !== 'win32') {
      expect((await stat(configPath)).mode & 0o777).toBe(0o600)
    }

    await installer.unregister()
    await expect(readFile(configPath, 'utf-8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('writes the chromium-family manifest to the Debian Chromium path on Linux', async () => {
    const hostBinaryPath = '/opt/KAROX/resources/bin/motrix-native-host'
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'linux',
    })
    await installer.syncManifests(IDS)
    const chromium = JSON.parse(
      await readFile(
        join(
          dir,
          '.config/chromium/NativeMessagingHosts/app.motrix.bridge.json'
        ),
        'utf-8'
      )
    )
    expect(chromium.name).toBe('app.motrix.bridge')
    expect(chromium.path).toBe(hostBinaryPath)
    expect(chromium.allowed_origins).toEqual([
      'chrome-extension://lggbokfckofcgjndaboioakcmincinpo/',
    ])
  })

  it('writes Firefox manifest with allowed_extensions', async () => {
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/path/to/motrix-bridge-host',
      manifestRoot: dir,
      platform: 'darwin',
    })
    await installer.syncManifests({
      chromium: [],
      firefox: ['motrix-extension@motrix.app'],
    })
    const ff = JSON.parse(
      await readFile(
        join(
          dir,
          'Library/Application Support/Mozilla/NativeMessagingHosts/app.motrix.bridge.json'
        ),
        'utf-8'
      )
    )
    expect(ff.allowed_extensions).toEqual(['motrix-extension@motrix.app'])
  })

  it('leaves host-side manifests to an external Flatpak companion', async () => {
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/app/bin/motrix-native-host',
      manifestRoot: dir,
      platform: 'linux',
      registrationMode: 'external',
    })
    const paths = computeManifestPaths('linux', dir)
    const chromiumSentinel = Buffer.from('companion-owned-chromium')
    const firefoxSentinel = Buffer.from('companion-owned-firefox')
    await mkdir(dirname(paths.chrome), { recursive: true })
    await mkdir(dirname(paths.firefox), { recursive: true })
    await writeFile(paths.chrome, chromiumSentinel)
    await writeFile(paths.firefox, firefoxSentinel)

    await installer.syncManifests(IDS)
    await installer.unregister()

    expect(await readFile(paths.chrome)).toEqual(chromiumSentinel)
    expect(await readFile(paths.firefox)).toEqual(firefoxSentinel)
  })

  it('does not replace manifests owned by an installed Flatpak companion', async () => {
    const paths = computeManifestPaths('linux', dir)
    const flatpakManifest = {
      name: 'app.motrix.bridge',
      description: 'Motrix browser download bridge',
      path: `${dir}/.local/share/karox/native-messaging/motrix-flatpak-native-host`,
      type: 'stdio',
      allowed_origins: ['chrome-extension://lggbokfckofcgjndaboioakcmincinpo/'],
    }
    await mkdir(dirname(paths.chrome), { recursive: true })
    await writeFile(paths.chrome, JSON.stringify(flatpakManifest))

    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/opt/KAROX/resources/bin/motrix-native-host',
      manifestRoot: dir,
      platform: 'linux',
    })
    await installer.syncManifests({
      chromium: ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
      firefox: ['motrix-extension@motrix.app'],
    })

    expect(JSON.parse(await readFile(paths.chrome, 'utf-8'))).toEqual(
      flatpakManifest
    )
    await installer.unregister()
    expect(JSON.parse(await readFile(paths.chrome, 'utf-8'))).toEqual(
      flatpakManifest
    )
  })

  it('treats a side-by-side Motrix Flatpak companion as a conflict', async () => {
    const paths = computeManifestPaths('linux', dir)
    const motrixCompanion = JSON.stringify({
      name: 'app.motrix.bridge',
      description: 'Motrix browser download bridge',
      path: `${dir}/.local/share/motrix/native-messaging/motrix-flatpak-native-host`,
      type: 'stdio',
      allowed_origins: ['chrome-extension://lggbokfckofcgjndaboioakcmincinpo/'],
    })
    await mkdir(dirname(paths.chrome), { recursive: true })
    await writeFile(paths.chrome, motrixCompanion)

    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/opt/KAROX/resources/bin/motrix-native-host',
      manifestRoot: dir,
      platform: 'linux',
    })
    const result = await installer.syncManifests(IDS)

    expect(result.failures).toEqual([
      {
        host: SHARED_HOST_NAME,
        browser: 'chrome',
        path: paths.chrome,
        operation: 'manifest',
        error: new Error(MANIFEST_CONFLICT_MESSAGE),
      },
    ])
    expect(await readFile(paths.chrome, 'utf-8')).toBe(motrixCompanion)
    await installer.unregister()
    expect(await readFile(paths.chrome, 'utf-8')).toBe(motrixCompanion)
  })

  it.each(['darwin', 'linux'] as const)(
    'never overwrites or removes a side-by-side Motrix registration on %s',
    async (platform) => {
      const shared = computeManifestPaths(platform, dir)
      const karox = computeManifestPaths(
        platform,
        dir,
        undefined,
        {},
        KAROX_HOST_NAME
      )
      const motrixManifest = JSON.stringify({
        name: 'app.motrix.bridge',
        description: 'Motrix browser download bridge',
        path: '/Applications/Motrix.app/Contents/Resources/bin/motrix-native-host',
        type: 'stdio',
        allowed_origins: [
          'chrome-extension://lggbokfckofcgjndaboioakcmincinpo/',
        ],
      })
      await mkdir(dirname(shared.chrome), { recursive: true })
      await writeFile(shared.chrome, motrixManifest)

      const hostBinaryPath = '/Applications/KAROX.app/Contents/bin/host'
      const installer = new NativeMessagingInstaller({
        hostBinaryPath,
        manifestRoot: dir,
        platform,
      })
      const result = await installer.syncManifests(IDS)

      expect(result.failures).toEqual([
        {
          host: SHARED_HOST_NAME,
          browser: 'chrome',
          path: shared.chrome,
          operation: 'manifest',
          error: new Error(MANIFEST_CONFLICT_MESSAGE),
        },
      ])
      expect(await readFile(shared.chrome, 'utf-8')).toBe(motrixManifest)
      // KAROX's own name is registered regardless of the shared conflict.
      expect(JSON.parse(await readFile(karox.chrome, 'utf-8')).path).toBe(
        hostBinaryPath
      )

      await installer.unregister()
      expect(await readFile(shared.chrome, 'utf-8')).toBe(motrixManifest)
    }
  )

  it('always rewrites its own app.karox.bridge manifest', async () => {
    const karox = computeManifestPaths(
      'darwin',
      dir,
      undefined,
      {},
      KAROX_HOST_NAME
    )
    await mkdir(dirname(karox.chrome), { recursive: true })
    await writeFile(
      karox.chrome,
      JSON.stringify({ name: 'app.karox.bridge', path: '/old/karox/host' })
    )
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/new/karox/host',
      manifestRoot: dir,
      platform: 'darwin',
    })
    expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })
    expect(JSON.parse(await readFile(karox.chrome, 'utf-8')).path).toBe(
      '/new/karox/host'
    )
  })

  it('preserves an unowned file that only resembles a companion manifest', async () => {
    const paths = computeManifestPaths('linux', dir)
    await mkdir(dirname(paths.chrome), { recursive: true })
    await writeFile(
      paths.chrome,
      JSON.stringify({
        name: 'app.motrix.bridge',
        path: '/tmp/motrix-flatpak-native-host',
      })
    )

    const hostBinaryPath = '/opt/KAROX/resources/bin/motrix-native-host'
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'linux',
    })
    const result = await installer.syncManifests(IDS)
    expect(result.failures).toEqual([
      {
        host: SHARED_HOST_NAME,
        browser: 'chrome',
        path: paths.chrome,
        operation: 'manifest',
        error: expect.any(Error),
      },
    ])
    expect(result.failures[0]?.error).toMatchObject({
      message: MANIFEST_CONFLICT_MESSAGE,
    })
    expect(JSON.parse(await readFile(paths.firefox, 'utf-8')).path).toBe(
      hostBinaryPath
    )

    expect(JSON.parse(await readFile(paths.chrome, 'utf-8')).path).toBe(
      '/tmp/motrix-flatpak-native-host'
    )
  })

  it('unregisters only manifests that still point to its own host', async () => {
    const paths = computeManifestPaths('linux', dir)
    const hostBinaryPath = '/opt/KAROX/resources/bin/motrix-native-host'
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'linux',
    })
    await installer.syncManifests(IDS)

    const replacement = {
      name: 'app.motrix.bridge',
      path: `${dir}/.local/share/karox/native-messaging/motrix-flatpak-native-host`,
    }
    await writeFile(paths.chrome, JSON.stringify(replacement))
    await installer.unregister()

    expect(JSON.parse(await readFile(paths.chrome, 'utf-8'))).toEqual(
      replacement
    )
    await expect(readFile(paths.chromium!, 'utf-8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
    await expect(readFile(paths.firefox, 'utf-8')).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it.each(['chrome', 'edge', 'firefox'] as const)(
    'continues after a blocked %s directory and repairs it on retry',
    async (browser) => {
      const paths = computeManifestPaths('darwin', dir)
      const karox = computeManifestPaths(
        'darwin',
        dir,
        undefined,
        {},
        KAROX_HOST_NAME
      )
      const blocked = dirname(paths[browser]!)
      await mkdir(dirname(blocked), { recursive: true })
      await writeFile(blocked, 'not a directory')
      const installer = new NativeMessagingInstaller({
        hostBinaryPath: '/path/to/native-host',
        manifestRoot: dir,
        platform: 'darwin',
      })
      const result = await installer.syncManifests(IDS)
      expect(result.failures).toEqual([
        {
          host: SHARED_HOST_NAME,
          browser,
          path: paths[browser],
          operation: 'manifest',
          error: expect.any(Error),
        },
        {
          host: KAROX_HOST_NAME,
          browser,
          path: karox[browser],
          operation: 'manifest',
          error: expect.any(Error),
        },
      ])
      for (const [other, path] of Object.entries(paths)) {
        if (other !== browser)
          expect(JSON.parse(await readFile(path, 'utf-8')).name).toBe(
            'app.motrix.bridge'
          )
      }
      expect(await readFile(blocked, 'utf-8')).toBe('not a directory')
      await rm(blocked)
      expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })
      expect(JSON.parse(await readFile(paths[browser]!, 'utf-8')).name).toBe(
        'app.motrix.bridge'
      )
      expect(JSON.parse(await readFile(karox[browser]!, 'utf-8')).name).toBe(
        'app.karox.bridge'
      )
    }
  )

  it('reports every blocked browser when all target directories fail', async () => {
    const paths = computeManifestPaths('darwin', dir)
    for (const path of Object.values(paths)) {
      await mkdir(dirname(dirname(path)), { recursive: true })
      await writeFile(dirname(path), 'blocked')
    }
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/path/to/native-host',
      manifestRoot: dir,
      platform: 'darwin',
    })
    const result = await installer.syncManifests({ chromium: [], firefox: [] })
    expect(
      result.failures.map((failure) => `${failure.browser}:${failure.host}`)
    ).toEqual([
      'chrome:app.motrix.bridge',
      'chrome:app.karox.bridge',
      'edge:app.motrix.bridge',
      'edge:app.karox.bridge',
      'firefox:app.motrix.bridge',
      'firefox:app.karox.bridge',
    ])
  })

  it('continues after an atomic manifest write fails', async () => {
    const paths = computeManifestPaths('darwin', dir)
    await mkdir(paths.edge!, { recursive: true })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/path/to/native-host',
      manifestRoot: dir,
      platform: 'darwin',
    })
    const result = await installer.syncManifests({ chromium: [], firefox: [] })
    expect(result.failures).toEqual([
      {
        host: SHARED_HOST_NAME,
        browser: 'edge',
        path: paths.edge,
        operation: 'manifest',
        error: expect.any(Error),
      },
    ])
    expect((await stat(paths.edge!)).isDirectory()).toBe(true)
    expect(JSON.parse(await readFile(paths.firefox, 'utf-8')).name).toBe(
      'app.motrix.bridge'
    )
  })
})

describe('computeManifestPaths (win32)', () => {
  it('returns JSON paths in the KAROX profile, never the Motrix folder', () => {
    const paths = computeManifestPaths('win32', 'C:/Users/me')
    expect(paths).toEqual({
      chrome: join(
        'C:/Users/me/AppData/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.chrome.json'
      ),
      edge: join(
        'C:/Users/me/AppData/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.edge.json'
      ),
      firefox: join(
        'C:/Users/me/AppData/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.firefox.json'
      ),
    })
    for (const path of Object.values(paths)) {
      expect(path).not.toMatch(/Motrix[\\/]bridge/u)
    }
  })

  it('names the KAROX host files separately in the same folder', () => {
    const paths = computeManifestPaths(
      'win32',
      'C:/Users/me',
      undefined,
      {},
      KAROX_HOST_NAME
    )
    expect(paths.chrome).toBe(
      join(
        'C:/Users/me/AppData/Roaming/KAROX/bridge/manifests',
        'app.karox.bridge.chrome.json'
      )
    )
  })

  it('uses the resolved Roaming AppData folder when it is redirected', () => {
    const paths = computeManifestPaths(
      'win32',
      'C:/Users/me',
      'Z:/Profiles/me/Roaming'
    )

    expect(paths.chrome).toBe(
      join(
        'Z:/Profiles/me/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.chrome.json'
      )
    )
    expect(paths.edge).toBe(
      join(
        'Z:/Profiles/me/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.edge.json'
      )
    )
    expect(paths.firefox).toBe(
      join(
        'Z:/Profiles/me/Roaming/KAROX/bridge/manifests',
        'app.motrix.bridge.firefox.json'
      )
    )
  })
})

describe('computeRegistryEntries', () => {
  it('returns no entries on non-Windows platforms', () => {
    const paths = computeManifestPaths('darwin', '/Users/me')
    expect(computeRegistryEntries('darwin', paths)).toEqual([])
    expect(
      computeRegistryEntries('linux', computeManifestPaths('linux', '/home/me'))
    ).toEqual([])
  })

  it('registers Chrome and Edge under their own HKCU keys pointing at the JSON files', () => {
    const paths = computeManifestPaths('win32', 'C:/Users/me')
    const entries = computeRegistryEntries('win32', paths)

    expect(entries).toContainEqual({
      hive: 'HKCU',
      keyPath:
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.motrix.bridge',
      value: paths.chrome,
    })
    expect(entries).toContainEqual({
      hive: 'HKCU',
      keyPath:
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.motrix.bridge',
      value: paths.edge,
    })
  })

  it('also registers the Firefox host under the Mozilla key', () => {
    const paths = computeManifestPaths('win32', 'C:/Users/me')
    const entries = computeRegistryEntries('win32', paths)
    expect(entries).toContainEqual({
      hive: 'HKCU',
      keyPath: 'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.motrix.bridge',
      value: paths.firefox,
    })
  })

  it('registers the KAROX host under its own key name', () => {
    const paths = computeManifestPaths(
      'win32',
      'C:/Users/me',
      undefined,
      {},
      KAROX_HOST_NAME
    )
    expect(
      computeRegistryEntries('win32', paths, KAROX_HOST_NAME).map(
        (entry) => entry.keyPath
      )
    ).toEqual([
      'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.karox.bridge',
      'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.karox.bridge',
      'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.karox.bridge',
    ])
  })
})

describe('NativeMessagingInstaller.syncManifests (win32)', () => {
  let dir: string
  const hostBinaryPath = 'C:/Program Files/KAROX/resources/bin/host.exe'
  const sharedChromeKey =
    'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.motrix.bridge'
  const karoxChromeKey =
    'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.karox.bridge'

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'motrix-nm-win-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  /** A Motrix registration in Motrix's own folder, as Motrix writes it. */
  async function motrixRegistration(host = 'C:/Program Files/Motrix/host.exe') {
    const path = join(
      dir,
      'AppData/Roaming/Motrix/bridge/manifests/chrome.json'
    )
    const content = JSON.stringify({
      name: 'app.motrix.bridge',
      description: 'Motrix browser download bridge',
      path: host,
      type: 'stdio',
      allowed_origins: ['chrome-extension://lggbokfckofcgjndaboioakcmincinpo/'],
    })
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
    return { path, content }
  }

  it('writes the Edge manifest with both store IDs in allowed_origins', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    await installer.syncManifests({
      chromium: [
        'chromewebstoreidaaaaaaaaaaaaaaaa',
        'edgeaddonsidbbbbbbbbbbbbbbbbbbbb',
      ],
      firefox: ['motrix-extension@motrix.app'],
    })
    const edge = JSON.parse(
      await readFile(
        join(
          dir,
          'AppData/Roaming/KAROX/bridge/manifests/app.motrix.bridge.edge.json'
        ),
        'utf-8'
      )
    )
    expect(edge.name).toBe('app.motrix.bridge')
    expect(edge.allowed_origins).toEqual([
      'chrome-extension://chromewebstoreidaaaaaaaaaaaaaaaa/',
      'chrome-extension://edgeaddonsidbbbbbbbbbbbbbbbbbbbb/',
    ])
  })

  it('registers both host names in both registry views when unclaimed', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })

    expect([...registry.values.keys()].sort()).toEqual(
      [
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.karox.bridge',
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.karox.bridge',
        'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.karox.bridge',
      ]
        .flatMap((key) => [`32:${key}`, `64:${key}`])
        .sort()
    )
    for (const value of registry.values.values()) {
      expect(value).toContain(join('KAROX', 'bridge', 'manifests'))
      expect(value).not.toMatch(/Motrix[\\/]bridge/u)
    }
    expect(registry.registryReader).toHaveBeenCalledOnce()
    expect(
      registry.registryReader.mock.calls[0]?.[0].map(
        ({ entry, view }) => `${view}:${entry.keyPath}`
      )
    ).toEqual(
      [
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.motrix.bridge',
      ].flatMap((key) => [`32:${key}`, `64:${key}`])
    )
  })

  it('leaves a side-by-side Motrix registration intact and reports why', async () => {
    const motrix = await motrixRegistration()
    const registry = fakeRegistry({
      [`32:${sharedChromeKey}`]: motrix.path,
      [`64:${sharedChromeKey}`]: motrix.path,
    })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    const result = await installer.syncManifests(IDS)

    expect(result.failures).toEqual(
      (['32', '64'] as const).map((registryView) => ({
        host: SHARED_HOST_NAME,
        browser: 'chrome',
        path: `HKCU\\${sharedChromeKey}`,
        operation: 'registry',
        registryView,
        error: new Error(REGISTRY_CONFLICT_MESSAGE),
      }))
    )
    expect(registry.values.get(`32:${sharedChromeKey}`)).toBe(motrix.path)
    expect(registry.values.get(`64:${sharedChromeKey}`)).toBe(motrix.path)
    expect(await readFile(motrix.path, 'utf-8')).toBe(motrix.content)
    expect(registry.values.get(`64:${karoxChromeKey}`)).toBe(
      computeManifestPaths('win32', dir, undefined, {}, KAROX_HOST_NAME).chrome
    )

    // A later Motrix registration also survives KAROX's unregister.
    await installer.unregister()
    expect(registry.values.get(`32:${sharedChromeKey}`)).toBe(motrix.path)
    expect(registry.values.get(`64:${sharedChromeKey}`)).toBe(motrix.path)
    expect(registry.values.has(`64:${karoxChromeKey}`)).toBe(false)
    expect(await readFile(motrix.path, 'utf-8')).toBe(motrix.content)
  })

  it('reclaims a registration an earlier KAROX build made in the Motrix folder', async () => {
    const legacy = await motrixRegistration(hostBinaryPath)
    const registry = fakeRegistry({
      [`32:${sharedChromeKey}`]: legacy.path,
      [`64:${sharedChromeKey}`]: legacy.path,
    })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })

    const own = computeManifestPaths('win32', dir).chrome
    expect(registry.values.get(`32:${sharedChromeKey}`)).toBe(own)
    expect(registry.values.get(`64:${sharedChromeKey}`)).toBe(own)
    // The file in the Motrix folder is never modified.
    expect(await readFile(legacy.path, 'utf-8')).toBe(legacy.content)
  })

  it('treats its own manifest path as owned regardless of case', async () => {
    const own = computeManifestPaths('win32', dir).chrome
    const registry = fakeRegistry({
      [`64:${sharedChromeKey}`]: own.toUpperCase(),
    })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    expect(await installer.syncManifests(IDS)).toEqual({ failures: [] })
    expect(registry.values.get(`64:${sharedChromeKey}`)).toBe(own)
  })

  it('does not claim the shared name when the registry cannot be read', async () => {
    const registry = fakeRegistry()
    const error = new Error('powershell unavailable')
    registry.registryReader.mockRejectedValueOnce(error)
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    const result = await installer.syncManifests(IDS)

    expect(result.failures).toHaveLength(6)
    expect(
      result.failures.every(
        (failure) =>
          failure.host === SHARED_HOST_NAME &&
          failure.operation === 'registry' &&
          failure.error === error
      )
    ).toBe(true)
    expect(
      [...registry.values.keys()].every((key) =>
        key.endsWith('app.karox.bridge')
      )
    ).toBe(true)
    expect(registry.values.size).toBe(6)
  })

  it('does not touch the registry on macOS', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/path/to/motrix-bridge-host',
      manifestRoot: dir,
      platform: 'darwin',
      ...registry,
    })
    await installer.syncManifests(IDS)
    await installer.unregister()
    expect(registry.registryReader).not.toHaveBeenCalled()
    expect(registry.registryWriter).not.toHaveBeenCalled()
    expect(registry.registryDeleter).not.toHaveBeenCalled()
  })

  it('isolates a denied registry view and still registers every other target', async () => {
    const error = Object.assign(new Error('denied'), { code: 'EPERM' })
    const registry = fakeRegistry()
    registry.registryWriter.mockImplementation(async (entry, view) => {
      if (entry.keyPath === sharedChromeKey && view === '32') throw error
      registry.values.set(`${view}:${entry.keyPath}`, entry.value)
    })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/native-host.exe',
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    const result = await installer.syncManifests({ chromium: [], firefox: [] })
    expect(registry.registryWriter).toHaveBeenCalledTimes(12)
    expect(result.failures).toEqual([
      {
        host: SHARED_HOST_NAME,
        browser: 'chrome',
        path: `HKCU\\${sharedChromeKey}`,
        operation: 'registry',
        registryView: '32',
        error,
      },
    ])
  })

  it('does not register a failed manifest but still registers later browsers', async () => {
    const paths = computeManifestPaths('win32', dir)
    await mkdir(paths.edge!, { recursive: true })
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/native-host.exe',
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    const result = await installer.syncManifests({ chromium: [], firefox: [] })
    expect(
      result.failures.map((failure) => `${failure.browser}:${failure.host}`)
    ).toEqual(['edge:app.motrix.bridge'])
    expect(registry.registryWriter).toHaveBeenCalledTimes(10)
    expect(registry.registryWriter).not.toHaveBeenCalledWith(
      expect.objectContaining({ value: paths.edge }),
      expect.anything()
    )
  })

  it('cleans other registry entries and manifests even when one removal fails', async () => {
    const error = new Error('registry denied')
    const registry = fakeRegistry()
    registry.registryDeleter.mockImplementation(async (entry, view) => {
      if (entry.keyPath === karoxChromeKey && view === '32') throw error
      registry.values.delete(`${view}:${entry.keyPath}`)
    })
    const installer = new NativeMessagingInstaller({
      hostBinaryPath: '/native-host.exe',
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    await installer.syncManifests({ chromium: [], firefox: [] })
    await expect(installer.unregister()).rejects.toMatchObject({
      errors: [error],
    })
    expect(registry.registryDeleter).toHaveBeenCalledTimes(12)
    for (const host of [SHARED_HOST_NAME, KAROX_HOST_NAME] as const) {
      for (const path of Object.values(
        computeManifestPaths('win32', dir, undefined, {}, host)
      )) {
        await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
      }
    }
  })

  it('unregisters all of its Windows hosts and removes their manifests', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    await installer.syncManifests({
      chromium: ['chromewebstoreidaaaaaaaaaaaaaaaa'],
      firefox: ['motrix-extension@motrix.app'],
    })
    expect(registry.values.size).toBe(12)

    await installer.unregister()

    expect(registry.values.size).toBe(0)
    expect(
      registry.registryDeleter.mock.calls.map(
        ([entry, view]) => `${view}:${entry.keyPath}`
      )
    ).toEqual(
      [
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.motrix.bridge',
        'SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\app.karox.bridge',
        'SOFTWARE\\Mozilla\\NativeMessagingHosts\\app.karox.bridge',
        'SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\app.karox.bridge',
      ].flatMap((key) => [`32:${key}`, `64:${key}`])
    )
    for (const host of [SHARED_HOST_NAME, KAROX_HOST_NAME] as const) {
      for (const path of Object.values(
        computeManifestPaths('win32', dir, undefined, {}, host)
      )) {
        await expect(readFile(path, 'utf-8')).rejects.toMatchObject({
          code: 'ENOENT',
        })
      }
    }
  })

  it('keeps the shared keys and reports when unregister cannot read them', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })
    await installer.syncManifests(IDS)
    const error = new Error('powershell unavailable')
    registry.registryReader.mockRejectedValueOnce(error)

    await expect(installer.unregister()).rejects.toMatchObject({
      errors: Array.from({ length: 6 }, () => error),
    })
    expect(
      [...registry.values.keys()].every((key) =>
        key.endsWith('app.motrix.bridge')
      )
    ).toBe(true)
    expect(registry.values.size).toBe(6)
  })

  it('can unregister repeatedly when manifests are already absent', async () => {
    const registry = fakeRegistry()
    const installer = new NativeMessagingInstaller({
      hostBinaryPath,
      manifestRoot: dir,
      platform: 'win32',
      ...registry,
    })

    await installer.unregister()
    await installer.unregister()
  })
})
