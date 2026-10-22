import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  WINDOWS_CAPABILITIES_REGISTRY_PATH,
  WINDOWS_DEFAULT_APPS_SETTINGS_URL,
  WINDOWS_MAGNET_PROGID,
  WINDOWS_REGISTERED_APP_NAME,
  WINDOWS_TORRENT_PROGID,
} from '../../src/main/platform/windows-default-apps'
import { BRAND } from '../../src/shared/brand'

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
)

const TORRENT_ASSOCIATION = {
  ext: 'torrent',
  mimeType: 'application/x-bittorrent',
  name: 'Torrent',
  role: 'Viewer',
}

interface BuilderConfig {
  directories?: { buildResources?: string }
  fileAssociations?: unknown
  linux?: { fileAssociations?: unknown }
  mac?: { fileAssociations?: unknown }
  nsis?: {
    allowToChangeInstallationDirectory?: boolean
    include?: string
    perMachine?: boolean
  }
  win?: { fileAssociations?: unknown }
}

async function readJson(relativePath: string): Promise<BuilderConfig> {
  return JSON.parse(
    await readFile(path.join(REPOSITORY_ROOT, relativePath), 'utf8')
  ) as BuilderConfig
}

async function readText(relativePath: string): Promise<string> {
  return readFile(path.join(REPOSITORY_ROOT, relativePath), 'utf8')
}

function nsisDefine(source: string, name: string): string | undefined {
  return new RegExp(`^!define ${name} "([^"]+)"$`, 'm').exec(source)?.[1]
}

function nsisMacro(source: string, name: string): string {
  const body = new RegExp(`!macro ${name}\\n([\\s\\S]*?)!macroend`).exec(
    source
  )?.[1]
  if (!body) throw new Error(`missing NSIS macro: ${name}`)
  return body
}

