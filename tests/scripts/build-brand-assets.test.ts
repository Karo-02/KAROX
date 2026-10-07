import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  BRAND_ASSETS,
  buildBrandAssets,
  encodeIcns,
  encodeIcnsArgb,
  encodeIco,
  encodePng,
  encodeTiff,
  ICNS_TYPES,
  loadBrandSvg,
  readIcns,
  readIco,
  readPngInfo,
  readTiffPages,
  renderSvg,
  TRAY_PNG_SIZE,
} from '../../scripts/build-brand-assets.mjs'
import { readBmpHeader } from '../../scripts/render-installer-images.mjs'

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../..')

type Asset = (typeof BRAND_ASSETS)[number] & {
  sizes?: number[]
  size?: number
  width?: number
  height?: number
  opaque?: boolean
}

function solid(size: number, alpha: number) {
  const rgba = Buffer.alloc(size * size * 4)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba.set([10, 20, 30, alpha], i)
  }
  return { width: size, height: size, rgba }
}

/** Expands one channel of the ICNS PackBits variant. */
function unpackIcnsChannel(data: Buffer, offset: number, length: number) {
  const out: number[] = []
  let at = offset
  while (out.length < length) {
    const control = data[at]
    if (control & 0x80) {
      for (let i = 0; i < control - 0x80 + 3; i++) out.push(data[at + 1])
      at += 2
    } else {
      out.push(...data.subarray(at + 1, at + 2 + control))
      at += control + 2
    }
  }
  return { channel: Buffer.from(out), next: at }
}

function decodeIcnsArgb(data: Buffer, size: number) {
  expect(data.toString('latin1', 0, 4)).toBe('ARGB')
  const channels: Buffer[] = []
  let offset = 4
  for (let i = 0; i < 4; i++) {
    const { channel, next } = unpackIcnsChannel(data, offset, size * size)
    expect(channel).toHaveLength(size * size)
    channels.push(channel)
    offset = next
  }
  expect(offset).toBe(data.length)
  return channels
}

/** Asserts the container structure and pixel geometry of one asset. */
async function expectAssetShape(root: string, asset: Asset) {
  const data = await readFile(path.join(root, asset.output))
  switch (asset.kind) {
    case 'png': {
      const info = readPngInfo(data)
      expect(info.width).toBe(asset.size ?? asset.width)
      expect(info.height).toBe(asset.size ?? asset.height)
      expect(info.colorType).toBe(asset.opaque ? 2 : 6)
      break
    }
    case 'tray': {
      const info = readPngInfo(data)
      expect([info.width, info.height, info.colorType]).toEqual([
        TRAY_PNG_SIZE,
        TRAY_PNG_SIZE,
        6,
      ])
      break
    }
    case 'ico': {
      const images = readIco(data)
      expect(images.map(({ width }) => width).sort((a, b) => a - b)).toEqual(
        asset.sizes
      )
      for (const image of images) {
        expect(image.height).toBe(image.width)
        expect(image.bitCount).toBe(32)
        if (image.format === 'png') {
          expect(image.width).toBe(256)
          const info = readPngInfo(image.data)
          expect([info.width, info.height]).toEqual([256, 256])
        } else {
          expect(image.data.readInt32LE(4)).toBe(image.width)
          expect(image.data.readInt32LE(8)).toBe(image.height * 2)
          expect(image.data.readUInt16LE(14)).toBe(32)
          // The first stored row is the bottom row; its corner is outside
          // the rounded artwork and must be fully transparent.
          expect(image.data[40 + 3]).toBe(0)
        }
      }
      break
    }
    case 'icns': {
      const elements = readIcns(data)
      expect(elements.map(({ type }) => type)).toEqual(
        ICNS_TYPES.map(({ type }) => type)
      )
      for (const { type, size, argb } of ICNS_TYPES) {
        const element = elements.find((entry) => entry.type === type)
        if (!element) throw new Error(`missing ${type}`)
        if (argb) {
          const [alpha] = decodeIcnsArgb(element.data, size)
          expect(alpha[0]).toBe(0)
          expect(Math.max(...alpha)).toBe(255)
        } else {
          const info = readPngInfo(element.data)
          expect([info.width, info.height, info.colorType]).toEqual([
            size,
            size,
            6,
          ])
        }
      }
      break
    }
    case 'bmp': {
      expect(readBmpHeader(data)).toMatchObject({
        width: asset.width,
        height: asset.height,
        bitsPerPixel: 24,
        compression: 0,
      })
      break
    }
    case 'tiff': {
      expect(readTiffPages(data)).toEqual([
        {
          width: asset.width,
          height: asset.height,
          compression: 8,
          samplesPerPixel: 3,
          dpi: 72,
        },
        {
          width: (asset.width ?? 0) * 2,
          height: (asset.height ?? 0) * 2,
          compression: 8,
          samplesPerPixel: 3,
          dpi: 144,
        },
      ])
      break
    }
    case 'copy': {
      const source = await loadBrandSvg(asset.source)
      expect(data.toString('utf8')).toBe(source)
      break
    }
    default:
      throw new Error(`unexpected kind ${asset.kind}`)
  }
}

