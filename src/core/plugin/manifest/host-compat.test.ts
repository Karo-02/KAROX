import { readFileSync } from 'node:fs'
import path from 'node:path'
import registryFixture from '@shared/schemas/registry.fixture.json' with {
  type: 'json',
}
import { describe, expect, it } from 'vitest'
import packageJson from '../../../../package.json' with { type: 'json' }
import { checkPluginCompatibility } from '../queries'
import { PluginEngineVersionTooOld } from './errors'
import { PLUGIN_HOST_COMPAT_VERSION } from './host-compat'
import { parseManifest, semverSatisfies } from './parse'

const ROOT = path.resolve(import.meta.dirname, '../../../..')

function read(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), 'utf8')
}

function manifest(range: string): string {
  return JSON.stringify({
    manifestVersion: 1,
    id: 'alice.demo',
    name: 'Demo',
    version: '1.0.0',
    description: 'd',
    categories: ['integration'],
    engines: { motrix: range },
    main: 'dist/plugin.js',
    permissions: [],
    activationEvents: ['onStartup'],
    contributes: {},
  })
}

describe('PLUGIN_HOST_COMPAT_VERSION', () => {
  it('keeps Motrix 2.x plugin ranges compatible with the KAROX 1.x host', () => {
    for (const range of ['>=2.0.0', '^2.0.0', '>=2.0.0 <3.0.0', '~2.0.0']) {
      expect(semverSatisfies(PLUGIN_HOST_COMPAT_VERSION, range), range).toBe(
        true
      )
      expect(() =>
        parseManifest(manifest(range), {
          hostVersion: PLUGIN_HOST_COMPAT_VERSION,
        })
      ).not.toThrow()
    }
    // The product version line restarted at 1.x, which is exactly why the
    // product version must not be used for engines.motrix checks.
    expect(packageJson.version.startsWith('1.')).toBe(true)
    expect(() =>
      parseManifest(manifest('>=2.0.0'), { hostVersion: packageJson.version })
    ).toThrow(PluginEngineVersionTooOld)
  })

  it('preserves the Motrix 2.0.0 plugin host level, not a newer one', () => {
    expect(semverSatisfies(PLUGIN_HOST_COMPAT_VERSION, '>=2.1.0 <3.0.0')).toBe(
      false
    )
    expect(semverSatisfies(PLUGIN_HOST_COMPAT_VERSION, '^1.0.0')).toBe(false)
  })

  it('reports Motrix 2.x manifests as compatible to CheckPluginCompatibility', () => {
    const { manifest: parsed } = parseManifest(manifest('^2.0.0'), {
      hostVersion: PLUGIN_HOST_COMPAT_VERSION,
    })
    expect(
      checkPluginCompatibility(parsed, PLUGIN_HOST_COMPAT_VERSION)
    ).toEqual({ ok: true })
  })

  it('evaluates the vendored registry fixture against the compat host', () => {
    const ranges = (
      registryFixture as { plugins: Array<{ engines: { motrix: string } }> }
    ).plugins.map((entry) => entry.engines.motrix)
    expect(ranges).toContain('>=2.0.0')
    expect(ranges).toContain('^2.0.0')
    for (const range of ['>=2.0.0', '^2.0.0']) {
      expect(semverSatisfies(PLUGIN_HOST_COMPAT_VERSION, range)).toBe(true)
    }
  })

  it('is the only host version the Electron and server shells give plugins', () => {
    const main = read('src/main/index.ts')
    expect(main).toContain(
      "import { PLUGIN_HOST_COMPAT_VERSION } from '@core/plugin/manifest/host-compat'"
    )
    expect(main).not.toMatch(/hostVersion:\s*app\.getVersion\(\)/u)
    expect(
      main.match(/hostVersion: PLUGIN_HOST_COMPAT_VERSION/gu)
    ).toHaveLength(5)

    const server = read('src/server/index.ts')
    expect(server).toContain(
      "import { PLUGIN_HOST_COMPAT_VERSION } from '@core/plugin/manifest/host-compat'"
    )
    expect(server).toContain('const hostVersion = PLUGIN_HOST_COMPAT_VERSION')
    expect(server).toContain('hostVersion: PLUGIN_HOST_COMPAT_VERSION,')
    expect(server).not.toMatch(/hostVersion:\s*appVersion/u)
    for (const source of [main, server]) {
      expect(source).toMatch(
        /startDevWatcher\(\s*devPath,\s*pluginRegistry,\s*\w+,\s*PLUGIN_HOST_COMPAT_VERSION\s*\)/u
      )
    }
  })
})
