import type * as NodeFs from 'node:fs'
import { constants as fsConstants } from 'node:fs'
import type nodePath from 'node:path'
import { BRAND } from '@shared/brand'
import type BetterSqlite3 from 'better-sqlite3'

type PlatformPath = typeof nodePath.posix

/**
 * First-launch copy of a Motrix (Motrix Turbo) desktop profile into the KAROX
 * profile.
 *
 * Runs synchronously at module initialization of the Electron main process,
 * before the logger, settings.json, aria2-owner.json, motrix.db, and the
 * single-instance lock open anything in the profile. Everything with a side
 * effect is injected so the algorithm runs against real temporary directories
 * in tests; `legacy-profile-migration-host.ts` is the Electron adapter.
 *
 * Safety contract:
 * - The Motrix profile is only read. Nothing in it is written, renamed, or
 *   deleted. SQLite files are never opened in place, because even a read-only
 *   SQLite handle on a WAL database creates `-wal`/`-shm` files beside it.
 * - The copy is assembled in a sibling staging directory and becomes the
 *   KAROX profile through one `rename`, which is the commit point. A failure
 *   before it removes staging and leaves the KAROX profile as it was.
 * - A KAROX profile that holds data is never merged into.
 * - `migrateLegacyProfile` never throws; it reports and buffers log lines
 *   because the logger is not set up yet when it runs.
 */

export type MigrationFs = Pick<
  typeof NodeFs,
  | 'chmodSync'
  | 'closeSync'
  | 'copyFileSync'
  | 'existsSync'
  | 'fsyncSync'
  | 'lstatSync'
  | 'mkdirSync'
  | 'openSync'
  | 'readFileSync'
  | 'readSync'
  | 'readdirSync'
  | 'readlinkSync'
  | 'renameSync'
  | 'rmSync'
  | 'rmdirSync'
  | 'statSync'
  | 'unlinkSync'
  | 'utimesSync'
  | 'writeFileSync'
  | 'writeSync'
>

export type OpenDatabase = (
  file: string,
  options: { readonly: boolean; fileMustExist: boolean }
) => BetterSqlite3.Database

export interface LegacyProfileMigrationDeps {
  fs: MigrationFs
  path: PlatformPath
  platform: NodeJS.Platform
  openDatabase: OpenDatabase
  /** True when `pid` names a live process (EPERM counts as alive). */
  isProcessAlive: (pid: number) => boolean
  hostname: () => string
  now: () => number
  /** Synchronous sleep; module initialization cannot await. */
  sleep: (ms: number) => void
  pid: number
  appVersion: string
}

export type MigrationSkipReason =
  | 'user-data-override'
  | 'snap'
  | 'flatpak'
  | 'windows-package'

export interface LegacyProfileMigrationInput {
  /** The resolved KAROX profile directory (`app.getPath('userData')`). */
  targetDir: string
  /** Set by the adapter when this distribution must never migrate. */
  skipReason?: MigrationSkipReason | null
}

export type MigrationOutcome =
  | 'skipped'
  | 'already-decided'
  | 'target-has-data'
  | 'abandoned'
  | 'no-source'
  | 'motrix-running'
  | 'migrated'
  | 'failed'

export interface BufferedLogEntry {
  level: 'info' | 'warn' | 'error'
  msg: string
  data: Record<string, unknown>
}

export interface LegacyProfileMigrationResult {
  outcome: MigrationOutcome
  /** True when a running Motrix blocked the import on this launch. */
  motrixRunning: boolean
  /** The Motrix profile that was (or would have been) imported. */
  sourceDir: string | null
  logs: BufferedLogEntry[]
}

export interface MigrationLogger {
  info: (obj: Record<string, unknown>, msg: string) => void
  warn: (obj: Record<string, unknown>, msg: string) => void
  error: (obj: Record<string, unknown>, msg: string) => void
}

/** Written inside the KAROX profile; its presence means "decided, never again". */
export const MIGRATION_MARKER_FILE = '.karox-migration.json'
/** Written into an otherwise fresh KAROX profile when a running Motrix deferred the import. */
export const MIGRATION_DEFERRED_FILE = '.karox-migration-deferred.json'
/** Best-effort note left in the Motrix profile after a successful import. */
export const LEGACY_NOTE_FILE = 'MIGRATED_TO_KAROX.txt'
export const MIGRATION_MARKER_SCHEMA = 1
/** A lock older than this, or held by a dead process, is broken. */
export const LOCK_STALE_MS = 10 * 60_000
const LOCK_POLL_MS = 250
const LOCK_BREAK_ATTEMPTS = 5

/**
 * Post-ready one-shot tasks recorded in the marker. Auto-launch and the
 * native-messaging manifests are deliberately absent: `index.ts` calls
 * `syncAutoLaunch(launchAtStartup)` for the running executable on every
 * startup, and bridge bootstrap re-syncs the `app.motrix.bridge` manifests on
 * every start, refusing (on Linux) to overwrite a manifest owned by another
 * executable such as a side-by-side Motrix. A forced one-shot overwrite would
 * defeat that protection.
 */
export const POST_MIGRATION_TASK_IDS = [
  'legacyNote',
  'appImageIntegration',
  'defaultApps',
] as const
export type PostMigrationTaskId = (typeof POST_MIGRATION_TASK_IDS)[number]
export type PostMigrationTaskStatus = 'pending' | 'done' | 'failed'

export interface MigrationMarker {
  schema: typeof MIGRATION_MARKER_SCHEMA
  outcome: 'migrated' | 'abandoned'
  /** Motrix profile the data came from (or would have come from). */
  from: string | null
  /** ISO timestamp. */
  at: string
  appVersion: string
  /** Where a residue-only or unused KAROX profile was set aside, if any. */
  preMigrationBackup?: string | null
  tasks?: Partial<Record<PostMigrationTaskId, PostMigrationTaskStatus>>
}