describe('brand asset containers', () => {
  it('stores small ICO images as masked DIBs and 256 px images as PNG', () => {
    const transparent = solid(16, 0)
    const ico = encodeIco([solid(256, 255), transparent])
    const images = readIco(ico)
    expect(images.map(({ width, format }) => [width, format])).toEqual([
      [256, 'png'],
      [16, 'dib'],
    ])
    const dib = images[1].data
    expect(dib).toHaveLength(40 + 16 * 16 * 4 + 4 * 16)
    // Fully transparent pixels are set in the AND mask.
    expect(dib[40 + 16 * 16 * 4]).toBe(0xff)
  })

  it('round-trips ARGB run-length channels', () => {
    const image = solid(16, 255)
    image.rgba.set([1, 2, 3, 4, 5, 6, 7, 8], 0)
    const [alpha, red] = decodeIcnsArgb(encodeIcnsArgb(image), 16)
    expect(alpha[0]).toBe(4)
    expect(alpha[1]).toBe(8)
    expect(alpha[2]).toBe(255)
    expect(red[1]).toBe(5)
  })

  it('writes ICNS headers whose lengths cover each element', () => {
    const png = encodePng(1, 1, Buffer.from([0, 0, 0, 0]))
    const icns = encodeIcns([{ type: 'ic07', data: png }])
    expect(icns.readUInt32BE(4)).toBe(icns.length)
    expect(readIcns(icns)).toEqual([{ type: 'ic07', data: png }])
  })

  it('writes a multi-page TIFF with per-page resolution', () => {
    const tiff = encodeTiff([
      { width: 2, height: 1, rgb: Buffer.alloc(6, 9), dpi: 72 },
      { width: 4, height: 2, rgb: Buffer.alloc(24, 9), dpi: 144 },
    ])
    expect(readTiffPages(tiff).map(({ width, dpi }) => [width, dpi])).toEqual([
      [2, 72],
      [4, 144],
    ])
  })

  it('renders the app icon with transparent corners and straight alpha', async () => {
    const icon = await renderSvg(await loadBrandSvg('karox-icon'), 64)
    expect(icon.rgba[3]).toBe(0)
    const centre = (32 * 64 + 32) * 4
    expect(icon.rgba[centre + 3]).toBe(255)
  })
})

describe('build-brand-assets', () => {
  let outDir: string

  beforeAll(async () => {
    outDir = await mkdtemp(path.join(os.tmpdir(), 'brand-assets-'))
    await buildBrandAssets({ outDir, log: () => {} })
  }, 120_000)

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true })
  })

  it.each(BRAND_ASSETS.map((asset) => [asset.output, asset] as const))(
    'generates %s with the expected structure',
    async (_output, asset) => {
      await expectAssetShape(outDir, asset as Asset)
    }
  )

  it.each(BRAND_ASSETS.map((asset) => [asset.output, asset] as const))(
    'commits %s with the expected structure',
    async (_output, asset) => {
      await expectAssetShape(REPOSITORY_ROOT, asset as Asset)
    }
  )
})
