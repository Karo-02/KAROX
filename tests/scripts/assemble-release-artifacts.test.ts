import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { dump, load } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { assembleReleaseArtifacts } from '../../scripts/assemble-release-artifacts.mjs'
import { verifyUpdateArtifacts } from '../../scripts/verify-update-artifacts.mjs'
import {
  loadReleaseInputsFixture,
  materializeReleaseInputs,
} from './fixtures/materialize-release-inputs.mjs'

const VERSION = '2.0.0'
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true }))
  )
})

describe('assembleReleaseArtifacts', () => {
  it('flattens five targets and merges both macOS updater files', async () => {
    const fixture = await createFixture()

    const result = await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version: VERSION,
    })

    expect(result.targets).toEqual([
      'darwin-arm64',
      'darwin-x64',
      'linux-x64',
      'linux-arm64',
      'win32-x64',
    ])
    expect(result.manifests).toHaveLength(4)
    expect(await readdir(fixture.output)).toEqual(
      expect.arrayContaining([
        'KAROX-2.0.0-arm64.AppImage',
        'KAROX-2.0.0-arm64.AppImage.zsync',
        'KAROX-2.0.0-x86_64.AppImage',
        'KAROX-2.0.0-x86_64.AppImage.zsync',
        'KAROX-2.0.0-aarch64.flatpak',
        'KAROX-2.0.0-x86_64.flatpak',
        'KAROX-2.0.0.aarch64.rpm',
        'KAROX-2.0.0.x86_64.rpm',
        'KAROX-2.0.0-x64.pacman',
        'KAROX-2.0.0-aarch64.pacman',
        'Motrix-Native-Host-2.0.0-linux-arm64.tar.gz',
        'Motrix-Native-Host-2.0.0-linux-x64.tar.gz',
        'KAROX_2.0.0_amd64.deb',
        'KAROX_2.0.0_arm64.deb',
        'latest-linux-arm64.yml',
        'latest-linux.yml',
        'latest-mac.yml',
        'latest.yml',
      ])
    )

    const macManifest = load(
      await readFile(path.join(fixture.output, 'latest-mac.yml'), 'utf8')
    ) as {
      files: Array<{ url: string; sha512: string }>
      path: string
      sha512: string
    }
    expect(macManifest.files.map((file) => file.url)).toEqual([
      fixture.names.macX64Zip,
      fixture.names.macArm64Zip,
    ])
    expect(new Set(macManifest.files.map((file) => file.url)).size).toBe(2)
    expect(macManifest.files.some((file) => file.url.endsWith('.dmg'))).toBe(
      false
    )
    expect(macManifest.path).toBe(fixture.names.macX64Zip)
    expect(macManifest.sha512).toBe(macManifest.files[0].sha512)

    for (const manifestName of ['latest-linux.yml', 'latest-linux-arm64.yml']) {
      const linuxManifest = load(
        await readFile(path.join(fixture.output, manifestName), 'utf8')
      ) as { files: Array<{ url: string }> }
      expect(linuxManifest.files).toHaveLength(4)
      expect(new Set(linuxManifest.files.map((file) => file.url)).size).toBe(4)
      expect(
        linuxManifest.files.some((file) => file.url.endsWith('.AppImage'))
      ).toBe(true)
      expect(
        linuxManifest.files.some((file) => file.url.endsWith('.flatpak'))
      ).toBe(false)
    }

    await expect(
      verifyUpdateArtifacts({
        directory: fixture.output,
        version: VERSION,
      })
    ).resolves.toMatchObject({
      manifests: [
        'latest.yml',
        'latest-mac.yml',
        'latest-linux.yml',
        'latest-linux-arm64.yml',
      ],
    })
    expect(
      (await readdir(fixture.output)).some((name) => name.startsWith('beta'))
    ).toBe(false)
    await expect(access(fixture.paths.macArm64Zip)).resolves.toBeUndefined()
  })

  it('assembles and verifies the explicit without-macos platform set', async () => {
    const fixture = await createFixture()
    await removeDarwinInputs(fixture.input)

    const result = await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version: VERSION,
      platformSet: 'without-macos',
    })

    expect(result.platformSet).toBe('without-macos')
    expect(result.targets).toEqual(['linux-x64', 'linux-arm64', 'win32-x64'])
    expect(result.manifests.sort()).toEqual([
      'latest-linux-arm64.yml',
      'latest-linux.yml',
      'latest.yml',
    ])
    const output = await readdir(fixture.output)
    expect(
      output.filter((name) => /mac|\.dmg$|-(?:arm64|x64)\.zip$/u.test(name))
    ).toEqual([])
    expect(output).toEqual(
      expect.arrayContaining([
        'KAROX-Setup-2.0.0.exe',
        'KAROX_2.0.0_amd64.deb',
        'KAROX_2.0.0_arm64.deb',
      ])
    )

    await expect(
      verifyUpdateArtifacts({
        directory: fixture.output,
        version: VERSION,
        requireAll: true,
        platformSet: 'without-macos',
      })
    ).resolves.toMatchObject({
      manifests: ['latest.yml', 'latest-linux.yml', 'latest-linux-arm64.yml'],
    })
    // The reduced bundle can never pass the full-set gate.
    await expect(
      verifyUpdateArtifacts({
        directory: fixture.output,
        version: VERSION,
        requireAll: true,
      })
    ).rejects.toThrow('Missing required update manifests: latest-mac.yml')
  })

  it('publishes a three-manifest beta set without macOS', async () => {
    const version = '2.1.0-beta.1'
    const fixture = await createFixture(version)
    await removeDarwinInputs(fixture.input)

    const result = await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version,
      channel: 'beta',
      platformSet: 'without-macos',
    })

    expect(result.manifests.sort()).toEqual([
      'beta-linux-arm64.yml',
      'beta-linux.yml',
      'beta.yml',
    ])
  })

  it('rejects macOS inputs that contradict the without-macos set', async () => {
    const fixture = await createFixture()

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
        platformSet: 'without-macos',
      })
    ).rejects.toThrow(
      'release-input-darwin-arm64 is not part of the without-macos release platform set'
    )
  })

  it('still requires macOS in the default full set', async () => {
    const fixture = await createFixture()
    await removeDarwinInputs(fixture.input)

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(/darwin-arm64: input directory .* is missing/)
  })

  it('still blocks the without-macos set on a missing Windows or Linux target', async () => {
    for (const missing of ['win32-x64', 'linux-arm64']) {
      const fixture = await createFixture()
      await removeDarwinInputs(fixture.input)
      await rm(path.join(fixture.input, `release-input-${missing}`), {
        recursive: true,
      })

      await expect(
        assembleReleaseArtifacts({
          inputDirectory: fixture.input,
          outputDirectory: fixture.output,
          version: VERSION,
          platformSet: 'without-macos',
        })
      ).rejects.toThrow(`${missing}: input directory`)
    }
  })

  it('rejects an unknown platform set', async () => {
    const fixture = await createFixture()

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
        platformSet: 'linux-only',
      })
    ).rejects.toThrow('Unknown release platform set: linux-only')
  })

  it('rejects conflicting duplicate macOS manifest entries', async () => {
    const fixture = await createFixture()
    await writeManifest(
      fixture.paths.macArm64Manifest,
      VERSION,
      [
        {
          name: fixture.names.macArm64Zip,
          content: fixture.contents.macArm64Zip,
        },
        {
          name: fixture.names.macArm64Dmg,
          content: fixture.contents.macArm64Dmg,
        },
        {
          name: fixture.names.macArm64Dmg,
          content: Buffer.from('conflicting macOS arm64 DMG metadata'),
        },
      ],
      fixture.names.macArm64Zip
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      `darwin-arm64/latest-mac.yml: duplicate manifest asset ${fixture.names.macArm64Dmg} has conflicting metadata`
    )
  })

  it('rejects conflicting duplicate Linux manifest entries', async () => {
    const fixture = await createFixture()
    await writeManifest(
      fixture.paths.linuxX64Manifest,
      VERSION,
      [
        {
          name: fixture.names.linuxX64Deb,
          content: fixture.contents.linuxX64Deb,
        },
        {
          name: fixture.names.linuxX64Rpm,
          content: fixture.contents.linuxX64Rpm,
        },
        {
          name: fixture.names.linuxX64Rpm,
          content: Buffer.from('conflicting Linux x64 RPM metadata'),
        },
      ],
      fixture.names.linuxX64Deb
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      `linux-x64/latest-linux.yml: duplicate manifest asset ${fixture.names.linuxX64Rpm} has conflicting metadata`
    )
  })

  it('rejects unknown macOS manifest assets', async () => {
    const fixture = await createFixture()
    const unknownName = 'KAROX-2.0.0-arm64.pkg'
    await writeManifest(
      fixture.paths.macArm64Manifest,
      VERSION,
      [
        {
          name: fixture.names.macArm64Zip,
          content: fixture.contents.macArm64Zip,
        },
        { name: unknownName, content: Buffer.from('unknown package') },
      ],
      fixture.names.macArm64Zip
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      `darwin-arm64/latest-mac.yml: files[] contains unexpected asset ${unknownName}`
    )
  })

  it('rejects an update manifest that still points at a Motrix-named asset', async () => {
    const fixture = await createFixture()
    const motrixName = 'Motrix-2.0.0-arm64.zip'
    await writeManifest(
      fixture.paths.macArm64Manifest,
      VERSION,
      [
        {
          name: fixture.names.macArm64Zip,
          content: fixture.contents.macArm64Zip,
        },
        { name: motrixName, content: Buffer.from('upstream package') },
      ],
      fixture.names.macArm64Zip
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      `darwin-arm64/latest-mac.yml: files[] contains unexpected asset ${motrixName}`
    )
  })

  it('publishes beta manifests without creating stable channel metadata', async () => {
    const version = '2.1.0-beta.1'
    const fixture = await createFixture(version)

    const result = await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version,
      channel: 'beta',
    })

    expect(result.manifests.sort()).toEqual(
      [
        'beta.yml',
        'beta-mac.yml',
        'beta-linux.yml',
        'beta-linux-arm64.yml',
      ].sort()
    )
    expect(
      (await readdir(fixture.output)).some((name) => name.startsWith('latest'))
    ).toBe(false)
    await expect(
      verifyUpdateArtifacts({
        directory: fixture.output,
        version,
        channel: 'beta',
        requireAll: true,
      })
    ).resolves.toMatchObject({
      manifests: expect.arrayContaining(result.manifests),
    })
  })

  it('rejects malformed prerelease versions outside workflow preflight', async () => {
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: '.',
        outputDirectory: '.',
        version: '2.1.0-beta..1',
        channel: 'beta',
      })
    ).rejects.toThrow('release version must be strict SemVer')
  })

  it('requires every package format for every target', async () => {
    const fixture = await createFixture()
    await unlink(fixture.paths.linuxArm64Rpm)

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'linux-arm64: required release asset KAROX-2.0.0.aarch64.rpm is missing'
    )
  })

  it.each(['linuxX64Flatpak', 'linuxArm64Flatpak'] as const)(
    'requires the Flatpak application bundle %s before assembly',
    async (key) => {
      const fixture = await createFixture()
      await unlink(fixture.paths[key])
      await expect(
        assembleReleaseArtifacts({
          inputDirectory: fixture.input,
          outputDirectory: fixture.output,
          version: VERSION,
        })
      ).rejects.toThrow(
        `required release asset ${fixture.names[key]} is missing`
      )
      await expect(access(fixture.output)).rejects.toThrow()
    }
  )

  it.each(['KAROX-1.0.0-x86_64.flatpak', 'KAROX-2.0.0-aarch64.flatpak'])(
    'rejects a wrong version or architecture in the x64 bundle: %s',
    async (name) => {
      const fixture = await createFixture()
      await rename(
        fixture.paths.linuxX64Flatpak,
        path.join(path.dirname(fixture.paths.linuxX64Flatpak), name)
      )
      await expect(
        assembleReleaseArtifacts({
          inputDirectory: fixture.input,
          outputDirectory: fixture.output,
          version: VERSION,
        })
      ).rejects.toThrow('unexpected release asset')
    }
  )

  it('rejects an empty Flatpak bundle', async () => {
    const fixture = await createFixture()
    await writeFile(fixture.paths.linuxX64Flatpak, '')
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow('is empty')
  })

  it('requires one architecture-specific Flatpak companion per Linux target', async () => {
    const fixture = await createFixture()
    await unlink(fixture.paths.linuxX64Companion)

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'linux-x64: required release asset Motrix-Native-Host-2.0.0-linux-x64.tar.gz is missing'
    )
  })

  it('rejects a target manifest with a different version', async () => {
    const fixture = await createFixture()
    await writeManifest(
      fixture.paths.windowsManifest,
      '2.0.1',
      [
        {
          name: fixture.names.windowsExe,
          content: fixture.contents.windowsExe,
        },
      ],
      fixture.names.windowsExe
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow('version 2.0.1 does not match 2.0.0')
  })

  it('rejects the wrong architecture-specific manifest name', async () => {
    const fixture = await createFixture()
    await rename(
      fixture.paths.linuxArm64Manifest,
      path.join(
        path.dirname(fixture.paths.linuxArm64Manifest),
        'latest-linux.yml'
      )
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'unexpected update manifest latest-linux.yml; expected latest-linux-arm64.yml'
    )
  })

  it('requires the arm64 marker used by the macOS updater', async () => {
    const fixture = await createFixture()
    const content = Buffer.from('macOS arm64 ZIP without architecture marker')
    const name = 'KAROX-2.0.0-ARM64.zip'
    await unlink(fixture.paths.macArm64Zip)
    await writeAsset(path.dirname(fixture.paths.macArm64Zip), name, content)
    await writeManifest(
      path.join(path.dirname(fixture.paths.macArm64Zip), 'latest-mac.yml'),
      VERSION,
      [{ name, content }],
      name
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(`unexpected release asset ${name}`)
  })

  it('rejects missing and unsafe manifest references', async () => {
    const missing = await createFixture()
    await unlink(missing.paths.windowsExe)
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: missing.input,
        outputDirectory: missing.output,
        version: VERSION,
      })
    ).rejects.toThrow('required release asset KAROX-Setup-2.0.0.exe is missing')

    const unsafe = await createFixture()
    const checksum = sha512(Buffer.from('unsafe'))
    await writeFile(
      unsafe.paths.windowsManifest,
      dump({
        version: VERSION,
        files: [
          {
            url: '../unsafe.exe',
            sha512: checksum,
            size: 6,
          },
        ],
        path: '../unsafe.exe',
        sha512: checksum,
      })
    )
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: unsafe.input,
        outputDirectory: unsafe.output,
        version: VERSION,
      })
    ).rejects.toThrow('files[0].url is not a safe name')
  })

  it('rejects release assets outside the exact target basename contract', async () => {
    const fixture = await createFixture()
    await writeFile(
      path.join(path.dirname(fixture.paths.windowsZip), 'KAROX-2.0.0.exe'),
      Buffer.from('unexpected executable')
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow('win32-x64: unexpected release asset KAROX-2.0.0.exe')
  })

  it('allows only blockmaps belonging to exact target assets', async () => {
    const accepted = await createFixture()
    const expectedBlockmap = `${accepted.names.macArm64Zip}.blockmap`
    await writeFile(
      path.join(path.dirname(accepted.paths.macArm64Zip), expectedBlockmap),
      'blockmap'
    )
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: accepted.input,
        outputDirectory: accepted.output,
        version: VERSION,
      })
    ).resolves.toMatchObject({
      assets: expect.arrayContaining([expectedBlockmap]),
    })

    const rejected = await createFixture()
    await writeFile(
      `${rejected.paths.linuxX64AppImage}.blockmap`,
      'orphaned AppImage blockmap'
    )
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: rejected.input,
        outputDirectory: rejected.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'linux-x64: unexpected release asset KAROX-2.0.0-x86_64.AppImage.blockmap'
    )

    const zsyncBlockmap = await createFixture()
    await writeFile(
      `${zsyncBlockmap.paths.linuxX64Zsync}.blockmap`,
      'orphaned zsync blockmap'
    )
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: zsyncBlockmap.input,
        outputDirectory: zsyncBlockmap.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'linux-x64: unexpected release asset KAROX-2.0.0-x86_64.AppImage.zsync.blockmap'
    )

    const companionBlockmap = await createFixture()
    await writeFile(
      `${companionBlockmap.paths.linuxX64Companion}.blockmap`,
      'Flatpak companion blockmap'
    )
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: companionBlockmap.input,
        outputDirectory: companionBlockmap.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'linux-x64: unexpected release asset Motrix-Native-Host-2.0.0-linux-x64.tar.gz.blockmap'
    )
  })

  it('flattens AppImage/zsync assets but keeps zsync out of updater manifests', async () => {
    const fixture = await createFixture()

    await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version: VERSION,
    })

    // Both architecture AppImages land in the output alongside deb/rpm.
    const output = await readdir(fixture.output)
    expect(output).toEqual(
      expect.arrayContaining([
        'KAROX-2.0.0-x86_64.AppImage',
        'KAROX-2.0.0-x86_64.AppImage.zsync',
        'KAROX-2.0.0-arm64.AppImage',
        'KAROX-2.0.0-arm64.AppImage.zsync',
      ])
    )

    // Each Linux updater manifest lists its architecture's AppImage.
    for (const [manifestName, appImage] of [
      ['latest-linux.yml', 'KAROX-2.0.0-x86_64.AppImage'],
      ['latest-linux-arm64.yml', 'KAROX-2.0.0-arm64.AppImage'],
    ] as const) {
      const manifest = load(
        await readFile(path.join(fixture.output, manifestName), 'utf8')
      ) as { files: Array<{ url: string }> }
      expect(manifest.files.map((file) => file.url)).toContain(appImage)
      expect(manifest.files.some((file) => file.url.endsWith('.zsync'))).toBe(
        false
      )
    }
  })

  it('rejects a missing Arch package before assembling a release', async () => {
    const fixture = await createFixture()
    await unlink(fixture.paths.linuxX64Pacman)
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'required release asset KAROX-2.0.0-x64.pacman is missing'
    )
  })

  it('requires a zsync sidecar for every Linux AppImage', async () => {
    const fixture = await createFixture()
    await unlink(fixture.paths.linuxX64Zsync)
    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(
      'required release asset KAROX-2.0.0-x86_64.AppImage.zsync is missing'
    )
  })

  it('rejects Linux artifacts swapped between x64 and arm64 inputs', async () => {
    const fixture = await createFixture()
    await rename(
      fixture.paths.linuxX64Deb,
      path.join(
        path.dirname(fixture.paths.linuxX64Deb),
        fixture.names.linuxArm64Deb
      )
    )
    await rename(
      fixture.paths.linuxArm64Deb,
      path.join(
        path.dirname(fixture.paths.linuxArm64Deb),
        fixture.names.linuxX64Deb
      )
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow(/linux-x64: unexpected release asset .*arm64\.deb/)
  })

  it('normalizes Linux legacy metadata to the DEB updater asset', async () => {
    const fixture = await createFixture()
    await assembleReleaseArtifacts({
      inputDirectory: fixture.input,
      outputDirectory: fixture.output,
      version: VERSION,
    })

    const manifest = load(
      await readFile(path.join(fixture.output, 'latest-linux.yml'), 'utf8')
    ) as { path: string; sha512: string }
    expect(manifest.path).toBe(fixture.names.linuxX64Deb)
    expect(manifest.sha512).toBe(sha512(fixture.contents.linuxX64Deb))
  })

  it('does not delete or overwrite a non-empty output directory', async () => {
    const fixture = await createFixture()
    await mkdir(fixture.output)
    const marker = path.join(fixture.output, 'keep.txt')
    await writeFile(marker, 'keep')

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: fixture.input,
        outputDirectory: fixture.output,
        version: VERSION,
      })
    ).rejects.toThrow('must be empty')
    await expect(readFile(marker, 'utf8')).resolves.toBe('keep')
  })
})

