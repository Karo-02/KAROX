import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// The desktop release publishes one of two explicit platform sets:
//
//   - `full`: macOS (arm64, x64), Linux (x64, arm64), and Windows (x64).
//   - `without-macos`: Linux and Windows only. A tag release selects it only
//     when the macos-release-signing environment holds none of the Apple
//     signing secrets; the release notes must then say that macOS is not
//     included (enforced by the release preflight).
//
// There is no other subset. Every target of the selected set must build,
// finalize, assemble, and verify, so a failing Linux or Windows job still
// blocks the release. This module only uses Node builtins: the preflight job
// runs it before any dependency installation.

export const MACOS_SIGNING_SECRET_NAMES = Object.freeze([
  'MAC_CERTS',
  'MAC_CERTS_PASSWORD',
  'API_KEY',
  'API_KEY_ID',
  'API_KEY_ISSUER_ID',
])

export const RELEASE_PLATFORM_SETS = Object.freeze({
  full: Object.freeze({
    macos: true,
    targets: Object.freeze([
      'darwin-arm64',
      'darwin-x64',
      'linux-x64',
      'linux-arm64',
      'win32-x64',
    ]),
  }),
  'without-macos': Object.freeze({
    macos: false,
    targets: Object.freeze(['linux-x64', 'linux-arm64', 'win32-x64']),
  }),
})

export const DEFAULT_RELEASE_PLATFORM_SET = 'full'

/** Native build matrix of `.github/workflows/release.yml` (job `build`). */
export const RELEASE_BUILD_MATRIX = Object.freeze([
  {
    target: 'darwin-arm64',
    os: 'macos-26',
    platform: 'darwin',
    arch: 'arm64',
    rust_target: 'aarch64-apple-darwin',
    electron_builder_args: '--mac --arm64',
    resources_dir: 'release/mac-arm64/KAROX.app/Contents/Resources',
    app_path: 'release/mac-arm64/KAROX.app',
  },
  {
    target: 'darwin-x64',
    os: 'macos-26-intel',
    platform: 'darwin',
    arch: 'x64',
    rust_target: 'x86_64-apple-darwin',
    electron_builder_args: '--mac --x64',
    resources_dir: 'release/mac/KAROX.app/Contents/Resources',
    app_path: 'release/mac/KAROX.app',
  },
  {
    target: 'linux-x64',
    os: 'ubuntu-22.04',
    platform: 'linux',
    arch: 'x64',
    rust_target: 'x86_64-unknown-linux-musl',
    electron_builder_args: '--linux deb rpm pacman AppImage --x64',
    resources_dir: 'release/linux-unpacked/resources',
    app_path: 'release/linux-unpacked',
  },
  {
    target: 'linux-arm64',
    os: 'ubuntu-22.04-arm',
    platform: 'linux',
    arch: 'arm64',
    rust_target: 'aarch64-unknown-linux-musl',
    electron_builder_args: '--linux deb rpm pacman AppImage --arm64',
    resources_dir: 'release/linux-arm64-unpacked/resources',
    app_path: 'release/linux-arm64-unpacked',
  },
  {
    target: 'win32-x64',
    os: 'windows-2025',
    platform: 'win32',
    arch: 'x64',
    rust_target: 'x86_64-pc-windows-msvc',
    electron_builder_args: '--win --x64',
    resources_dir: 'release/win-unpacked/resources',
    app_path: 'release/win-unpacked',
  },
])

