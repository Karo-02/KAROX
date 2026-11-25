// Renders every product icon and brand bitmap from the SVG sources in
// build/brand/ and writes them over the shipped asset paths.
//
//   pnpm run build:brand-assets
//
// Rasterization uses @resvg/resvg-wasm. The ICO, ICNS, PNG and TIFF
// containers are written here in plain Node, and the NSIS bitmaps reuse the
// 24-bit BMP encoder from render-installer-images.mjs, so no ImageMagick or
// platform icon tool is needed. Outputs are committed; re-run this script
// after editing a source SVG and review the results before committing.
// Regenerated build/ artwork is pinned by TRUSTED_INPUT_SHA256 in
// release-signing-input.mjs; update those digests in the same change.
//
// Layout sources may reference another brand SVG with
// <image href="karox-*.svg">; the reference is inlined as a data URL before
// rendering, so it stays vector at every output size.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { encodeBmp24 } from './render-installer-images.mjs'

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)
const SOURCE_DIR = 'build/brand'
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** Pixel sizes at or below this use the `-small.svg` artwork when present. */
export const SMALL_ARTWORK_MAX_SIZE = 32

export const APP_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
export const TORRENT_ICO_SIZES = [
  16, 20, 24, 32, 40, 48, 60, 64, 72, 80, 96, 128, 256,
]
export const FAVICON_SIZES = [16, 32, 48]

/**
 * ICNS element types in the order iconutil writes them. ic04 and ic05 use the
 * ARGB run-length format; every other element embeds a PNG.
 */
export const ICNS_TYPES = [
  { type: 'ic12', size: 64 }, // 32 pt @2x
  { type: 'ic07', size: 128 },
  { type: 'ic13', size: 256 }, // 128 pt @2x
  { type: 'ic08', size: 256 },
  { type: 'ic04', size: 16, argb: true },
  { type: 'ic14', size: 512 }, // 256 pt @2x
  { type: 'ic09', size: 512 },
  { type: 'ic05', size: 32, argb: true },
  { type: 'ic10', size: 1024 }, // 512 pt @2x
  { type: 'ic11', size: 32 }, // 16 pt @2x
]

/** Tray artwork colours: asset names describe the menu bar background. */
export const TRAY_THEMES = {
  dark: { glyph: '#FFFFFF', activity: '#3CF0D8' },
  light: { glyph: '#15171F', activity: '#2F80FF' },
}

/**
 * Tray PNGs keep the dimensions of the assets they replace: both the @1x and
 * @2x files are 32 x 32 px.
 */
export const TRAY_PNG_SIZE = 32