// ─── Profile names ───────────────────────────────────────

/**
 * Motrix profiles that may seed `targetDir`, in preference order. Only the
 * pinned KAROX names migrate: `<appData>/KAROX` reads `<appData>/Motrix`
 * (and, on Linux, the lowercase `motrix` the old native host resolved), and
 * the unpackaged `KAROX-dev` reads `Motrix-dev`. `KAROX-Store` and any custom
 * location have no Motrix counterpart.
 */
export function legacyProfileCandidates(
  targetDir: string,
  platform: NodeJS.Platform,
  path: PlatformPath
): string[] {
  const parent = path.dirname(targetDir)
  const base = path.basename(targetDir)
  const legacy = BRAND.legacyProductName
  if (base === BRAND.productName) {
    const names: string[] = [legacy]
    if (platform === 'linux') names.push(legacy.toLowerCase())
    return names.map((name) => path.join(parent, name))
  }
  if (base === `${BRAND.productName}-dev`) {
    return [path.join(parent, `${legacy}-dev`)]
  }
  return []
}

// ─── Classification ──────────────────────────────────────

/**
 * Entries Electron/Chromium (or this app before `settings.json` exists) may
 * leave in a profile that holds no user data. Observed with Electron 44: the
 * profile is empty at module initialization; `requestSingleInstanceLock`
 * adds `Singleton{Lock,Cookie,Socket}`; `ready` adds `Crashpad` and
 * `GPUPersistentCache`; loading a window adds the caches, `DIPS`,
 * `Trust Tokens`, `Local Storage`, `Shared Dictionary`, `Dictionaries`,
 * `blob_storage`, and `declarative_performance_observer.db`. The rest are
 * other Chromium profile files of the same kind. Anything not listed counts
 * as data, so an unknown entry blocks migration rather than being set aside.
 */
const RESIDUE_NAMES = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'GPUPersistentCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GraphiteDawnCache',
  'ShaderCache',
  'GrShaderCache',
  'Crashpad',
  'Dictionaries',
  'Local Storage',
  'Session Storage',
  'Shared Dictionary',
  'SharedStorage',
  'SharedStorage-wal',
  'blob_storage',
  'DIPS',
  'DIPS-wal',
  'DIPS-journal',
  'Trust Tokens',
  'Trust Tokens-journal',
  'declarative_performance_observer.db',
  'declarative_performance_observer.db-journal',
  'Network',
  'Network Persistent State',
  'TransportSecurity',
  'Cookies',
  'Cookies-journal',
  'Local State',
  'Preferences',
  'IndexedDB',
  'WebStorage',
  'VideoDecodeStats',
  'databases',
  'Service Worker',
  'shared_proto_db',
  'Partitions',
  'lockfile',
  '.DS_Store',
  // Written by this app before settings.json: the logger, and the deferral note.
  'logs',
  MIGRATION_DEFERRED_FILE,
])
const RESIDUE_PREFIXES = ['Singleton', '.org.chromium.Chromium.']

function isResidueEntry(name: string): boolean {
  return (
    RESIDUE_NAMES.has(name) ||
    RESIDUE_PREFIXES.some((prefix) => name.startsWith(prefix))
  )
}

/** A Motrix profile is importable only when it holds Motrix Turbo data. */
const SOURCE_DATA_FILES = ['settings.json', 'motrix.db']

type TargetState =
  | { kind: 'decided' }
  | { kind: 'has-data'; entries: string[] }
  | { kind: 'empty'; exists: boolean }
  | { kind: 'residue'; entries: string[] }
  | { kind: 'deferred-unused'; entries: string[] }
  | { kind: 'deferred-in-use'; entries: string[] }

// ─── Copy policy ─────────────────────────────────────────

/** Top-level profile entries that are never copied. */
const EXCLUDED_TOP_LEVEL = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'GPUPersistentCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GraphiteDawnCache',
  'ShaderCache',
  'GrShaderCache',
  'Crashpad',
  'logs',
  'lockfile',
  // Liveness record of Motrix's own aria2 process; meaningless for KAROX.
  'aria2-owner.json',
  // Motrix's AppImage desktop-integration consent and install id. KAROX
  // asks for its own consent and owns different desktop-entry ids.
  'appimage-integration.json',
  LEGACY_NOTE_FILE,
  MIGRATION_MARKER_FILE,
  MIGRATION_DEFERRED_FILE,
])
const EXCLUDED_TOP_LEVEL_PREFIXES = ['Singleton', '.org.chromium.Chromium.']

function isExcludedFromCopy(relativeSegments: readonly string[]): boolean {
  const [first, second] = relativeSegments
  if (relativeSegments.length === 1) {
    return (
      EXCLUDED_TOP_LEVEL.has(first) ||
      EXCLUDED_TOP_LEVEL_PREFIXES.some((prefix) => first.startsWith(prefix))
    )
  }
  if (relativeSegments.length === 2 && first === 'bridge') {
    // Discovery record of the live Motrix bridge and its process locks.
    return second === 'endpoint.json' || second.endsWith('.lock')
  }
  return false
}

/**
 * Subtrees whose JSON is never rewritten: plugin packages, signed builtin
 * overlays, the signature-verified FFmpeg install, downloaded plugin
 * archives, and GeoIP data. None of them stores the profile location.
 */
const JSON_REWRITE_EXCLUDED_TOP_LEVEL = new Set([
  'plugins',
  'builtin-updates',
  'binaries',
  'plugin-downloads',
  'geoip',
  'Local Storage',
  'Session Storage',
  'IndexedDB',
])