// Inputs recorded from the v1.0.0 tag run, whose assembly failed because a
// GitHub-provider stable build emits only latest*.yml manifests.
describe('assembleReleaseArtifacts with the recorded v1.0.0 inputs', () => {
  const ROOT = path.resolve(import.meta.dirname, '../..')
  const recordedAssets = [
    'KAROX-1.0.0-aarch64.flatpak',
    'KAROX-1.0.0-aarch64.pacman',
    'KAROX-1.0.0-arm64.AppImage',
    'KAROX-1.0.0-arm64.AppImage.zsync',
    'KAROX-1.0.0-win.zip',
    'KAROX-1.0.0-x64.pacman',
    'KAROX-1.0.0-x86_64.AppImage',
    'KAROX-1.0.0-x86_64.AppImage.zsync',
    'KAROX-1.0.0-x86_64.flatpak',
    'KAROX-1.0.0.aarch64.rpm',
    'KAROX-1.0.0.x86_64.rpm',
    'KAROX-Setup-1.0.0.exe',
    'KAROX-Setup-1.0.0.exe.blockmap',
    'KAROX_1.0.0_amd64.deb',
    'KAROX_1.0.0_arm64.deb',
    'Motrix-Native-Host-1.0.0-linux-arm64.tar.gz',
    'Motrix-Native-Host-1.0.0-linux-x64.tar.gz',
  ]

  async function recordedInputs() {
    const fixture = await loadReleaseInputsFixture('release-inputs-v1.0.0.json')
    expect(fixture).toMatchObject({
      version: '1.0.0',
      channel: 'stable',
      platformSet: 'without-macos',
    })
    const root = await mkdtemp(path.join(os.tmpdir(), 'karox-v1-inputs-'))
    tempDirs.push(root)
    const input = path.join(root, 'release-input')
    await materializeReleaseInputs(fixture, input)
    return { fixture, input, output: path.join(root, 'release') }
  }

  it('assembles and fully verifies the stable without-macos release', async () => {
    const { fixture, input, output } = await recordedInputs()

    const result = await assembleReleaseArtifacts({
      inputDirectory: input,
      outputDirectory: output,
      version: fixture.version,
      channel: fixture.channel,
      platformSet: fixture.platformSet,
    })

    expect(result.targets).toEqual(['linux-x64', 'linux-arm64', 'win32-x64'])
    expect(result.manifests.sort()).toEqual([
      'latest-linux-arm64.yml',
      'latest-linux.yml',
      'latest.yml',
    ])
    expect(result.assets.sort()).toEqual(recordedAssets)
    expect((await readdir(output)).sort()).toEqual(
      [...recordedAssets, ...result.manifests].sort()
    )
    await expect(
      verifyUpdateArtifacts({
        directory: output,
        version: fixture.version,
        channel: fixture.channel,
        requireAll: true,
        platformSet: fixture.platformSet,
      })
    ).resolves.toMatchObject({
      manifests: ['latest.yml', 'latest-linux.yml', 'latest-linux-arm64.yml'],
    })
  })

  it('passes the workflow assemble and verify commands', async () => {
    const { fixture, input, output } = await recordedInputs()
    const run = promisify(execFile)
    const shared = [
      '--version',
      fixture.version,
      '--channel',
      fixture.channel,
      '--platform-set',
      fixture.platformSet,
    ]

    const assembled = await run(
      process.execPath,
      [
        'scripts/assemble-release-artifacts.mjs',
        '--input',
        input,
        '--output',
        output,
        ...shared,
      ],
      { cwd: ROOT }
    )
    expect(assembled.stdout).toContain(
      'Assembled 17 release asset(s) and 3 update manifest(s) for the without-macos platform set'
    )
    const verified = await run(
      process.execPath,
      [
        'scripts/verify-update-artifacts.mjs',
        '--dir',
        output,
        ...shared,
        '--require-all',
      ],
      { cwd: ROOT }
    )
    expect(verified.stdout).toContain(
      'Verified 3 update manifest(s) and 11 asset(s) for the without-macos platform set'
    )
  })

  it('rejects a stray beta manifest in stable inputs', async () => {
    const { fixture, input, output } = await recordedInputs()
    const linuxX64 = path.join(input, 'release-input-linux-x64')
    await writeFile(
      path.join(linuxX64, 'beta-linux.yml'),
      await readFile(path.join(linuxX64, 'latest-linux.yml'))
    )

    await expect(
      assembleReleaseArtifacts({
        inputDirectory: input,
        outputDirectory: output,
        version: fixture.version,
        channel: fixture.channel,
        platformSet: fixture.platformSet,
      })
    ).rejects.toThrow(
      'linux-x64: unexpected update manifest beta-linux.yml; expected latest-linux.yml'
    )
    await expect(access(output)).rejects.toThrow()
  })
})