describe('Windows Default Apps registration', () => {
  it('keeps Windows associations installer-owned and other platforms unchanged', async () => {
    const config = await readJson('electron-builder.json')
    const signingConfig = await readJson('electron-builder.signing.json')

    expect(config.fileAssociations).toBeUndefined()
    expect(config.directories?.buildResources).toBe('build')
    expect(config.win?.fileAssociations).toBeUndefined()
    expect(config.mac?.fileAssociations).toEqual([TORRENT_ASSOCIATION])
    expect(config.linux?.fileAssociations).toEqual([TORRENT_ASSOCIATION])
    expect(config.nsis).toMatchObject({
      allowToChangeInstallationDirectory: true,
      include: 'build/installer.nsh',
      perMachine: false,
    })

    expect(signingConfig.fileAssociations).toBeUndefined()
    expect(signingConfig.directories?.buildResources).toBe(
      'signing-build-resources'
    )
    expect(signingConfig.win?.fileAssociations).toBeUndefined()
    expect(signingConfig.mac?.fileAssociations).toEqual([TORRENT_ASSOCIATION])
    expect(signingConfig.nsis).toMatchObject({
      allowToChangeInstallationDirectory: true,
      include: 'trusted/installer.nsh',
      perMachine: false,
    })
  })

  it('advertises app-specific torrent and magnet ProgIDs without changing UserChoice', async () => {
    const installer = await readText('build/installer.nsh')
    const install = nsisMacro(installer, 'customInstall')
    const register = nsisMacro(installer, 'registerKaroxDefaultApps')

    expect(nsisDefine(installer, 'KAROX_REGISTERED_APP_NAME')).toBe(
      WINDOWS_REGISTERED_APP_NAME
    )
    expect(nsisDefine(installer, 'KAROX_CAPABILITIES_KEY')).toBe(
      WINDOWS_CAPABILITIES_REGISTRY_PATH
    )
    expect(WINDOWS_CAPABILITIES_REGISTRY_PATH).toBe(
      'Software\\KAROX\\Capabilities'
    )
    expect(nsisDefine(installer, 'KAROX_TORRENT_PROGID')).toBe(
      WINDOWS_TORRENT_PROGID
    )
    expect(WINDOWS_TORRENT_PROGID).toBe('KAROX.File.Torrent')
    expect(nsisDefine(installer, 'KAROX_MAGNET_PROGID')).toBe(
      WINDOWS_MAGNET_PROGID
    )
    expect(WINDOWS_MAGNET_PROGID).toBe('KAROX.Url.Magnet')
    expect(nsisDefine(installer, 'KAROX_PROTOCOL')).toBe(BRAND.scheme)
    expect(installer).not.toMatch(/^!define MOTRIX_/mu)

    expect(register).toContain(
      'WriteRegStr SHELL_CONTEXT "Software\\RegisteredApplications"'
    )
    expect(register).toContain(
      `"\${KAROX_CAPABILITIES_KEY}" "ApplicationDescription" "\${APP_DESCRIPTION}"`
    )
    expect(register).toContain(
      `"\${KAROX_CAPABILITIES_KEY}" "ApplicationName" "\${KAROX_REGISTERED_APP_NAME}"`
    )
    expect(register).toContain(
      `"\${KAROX_CAPABILITIES_KEY}\\FileAssociations" ".torrent" "\${KAROX_TORRENT_PROGID}"`
    )
    expect(register).toContain(
      `"\${KAROX_CAPABILITIES_KEY}\\UrlAssociations" "magnet" "\${KAROX_MAGNET_PROGID}"`
    )
    expect(register).toContain('"ApplicationIcon" \'"$appExe",0\'')
    expect(register).toContain(
      `\${KAROX_TORRENT_PROGID}\\DefaultIcon" "" '"$INSTDIR\\resources\\torrent.ico",0'`
    )
    expect(register).toContain(
      `\${KAROX_MAGNET_PROGID}\\DefaultIcon" "" '"$appExe",0'`
    )
    expect(register).toContain(
      `\${KAROX_PROTOCOL}\\DefaultIcon" "" '"$appExe",0'`
    )
    expect(register.match(/'"\$appExe",0'/gu)).toHaveLength(3)
    expect(register).toContain(
      `"Software\\Classes\\\${KAROX_TORRENT_PROGID}\\shell\\open\\command"`
    )
    expect(register).toContain(
      `"Software\\Classes\\\${KAROX_MAGNET_PROGID}\\shell\\open\\command"`
    )
    expect(register).toContain(
      `"Software\\Classes\\\${KAROX_PROTOCOL}\\shell\\open\\command"`
    )
    expect(register.match(/'"\$appExe" "%1"'/gu)).toHaveLength(3)
    expect(register).toContain(
      `"Software\\Classes\\.torrent\\OpenWithProgids" "\${KAROX_TORRENT_PROGID}"`
    )
    const installTorrentIcon = `File "/oname=$INSTDIR\\resources\\torrent.ico" "\${BUILD_RESOURCES_DIR}\\torrent.ico"`
    expect(install).toContain(installTorrentIcon)
    expect(install.indexOf(installTorrentIcon)).toBeLessThan(
      install.indexOf('!insertmacro registerKaroxDefaultApps')
    )
    expect(register).toContain(
      "System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'"
    )
    expect(installer).not.toContain('UserChoice')
  })

  it('cleans the old scope on updates and only KAROX-owned keys', async () => {
    const installer = await readText('build/installer.nsh')
    const install = nsisMacro(installer, 'customInstall')
    const uninstall = nsisMacro(installer, 'customUnInstall')
    const remove = nsisMacro(installer, 'deleteKaroxDefaultApps')
    const staleMagnetCleanup = nsisMacro(
      installer,
      'deleteStaleKaroxMagnetHandler'
    )

    expect(install).toContain('!insertmacro deleteStaleKaroxMagnetHandler')
    expect(install).toContain('!insertmacro registerKaroxDefaultApps')
    expect(
      uninstall.indexOf('!insertmacro deleteKaroxDefaultApps')
    ).toBeLessThan(uninstall.search(/\$\{ifNot\} \$\{isUpdated\}/u))
    expect(staleMagnetCleanup).toContain(
      'ReadRegStr $0 HKCU "Software\\Classes\\magnet\\shell\\open\\command"'
    )
    expect(staleMagnetCleanup).toContain(
      String.raw`'\${APP_EXECUTABLE_FILENAME}"'`
    )
    expect(remove).toContain(
      'DeleteRegValue SHELL_CONTEXT "Software\\RegisteredApplications"'
    )
    expect(remove).toContain(
      `DeleteRegKey SHELL_CONTEXT "Software\\Classes\\\${KAROX_TORRENT_PROGID}"`
    )
    expect(remove).toContain(
      `DeleteRegKey SHELL_CONTEXT "Software\\Classes\\\${KAROX_MAGNET_PROGID}"`
    )
    expect(remove).toContain(
      `DeleteRegKey SHELL_CONTEXT "Software\\Classes\\\${KAROX_PROTOCOL}"`
    )
    expect(remove).not.toContain(
      'DeleteRegKey SHELL_CONTEXT "Software\\Classes\\.torrent"'
    )
    expect(remove).not.toContain(
      'DeleteRegKey SHELL_CONTEXT "Software\\Classes\\magnet"'
    )
  })

  it('never removes URL handlers that belong to a side-by-side Motrix', async () => {
    const installer = await readText('build/installer.nsh')

    // Motrix owns motrix: (and the retired mo:) on a machine where both apps
    // are installed; KAROX must not unregister them on install or uninstall.
    expect(installer).not.toMatch(/Software\\Classes\\motrix\b/iu)
    expect(installer).not.toMatch(/Software\\Classes\\mo\b/iu)
    expect(installer).not.toMatch(/\$\{MOTRIX_PROTOCOL\}/u)
    expect(installer).not.toContain('deleteRetiredMoProtocolHandler')
    expect(installer).not.toContain('deleteLegacyMotrixProtocolHandlers')
    for (const line of installer.split('\n')) {
      if (!/^\s*DeleteRegKey HKCU "Software\\Classes\\/u.test(line)) continue
      // The only per-user class removal is the stale magnet command, guarded
      // by an executable-name match.
      expect(line.trim()).toBe(
        'DeleteRegKey HKCU "Software\\Classes\\magnet\\shell"'
      )
    }
  })

  it('removes only KAROX-owned Native Messaging registrations on uninstall', async () => {
    const installer = await readText('build/installer.nsh')
    const shared =
      /!macro deleteOwnedSharedNativeMessagingKey VENDOR BROWSER\n([\s\S]*?)!macroend/u.exec(
        installer
      )?.[1] ?? ''
    const keys = nsisMacro(installer, 'deleteKaroxNativeMessagingKeys')
    const uninstall = nsisMacro(installer, 'customUnInstall')

    // The shared app.motrix.bridge key is deleted only behind a check that
    // it still names KAROX's own manifest.
    for (const line of installer.split('\n')) {
      if (!/DeleteRegKey HKCU .*\\app\.motrix\.bridge"/u.test(line)) continue
      expect(line.trim()).toBe(
        `DeleteRegKey HKCU "SOFTWARE\\\${VENDOR}\\NativeMessagingHosts\\app.motrix.bridge"`
      )
    }
    expect(shared).toContain(
      `ReadRegStr $0 HKCU "SOFTWARE\\\${VENDOR}\\NativeMessagingHosts\\app.motrix.bridge" ""`
    )
    expect(shared).toContain(
      `\${if} $0 == "\${KAROX_NM_MANIFESTS}\\app.motrix.bridge.\${BROWSER}.json"`
    )
    expect(installer).toContain(
      '!define KAROX_NM_MANIFESTS "$APPDATA\\KAROX\\bridge\\manifests"'
    )
    for (const vendor of ['Google\\Chrome', 'Microsoft\\Edge', 'Mozilla']) {
      expect(keys).toContain(
        `DeleteRegKey HKCU "SOFTWARE\\${vendor}\\NativeMessagingHosts\\app.karox.bridge"`
      )
    }
    // Motrix's manifests folder is never touched.
    expect(installer).not.toMatch(/\$APPDATA\\Motrix/u)
    expect(uninstall).toContain(
      `Delete "\${KAROX_NM_MANIFESTS}\\app.karox.bridge.chrome.json"`
    )
  })

  it('keeps a generic settings fallback for Windows 10 and portable ZIPs', () => {
    expect(WINDOWS_DEFAULT_APPS_SETTINGS_URL).toBe('ms-settings:defaultapps')
  })
})