/** Line-oriented aria2 files at the profile root that embed paths. */
const ARIA2_TEXT_FILES = new Set(['aria2.session', 'aria2.conf'])

const SQLITE_EXTENSIONS = ['.db', '.sqlite', '.sqlite3']
const SQLITE_SIDECARS = ['-wal', '-shm', '-journal']
const SQLITE_MAGIC = 'SQLite format 3\u0000'

// ─── Path rewriting ──────────────────────────────────────

type Rewrite = (value: string) => string

/**
 * Rewrite a string that is the old profile directory itself or a path under
 * it (directory + separator, exact and case-sensitive). Every other string,
 * including download folders and paths that merely contain the profile path,
 * is returned unchanged.
 */
export function createProfilePathRewrite(
  fromDir: string,
  toDir: string,
  sep: string
): Rewrite {
  const fromPrefix = fromDir.endsWith(sep) ? fromDir : `${fromDir}${sep}`
  const toPrefix = toDir.endsWith(sep) ? toDir : `${toDir}${sep}`
  return (value) => {
    if (value === fromDir) return toDir
    if (value.startsWith(fromPrefix)) {
      return `${toPrefix}${value.slice(fromPrefix.length)}`
    }
    return value
  }
}

function rewriteJsonValue(
  value: unknown,
  rewrite: Rewrite
): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const next = rewrite(value)
    return { value: next, changed: next !== value }
  }
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item) => {
      const result = rewriteJsonValue(item, rewrite)
      changed ||= result.changed
      return result.value
    })
    return { value: changed ? next : value, changed }
  }
  if (value !== null && typeof value === 'object') {
    let changed = false
    const next: Record<string, unknown> = {}
    const source = value as Record<string, unknown>
    for (const [key, item] of Object.entries(source)) {
      const result = rewriteJsonValue(item, rewrite)
      changed ||= result.changed
      // Keys are rewritten too: some stores are maps keyed by path. Keep the
      // original key if the rewritten one already exists.
      const nextKey = rewrite(key)
      const useKey =
        nextKey !== key && !Object.hasOwn(source, nextKey) ? nextKey : key
      changed ||= useKey !== key
      next[useKey] = result.value
    }
    return { value: changed ? next : value, changed }
  }
  return { value, changed: false }
}