async function createFixture(version = VERSION) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'motrix-release-inputs-'))
  tempDirs.push(root)
  const input = path.join(root, 'input')
  const output = path.join(root, 'output')
  await mkdir(input)
  // electron-builder's GitHub provider emits update metadata for the build's
  // own channel only: latest*.yml for stable, beta*.yml for beta.
  const channel = version.includes('-beta.') ? 'beta' : 'stable'
  const manifestPrefix = channel === 'stable' ? 'latest' : 'beta'

  const names = {
    linuxArm64Flatpak: `KAROX-${version}-aarch64.flatpak`,
    linuxArm64Pacman: `KAROX-${version}-aarch64.pacman`,
    linuxArm64Deb: `KAROX_${version}_arm64.deb`,
    linuxArm64Companion: `Motrix-Native-Host-${version}-linux-arm64.tar.gz`,
    linuxArm64Rpm: `KAROX-${version}.aarch64.rpm`,
    linuxArm64AppImage: `KAROX-${version}-arm64.AppImage`,
    linuxArm64Zsync: `KAROX-${version}-arm64.AppImage.zsync`,
    linuxX64Flatpak: `KAROX-${version}-x86_64.flatpak`,
    linuxX64Pacman: `KAROX-${version}-x64.pacman`,
    linuxX64Deb: `KAROX_${version}_amd64.deb`,
    linuxX64Companion: `Motrix-Native-Host-${version}-linux-x64.tar.gz`,
    linuxX64Rpm: `KAROX-${version}.x86_64.rpm`,
    linuxX64AppImage: `KAROX-${version}-x86_64.AppImage`,
    linuxX64Zsync: `KAROX-${version}-x86_64.AppImage.zsync`,
    macArm64Dmg: `KAROX-${version}-arm64.dmg`,
    macArm64Zip: `KAROX-${version}-arm64.zip`,
    macX64Dmg: `KAROX-${version}-x64.dmg`,
    macX64Zip: `KAROX-${version}-x64.zip`,
    windowsExe: `KAROX-Setup-${version}.exe`,
  }
  const linuxArm64AppImageContent = Buffer.from('Linux arm64 AppImage')
  const linuxX64AppImageContent = Buffer.from('Linux x64 AppImage')
  const contents = {
    linuxArm64Flatpak: Buffer.from('Flatpak aarch64'),
    linuxArm64Pacman: Buffer.from('Linux arm64 pacman'),
    linuxArm64Deb: Buffer.from('Linux arm64 deb'),
    linuxArm64Companion: Buffer.from('Linux arm64 Flatpak companion'),
    linuxArm64Rpm: Buffer.from('Linux arm64 rpm'),
    linuxArm64AppImage: linuxArm64AppImageContent,
    linuxArm64Zsync: makeZsync(
      names.linuxArm64AppImage,
      linuxArm64AppImageContent
    ),
    linuxX64Flatpak: Buffer.from('Flatpak x86_64'),
    linuxX64Pacman: Buffer.from('Linux x64 pacman'),
    linuxX64Deb: Buffer.from('Linux x64 deb'),
    linuxX64Companion: Buffer.from('Linux x64 Flatpak companion'),
    linuxX64Rpm: Buffer.from('Linux x64 rpm'),
    linuxX64AppImage: linuxX64AppImageContent,
    linuxX64Zsync: makeZsync(names.linuxX64AppImage, linuxX64AppImageContent),
    macArm64Dmg: Buffer.from('macOS arm64 DMG'),
    macArm64Zip: Buffer.from('macOS arm64 ZIP'),
    macX64Dmg: Buffer.from('macOS x64 DMG'),
    macX64Zip: Buffer.from('macOS x64 ZIP'),
    windowsExe: Buffer.from('Windows x64 installer'),
  }

  const darwinArm64 = await makeTarget(input, 'darwin-arm64')
  await writeAsset(darwinArm64, names.macArm64Dmg, contents.macArm64Dmg)
  const macArm64Zip = await writeAsset(
    darwinArm64,
    names.macArm64Zip,
    contents.macArm64Zip
  )
  const macArm64Manifest = path.join(darwinArm64, `${manifestPrefix}-mac.yml`)
  await writeManifest(
    macArm64Manifest,
    version,
    [
      { name: names.macArm64Zip, content: contents.macArm64Zip },
      { name: names.macArm64Dmg, content: contents.macArm64Dmg },
      { name: names.macArm64Dmg, content: contents.macArm64Dmg },
    ],
    names.macArm64Zip
  )

  const darwinX64 = await makeTarget(input, 'darwin-x64')
  await writeAsset(darwinX64, names.macX64Dmg, contents.macX64Dmg)
  await writeAsset(darwinX64, names.macX64Zip, contents.macX64Zip)
  await writeManifest(
    path.join(darwinX64, `${manifestPrefix}-mac.yml`),
    version,
    [
      { name: names.macX64Zip, content: contents.macX64Zip },
      { name: names.macX64Dmg, content: contents.macX64Dmg },
      { name: names.macX64Dmg, content: contents.macX64Dmg },
    ],
    names.macX64Zip
  )

  const linuxX64 = await makeTarget(input, 'linux-x64')
  const linuxX64Flatpak = await writeAsset(
    linuxX64,
    names.linuxX64Flatpak,
    contents.linuxX64Flatpak
  )
  const linuxX64Pacman = await writeAsset(
    linuxX64,
    names.linuxX64Pacman,
    contents.linuxX64Pacman
  )
  const linuxX64Deb = await writeAsset(
    linuxX64,
    names.linuxX64Deb,
    contents.linuxX64Deb
  )
  const linuxX64Companion = await writeAsset(
    linuxX64,
    names.linuxX64Companion,
    contents.linuxX64Companion
  )
  await writeAsset(linuxX64, names.linuxX64Rpm, contents.linuxX64Rpm)
  const linuxX64AppImage = await writeAsset(
    linuxX64,
    names.linuxX64AppImage,
    contents.linuxX64AppImage
  )
  const linuxX64Zsync = await writeAsset(
    linuxX64,
    names.linuxX64Zsync,
    contents.linuxX64Zsync
  )
  const linuxX64Manifest = path.join(linuxX64, `${manifestPrefix}-linux.yml`)
  await writeManifest(
    linuxX64Manifest,
    version,
    [
      { name: names.linuxX64Deb, content: contents.linuxX64Deb },
      { name: names.linuxX64Rpm, content: contents.linuxX64Rpm },
      { name: names.linuxX64AppImage, content: contents.linuxX64AppImage },
      { name: names.linuxX64Pacman, content: contents.linuxX64Pacman },
      { name: names.linuxX64Rpm, content: contents.linuxX64Rpm },
    ],
    names.linuxX64AppImage
  )

  const linuxArm64 = await makeTarget(input, 'linux-arm64')
  const linuxArm64Flatpak = await writeAsset(
    linuxArm64,
    names.linuxArm64Flatpak,
    contents.linuxArm64Flatpak
  )
  const linuxArm64Pacman = await writeAsset(
    linuxArm64,
    names.linuxArm64Pacman,
    contents.linuxArm64Pacman
  )
  const linuxArm64Deb = await writeAsset(
    linuxArm64,
    names.linuxArm64Deb,
    contents.linuxArm64Deb
  )
  const linuxArm64Rpm = await writeAsset(
    linuxArm64,
    names.linuxArm64Rpm,
    contents.linuxArm64Rpm
  )
  const linuxArm64Companion = await writeAsset(
    linuxArm64,
    names.linuxArm64Companion,
    contents.linuxArm64Companion
  )
  const linuxArm64AppImage = await writeAsset(
    linuxArm64,
    names.linuxArm64AppImage,
    contents.linuxArm64AppImage
  )
  const linuxArm64Zsync = await writeAsset(
    linuxArm64,
    names.linuxArm64Zsync,
    contents.linuxArm64Zsync
  )
  const linuxArm64Manifest = path.join(
    linuxArm64,
    `${manifestPrefix}-linux-arm64.yml`
  )
  await writeManifest(
    linuxArm64Manifest,
    version,
    [
      { name: names.linuxArm64Deb, content: contents.linuxArm64Deb },
      { name: names.linuxArm64Rpm, content: contents.linuxArm64Rpm },
      { name: names.linuxArm64AppImage, content: contents.linuxArm64AppImage },
      { name: names.linuxArm64Pacman, content: contents.linuxArm64Pacman },
      { name: names.linuxArm64Rpm, content: contents.linuxArm64Rpm },
    ],
    names.linuxArm64AppImage
  )

  const windows = await makeTarget(input, 'win32-x64')
  await writeAsset(windows, names.windowsExe, contents.windowsExe)
  const windowsZip = await writeAsset(windows, `KAROX-${version}-win.zip`)
  const windowsManifest = path.join(windows, `${manifestPrefix}.yml`)
  await writeManifest(
    windowsManifest,
    version,
    [{ name: names.windowsExe, content: contents.windowsExe }],
    names.windowsExe
  )

  return {
    contents,
    input,
    names,
    output,
    paths: {
      linuxArm64Flatpak: linuxArm64Flatpak.path,
      linuxArm64Pacman: linuxArm64Pacman.path,
      linuxArm64Deb: linuxArm64Deb.path,
      linuxArm64Companion: linuxArm64Companion.path,
      linuxArm64Manifest,
      linuxArm64Rpm: linuxArm64Rpm.path,
      linuxArm64AppImage: linuxArm64AppImage.path,
      linuxArm64Zsync: linuxArm64Zsync.path,
      linuxX64Flatpak: linuxX64Flatpak.path,
      linuxX64Pacman: linuxX64Pacman.path,
      linuxX64Deb: linuxX64Deb.path,
      linuxX64Companion: linuxX64Companion.path,
      linuxX64AppImage: linuxX64AppImage.path,
      linuxX64Zsync: linuxX64Zsync.path,
      linuxX64Manifest,
      macArm64Manifest,
      macArm64Zip: macArm64Zip.path,
      windowsExe: path.join(windows, names.windowsExe),
      windowsManifest,
      windowsZip: windowsZip.path,
    },
  }
}

