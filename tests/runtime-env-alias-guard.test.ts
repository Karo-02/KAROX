import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  RUNTIME_ENV_SUFFIXES,
  RuntimeEnv,
} from '../src/shared/constants/runtime-env'

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'src')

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
  const found = scan(RUNTIME_ENV_SUFFIXES)

  it('keeps raw MOTRIX_ reads of app-owned variables out of src', () => {
    const violations = [...found.values()].flat()

    expect(
      violations,
      'Read app-owned variables with resolveEnvAlias(env, RuntimeEnv.<NAME>) from @shared/lib/env-alias'
    ).toEqual([])
  })

  it('registers the server-shell suffixes', () => {
    expect(RUNTIME_ENV_SUFFIXES).toEqual(
      expect.arrayContaining([
        'DATA_DIR',
        'OPERATOR_TOKEN',
        'PUBLIC_URL',
        'ALLOWED_SAVE_DIRS',
        'TORRENT_BODY_LIMIT_MIB',
        'APP_VERSION',
      ])
    )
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
