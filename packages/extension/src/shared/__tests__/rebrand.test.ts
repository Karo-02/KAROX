import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ATTRIBUTION, LINKS } from '@/shared/links'

/**
 * KAROX is a rebrand of the Motrix browser extension. User-visible strings
 * must say KAROX; the only deliberate mention of Motrix is the non-localized
 * attribution credit (`ATTRIBUTION`).
 */

function localeFiles(): Array<{ file: string; values: string[] }> {
  const out: Array<{ file: string; values: string[] }> = []
  const bundleDir = join(process.cwd(), 'src/shared/locales')
  for (const name of readdirSync(bundleDir)) {
    if (!name.endsWith('.json')) continue
    const json = JSON.parse(readFileSync(join(bundleDir, name), 'utf8'))
    const values: string[] = []
    const walk = (node: unknown): void => {
      if (typeof node === 'string') values.push(node)
      else if (node !== null && typeof node === 'object') {
        for (const child of Object.values(node)) walk(child)
      }
    }
    walk(json)
    out.push({ file: `src/shared/locales/${name}`, values })
  }
  const storeDir = join(process.cwd(), 'public/_locales')
  for (const code of readdirSync(storeDir)) {
    const json = JSON.parse(
      readFileSync(join(storeDir, code, 'messages.json'), 'utf8')
    ) as Record<string, { message: string }>
    out.push({
      file: `public/_locales/${code}/messages.json`,
      values: Object.values(json).map((entry) => entry.message),
    })
  }
  return out
}

describe('rebrand to KAROX', () => {
  const files = localeFiles()

  it('scans every UI and store locale', () => {
    expect(files.length).toBeGreaterThanOrEqual(50)
  })

  it('leaves no user-visible Motrix in any locale value', () => {
    const offenders = files.flatMap(({ file, values }) =>
      values.filter((v) => /motrix/i.test(v)).map((v) => `${file}: ${v}`)
    )
    expect(offenders).toEqual([])
  })

  it('names the product KAROX in the English store listing', () => {
    const messages = JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/_locales/en/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>
    expect(messages.appName?.message).toBe('KAROX')
    expect(messages.appDescription?.message).toContain('KAROX')
  })

  it('keeps the upstream credit as the only mention of Motrix', () => {
    expect(ATTRIBUTION.text).toBe('Based on Motrix Extension')
    for (const url of Object.values(LINKS)) {
      expect(url.startsWith('https://github.com/Karo-02/KAROX')).toBe(true)
    }
  })

  it('declares the KAROX identity in the manifest source', () => {
    const manifest = readFileSync(
      join(process.cwd(), 'manifest.config.ts'),
      'utf8'
    )
    expect(manifest).toContain("name: '__MSG_appName__'")
    expect(manifest).toContain("id: 'karox-extension@karo-02.github.io'")
    expect(manifest).toContain("default_title: 'KAROX'")
    expect(manifest).not.toMatch(/\bkey:\s*['"]/)
  })
})
