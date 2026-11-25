import path from 'node:path'
import { RunHost } from '@shared/platform/services'
import { describe, expect, it, vi } from 'vitest'
import { createNodePlatformServices } from './services'

const FAKE_MODULE_URL = 'file:///fake/repo/dist/server/index.mjs'
const nothingExists = () => false

describe('createNodePlatformServices', () => {
  it('linux falls back to /var/lib/karox /usr/share/karox/extra /usr/bin/aria2c', () => {
    const svc = createNodePlatformServices({
      platform: 'linux',
      env: {},
      homedir: () => '/home/test',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.host).toBe(RunHost.Node)
    expect(svc.userDataDir).toBe('/var/lib/karox')
    expect(svc.extraResourceDir).toBe('/usr/share/karox/extra')
    expect(svc.aria2BinaryPath).toBe('/usr/bin/aria2c')
  })

  it('darwin resolves userDataDir to ~/Library/Application Support/karox-server', () => {
    const svc = createNodePlatformServices({
      platform: 'darwin',
      env: {},
      homedir: () => '/home/test',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.userDataDir).toBe(
      path.join('/home/test', 'Library', 'Application Support', 'karox-server')
    )
  })

  it('darwin resolves extraResourceDir relative to moduleUrl dist location', () => {
    const svc = createNodePlatformServices({
      platform: 'darwin',
      env: {},
      homedir: () => '/home/test',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.extraResourceDir).toBe(path.join('/fake/repo', 'extra'))
  })

  it('darwin resolves aria2BinaryPath inside extra/darwin/<arch>/aria2c', () => {
    const svc = createNodePlatformServices({
      platform: 'darwin',
      arch: 'arm64',
      env: {},
      homedir: () => '/home/test',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.aria2BinaryPath).toBe(
      path.join('/fake/repo', 'extra', 'darwin', 'arm64', 'aria2c')
    )
  })

  it('win32 uses APPDATA env for userDataDir', () => {
    const svc = createNodePlatformServices({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\T\\AppData\\Roaming' },
      homedir: () => '/fake/home',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.userDataDir).toBe(
      path.join('C:\\Users\\T\\AppData\\Roaming', 'karox-server')
    )
  })

  it('win32 falls back to homedir when APPDATA absent', () => {
    const svc = createNodePlatformServices({
      platform: 'win32',
      env: {},
      homedir: () => '/fake/home',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.userDataDir).toBe(path.join('/fake/home', 'karox-server'))
  })

  it('win32 aria2BinaryPath ends with aria2c.exe', () => {
    const svc = createNodePlatformServices({
      platform: 'win32',
      arch: 'x64',
      env: {},
      homedir: () => '/fake/home',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.aria2BinaryPath).toContain(
      path.join('extra', 'win32', 'x64', 'aria2c.exe')
    )
  })

  it('env overrides take precedence over defaults on all platforms', () => {
    const svc = createNodePlatformServices({
      platform: 'darwin',
      env: {
        KAROX_DATA_DIR: '/custom/data',
        KAROX_EXTRA_DIR: '/custom/extra',
        KAROX_ARIA2_BIN: '/custom/aria2c',
      },
      homedir: () => '/home/test',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.userDataDir).toBe('/custom/data')
    expect(svc.extraResourceDir).toBe('/custom/extra')
    expect(svc.aria2BinaryPath).toBe('/custom/aria2c')
  })

  it('NODE_ENV=development flips isDev true', () => {
    const svc = createNodePlatformServices({
      env: { NODE_ENV: 'development' },
      platform: 'linux',
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(svc.isDev).toBe(true)
  })

  it('reads deprecated MOTRIX_* overrides and lets KAROX_* win', () => {
    const legacyOnly = createNodePlatformServices({
      platform: 'linux',
      env: {
        MOTRIX_DATA_DIR: '/legacy/data',
        MOTRIX_EXTRA_DIR: '/legacy/extra',
        MOTRIX_ARIA2_BIN: '/legacy/aria2c',
      },
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(legacyOnly.userDataDir).toBe('/legacy/data')
    expect(legacyOnly.extraResourceDir).toBe('/legacy/extra')
    expect(legacyOnly.aria2BinaryPath).toBe('/legacy/aria2c')

    const both = createNodePlatformServices({
      platform: 'linux',
      env: { MOTRIX_DATA_DIR: '/legacy/data', KAROX_DATA_DIR: '/new/data' },
      moduleUrl: FAKE_MODULE_URL,
      pathExists: nothingExists,
    })
    expect(both.userDataDir).toBe('/new/data')
  })

  describe('legacy default fallback', () => {
    it('keeps the KAROX default when it exists', () => {
      const onLegacyDefault = vi.fn()
      const svc = createNodePlatformServices({
        platform: 'linux',
        env: {},
        moduleUrl: FAKE_MODULE_URL,
        pathExists: () => true,
        onLegacyDefault,
      })
      expect(svc.userDataDir).toBe('/var/lib/karox')
      expect(svc.extraResourceDir).toBe('/usr/share/karox/extra')
      expect(onLegacyDefault).not.toHaveBeenCalled()
    })

    it('uses the legacy Linux defaults and reports them when only those exist', () => {
      const onLegacyDefault = vi.fn()
      const existing = new Set(['/var/lib/motrix', '/usr/share/motrix/extra'])
      const svc = createNodePlatformServices({
        platform: 'linux',
        env: {},
        moduleUrl: FAKE_MODULE_URL,
        pathExists: (candidate) => existing.has(candidate),
        onLegacyDefault,
      })
      expect(svc.userDataDir).toBe('/var/lib/motrix')
      expect(svc.extraResourceDir).toBe('/usr/share/motrix/extra')
      expect(onLegacyDefault).toHaveBeenCalledTimes(2)
      expect(onLegacyDefault).toHaveBeenCalledWith({
        kind: 'data directory',
        legacyPath: '/var/lib/motrix',
        preferredPath: '/var/lib/karox',
        envName: 'KAROX_DATA_DIR',
      })
      expect(onLegacyDefault).toHaveBeenCalledWith({
        kind: 'extra resource directory',
        legacyPath: '/usr/share/motrix/extra',
        preferredPath: '/usr/share/karox/extra',
        envName: 'KAROX_EXTRA_DIR',
      })
    })

    it('uses the legacy desktop-platform data directory when only it exists', () => {
      const legacy = path.join(
        '/home/test',
        'Library',
        'Application Support',
        'motrix-turbo-server'
      )
      const onLegacyDefault = vi.fn()
      const svc = createNodePlatformServices({
        platform: 'darwin',
        env: {},
        homedir: () => '/home/test',
        moduleUrl: FAKE_MODULE_URL,
        pathExists: (candidate) => candidate === legacy,
        onLegacyDefault,
      })
      expect(svc.userDataDir).toBe(legacy)
      expect(onLegacyDefault).toHaveBeenCalledTimes(1)
    })

    it('uses the legacy Windows data directory when only it exists', () => {
      const legacy = path.join(
        'C:\\Users\\T\\AppData\\Roaming',
        'motrix-turbo-server'
      )
      const svc = createNodePlatformServices({
        platform: 'win32',
        env: { APPDATA: 'C:\\Users\\T\\AppData\\Roaming' },
        homedir: () => '/fake/home',
        moduleUrl: FAKE_MODULE_URL,
        pathExists: (candidate) => candidate === legacy,
      })
      expect(svc.userDataDir).toBe(legacy)
    })

    it('prefers the KAROX default when both exist', () => {
      const svc = createNodePlatformServices({
        platform: 'linux',
        env: {},
        moduleUrl: FAKE_MODULE_URL,
        pathExists: () => true,
      })
      expect(svc.userDataDir).toBe('/var/lib/karox')
    })

    it('never falls back when the location is pinned by the environment', () => {
      const onLegacyDefault = vi.fn()
      const svc = createNodePlatformServices({
        platform: 'linux',
        env: {
          KAROX_DATA_DIR: '/pinned/data',
          KAROX_EXTRA_DIR: '/pinned/extra',
        },
        moduleUrl: FAKE_MODULE_URL,
        pathExists: (candidate) => candidate.includes('motrix'),
        onLegacyDefault,
      })
      expect(svc.userDataDir).toBe('/pinned/data')
      expect(svc.extraResourceDir).toBe('/pinned/extra')
      expect(onLegacyDefault).not.toHaveBeenCalled()
    })
  })
})
