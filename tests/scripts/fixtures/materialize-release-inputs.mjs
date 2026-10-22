// Recreates a recorded release-input tree (see release-inputs-*.json) in a
// temporary directory, the way the Assemble job downloads it.
//
// The recorded manifests are the electron-builder YAML of a real tag run.
// Package bytes are not stored, so each package becomes a small deterministic
// placeholder of the recorded name, and each manifest keeps its recorded text
// except for the per-file sha512 and size values, which are rewritten to the
// placeholder's so the assembler and the verifier can check them. AppImage
// zsync sidecars are regenerated for the placeholder AppImage for the same
// reason.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { load } from 'js-yaml'

const PLACEHOLDER_SCALE = 4096
const PLACEHOLDER_MIN_BYTES = 64

export async function loadReleaseInputsFixture(name) {
  const file = path.join(import.meta.dirname, name)
  return JSON.parse(await readFile(file, 'utf8'))
}

export async function materializeReleaseInputs(
  fixture,
  inputDirectory,
  { version = fixture.version } = {}
) {
  const rename = (value) => value.replaceAll(fixture.version, version)
  const placeholders = new Map()
  const written = []

  const write = async (relativePath, content) => {
    const file = path.join(inputDirectory, relativePath)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
    written.push(relativePath)
  }

  for (const artifact of fixture.artifacts) {
    const manifestNames = new Set(Object.keys(artifact.manifests))
    const files = artifact.files.filter((file) => !manifestNames.has(file.name))
    // zsync sidecars describe their AppImage, so write AppImages first.
    files.sort(
      (left, right) =>
        Number(left.name.endsWith('.zsync')) -
        Number(right.name.endsWith('.zsync'))
    )
    for (const file of files) {
      const name = rename(file.name)
      const relativePath = path.join(artifact.path, name)
      const content = name.endsWith('.AppImage.zsync')
        ? zsyncFor(
            path.basename(name, '.zsync'),
            placeholders.get(path.basename(name, '.zsync'))
          )
        : placeholderBytes(name, file.size)
      placeholders.set(path.basename(name), content)
      await write(relativePath, content)
    }
  }

  for (const artifact of fixture.artifacts) {
    for (const [manifestName, recorded] of Object.entries(artifact.manifests)) {
      const listed = artifact.files.find((file) => file.name === manifestName)
      if (Buffer.byteLength(recorded) !== listed?.size) {
        throw new Error(`${manifestName}: recorded text does not match listing`)
      }
      await write(
        path.join(artifact.path, rename(manifestName)),
        rewriteManifest(rename(recorded), placeholders)
      )
    }
  }

  return { inputDirectory, files: written.sort() }
}

function placeholderBytes(name, recordedSize) {
  const size = Math.max(
    PLACEHOLDER_MIN_BYTES,
    Math.ceil(recordedSize / PLACEHOLDER_SCALE)
  )
  const pattern = Buffer.from(`${name} placeholder (${recordedSize} bytes)\n`)
  const content = Buffer.alloc(size)
  for (let offset = 0; offset < size; offset += pattern.length) {
    pattern.copy(content, offset)
  }
  return content
}

function zsyncFor(appImageName, appImage) {
  if (!appImage) throw new Error(`${appImageName}: AppImage is missing`)
  return Buffer.from(
    'zsync: 0.6.2\n' +
      `Filename: ${appImageName}\n` +
      'Blocksize: 2048\n' +
      `Length: ${appImage.length}\n` +
      'Hash-Lengths: 1,2,4\n' +
      `URL: ${appImageName}\n` +
      `SHA-1: ${createHash('sha1').update(appImage).digest('hex')}\n\n` +
      'checksum-payload'
  )
}

// Rewrites only the sha512 and size values of each files[] entry (and the
// legacy top-level sha512, which repeats one of them); every other byte of
// the recorded manifest is kept.
function rewriteManifest(text, placeholders) {
  const document = load(text)
  let result = text
  for (const file of document.files) {
    const content = placeholders.get(file.url)
    if (!content) throw new Error(`${file.url}: no placeholder for manifest`)
    const sha512 = createHash('sha512').update(content).digest('base64')
    result = result.replaceAll(
      `sha512: ${file.sha512}\n`,
      `sha512: ${sha512}\n`
    )
    const entry = `  - url: ${file.url}\n`
    const start = result.indexOf(entry)
    const sizeLine = `    size: ${file.size}\n`
    const sizeAt = result.indexOf(sizeLine, start)
    const nextEntry = result.indexOf('  - url: ', start + entry.length)
    if (start < 0 || sizeAt < 0 || (nextEntry >= 0 && sizeAt > nextEntry)) {
      throw new Error(`${file.url}: recorded manifest entry has no size`)
    }
    result =
      result.slice(0, sizeAt) +
      `    size: ${content.length}\n` +
      result.slice(sizeAt + sizeLine.length)
  }
  return result
}