/** Isolated finalization matrix of `.github/workflows/release.yml` (job `sign`). */
export const RELEASE_FINALIZE_MATRIX = Object.freeze([
  {
    target: 'darwin-arm64',
    os: 'macos-26',
    platform: 'darwin',
    arch: 'arm64',
    signing_environment: 'macos-release-signing',
    electron_builder_args: '--mac --arm64',
    resources_dir: 'release/mac-arm64/KAROX.app/Contents/Resources',
    app_path: 'release/mac-arm64/KAROX.app',
    electron_sha256:
      '2a1d54d0c4c5fd0b16c9627e8d6cd5730ae564f0f3a0bdda7c7f97391069e552',
  },
  {
    target: 'darwin-x64',
    os: 'macos-26-intel',
    platform: 'darwin',
    arch: 'x64',
    signing_environment: 'macos-release-signing',
    electron_builder_args: '--mac --x64',
    resources_dir: 'release/mac/KAROX.app/Contents/Resources',
    app_path: 'release/mac/KAROX.app',
    electron_sha256:
      'a7c09e80e349ac9efc452c1cf6ae481eae22c3cc0421795a7f520c6086ffc0fb',
  },
  {
    target: 'win32-x64',
    os: 'windows-2025',
    platform: 'win32',
    arch: 'x64',
    signing_environment: 'windows-release-signing',
    electron_builder_args: '--win --x64',
    resources_dir: 'release/win-unpacked/resources',
    app_path: 'release/win-unpacked',
    electron_sha256:
      'b3405d8847bc5054cd16272f538d22ba5b73032945e85cef26241f7135035278',
  },
])

export function resolveReleasePlatformSet(name) {
  if (typeof name !== 'string' || !Object.hasOwn(RELEASE_PLATFORM_SETS, name)) {
    throw new Error(
      `Unknown release platform set: ${String(name)}; expected ${Object.keys(
        RELEASE_PLATFORM_SETS
      ).join(' or ')}`
    )
  }
  const set = RELEASE_PLATFORM_SETS[name]
  return { name, macos: set.macos, targets: [...set.targets] }
}

/**
 * A tag release derives the set from the macOS signing probe, which reports
 * exactly `true` (all Apple secrets present) or `false` (none present); a
 * partial secret set fails the probe itself. A manual dispatch never signs,
 * so it names the set to exercise explicitly.
 */
export function selectReleasePlatformSet({
  eventName,
  macosSigningAvailable,
  dispatchPlatformSet,
}) {
  if (eventName === 'push') {
    if (macosSigningAvailable === 'true')
      return resolveReleasePlatformSet('full')
    if (macosSigningAvailable === 'false') {
      return resolveReleasePlatformSet('without-macos')
    }
    throw new Error(
      `macOS signing availability must be exactly "true" or "false", got ${JSON.stringify(
        macosSigningAvailable
      )}`
    )
  }
  if (eventName === 'workflow_dispatch') {
    return resolveReleasePlatformSet(dispatchPlatformSet)
  }
  throw new Error(`Unsupported release event: ${eventName}`)
}

export function releaseBuildMatrix(platformSet) {
  const { targets } = resolveReleasePlatformSet(platformSet)
  return RELEASE_BUILD_MATRIX.filter((entry) => targets.includes(entry.target))
}

export function releaseFinalizeMatrix(platformSet) {
  const { targets } = resolveReleasePlatformSet(platformSet)
  return RELEASE_FINALIZE_MATRIX.filter((entry) =>
    targets.includes(entry.target)
  )
}

function parseArgs(argv) {
  const options = { githubOutput: process.env.GITHUB_OUTPUT }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--github-output') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) {
        throw new Error(`${argument} requires a value`)
      }
      options.githubOutput = value
    } else {
      throw new Error(`Unknown argument: ${argument}`)
    }
  }
  return options
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (!options.githubOutput) {
    throw new Error('Expected --github-output or GITHUB_OUTPUT')
  }
  const platformSet = selectReleasePlatformSet({
    eventName: process.env.RELEASE_EVENT_NAME ?? process.env.GITHUB_EVENT_NAME,
    macosSigningAvailable: process.env.MACOS_SIGNING_AVAILABLE,
    dispatchPlatformSet: process.env.DISPATCH_PLATFORM_SET,
  })
  appendFileSync(
    options.githubOutput,
    [
      `platform_set=${platformSet.name}`,
      `macos=${platformSet.macos}`,
      `build_matrix=${JSON.stringify(releaseBuildMatrix(platformSet.name))}`,
      `finalize_matrix=${JSON.stringify(
        releaseFinalizeMatrix(platformSet.name)
      )}`,
      '',
    ].join('\n'),
    'utf8'
  )
  console.log(
    `Release platform set: ${platformSet.name} (${platformSet.targets.join(', ')})`
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main()
}