async function removeDarwinInputs(input: string) {
  for (const target of ['darwin-arm64', 'darwin-x64']) {
    await rm(path.join(input, `release-input-${target}`), { recursive: true })
  }
}

async function makeTarget(input: string, target: string) {
  const directory = path.join(input, `release-input-${target}`, 'release')
  await mkdir(directory, { recursive: true })
  return directory
}

async function writeAsset(
  directory: string,
  name: string,
  content = Buffer.from(name)
) {
  const file = path.join(directory, name)
  await writeFile(file, content)
  return { content, path: file }
}

async function writeManifest(
  file: string,
  version: string,
  assets: Array<{ name: string; content: Buffer }>,
  legacyName: string
) {
  const legacy = assets.find((asset) => asset.name === legacyName)
  if (!legacy) throw new Error(`Missing legacy fixture ${legacyName}`)
  const checksum = sha512(legacy.content)
  await writeFile(
    file,
    dump({
      version,
      files: assets.map((asset) => ({
        url: asset.name,
        sha512: sha512(asset.content),
        size: asset.content.length,
      })),
      path: legacyName,
      sha512: checksum,
      releaseDate: '2026-07-31T00:00:00.000Z',
    })
  )
}

function sha512(content: Buffer) {
  return createHash('sha512').update(content).digest('base64')
}

function makeZsync(name: string, content: Buffer) {
  return Buffer.from(
    'zsync: 0.6.2\n' +
      `Filename: ${name}\n` +
      'Blocksize: 2048\n' +
      `Length: ${content.length}\n` +
      'Hash-Lengths: 1,2,4\n' +
      `URL: ${name}\n` +
      `SHA-1: ${createHash('sha1').update(content).digest('hex')}\n\n` +
      'checksum-payload'
  )
}