/** Rewritten JSON text, or `null` when the text is unchanged or not JSON. */
export function rewriteJsonText(text: string, rewrite: Rewrite): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const result = rewriteJsonValue(parsed, rewrite)
  if (!result.changed) return null
  const indentMatch = /^[[{]\r?\n([ \t]+)/.exec(text)
  const body = indentMatch
    ? JSON.stringify(result.value, null, indentMatch[1])
    : JSON.stringify(result.value)
  return text.endsWith('\n') ? `${body}\n` : body
}

/**
 * Rewrite aria2 `key=value` option lines (indented in `aria2.session`) and the
 * tab-separated URI lines of a session. Comments and blank lines are kept.
 */
export function rewriteAria2Text(text: string, rewrite: Rewrite): string {
  return text
    .split('\n')
    .map((rawLine) => {
      const cr = rawLine.endsWith('\r') ? '\r' : ''
      const line = cr ? rawLine.slice(0, -1) : rawLine
      if (line.trim() === '' || line.trimStart().startsWith('#')) return rawLine
      const option = /^(\s*)([A-Za-z0-9-]+)=(.*)$/.exec(line)
      if (option) {
        return `${option[1]}${option[2]}=${rewrite(option[3])}${cr}`
      }
      return `${line.split('\t').map(rewrite).join('\t')}${cr}`
    })
    .join('\n')
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

/**
 * Rewrite in-profile paths in every text column of every table: a value that
 * is itself a profile path, or a JSON object/array whose strings are. Text
 * that only mentions the path (an error message) is left alone. Returns the
 * number of distinct values rewritten per `table.column`.
 */
export function rewriteSqlitePaths(
  db: BetterSqlite3.Database,
  fromDir: string,
  rewrite: Rewrite
): Record<string, number> {
  const rewritten: Record<string, number> = {}
  const jsonEscaped = JSON.stringify(fromDir).slice(1, -1)
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    .all() as { name: string }[]
  db.transaction(() => {
    for (const { name: table } of tables) {
      const columns = db
        .prepare(`PRAGMA table_info(${quoteIdentifier(table)})`)
        .all() as { name: string }[]
      for (const { name: column } of columns) {
        const col = quoteIdentifier(column)
        const tbl = quoteIdentifier(table)
        const values = db
          .prepare(
            `SELECT DISTINCT ${col} AS v FROM ${tbl}
             WHERE typeof(${col}) = 'text'
               AND (instr(${col}, ?) > 0 OR instr(${col}, ?) > 0)`
          )
          .pluck()
          .all(fromDir, jsonEscaped) as string[]
        let count = 0
        const update = db.prepare(
          `UPDATE ${tbl} SET ${col} = ? WHERE ${col} = ?`
        )
        for (const value of values) {
          let next = rewrite(value)
          if (next === value && /^\s*[[{]/.test(value)) {
            next = rewriteJsonText(value, rewrite) ?? value
          }
          if (next === value) continue
          update.run(next, value)
          count += 1
        }
        if (count > 0) rewritten[`${table}.${column}`] = count
      }
    }
  })()
  return rewritten
}

// ─── Implementation ──────────────────────────────────────

class MigrationContext {
  readonly logs: BufferedLogEntry[] = []

  constructor(readonly deps: LegacyProfileMigrationDeps) {}

  log(
    level: BufferedLogEntry['level'],
    msg: string,
    data: Record<string, unknown> = {}
  ): void {
    this.logs.push({ level, msg, data })
  }
}

function errorData(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code
    return { err: { message: error.message, ...(code ? { code } : {}) } }
  }
  return { err: { message: String(error) } }
}

function errnoCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined
}

function readdirNames(fs: MigrationFs, dir: string): string[] | null {
  try {
    return fs.readdirSync(dir)
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return null
    throw error
  }
}

function isDirectory(fs: MigrationFs, target: string): boolean {
  try {
    return fs.lstatSync(target).isDirectory()
  } catch {
    return false
  }
}

function isFile(fs: MigrationFs, target: string): boolean {
  try {
    return fs.lstatSync(target).isFile()
  } catch {
    return false
  }
}

function readJsonFile(fs: MigrationFs, file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeDurableFile(
  fs: MigrationFs,
  pid: number,
  file: string,
  content: string
): void {
  const temp = `${file}.tmp-${pid}`
  const fd = fs.openSync(temp, 'w', 0o600)
  try {
    fs.writeSync(fd, content)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(temp, file)
}

function fsyncFile(fs: MigrationFs, file: string): void {
  const fd = fs.openSync(file, 'r+')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

/** Directory fsync is unsupported on Windows; it is best-effort everywhere. */
function fsyncDirectory(fs: MigrationFs, dir: string): void {
  try {
    const fd = fs.openSync(dir, 'r')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    // Not supported on this platform/filesystem.
  }
}

function timestampToken(now: number): string {
  return new Date(now).toISOString().replace(/[:.]/g, '-')
}

// ── Lock ──

interface LockRecord {
  pid: number
  startedAt: number
}

function parseLockRecord(value: unknown): LockRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const { pid, startedAt } = value as Record<string, unknown>
  if (
    typeof pid !== 'number' ||
    !Number.isInteger(pid) ||
    pid <= 0 ||
    typeof startedAt !== 'number'
  ) {
    return null
  }
  return { pid, startedAt }
}

/**
 * Take `<appData>/<profile>.migration.lock` with an exclusive create. A lock
 * held by a live process is waited on — a second launch must not continue
 * into a profile another process is about to replace — until it is released
 * or becomes stale (dead holder, or older than `LOCK_STALE_MS`).
 */
function acquireLock(ctx: MigrationContext, lockPath: string): () => void {
  const { fs, now, pid } = ctx.deps
  let brokenLocks = 0
  let waitedSince: number | null = null
  for (;;) {
    let fd: number
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600)
    } catch (error) {
      if (errnoCode(error) !== 'EEXIST') throw error
      const record = parseLockRecord(readJsonFile(fs, lockPath))
      let age: number
      if (record) {
        age = now() - record.startedAt
      } else {
        // Unreadable: possibly a holder between create and write. Judge it
        // by its modification time instead.
        try {
          age = now() - fs.statSync(lockPath).mtimeMs
        } catch {
          continue
        }
      }
      const holderAlive =
        record === null
          ? age < LOCK_STALE_MS
          : record.pid !== pid && ctx.deps.isProcessAlive(record.pid)
      if (!holderAlive || age > LOCK_STALE_MS) {
        if (brokenLocks >= LOCK_BREAK_ATTEMPTS) {
          throw new Error('Could not break a stale migration lock')
        }
        brokenLocks += 1
        ctx.log('warn', 'breaking stale legacy migration lock', {
          lockPath,
          holderPid: record?.pid ?? null,
          ageMs: age,
        })
        try {
          fs.unlinkSync(lockPath)
        } catch (unlinkError) {
          if (errnoCode(unlinkError) !== 'ENOENT') throw unlinkError
        }
        continue
      }
      if (waitedSince === null) {
        waitedSince = now()
        ctx.log('info', 'waiting for a concurrent legacy migration', {
          lockPath,
          holderPid: record?.pid ?? null,
        })
      }
      ctx.deps.sleep(LOCK_POLL_MS)
      continue
    }
    try {
      const record: LockRecord = { pid, startedAt: now() }
      fs.writeSync(fd, JSON.stringify(record))
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    if (waitedSince !== null) {
      ctx.log('info', 'acquired legacy migration lock after waiting', {
        waitedMs: now() - waitedSince,
      })
    }
    return () => {
      try {
        const current = parseLockRecord(readJsonFile(fs, lockPath))
        if (current?.pid === pid) fs.unlinkSync(lockPath)
      } catch (error) {
        ctx.log('warn', 'failed to release legacy migration lock', {
          lockPath,
          ...errorData(error),
        })
      }
    }
  }
}

// ── Target classification ──

function countTasks(ctx: MigrationContext, dbPath: string): number | null {
  if (!isFile(ctx.deps.fs, dbPath)) return 0
  let db: BetterSqlite3.Database | null = null
  try {
    // The KAROX profile is ours, so a read-only handle (which may create
    // -wal/-shm beside the file) is acceptable here.
    db = ctx.deps.openDatabase(dbPath, { readonly: true, fileMustExist: true })
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'"
      )
      .get()
    if (!table) return 0
    return (
      db.prepare('SELECT count(*) AS n FROM tasks').get() as { n: number }
    ).n
  } catch (error) {
    ctx.log('warn', 'could not count tasks in the KAROX profile', {
      dbPath,
      ...errorData(error),
    })
    return null
  } finally {
    db?.close()
  }
}

function classifyTarget(ctx: MigrationContext, targetDir: string): TargetState {
  const { fs, path } = ctx.deps
  const names = readdirNames(fs, targetDir)
  if (names === null) return { kind: 'empty', exists: false }
  if (names.includes(MIGRATION_MARKER_FILE)) return { kind: 'decided' }
  if (names.length === 0) return { kind: 'empty', exists: true }
  const meaningful = names.filter((name) => !isResidueEntry(name))
  if (meaningful.length === 0) return { kind: 'residue', entries: names }
  if (names.includes(MIGRATION_DEFERRED_FILE)) {
    // A launch that found Motrix running deferred the import and promised
    // it on restart, then ran KAROX on a fresh profile. That profile may be
    // replaced only while it holds no task.
    const tasks = countTasks(ctx, path.join(targetDir, 'motrix.db'))
    return tasks === 0
      ? { kind: 'deferred-unused', entries: names }
      : { kind: 'deferred-in-use', entries: names }
  }
  return { kind: 'has-data', entries: meaningful }
}

// ── Source discovery and liveness ──

function findSource(
  ctx: MigrationContext,
  candidates: readonly string[]
): string | null {
  const { fs, path } = ctx.deps
  for (const candidate of candidates) {
    if (!isDirectory(fs, candidate)) continue
    if (
      SOURCE_DATA_FILES.some((name) => isFile(fs, path.join(candidate, name)))
    )
      return candidate
    ctx.log('info', 'legacy profile holds no Motrix Turbo data; ignoring', {
      candidate,
    })
  }
  return null
}

function pidFromJsonFile(fs: MigrationFs, file: string): number | null {
  const value = readJsonFile(fs, file)
  if (typeof value !== 'object' || value === null) return null
  const pid = (value as Record<string, unknown>).pid
  return typeof pid === 'number' && Number.isInteger(pid) && pid > 0
    ? pid
    : null
}

/**
 * Whether a Motrix process still uses `sourceDir`. Signals: the Chromium
 * `SingletonLock` symlink (`<host>-<pid>`, POSIX), the Windows `lockfile`
 * Chromium holds open, and the pids in `bridge/endpoint.json` (Motrix main
 * process while its bridge runs) and `aria2-owner.json` (Motrix's aria2,
 * which can outlive a crashed Motrix and still rewrite `aria2.session`).
 * None of the probes writes to the directory.
 */
export function detectLegacyInstanceRunning(
  sourceDir: string,
  deps: Pick<
    LegacyProfileMigrationDeps,
    'fs' | 'path' | 'platform' | 'isProcessAlive' | 'hostname' | 'pid'
  >
): { running: boolean; evidence: string[] } {
  const { fs, path } = deps
  const evidence: string[] = []
  const alive = (pid: number) => pid !== deps.pid && deps.isProcessAlive(pid)

  const singletonLock = path.join(sourceDir, 'SingletonLock')
  try {
    if (fs.lstatSync(singletonLock).isSymbolicLink()) {
      const match = /^(.*)-(\d+)$/.exec(fs.readlinkSync(singletonLock))
      if (match) {
        const [, host, pidText] = match
        if (host !== deps.hostname()) {
          // Hostnames change (notably on macOS); a foreign-host lock alone is
          // not proof that Motrix runs here.
          evidence.push('singleton-lock:foreign-host')
        } else if (alive(Number(pidText))) {
          evidence.push('singleton-lock:alive')
        }
      }
    }
  } catch {
    // No lock.
  }

  if (deps.platform === 'win32') {
    const lockfile = path.join(sourceDir, 'lockfile')
    if (fs.existsSync(lockfile)) {
      try {
        fs.closeSync(fs.openSync(lockfile, 'r'))
      } catch (error) {
        const code = errnoCode(error)
        if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
          evidence.push('lockfile:held')
        }
      }
    }
  }

  for (const [label, relative] of [
    ['bridge-endpoint', ['bridge', 'endpoint.json']],
    ['aria2-owner', ['aria2-owner.json']],
  ] as const) {
    const pid = pidFromJsonFile(fs, path.join(sourceDir, ...relative))
    if (pid !== null && alive(pid)) evidence.push(`${label}:alive`)
  }

  return {
    running: evidence.some(
      (item) => item.endsWith(':alive') || item.endsWith(':held')
    ),
    evidence,
  }
}

// ── Copy ──

interface CopyStats {
  files: number
  bytes: number
  databases: string[]
  skipped: string[]
}

function hasSqliteMagic(fs: MigrationFs, file: string): boolean {
  const buffer = Buffer.alloc(SQLITE_MAGIC.length)
  const fd = fs.openSync(file, 'r')
  try {
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0)
    return read === buffer.length && buffer.toString('latin1') === SQLITE_MAGIC
  } finally {
    fs.closeSync(fd)
  }
}