/** Every generated file, its container format and pixel geometry. */
export const BRAND_ASSETS = [
  { output: 'build/icon.icns', kind: 'icns', source: 'karox-icon' },
  {
    output: 'build/icon.ico',
    kind: 'ico',
    source: 'karox-icon',
    sizes: APP_ICO_SIZES,
  },
  { output: 'build/256x256.png', kind: 'png', source: 'karox-icon', size: 256 },
  {
    output: 'public/app-icon.png',
    kind: 'png',
    source: 'karox-icon',
    size: 512,
  },
  {
    output: 'public/favicon.ico',
    kind: 'ico',
    source: 'karox-icon',
    sizes: FAVICON_SIZES,
  },
  {
    output: 'public/apple-touch-icon.png',
    kind: 'png',
    source: 'touch-icon',
    size: 256,
    opaque: true,
  },
  {
    output: 'build/appx/Square150x150Logo.png',
    kind: 'png',
    source: 'touch-icon',
    size: 300,
    opaque: true,
  },
  {
    output: 'build/appx/Square44x44Logo.png',
    kind: 'png',
    source: 'touch-icon',
    size: 88,
    opaque: true,
  },
  {
    output: 'build/appx/StoreLogo.png',
    kind: 'png',
    source: 'touch-icon',
    size: 100,
    opaque: true,
  },
  {
    output: 'build/appx/Wide310x150Logo.png',
    kind: 'png',
    source: 'appx-wide-310',
    width: 620,
    height: 300,
    opaque: true,
  },
  { output: 'build/torrent.icns', kind: 'icns', source: 'karox-torrent' },
  {
    output: 'build/torrent.ico',
    kind: 'ico',
    source: 'karox-torrent',
    sizes: TORRENT_ICO_SIZES,
  },
  {
    output: 'build/installerHeader.bmp',
    kind: 'bmp',
    source: 'installer-header',
    width: 150,
    height: 57,
  },
  {
    output: 'build/installerSidebar.bmp',
    kind: 'bmp',
    source: 'installer-sidebar',
    width: 164,
    height: 314,
  },
  {
    output: 'build/background.tiff',
    kind: 'tiff',
    source: 'dmg-background',
    width: 540,
    height: 380,
  },
  { output: 'extra/tray/tray.svg', kind: 'copy', source: 'karox-tray' },
  ...['dark', 'light'].flatMap((theme) =>
    ['normal', 'active'].flatMap((state) =>
      ['1x', '2x'].map((scale) => ({
        output: `extra/tray/mo-tray-${theme}-${state}@${scale}.png`,
        kind: 'tray',
        source: state === 'active' ? 'karox-tray-active' : 'karox-tray',
        theme,
        size: TRAY_PNG_SIZE,
      }))
    )
  ),
  ...['normal', 'active'].flatMap((state) => [
    {
      output: `extra/tray/mo-tray-colorful-${state}.png`,
      kind: 'png',
      source: 'karox-icon',
      size: 512,
      badge: state === 'active',
    },
    {
      output: `extra/tray/mo-tray-colorful-${state}.ico`,
      kind: 'ico',
      source: 'karox-icon',
      sizes: APP_ICO_SIZES,
      badge: state === 'active',
    },
  ]),
]

// ─── Rendering ──────────────────────────────────────────────

let resvgPromise

async function loadResvg() {
  resvgPromise ??= (async () => {
    const resvg = await import('@resvg/resvg-wasm')
    const require = createRequire(import.meta.url)
    const wasm = await readFile(
      require.resolve('@resvg/resvg-wasm/index_bg.wasm')
    )
    await resvg.initWasm(wasm)
    return resvg
  })()
  return resvgPromise
}

function svgDataUrl(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

/** Reads a brand SVG and inlines the brand SVGs its <image> elements use. */
export async function loadBrandSvg(name, { rootDir = REPOSITORY_ROOT } = {}) {
  const file = name.endsWith('.svg') ? name : `${name}.svg`
  const svg = await readFile(path.join(rootDir, SOURCE_DIR, file), 'utf8')
  const references = [...svg.matchAll(/<image\b[^>]*\bhref="([\w-]+\.svg)"/g)]
  let resolved = svg
  for (const [, reference] of references) {
    const inner = await loadBrandSvg(reference, { rootDir })
    resolved = resolved.replaceAll(
      `href="${reference}"`,
      `href="${svgDataUrl(inner)}"`
    )
  }
  return resolved
}

/** Renders SVG text at an exact pixel width into straight-alpha RGBA. */
export async function renderSvg(svg, width) {
  const { Resvg } = await loadResvg()
  const rendered = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
  }).render()
  // resvg returns premultiplied pixels; containers expect straight alpha.
  const rgba = Buffer.from(rendered.pixels)
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]
    if (alpha === 0 || alpha === 255) continue
    for (let c = 0; c < 3; c++) {
      rgba[i + c] = Math.min(255, Math.round((rgba[i + c] * 255) / alpha))
    }
  }
  return { width: rendered.width, height: rendered.height, rgba }
}

function artworkName(base, size, available) {
  const small = `${base}-small`
  return size <= SMALL_ARTWORK_MAX_SIZE && available.has(small) ? small : base
}

