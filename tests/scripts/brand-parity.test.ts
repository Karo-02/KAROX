import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- JavaScript packaging script intentionally has no declarations
import { nativeUpdateInformation } from '../../scripts/appimage-artifact.mjs'
// @ts-expect-error -- JavaScript release script intentionally has no declarations
import { RELEASE_PRODUCT_NAME } from '../../scripts/assemble-release-artifacts.mjs'
// @ts-expect-error -- JavaScript packaging script intentionally has no declarations
import { FLATPAK_APP_ID } from '../../scripts/verify-flatpak-packaging.mjs'
// @ts-expect-error -- JavaScript release script intentionally has no declarations
import { UPDATE_ASSET_PRODUCT_NAME } from '../../scripts/verify-update-artifacts.mjs'
import { KAROX_FLATPAK_ID } from '../../src/main/bridge/flatpak-environment'
import {
  DESKTOP_ENTRY_ID,
  ICON_NAME,
  OWNERSHIP_MARKER_KEY,
} from '../../src/main/platform/appimage-integration'
import {
  WINDOWS_CAPABILITIES_REGISTRY_PATH,
  WINDOWS_MAGNET_PROGID,
  WINDOWS_REGISTERED_APP_NAME,
  WINDOWS_TORRENT_PROGID,
} from '../../src/main/platform/windows-default-apps'
import { BRAND } from '../../src/shared/brand'

// Every packaged identity (builder configs, installers, Linux desktop files,
// Snap, Flatpak, release assets, and the updater feed) must match BRAND, and
// none may reuse an identifier that would collide with an installed Motrix.

