import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Methods, Notifications } from '@motrix/mdxp'
import { describe, expect, it } from 'vitest'
import { MBP1_SUBPROTOCOL } from '@/background/mbp1/frames'
import { KAROX_PRODUCT, KaroxMethods } from '@/shared/karox-protocol'

/**
 * The rebrand from Motrix to KAROX must never touch the wire-level
 * compatibility contracts shared with the MDXP/MBP1 ecosystem. These
 * identifiers are bound into the pairing transcript or dispatched by name, so
 * a rename silently breaks pairing instead of failing loudly.
 */

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(process.cwd(), dir))) {
    const rel = join(dir, entry)
    if (entry === '__tests__' || entry === 'locales') continue
    if (statSync(join(process.cwd(), rel)).isDirectory()) {
      out.push(...sourceFiles(rel))
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(rel)
    }
  }
  return out
}

describe('protocol identifiers stay byte-identical', () => {
  it('keeps the MDXP method and notification names', () => {
    expect(Methods.MotrixInitialize).toBe('motrix/initialize')
    expect(Notifications.MotrixInitialized).toBe('motrix/initialized')
    expect(String(Notifications.PairRevoked).startsWith('$/')).toBe(true)
  })

  it('keeps the MBP1 WebSocket subprotocol', () => {
    expect(MBP1_SUBPROTOCOL).toBe('motrix-bridge.v1')
  })

  it("keeps the 'motrix-bridge' discovery app id and the transcript binding", () => {
    expect(read('src/background/mbp1/discovery-service.ts')).toContain(
      "doc.app !== 'motrix-bridge'"
    )
    expect(read('src/background/mbp1/remote-discovery-service.ts')).toContain(
      "value.app !== 'motrix-bridge'"
    )
    expect(read('src/background/mbp1/transcript.ts')).toContain(
      "concatBytes(enc('MBP1/B/v1'), enc('motrix-bridge'), enc(instanceId))"
    )
  })

  it('keeps the X-Motrix-Bridge nonce header', () => {
    expect(read('src/background/mbp1/discovery-service.ts')).toContain(
      "headers: { 'X-Motrix-Bridge': '1' }"
    )
    expect(read('src/background/mbp1/remote-discovery-service.ts')).toContain(
      "headers: { 'X-Motrix-Bridge': '1' }"
    )
  })

  it('keeps every MBP1 domain-separation label', () => {
    const labels = new Set<string>()
    for (const file of sourceFiles('src')) {
      for (const match of read(file).matchAll(
        /['"`](MBP1\/[A-Za-z0-9_/.-]+)['"`]/g
      )) {
        if (match[1] !== undefined) labels.add(match[1])
      }
    }
    expect([...labels].sort()).toEqual([
      'MBP1/A/v1',
      'MBP1/B/v1',
      'MBP1/backend-authority/v1',
      'MBP1/credential-active/v2',
      'MBP1/env/v1',
      'MBP1/pair/v1',
      'MBP1/reconnect/v1',
      'MBP1/ticket-proof/v1',
      'MBP1/w/v1',
    ])
  })

  it('keeps depending on @motrix/mdxp for the wire schemas', () => {
    const pkg = JSON.parse(read('package.json')) as {
      dependencies: Record<string, string>
    }
    expect(pkg.dependencies['@motrix/mdxp']).toBeDefined()
    expect(read('src/background/connection-manager.ts')).toContain(
      "from '@motrix/mdxp'"
    )
  })

  it('namespaces KAROX-owned methods under karox/ and never motrix/', () => {
    expect(KaroxMethods.Capabilities).toBe('karox/capabilities')
    expect(KAROX_PRODUCT).toBe('karox')
  })
})