function overlaySvg(baseSvg, overlay) {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
    `<image href="${svgDataUrl(baseSvg)}" width="32" height="32"/>`,
    `<image href="${svgDataUrl(overlay)}" width="32" height="32"/>`,
    '</svg>',
  ].join('')
}

function recolorTray(svg, { glyph, activity }) {
  return svg
    .replace(/(<g id="glyph" fill=")[^"]*"/, `$1${glyph}"`)
    .replace(/(<circle id="activity"[^>]*fill=")[^"]*"/, `$1${activity}"`)
}

function toRgb({ width, height, rgba }, label) {
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    if (rgba[i + 3] !== 255) {
      throw new Error(`${label} must be opaque; pixel ${i / 4} is not`)
    }
    rgb[j] = rgba[i]
    rgb[j + 1] = rgba[i + 1]
    rgb[j + 2] = rgba[i + 2]
  }
  return rgb
}

// ─── PNG ────────────────────────────────────────────────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  chunk.write(type, 4, 'latin1')
  data.copy(chunk, 8)
  chunk.writeUInt32BE(
    crc32(chunk.subarray(4, 8 + data.length)),
    8 + data.length
  )
  return chunk
}

/** Encodes 8-bit RGBA (channels 4) or RGB (channels 3) pixels as a PNG. */
export function encodePng(width, height, pixels, channels = 4) {
  const stride = width * channels
  if (pixels.length !== stride * height) {
    throw new Error(`Expected ${stride * height} bytes, got ${pixels.length}`)
  }
  // Pick the PNG filter with the smallest absolute residual for each row.
  const raw = Buffer.alloc((stride + 1) * height)
  const candidate = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * stride, (y + 1) * stride)
    const up = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null
    let bestFilter = 0
    let bestScore = Number.POSITIVE_INFINITY
    let best = Buffer.from(row)
    for (let filter = 0; filter <= 4; filter++) {
      let score = 0
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? row[i - channels] : 0
        const b = up ? up[i] : 0
        const c = up && i >= channels ? up[i - channels] : 0
        let predictor = 0
        if (filter === 1) predictor = a
        else if (filter === 2) predictor = b
        else if (filter === 3) predictor = (a + b) >> 1
        else if (filter === 4) {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        }
        const value = (row[i] - predictor) & 255
        candidate[i] = value
        score += value < 128 ? value : 256 - value
      }
      if (score < bestScore) {
        bestScore = score
        bestFilter = filter
        best = Buffer.from(candidate)
      }
    }
    raw[y * (stride + 1)] = bestFilter
    best.copy(raw, y * (stride + 1) + 1)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = channels === 4 ? 6 : 2
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Reads the dimensions and colour type from a PNG header. */
export function readPngInfo(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG file')
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
  }
}

// ─── ICO ────────────────────────────────────────────────────

/**
 * Encodes a Windows icon. 256 px images are stored as PNG; smaller images use
 * 32-bit BGRA DIBs with an AND mask, matching what Windows tools emit.
 */