function copyMode(
  fs: MigrationFs,
  platform: NodeJS.Platform,
  from: NodeFs.Stats,
  to: string
): void {
  if (platform === 'win32') return
  fs.chmodSync(to, from.mode & 0o7777)
}

/**
 * Snapshot one SQLite database into `destination` without opening the
 * original: the database and its `-wal`/`-journal` are copied into a private
 * scratch directory, a handle there replays the WAL (or rolls back a hot
 * journal), and `VACUUM INTO` writes a consistent single-file copy. The
 * `-shm` index is never copied; SQLite rebuilds it from the WAL.
 */
function snapshotSqlite(
  ctx: MigrationContext,
  source: string,
  destination: string,
  scratchDir: string
): void {
  const { fs, path } = ctx.deps
  fs.rmSync(scratchDir, { recursive: true, force: true })
  fs.mkdirSync(scratchDir, { recursive: true, mode: 0o700 })
  try {
    const scratchDb = path.join(scratchDir, 'snapshot.db')
    fs.copyFileSync(source, scratchDb)
    for (const sidecar of ['-wal', '-journal']) {
      if (isFile(fs, `${source}${sidecar}`)) {
        fs.copyFileSync(`${source}${sidecar}`, `${scratchDb}${sidecar}`)
      }
    }
    const db = ctx.deps.openDatabase(scratchDb, {
      readonly: false,
      fileMustExist: true,
    })
    try {
      db.prepare('VACUUM INTO ?').run(destination)
    } finally {
      db.close()
    }
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true })
  }
}

