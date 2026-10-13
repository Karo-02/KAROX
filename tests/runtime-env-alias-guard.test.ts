import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  RUNTIME_ENV_SUFFIXES,
  RuntimeEnv,
} from '../src/shared/constants/runtime-env'

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'src')

/**
 * Server-shell suffixes that still use raw `MOTRIX_<suffix>` reads. They are
 * pending the server package, which migrates each reader to `resolveEnvAlias`,
 * adds the suffixes to `RuntimeEnv`, and deletes the matching entries from
 * `PENDING_SERVER_FILES` (this test fails on stale entries). Suffixes that are
 * already registered are listed once, in the registry, not here.
 */
const PENDING_SERVER_SUFFIXES = [
  'DATA_DIR',
  'TEMP_DIR',
  'EXTRA_DIR',
  'ARIA2_BIN',
  'PLUGIN_DIR',
  'BUILTIN_PLUGIN_DIR',
  'PLUGIN_IMPORT_DIRS',
  'PLUGIN_INSTALL_URLS',
  'ALLOW_UNMANAGED_PLUGINS',
  'ALLOWED_SAVE_DIRS',
  'OPERATOR_TOKEN',
  'PUBLIC_URL',
  'REMOTE_EXTENSION_ENABLED',
  'REMOTE_EXTENSION_PUBLIC_URL',
  'ALLOW_INSECURE_OPERATOR_HTTP',
  'MDXP_HOST',
  'MDXP_PORT',
  'ARIA2_RPC_LISTEN_ALL',
  'TORRENT_BODY_LIMIT_MIB',
  'HOST_LANGUAGE',
  'RENDERER_DIR',
  'APP_VERSION',
]

/**
 * Server files that still read a guarded variable by its raw MOTRIX_ name.
 * The server package removes entries as it migrates each file.
 */
const PENDING_SERVER_FILES = new Set([
  'src/server/bridge/remote-extension-config.ts',
  'src/server/download-path-policy.ts',
  'src/server/environment.ts',
  'src/server/index.ts',
  'src/server/operator-admin.ts',
  'src/server/operator-token.ts',
  'src/server/platform/services.ts',
  'src/server/plugin/capability-host.ts',
  'src/server/plugin/community-policy.ts',
  'src/server/plugin/ffmpeg-detect-server.ts',
  'src/server/plugin/plugins-dir.ts',
  'src/server/plugin/server-bootstrap-installer.ts',
  'src/server/runtime-directories.ts',
])

/** The one module that may spell the deprecated prefix. */
const ALIAS_HELPER_FILES = new Set([
  'src/shared/lib/env-alias.ts',
  'src/shared/lib/env-alias-diagnostics.ts',
])

function listSourceFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue
      files.push(...listSourceFiles(full))
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec|e2e|integration)\.(ts|tsx)$/.test(entry.name)
    ) {
      files.push(full)
    }
  }
  return files
}

/** Remove comments so prose that mentions a variable is not flagged. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

function rawLegacyUses(
  source: string,
  suffixes: readonly string[]
): { suffix: string; line: number }[] {
  const code = stripComments(source)
  const uses: { suffix: string; line: number }[] = []
  for (const suffix of suffixes) {
    const pattern = new RegExp(`MOTRIX_${suffix}(?![A-Z0-9_])`, 'g')
    for (const match of code.matchAll(pattern)) {
      const line = code.slice(0, match.index).split('\n').length
      uses.push({ suffix, line })
    }
  }
  return uses
}

function scan(suffixes: readonly string[]): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const file of listSourceFiles(SRC)) {
    const relative = path.relative(ROOT, file).split(path.sep).join('/')
    if (ALIAS_HELPER_FILES.has(relative)) continue
    const uses = rawLegacyUses(readFileSync(file, 'utf8'), suffixes)
    if (uses.length > 0) {
      found.set(
        relative,
        uses.map((use) => `${relative}:${use.line} MOTRIX_${use.suffix}`)
      )
    }
  }
  return found
}

describe('runtime environment alias guard', () => {
  const guarded = [...RUNTIME_ENV_SUFFIXES, ...PENDING_SERVER_SUFFIXES]
  const found = scan(guarded)

  it('keeps raw MOTRIX_ reads of app-owned variables out of desktop and core code', () => {
    const violations = [...found.entries()]
      .filter(([file]) => !PENDING_SERVER_FILES.has(file))
      .flatMap(([, uses]) => uses)

    expect(
      violations,
      'Read app-owned variables with resolveEnvAlias(env, RuntimeEnv.<NAME>) from @shared/lib/env-alias'
    ).toEqual([])
  })

  it('lists no pending server file that has already been migrated', () => {
    const stale = [...PENDING_SERVER_FILES].filter((file) => !found.has(file))

    expect(
      stale,
      'Remove migrated files from PENDING_SERVER_FILES in this test'
    ).toEqual([])
  })

  it('does not list a pending suffix that the registry already owns', () => {
    const registered = new Set<string>(RUNTIME_ENV_SUFFIXES)

    expect(PENDING_SERVER_SUFFIXES.filter((s) => registered.has(s))).toEqual([])
  })

  it('detects raw reads in every access style', () => {
    const suffixes = [RuntimeEnv.USER_DATA]
    const sources = [
      'const v = process.env.MOTRIX_USER_DATA',
      "const v = env['MOTRIX_USER_DATA']",
      'const { MOTRIX_USER_DATA: v } = process.env',
      "throw new Error('MOTRIX_USER_DATA must be absolute')",
    ]

    for (const source of sources) {
      expect(rawLegacyUses(source, suffixes)).toHaveLength(1)
    }
    expect(
      rawLegacyUses(
        '// MOTRIX_USER_DATA is deprecated\n/* MOTRIX_USER_DATA */',
        suffixes
      )
    ).toEqual([])
  })
})

describe('runtime identity wiring', () => {
  it('registers the Windows AppUserModelId from the brand app id', () => {
    const main = readFileSync(path.join(SRC, 'main/index.ts'), 'utf8')

    expect(main).toContain('app.setAppUserModelId(APP_ID)')
    expect(main).not.toContain('LEGACY_APP_ID')
  })
})