export function encodeIco(images) {
  const sorted = [...images].sort((a, b) => b.width - a.width)
  const payloads = sorted.map(({ width, height, rgba }) => {
    if (width >= 256) return encodePng(width, height, rgba)
    const maskStride = Math.ceil(width / 32) * 4
    const dib = Buffer.alloc(40 + width * height * 4 + maskStride * height)
    dib.writeUInt32LE(40, 0)
    dib.writeInt32LE(width, 4)
    dib.writeInt32LE(height * 2, 8) // colour rows plus mask rows
    dib.writeUInt16LE(1, 12)
    dib.writeUInt16LE(32, 14)
    dib.writeUInt32LE(width * height * 4 + maskStride * height, 20)
    const maskOffset = 40 + width * height * 4
    for (let y = 0; y < height; y++) {
      const target = height - 1 - y // bottom-up rows
      for (let x = 0; x < width; x++) {
        const source = (y * width + x) * 4
        const offset = 40 + (target * width + x) * 4
        dib[offset] = rgba[source + 2]
        dib[offset + 1] = rgba[source + 1]
        dib[offset + 2] = rgba[source]
        dib[offset + 3] = rgba[source + 3]
        if (rgba[source + 3] === 0) {
          dib[maskOffset + target * maskStride + (x >> 3)] |= 0x80 >> (x & 7)
        }
      }
    }
    return dib
  })
  const header = Buffer.alloc(6 + 16 * sorted.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sorted.length, 4)
  let offset = header.length
  sorted.forEach(({ width, height }, index) => {
    const entry = 6 + 16 * index
    header[entry] = width >= 256 ? 0 : width
    header[entry + 1] = height >= 256 ? 0 : height
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(payloads[index].length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += payloads[index].length
  })
  return Buffer.concat([header, ...payloads])
}

/** Lists the images in an ICO file. */
export function readIco(buffer) {
  if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) {
    throw new Error('Not an ICO file')
  }
  const count = buffer.readUInt16LE(4)
  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + 16 * index
    const length = buffer.readUInt32LE(entry + 8)
    const offset = buffer.readUInt32LE(entry + 12)
    const data = buffer.subarray(offset, offset + length)
    const png = data.subarray(0, 8).equals(PNG_SIGNATURE)
    return {
      width: buffer[entry] || 256,
      height: buffer[entry + 1] || 256,
      bitCount: buffer.readUInt16LE(entry + 6),
      format: png ? 'png' : 'dib',
      data,
    }
  })
}

// ─── ICNS ───────────────────────────────────────────────────

/** Compresses one channel with the ICNS PackBits variant. */
function packIcnsChannel(channel) {
  const out = []
  let i = 0
  while (i < channel.length) {
    let run = 1
    while (
      run < 130 &&
      i + run < channel.length &&
      channel[i + run] === channel[i]
    ) {
      run++
    }
    if (run >= 3) {
      out.push(0x80 + run - 3, channel[i])
      i += run
      continue
    }
    const start = i
    while (i < channel.length && i - start < 128) {
      if (
        i + 2 < channel.length &&
        channel[i] === channel[i + 1] &&
        channel[i] === channel[i + 2]
      ) {
        break
      }
      i++
    }
    out.push(i - start - 1, ...channel.subarray(start, i))
  }
  return Buffer.from(out)
}

/** Encodes straight-alpha RGBA as an ICNS 'ARGB' element payload. */
export function encodeIcnsArgb({ width, height, rgba }) {
  const planes = [3, 0, 1, 2].map((channel) => {
    const plane = Buffer.alloc(width * height)
    for (let i = 0; i < plane.length; i++) plane[i] = rgba[i * 4 + channel]
    return packIcnsChannel(plane)
  })
  return Buffer.concat([Buffer.from('ARGB', 'latin1'), ...planes])
}

/** Encodes ICNS elements given as { type, data }. */
export function encodeIcns(elements) {
  const chunks = elements.map(({ type, data }) => {
    const header = Buffer.alloc(8)
    header.write(type, 0, 'latin1')
    header.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([header, data])
  })
  const header = Buffer.alloc(8)
  header.write('icns', 0, 'latin1')
  header.writeUInt32BE(8 + chunks.reduce((sum, c) => sum + c.length, 0), 4)
  return Buffer.concat([header, ...chunks])
}

/** Lists the elements in an ICNS file. */
export function readIcns(buffer) {
  if (buffer.toString('latin1', 0, 4) !== 'icns') {
    throw new Error('Not an ICNS file')
  }
  if (buffer.readUInt32BE(4) !== buffer.length) {
    throw new Error('ICNS length does not match the file size')
  }
  const elements = []
  for (let offset = 8; offset < buffer.length; ) {
    const length = buffer.readUInt32BE(offset + 4)
    if (length < 8 || offset + length > buffer.length) {
      throw new Error(`Invalid ICNS element length at ${offset}`)
    }
    elements.push({
      type: buffer.toString('latin1', offset, offset + 4),
      data: buffer.subarray(offset + 8, offset + length),
    })
    offset += length
  }
  return elements
}

