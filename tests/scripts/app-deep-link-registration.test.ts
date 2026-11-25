import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND } from '../../src/shared/brand'

const root = path.resolve(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

describe('app deeplink registration contract', () => {
  it.each(['electron-builder.json', 'electron-builder.signing.json'])(
    '%s advertises karox and magnet without the retired motrix or mo schemes',
    (file) => {
      const config = JSON.parse(read(file))
      expect(
        config.protocols
          .flatMap((item: { schemes: string[] }) => item.schemes)
          .sort()
      ).toEqual(['karox', 'magnet'])
      expect(BRAND.scheme).toBe('karox')
    }
  )

  it.each([
    `flatpak/${BRAND.flatpakId}.desktop`,
    'build/snap/gui/karox.desktop',
  ])('%s exposes the supported schemes only', (file) => {
    const types = /^MimeType=(.*)$/m.exec(read(file))?.[1].split(';')
    expect(types).toContain(`x-scheme-handler/${BRAND.scheme}`)
    expect(types).toContain('x-scheme-handler/magnet')
    expect(types).not.toContain('x-scheme-handler/motrix')
    expect(types).not.toContain('x-scheme-handler/mo')
  })

  it('never registers or removes the motrix and mo schemes on Windows', () => {
    // A side-by-side Motrix owns motrix: and its retired mo: alias. KAROX
    // accepts them on ingress only, so the installer must leave them alone.
    const installer = read('build/installer.nsh')
    expect(installer).toContain('!define KAROX_PROTOCOL "karox"')
    expect(installer).not.toMatch(/Software\\Classes\\(?:motrix|mo)\b/iu)
    expect(installer).not.toContain('deleteRetiredMoProtocolHandler')
  })
})