const root = path.resolve(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const readJson = (file: string) => JSON.parse(read(file))
const require = createRequire(import.meta.url)
const loadYaml = require('js-yaml').load as (source: string) => unknown

interface BuilderConfig {
  appId: string
  productName: string
  copyright: string
  protocols: Array<{ name: string; schemes: string[] }>
  publish: Record<string, unknown>
  mac: { extendInfo: Record<string, string> }
  linux?: {
    executableName: string
    description: string
    mimeTypes: string[]
    desktop: { entry: Record<string, string> }
    extraResources: Array<{ from: string; to: string } | string>
  }
  pacman?: { packageName: string; fpm: string[] }
}

const builderFiles = [
  'electron-builder.json',
  'electron-builder.signing.json',
] as const
const schemeMime = `x-scheme-handler/${BRAND.scheme}`

function desktopMimeTypes(source: string): string[] {
  return (/^MimeType=(.*)$/m.exec(source)?.[1] ?? '').split(';').filter(Boolean)
}

describe('brand parity', () => {
  it.each(builderFiles)('%s carries the KAROX identity', (file) => {
    const config = readJson(file) as BuilderConfig
    expect(config.appId).toBe(BRAND.appId)
    expect(config.productName).toBe(BRAND.productName)
    expect(config.copyright).toContain(BRAND.copyrightHolder)
    expect(config.copyright).not.toMatch(/Dr_rOot/u)
    expect(config.publish).toEqual({ ...BRAND.updates })
    expect(config.protocols).toContainEqual({
      name: `${BRAND.productName} Protocol`,
      schemes: [BRAND.scheme],
    })
    expect(
      config.protocols.flatMap((protocol) => protocol.schemes)
    ).not.toEqual(expect.arrayContaining(['motrix']))
    for (const description of Object.values(config.mac.extendInfo)) {
      expect(description).toMatch(new RegExp(`^${BRAND.productName} `, 'u'))
      expect(description).not.toMatch(/Motrix/u)
    }
  })

  it('names the Linux packages, desktop entry, and pacman metadata after KAROX', () => {
    const config = readJson('electron-builder.json') as BuilderConfig
    const linux = config.linux
    expect(linux?.executableName).toBe(BRAND.scheme)
    expect(linux?.description).toMatch(
      new RegExp(`^${BRAND.productName} `, 'u')
    )
    expect(linux?.mimeTypes).toContain(schemeMime)
    expect(linux?.mimeTypes).not.toContain('x-scheme-handler/motrix')
    expect(linux?.desktop.entry.Name).toBe(BRAND.productName)
    expect(linux?.desktop.entry.StartupWMClass).toBe(BRAND.productName)
    expect(linux?.desktop.entry.MimeType.split(';')).toContain(schemeMime)
    expect(linux?.extraResources).toContainEqual({
      from: './build/256x256.png',
      to: `./icons/${ICON_NAME}-256.png`,
    })

    expect(config.pacman?.packageName).toBe(BRAND.scheme)
    const fpm = config.pacman?.fpm ?? []
    expect(fpm[fpm.indexOf('--provides') + 1]).toBe(BRAND.scheme)
    expect(fpm).not.toContain('--conflicts')
    expect(fpm.filter((arg) => /motrix/iu.test(arg))).toEqual([])
  })

  it('names package.json and the macOS pack output after KAROX', () => {
    const manifest = readJson('package.json') as {
      name: string
      productName: string
      homepage: string
      scripts: Record<string, string>
    }
    expect(manifest.name).toBe(BRAND.scheme)
    expect(manifest.productName).toBe(BRAND.productName)
    expect(manifest.homepage).toBe(BRAND.urls.repository)
    expect(manifest.scripts['pack:mac']).toContain(
      `release/mac-arm64/${BRAND.productName}.app`
    )
  })

  it('keeps the NSIS defines and Windows registration names on BRAND', () => {
    const installer = read('build/installer.nsh')
    const define = (name: string) =>
      new RegExp(`^!define ${name} "([^"]+)"$`, 'm').exec(installer)?.[1]

    expect(define('KAROX_REGISTERED_APP_NAME')).toBe(BRAND.productName)
    expect(define('KAROX_CAPABILITIES_KEY')).toBe(
      `Software\\${BRAND.productName}\\Capabilities`
    )
    expect(define('KAROX_TORRENT_PROGID')).toBe(
      `${BRAND.productName}.File.Torrent`
    )
    expect(define('KAROX_MAGNET_PROGID')).toBe(
      `${BRAND.productName}.Url.Magnet`
    )
    expect(define('KAROX_PROTOCOL')).toBe(BRAND.scheme)
    expect(WINDOWS_REGISTERED_APP_NAME).toBe(
      define('KAROX_REGISTERED_APP_NAME')
    )
    expect(WINDOWS_CAPABILITIES_REGISTRY_PATH).toBe(
      define('KAROX_CAPABILITIES_KEY')
    )
    expect(WINDOWS_TORRENT_PROGID).toBe(define('KAROX_TORRENT_PROGID'))
    expect(WINDOWS_MAGNET_PROGID).toBe(define('KAROX_MAGNET_PROGID'))
  })

  it('uses the KAROX Flatpak id for files, manifest, desktop entry, and metainfo', () => {
    expect(KAROX_FLATPAK_ID).toBe(BRAND.flatpakId)
    expect(FLATPAK_APP_ID).toBe(BRAND.flatpakId)
    for (const suffix of ['yml', 'desktop', 'metainfo.xml']) {
      expect(
        existsSync(path.join(root, `flatpak/${BRAND.flatpakId}.${suffix}`))
      ).toBe(true)
      expect(
        existsSync(path.join(root, `flatpak/app.motrix.native.${suffix}`))
      ).toBe(false)
    }

    const manifest = loadYaml(read(`flatpak/${BRAND.flatpakId}.yml`)) as {
      'app-id': string
      command: string
    }
    expect(manifest['app-id']).toBe(BRAND.flatpakId)
    expect(manifest.command).toBe(`start-${BRAND.scheme}`)

    const desktop = read(`flatpak/${BRAND.flatpakId}.desktop`)
    expect(desktop).toContain(`Name=${BRAND.productName}\n`)
    expect(desktop).toContain(`Icon=${BRAND.flatpakId}\n`)
    expect(desktop).toContain(`StartupWMClass=${BRAND.productName}\n`)
    expect(desktopMimeTypes(desktop)).toContain(schemeMime)

    const metainfo = read(`flatpak/${BRAND.flatpakId}.metainfo.xml`)
    expect(metainfo).toContain(`<id>${BRAND.flatpakId}</id>`)
    expect(metainfo).toContain(`<name>${BRAND.productName}</name>`)
    expect(metainfo).toContain(
      `<launchable type="desktop-id">${BRAND.flatpakId}.desktop</launchable>`
    )
    expect(metainfo).toContain(
      `<url type="homepage">${BRAND.urls.repository}</url>`
    )
    expect(metainfo).toContain(
      `<url type="bugtracker">${BRAND.urls.issues}</url>`
    )
    expect(metainfo).not.toMatch(/agalwood|motrix\.app|app\.motrix\.native/u)
  })

  it('publishes the Snap and its desktop entry as karox', () => {
    const template = read('build/snap/snapcraft.yaml.in')
      .replaceAll('@KAROX_VERSION@', '0.0.0')
      .replaceAll('@SNAP_ARCH@', 'amd64')
    const snap = loadYaml(template) as {
      name: string
      title: string
      website: string
      'source-code': string
      issues: string
      apps: Record<string, { command: string }>
    }
    expect(snap.name).toBe(BRAND.scheme)
    expect(snap.title).toBe(BRAND.productName)
    expect(snap.website).toBe(BRAND.urls.repository)
    expect(snap['source-code']).toBe(BRAND.urls.repository)
    expect(snap.issues).toBe(BRAND.urls.issues)
    expect(snap.apps[BRAND.scheme]?.command).toBe(
      `app/${BRAND.scheme} --no-sandbox`
    )
    expect(snap.apps.motrix).toBeUndefined()

    const desktop = read(`build/snap/gui/${BRAND.scheme}.desktop`)
    expect(desktop).toContain(`Exec=${BRAND.scheme} %U\n`)
    expect(desktop).toContain(`StartupWMClass=${BRAND.productName}\n`)
    expect(desktopMimeTypes(desktop)).toContain(schemeMime)
  })

  it('keeps the AppImage self-integration ids distinct from Motrix', () => {
    expect(DESKTOP_ENTRY_ID).toBe(`${BRAND.scheme}-appimage.desktop`)
    expect(OWNERSHIP_MARKER_KEY).toBe(`X-${BRAND.productName}-Integration`)
  })

  it('names release assets and the update feed after KAROX', () => {
    expect(RELEASE_PRODUCT_NAME).toBe(BRAND.productName)
    expect(UPDATE_ASSET_PRODUCT_NAME).toBe(BRAND.productName)
    expect(nativeUpdateInformation('2.0.0', 'x64')).toBe(
      `gh-releases-zsync|${BRAND.updates.owner}|${BRAND.updates.repo}|latest|` +
        `${BRAND.productName}-*-x86_64.AppImage.zsync`
    )
  })
})