// ─── TIFF ───────────────────────────────────────────────────

/**
 * Encodes RGB pages as a multi-page, little-endian, Deflate-compressed TIFF
 * with horizontal differencing. A 72 dpi page followed by a 144 dpi page is
 * the HiDPI layout Finder expects for DMG backgrounds.
 */
export function encodeTiff(pages) {
  const parts = [Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0])]
  let offset = 8
  const firstIfdPointer = 4
  let previousNextPointer = firstIfdPointer
  const patches = []
  for (const { width, height, rgb, dpi } of pages) {
    const stride = width * 3
    const differenced = Buffer.alloc(rgb.length)
    for (let y = 0; y < height; y++) {
      for (let i = 0; i < stride; i++) {
        const index = y * stride + i
        differenced[index] =
          i >= 3 ? (rgb[index] - rgb[index - 3]) & 255 : rgb[index]
      }
    }
    const strip = zlib.deflateSync(differenced, { level: 9 })
    const entries = [
      [256, 4, 1, width],
      [257, 4, 1, height],
      [258, 3, 3, null], // BitsPerSample, stored out of line
      [259, 3, 1, 8], // Adobe Deflate
      [262, 3, 1, 2], // RGB
      [273, 4, 1, null], // StripOffsets
      [277, 3, 1, 3],
      [278, 4, 1, height],
      [279, 4, 1, strip.length],
      [282, 5, 1, null], // XResolution
      [283, 5, 1, null], // YResolution
      [284, 3, 1, 1], // chunky
      [296, 3, 1, 2], // inches
      [317, 3, 1, 2], // horizontal differencing predictor
    ]
    const ifdSize = 2 + entries.length * 12 + 4
    const ifdOffset = offset
    const bitsOffset = ifdOffset + ifdSize
    const resolutionOffset = bitsOffset + 6
    const stripOffset = resolutionOffset + 8
    const ifd = Buffer.alloc(ifdSize + 6 + 8)
    ifd.writeUInt16LE(entries.length, 0)
    entries.forEach(([tag, type, count, value], index) => {
      const at = 2 + index * 12
      ifd.writeUInt16LE(tag, at)
      ifd.writeUInt16LE(type, at + 2)
      ifd.writeUInt32LE(count, at + 4)
      let field = value
      if (tag === 258) field = bitsOffset
      else if (tag === 273) field = stripOffset
      else if (tag === 282 || tag === 283) field = resolutionOffset
      if (type === 3 && count === 1) ifd.writeUInt16LE(field, at + 8)
      else ifd.writeUInt32LE(field, at + 8)
    })
    ifd.writeUInt16LE(8, ifdSize)
    ifd.writeUInt16LE(8, ifdSize + 2)
    ifd.writeUInt16LE(8, ifdSize + 4)
    ifd.writeUInt32LE(dpi, ifdSize + 6)
    ifd.writeUInt32LE(1, ifdSize + 10)
    patches.push([previousNextPointer, ifdOffset])
    previousNextPointer = ifdOffset + ifdSize - 4
    const padding = Buffer.alloc(strip.length % 2)
    parts.push(ifd, strip, padding)
    offset = stripOffset + strip.length + padding.length
  }
  const tiff = Buffer.concat(parts)
  for (const [pointer, value] of patches) tiff.writeUInt32LE(value, pointer)
  return tiff
}

/** Lists the page geometry of a little-endian TIFF. */
export function readTiffPages(buffer) {
  if (buffer.readUInt32LE(0) !== 0x002a4949) {
    throw new Error('Not a little-endian TIFF file')
  }
  const pages = []
  for (let ifd = buffer.readUInt32LE(4); ifd !== 0; ) {
    const count = buffer.readUInt16LE(ifd)
    const page = {}
    for (let index = 0; index < count; index++) {
      const at = ifd + 2 + index * 12
      const tag = buffer.readUInt16LE(at)
      const type = buffer.readUInt16LE(at + 2)
      const value =
        type === 3 ? buffer.readUInt16LE(at + 8) : buffer.readUInt32LE(at + 8)
      if (tag === 256) page.width = value
      else if (tag === 257) page.height = value
      else if (tag === 259) page.compression = value
      else if (tag === 277) page.samplesPerPixel = value
      else if (tag === 282) {
        page.dpi = buffer.readUInt32LE(value) / buffer.readUInt32LE(value + 4)
      }
    }
    pages.push(page)
    ifd = buffer.readUInt32LE(ifd + 2 + count * 12)
  }
  return pages
}

