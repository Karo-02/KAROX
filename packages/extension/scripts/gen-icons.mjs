// Renders the extension's toolbar, store and options icons from the KAROX
// brand artwork in build/brand/ (the same sources the app icons use).
//
//   node packages/extension/scripts/gen-icons.mjs
//
// Outputs are committed under public/. Grey variants (disconnected toolbar
// state) are the colour render desaturated with Rec. 601 luma weights.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  encodePng,
  loadBrandSvg,
  renderSvg,
  SMALL_ARTWORK_MAX_SIZE,
} from '../../../scripts/build-brand-assets.mjs'

const publicDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../public'
)

const COLOR_SIZES = [16, 32, 48, 96, 128]
const GREY_SIZES = [16, 32]

function grey({ width, height, rgba }) {
  const out = Buffer.from(rgba)
  for (let i = 0; i < out.length; i += 4) {
    const y = Math.round(
      0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2]
    )
    out[i] = out[i + 1] = out[i + 2] = y
  }
  return { width, height, rgba: out }
}

async function render(size) {
  const name =
    size <= SMALL_ARTWORK_MAX_SIZE ? 'karox-icon-small' : 'karox-icon'
  return renderSvg(await loadBrandSvg(name), size)
}

async function write(relative, image) {
  const target = path.join(publicDir, relative)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, encodePng(image.width, image.height, image.rgba))
  console.log(`wrote public/${relative}`)
}

for (const size of COLOR_SIZES) {
  const image = await render(size)
  await write(`icons/icon-${size}.png`, image)
  if (size === 128) await write('app-icon.png', image)
  if (GREY_SIZES.includes(size)) {
    await write(`icons/icon-${size}-grey.png`, grey(image))
  }
}