function copyTree(
  ctx: MigrationContext,
  sourceRoot: string,
  stagingRoot: string,
  scratchDir: string,
  stats: CopyStats,
  segments: string[] = []
): void {
  const { fs, path, platform } = ctx.deps
  const sourceDir = path.join(sourceRoot, ...segments)
  const destinationDir = path.join(stagingRoot, ...segments)
  const sourceStat = fs.lstatSync(sourceDir)
  fs.mkdirSync(destinationDir, { recursive: segments.length === 0 })
  copyMode(fs, platform, sourceStat, destinationDir)

  const names = fs.readdirSync(sourceDir)
  const sqliteNames = new Set<string>()
  for (const name of names) {
    const file = path.join(sourceDir, name)
    if (
      SQLITE_EXTENSIONS.some((ext) => name.endsWith(ext)) &&
      !isExcludedFromCopy([...segments, name]) &&
      isFile(fs, file) &&
      hasSqliteMagic(fs, file)
    ) {
      sqliteNames.add(name)
    }
  }

  for (const name of names) {
    const relative = [...segments, name]
    const relativeLabel = relative.join('/')
    if (isExcludedFromCopy(relative)) {
      stats.skipped.push(relativeLabel)
      continue
    }
    const sidecarOf = SQLITE_SIDECARS.find((suffix) => name.endsWith(suffix))
    if (sidecarOf && sqliteNames.has(name.slice(0, -sidecarOf.length))) {
      continue
    }
    const sourcePath = path.join(sourceDir, name)
    const destinationPath = path.join(destinationDir, name)
    const stat = fs.lstatSync(sourcePath)
    if (stat.isDirectory()) {
      copyTree(ctx, sourceRoot, stagingRoot, scratchDir, stats, relative)
      continue
    }
    if (!stat.isFile()) {
      // Symlinks are not followed or recreated: they could point outside the
      // profile. Sockets and FIFOs carry no data.
      stats.skipped.push(relativeLabel)
      ctx.log('warn', 'legacy migration skipped a non-regular entry', {
        entry: relativeLabel,
      })
      continue
    }
    if (sqliteNames.has(name)) {
      try {
        snapshotSqlite(ctx, sourcePath, destinationPath, scratchDir)
        stats.databases.push(relativeLabel)
      } catch (error) {
        if (relativeLabel === 'motrix.db') throw error
        // Another app or Chromium database: keep its raw files rather than
        // failing the whole import.
        ctx.log('warn', 'SQLite snapshot failed; copying raw files', {
          entry: relativeLabel,
          ...errorData(error),
        })
        fs.rmSync(destinationPath, { force: true })
        for (const suffix of ['', ...SQLITE_SIDECARS]) {
          if (isFile(fs, `${sourcePath}${suffix}`)) {
            fs.copyFileSync(
              `${sourcePath}${suffix}`,
              `${destinationPath}${suffix}`
            )
          }
        }
      }
      copyMode(fs, platform, stat, destinationPath)
    } else {
      // copyFileSync keeps the mode bits and, on Windows, alternate data
      // streams such as the managed FFmpeg `Zone.Identifier` marker.
      fs.copyFileSync(sourcePath, destinationPath, fsConstants.COPYFILE_EXCL)
    }
    fs.utimesSync(destinationPath, stat.atime, stat.mtime)
    fsyncFile(fs, destinationPath)
    stats.files += 1
    stats.bytes += stat.size
  }
  fsyncDirectory(fs, destinationDir)
}

// ── Rewrite ──

interface RewriteStats {
  files: string[]
  columns: Record<string, Record<string, number>>
}

function rewriteJsonFiles(
  ctx: MigrationContext,
  root: string,
  rewrite: Rewrite,
  stats: RewriteStats,
  segments: string[] = []
): void {
  const { fs, path } = ctx.deps
  const dir = path.join(root, ...segments)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = [...segments, entry.name]
    if (entry.isDirectory()) {
      if (
        segments.length === 0 &&
        JSON_REWRITE_EXCLUDED_TOP_LEVEL.has(entry.name)
      ) {
        continue
      }
      rewriteJsonFiles(ctx, root, rewrite, stats, relative)
      continue
    }
    if (!entry.isFile()) continue
    const file = path.join(dir, entry.name)
    let next: string | null = null
    if (entry.name.endsWith('.json')) {
      next = rewriteJsonText(fs.readFileSync(file, 'utf8'), rewrite)
    } else if (segments.length === 0 && ARIA2_TEXT_FILES.has(entry.name)) {
      const text = fs.readFileSync(file, 'utf8')
      const rewritten = rewriteAria2Text(text, rewrite)
      next = rewritten === text ? null : rewritten
    }
    if (next === null) continue
    fs.writeFileSync(file, next)
    fsyncFile(fs, file)
    stats.files.push(relative.join('/'))
  }
}

function rewriteDatabases(
  ctx: MigrationContext,
  stagingDir: string,
  databases: readonly string[],
  fromDir: string,
  rewrite: Rewrite,
  stats: RewriteStats
): void {
  const { path } = ctx.deps
  for (const relative of databases) {
    const file = path.join(stagingDir, ...relative.split('/'))
    const critical = relative === 'motrix.db'
    let db: BetterSqlite3.Database | null = null
    try {
      db = ctx.deps.openDatabase(file, { readonly: false, fileMustExist: true })
      const columns = rewriteSqlitePaths(db, fromDir, rewrite)
      if (Object.keys(columns).length > 0) stats.columns[relative] = columns
      const check = db.pragma('quick_check', { simple: true })
      if (check !== 'ok') {
        throw new Error(`quick_check failed: ${String(check)}`)
      }
    } catch (error) {
      if (critical) throw error
      ctx.log('warn', 'could not rewrite paths in a copied database', {
        entry: relative,
        ...errorData(error),
      })
    } finally {
      db?.close()
    }
    fsyncFile(ctx.deps.fs, file)
  }
}