// ─── Asset builders ─────────────────────────────────────────

async function createRenderer(rootDir) {
  const cache = new Map()
  const svg = async (name) => {
    if (!cache.has(name)) cache.set(name, await loadBrandSvg(name, { rootDir }))
    return cache.get(name)
  }
  const available = new Set()
  for (const asset of BRAND_ASSETS) {
    for (const name of [asset.source, `${asset.source}-small`]) {
      try {
        await svg(name)
        available.add(name)
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
    }
  }
  return {
    svg,
    /** Renders a square icon, choosing small artwork and the badge overlay. */
    async icon(base, size, { badge = false } = {}) {
      let source = await svg(artworkName(base, size, available))
      if (badge) source = overlaySvg(source, await svg('karox-activity-badge'))
      return renderSvg(source, size)
    },
  }
}

async function buildAsset(asset, renderer) {
  switch (asset.kind) {
    case 'copy':
      return Buffer.from(await renderer.svg(asset.source))
    case 'png': {
      const image = asset.size
        ? await renderer.icon(asset.source, asset.size, asset)
        : await renderSvg(await renderer.svg(asset.source), asset.width)
      return asset.opaque
        ? encodePng(image.width, image.height, toRgb(image, asset.output), 3)
        : encodePng(image.width, image.height, image.rgba)
    }
    case 'ico': {
      const images = []
      for (const size of asset.sizes) {
        images.push(await renderer.icon(asset.source, size, asset))
      }
      return encodeIco(images)
    }
    case 'icns': {
      const elements = []
      for (const { type, size, argb } of ICNS_TYPES) {
        const image = await renderer.icon(asset.source, size)
        elements.push({
          type,
          data: argb
            ? encodeIcnsArgb(image)
            : encodePng(image.width, image.height, image.rgba),
        })
      }
      return encodeIcns(elements)
    }
    case 'tray': {
      const svg = recolorTray(
        await renderer.svg(asset.source),
        TRAY_THEMES[asset.theme]
      )
      const image = await renderSvg(svg, asset.size)
      return encodePng(image.width, image.height, image.rgba)
    }
    case 'bmp': {
      const image = await renderSvg(
        await renderer.svg(asset.source),
        asset.width
      )
      return encodeBmp24(image.width, image.height, toRgb(image, asset.output))
    }
    case 'tiff': {
      const source = await renderer.svg(asset.source)
      const pages = []
      for (const scale of [1, 2]) {
        const image = await renderSvg(source, asset.width * scale)
        pages.push({
          width: image.width,
          height: image.height,
          rgb: toRgb(image, asset.output),
          dpi: 72 * scale,
        })
      }
      return encodeTiff(pages)
    }
    default:
      throw new Error(`Unknown asset kind ${asset.kind}`)
  }
}

/** Renders the brand assets into `outDir` (the repository by default). */
export async function buildBrandAssets({
  rootDir = REPOSITORY_ROOT,
  outDir = rootDir,
  assets = BRAND_ASSETS,
  log = console.log,
} = {}) {
  const renderer = await createRenderer(rootDir)
  const written = []
  for (const asset of assets) {
    const data = await buildAsset(asset, renderer)
    const target = path.join(outDir, asset.output)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, data)
    log(`${asset.output}  ${(data.length / 1024).toFixed(1)} KiB`)
    written.push(target)
  }
  return written
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  await buildBrandAssets()
}