// ── Orchestration ──

function writeMarker(
  deps: Pick<LegacyProfileMigrationDeps, 'fs' | 'path' | 'pid'>,
  dir: string,
  marker: MigrationMarker
): void {
  writeDurableFile(
    deps.fs,
    deps.pid,
    deps.path.join(dir, MIGRATION_MARKER_FILE),
    `${JSON.stringify(marker, null, 2)}\n`
  )
}

function cleanStaleStaging(
  ctx: MigrationContext,
  parent: string,
  base: string
): void {
  const { fs, path } = ctx.deps
  const prefix = `${base}.migrating-`
  for (const name of readdirNames(fs, parent) ?? []) {
    if (!name.startsWith(prefix)) continue
    const stale = path.join(parent, name)
    ctx.log('info', 'removing stale legacy migration staging', { stale })
    fs.rmSync(stale, { recursive: true, force: true })
  }
}

function deferForRunningMotrix(
  ctx: MigrationContext,
  targetDir: string,
  sourceDir: string,
  evidence: string[]
): void {
  const { fs, path } = ctx.deps
  ctx.log('warn', 'Motrix is running; deferring the profile import', {
    sourceDir,
    evidence,
  })
  try {
    fs.mkdirSync(targetDir, { recursive: true })
    const deferred = path.join(targetDir, MIGRATION_DEFERRED_FILE)
    if (!fs.existsSync(deferred)) {
      writeDurableFile(
        fs,
        ctx.deps.pid,
        deferred,
        `${JSON.stringify({ schema: MIGRATION_MARKER_SCHEMA, from: sourceDir, at: new Date(ctx.deps.now()).toISOString() })}\n`
      )
    }
  } catch (error) {
    ctx.log('warn', 'could not record the deferred import', errorData(error))
  }
}

function runLocked(
  ctx: MigrationContext,
  targetDir: string,
  candidates: readonly string[]
): Omit<LegacyProfileMigrationResult, 'logs'> {
  const { fs, path, now } = ctx.deps
  const parent = path.dirname(targetDir)
  const base = path.basename(targetDir)
  cleanStaleStaging(ctx, parent, base)

  const initial = classifyTarget(ctx, targetDir)
  if (initial.kind === 'decided') {
    return { outcome: 'already-decided', motrixRunning: false, sourceDir: null }
  }
  if (initial.kind === 'has-data') {
    ctx.log('info', 'KAROX profile already holds data; not importing Motrix', {
      targetDir,
      entries: initial.entries.slice(0, 20),
    })
    return { outcome: 'target-has-data', motrixRunning: false, sourceDir: null }
  }

  const sourceDir = findSource(ctx, candidates)
  if (initial.kind === 'deferred-in-use') {
    // KAROX was used while the import waited; never merge into it.
    ctx.log('warn', 'abandoning the deferred Motrix import: KAROX has tasks', {
      targetDir,
      sourceDir,
    })
    writeMarker(ctx.deps, targetDir, {
      schema: MIGRATION_MARKER_SCHEMA,
      outcome: 'abandoned',
      from: sourceDir,
      at: new Date(now()).toISOString(),
      appVersion: ctx.deps.appVersion,
    })
    return { outcome: 'abandoned', motrixRunning: false, sourceDir }
  }
  if (sourceDir === null) {
    ctx.log('info', 'no Motrix profile to import', { candidates })
    return { outcome: 'no-source', motrixRunning: false, sourceDir: null }
  }

  const liveness = detectLegacyInstanceRunning(sourceDir, ctx.deps)
  if (liveness.running) {
    deferForRunningMotrix(ctx, targetDir, sourceDir, liveness.evidence)
    return { outcome: 'motrix-running', motrixRunning: true, sourceDir }
  }

  const started = now()
  const stagingDir = path.join(parent, `${base}.migrating-${ctx.deps.pid}`)
  const scratchDir = `${stagingDir}-sqlite-scratch`
  let committed = false
  let backupDir: string | null = null
  try {
    const copyStats: CopyStats = {
      files: 0,
      bytes: 0,
      databases: [],
      skipped: [],
    }
    copyTree(ctx, sourceDir, stagingDir, scratchDir, copyStats)

    const rewrite = createProfilePathRewrite(sourceDir, targetDir, path.sep)
    const rewriteStats: RewriteStats = { files: [], columns: {} }
    rewriteJsonFiles(ctx, stagingDir, rewrite, rewriteStats)
    rewriteDatabases(
      ctx,
      stagingDir,
      copyStats.databases,
      sourceDir,
      rewrite,
      rewriteStats
    )

    // Re-check right before the commit: nothing may have started using the
    // KAROX profile in the meantime.
    const current = classifyTarget(ctx, targetDir)
    if (
      current.kind !== 'empty' &&
      current.kind !== 'residue' &&
      current.kind !== 'deferred-unused'
    ) {
      throw new Error(`KAROX profile changed during import (${current.kind})`)
    }
    const setAside = current.kind !== 'empty'
    if (setAside) {
      backupDir = path.join(
        parent,
        `${base}.pre-migration-${timestampToken(now())}`
      )
    }

    writeMarker(ctx.deps, stagingDir, {
      schema: MIGRATION_MARKER_SCHEMA,
      outcome: 'migrated',
      from: sourceDir,
      at: new Date(now()).toISOString(),
      appVersion: ctx.deps.appVersion,
      preMigrationBackup: backupDir,
      tasks: Object.fromEntries(
        POST_MIGRATION_TASK_IDS.map((id) => [id, 'pending' as const])
      ),
    })
    fsyncDirectory(fs, stagingDir)

    if (backupDir) {
      fs.renameSync(targetDir, backupDir)
    } else if (current.kind === 'empty' && current.exists) {
      // rename() cannot replace a directory on Windows; the empty profile
      // created by the platform services is removed first.
      fs.rmdirSync(targetDir)
    }
    try {
      fs.renameSync(stagingDir, targetDir) // ← commit point
      committed = true
    } catch (error) {
      if (backupDir) {
        try {
          fs.renameSync(backupDir, targetDir)
          backupDir = null
        } catch (restoreError) {
          ctx.log('error', 'could not restore the set-aside KAROX profile', {
            backupDir,
            ...errorData(restoreError),
          })
        }
      }
      throw error
    }
    fsyncDirectory(fs, parent)

    ctx.log('info', 'imported the Motrix profile into KAROX', {
      sourceDir,
      targetDir,
      files: copyStats.files,
      bytes: copyStats.bytes,
      databases: copyStats.databases,
      skipped: copyStats.skipped,
      rewrittenFiles: rewriteStats.files,
      rewrittenColumns: rewriteStats.columns,
      preMigrationBackup: backupDir,
      durationMs: now() - started,
    })
    return { outcome: 'migrated', motrixRunning: false, sourceDir }
  } catch (error) {
    ctx.log('error', 'Motrix profile import failed; starting fresh', {
      sourceDir,
      targetDir,
      ...errorData(error),
    })
    return { outcome: 'failed', motrixRunning: false, sourceDir }
  } finally {
    if (!committed) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true })
      } catch (error) {
        ctx.log('warn', 'could not remove migration staging', {
          stagingDir,
          ...errorData(error),
        })
      }
    }
    try {
      fs.rmSync(scratchDir, { recursive: true, force: true })
    } catch {
      // Removed with the next stale-staging sweep.
    }
  }
}

/** Import a Motrix profile into `targetDir` if appropriate. Never throws. */
export function migrateLegacyProfile(
  input: LegacyProfileMigrationInput,
  deps: LegacyProfileMigrationDeps
): LegacyProfileMigrationResult {
  const ctx = new MigrationContext(deps)
  const finish = (
    result: Omit<LegacyProfileMigrationResult, 'logs'>
  ): LegacyProfileMigrationResult => ({ ...result, logs: ctx.logs })
  try {
    if (input.skipReason) {
      ctx.log('info', 'legacy profile import not applicable', {
        reason: input.skipReason,
      })
      return finish({
        outcome: 'skipped',
        motrixRunning: false,
        sourceDir: null,
      })
    }
    const { path } = deps
    const candidates = legacyProfileCandidates(
      input.targetDir,
      deps.platform,
      path
    )
    if (candidates.length === 0) {
      return finish({
        outcome: 'skipped',
        motrixRunning: false,
        sourceDir: null,
      })
    }
    const lockPath = path.join(
      path.dirname(input.targetDir),
      `${path.basename(input.targetDir)}.migration.lock`
    )
    const release = acquireLock(ctx, lockPath)
    try {
      return finish(runLocked(ctx, input.targetDir, candidates))
    } finally {
      release()
    }
  } catch (error) {
    ctx.log('error', 'legacy profile import aborted', errorData(error))
    try {
      // Electron requires the profile directory to exist.
      deps.fs.mkdirSync(input.targetDir, { recursive: true })
    } catch {
      // Startup reports the directory problem itself.
    }
    return finish({ outcome: 'failed', motrixRunning: false, sourceDir: null })
  }
}

export function flushMigrationLog(
  logs: readonly BufferedLogEntry[],
  logger: MigrationLogger
): void {
  for (const entry of logs) logger[entry.level](entry.data, entry.msg)
}

// ─── Post-ready one-shot tasks ───────────────────────────

export type PostMigrationTaskHandlers = Record<
  PostMigrationTaskId,
  (marker: MigrationMarker) => Promise<void> | void
>

/**
 * Run each pending post-migration task once. A task's status is persisted
 * after it runs, `done` or `failed`; neither is retried, so a task never runs
 * twice even when a later launch finds it failed.
 */
export async function runPostMigrationTasks(
  targetDir: string,
  handlers: PostMigrationTaskHandlers,
  deps: Pick<LegacyProfileMigrationDeps, 'fs' | 'path' | 'pid'>,
  logger: MigrationLogger
): Promise<PostMigrationTaskId[]> {
  const markerPath = deps.path.join(targetDir, MIGRATION_MARKER_FILE)
  const marker = readJsonFile(deps.fs, markerPath) as MigrationMarker | null
  if (
    marker === null ||
    marker.schema !== MIGRATION_MARKER_SCHEMA ||
    marker.outcome !== 'migrated' ||
    typeof marker.tasks !== 'object' ||
    marker.tasks === null
  ) {
    return []
  }
  const ran: PostMigrationTaskId[] = []
  for (const id of POST_MIGRATION_TASK_IDS) {
    if (marker.tasks[id] !== 'pending') continue
    let status: PostMigrationTaskStatus = 'done'
    try {
      await handlers[id](marker)
    } catch (error) {
      status = 'failed'
      logger.warn(
        { task: id, ...errorData(error) },
        'post-migration task failed'
      )
    }
    marker.tasks[id] = status
    ran.push(id)
    try {
      writeMarker(deps, targetDir, marker)
    } catch (error) {
      logger.warn(
        { task: id, ...errorData(error) },
        'could not record post-migration task status'
      )
      return ran
    }
  }
  return ran
}
