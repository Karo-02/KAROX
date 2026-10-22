// @vitest-environment node
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MotrixDatabase } from '@core/session/motrix-database'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createProfilePathRewrite,
  type LegacyProfileMigrationDeps,
  LOCK_STALE_MS,
  MIGRATION_DEFERRED_FILE,
  MIGRATION_MARKER_FILE,
  type MigrationMarker,
  migrateLegacyProfile,
  POST_MIGRATION_TASK_IDS,
  rewriteAria2Text,
  rewriteJsonText,
  runPostMigrationTasks,
} from './legacy-profile-migration'

const DEAD_PID = 999_999_001
const LIVE_PID = 4242
const T0 = 1_700_000_000_000

let appData: string
let maker: string
let clock: number

function makeDeps(
  overrides: Partial<LegacyProfileMigrationDeps> = {}
): LegacyProfileMigrationDeps {
  return {
    fs,
    path,
    platform: 'linux',
    openDatabase: (file, options) => new Database(file, options),
    isProcessAlive: (pid) => pid === LIVE_PID,
    hostname: () => 'test-host',
    now: () => clock,
    sleep: (ms) => {
      clock += ms
    },
    pid: process.pid,
    appVersion: '9.9.9-test',
    ...overrides,
  }
}

function initMotrixDb(file: string): void {
  const db = new MotrixDatabase(file)
  db.init()
  db.close()
}

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

function write(file: string, content: string | Buffer, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  if (mode !== undefined) fs.chmodSync(file, mode)
}

/**
 * A Motrix Turbo profile with a real migrated `motrix.db` whose last rows
 * live only in an un-checkpointed WAL (as after a crash), plus every kind of
 * entry the copy policy distinguishes.
 */
function seedMotrixProfile(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  write(
    path.join(dir, 'settings.json'),
    `${JSON.stringify(
      {
        app: {
          defaultSaveDir: '/home/user/Downloads',
          launchAtStartup: true,
          ffmpegPath: path.join(dir, 'binaries', 'ffmpeg'),
          lookalike: `${dir}-old/file`,
          mention: `see ${dir}/x`,
          byPath: { [path.join(dir, 'torrents', 'a.torrent')]: 1 },
        },
        engine: { sqlite3DbPath: path.join(dir, 'aria2.db') },
      },
      null,
      2
    )}\n`
  )
  write(path.join(dir, 'tracker.json'), '{"trackers":[]}')
  write(
    path.join(dir, 'aria2.session'),
    [
      'https://example.com/file.iso',
      ' dir=/home/user/Downloads',
      ' out=file.iso',
      path.join(dir, 'torrents', 'a.torrent'),
      ` dir=${path.join(dir, 'inprofile')}`,
      '',
    ].join('\n')
  )
  write(
    path.join(dir, 'aria2.conf'),
    `# ${dir}\ndht-file-path=${path.join(dir, 'dht.dat')}\nmax-concurrent-downloads=5\n`
  )
  write(path.join(dir, 'dht.dat'), Buffer.from([0, 1, 2, 3]))
  write(path.join(dir, 'torrents', 'a.torrent'), 'd4:infod4:name1:aee')
  write(path.join(dir, 'bridge', 'pairing.json'), '{"pairs":[]}')
  write(path.join(dir, 'bridge', 'local-token'), 'secret', 0o600)
  write(
    path.join(dir, 'bridge', 'endpoint.json'),
    JSON.stringify({ port: 16802, pid: DEAD_PID })
  )
  write(path.join(dir, 'bridge', 'data-dir.lock'), 'x')
  write(
    path.join(dir, 'aria2-owner.json'),
    JSON.stringify({ version: 1, pid: DEAD_PID })
  )
  write(path.join(dir, 'appimage-integration.json'), '{"consent":"accepted"}')
  write(
    path.join(dir, 'plugins', 'demo', 'motrix-plugin.json'),
    JSON.stringify({ dataDir: path.join(dir, 'plugins', 'demo') })
  )
  fs.mkdirSync(path.join(dir, 'binaries', 'ffmpeg-verified'), {
    recursive: true,
  })
  fs.chmodSync(path.join(dir, 'binaries', 'ffmpeg-verified'), 0o700)
  write(
    path.join(dir, 'binaries', 'ffmpeg-verified', 'current.json'),
    JSON.stringify({ at: path.join(dir, 'binaries') })
  )
  for (const excluded of [
    'Cache/data_0',
    'Code Cache/js/index',
    'GPUCache/data_1',
    'DawnCache/x',
    'ShaderCache/x',
    'GrShaderCache/x',
    'Crashpad/settings.dat',
    'logs/motrix.log',
    'lockfile',
    'SingletonCookie',
  ]) {
    write(path.join(dir, ...excluded.split('/')), 'residue')
  }
  fs.symlinkSync(`test-host-${DEAD_PID}`, path.join(dir, 'SingletonLock'))
  write(path.join(dir, 'Local Storage', 'leveldb', 'CURRENT'), 'MANIFEST-1')

  // motrix.db through the real schema migrations, then rows committed only
  // to the WAL of a copy whose writer never checkpointed.
  const makerDir = fs.mkdtempSync(path.join(maker, 'db-'))
  const built = path.join(makerDir, 'motrix.db')
  initMotrixDb(built)
  const writer = new Database(built)
  writer.pragma('journal_mode = WAL')
  writer.pragma('wal_autocheckpoint = 0')
  writer
    .prepare(
      `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at,
         final_path, torrent_meta_path, save_dir, error_message)
       VALUES (?, ?, 'bt', 1, 1, ?, ?, ?, ?)`
    )
    .run(
      't1',
      'task one',
      '/home/user/Downloads/a',
      path.join(dir, 'torrents', 'a.torrent'),
      '/home/user/Downloads',
      `failed to read ${path.join(dir, 'torrents', 'a.torrent')}`
    )
  writer
    .prepare(
      `INSERT INTO task_instances (instance_id, motrix_id, phase, disk_path,
         payload, created_at, updated_at)
       VALUES ('i1', 't1', 'bt_download', ?, ?, 1, 1)`
    )
    .run(
      path.join(dir, 'inprofile', 'part'),
      JSON.stringify({ meta: path.join(dir, 'media', 'm.json'), n: 1 })
    )
  writer
    .prepare(
      `INSERT INTO task_files (motrix_id, file_index, path, size)
       VALUES ('t1', 1, ?, 10)`
    )
    .run('/home/user/Downloads/a/file.bin')
  for (const suffix of ['', '-wal', '-shm']) {
    fs.copyFileSync(`${built}${suffix}`, path.join(dir, `motrix.db${suffix}`))
  }
  writer.close()

  const aria2Db = new Database(path.join(dir, 'aria2.db'))
  aria2Db.exec('CREATE TABLE downloads (gid TEXT, dir TEXT)')
  aria2Db
    .prepare('INSERT INTO downloads VALUES (?, ?)')
    .run('g1', path.join(dir, 'inprofile'))
  aria2Db.close()
}

interface EntrySnapshot {
  kind: string
  hash?: string
  link?: string
  mode: number
  mtimeMs: number
}

function snapshotTree(root: string): Map<string, EntrySnapshot> {
  const result = new Map<string, EntrySnapshot>()
  const walk = (dir: string, rel: string) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const key = rel ? `${rel}/${name}` : name
      const stat = fs.lstatSync(full)
      if (stat.isSymbolicLink()) {
        result.set(key, {
          kind: 'link',
          link: fs.readlinkSync(full),
          mode: stat.mode,
          mtimeMs: stat.mtimeMs,
        })
      } else if (stat.isDirectory()) {
        result.set(key, { kind: 'dir', mode: stat.mode, mtimeMs: 0 })
        walk(full, key)
      } else {
        result.set(key, {
          kind: 'file',
          hash: createHash('sha256')
            .update(fs.readFileSync(full))
            .digest('hex'),
          mode: stat.mode,
          mtimeMs: stat.mtimeMs,
        })
      }
    }
  }
  walk(root, '')
  return result
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

beforeEach(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'karox-migration-'))
  appData = path.join(root, 'appData')
  maker = path.join(root, 'maker')
  fs.mkdirSync(appData)
  fs.mkdirSync(maker)
  clock = T0
  vi.clearAllMocks()
})

afterEach(() => {
  fs.rmSync(path.dirname(appData), { recursive: true, force: true })
})

const target = () => path.join(appData, 'KAROX')
const source = () => path.join(appData, 'Motrix')

describe('migrateLegacyProfile', () => {
  it('does nothing on a fresh install without a Motrix profile', () => {
    fs.mkdirSync(target())
    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())
    expect(result.outcome).toBe('no-source')
    expect(fs.readdirSync(target())).toEqual([])
    expect(fs.readdirSync(appData)).toEqual(['KAROX'])
  })

  it('copies the full profile, leaves the source untouched, and rewrites only in-profile paths', () => {
    seedMotrixProfile(source())
    fs.mkdirSync(target())
    const before = snapshotTree(source())

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('migrated')
    expect(result.motrixRunning).toBe(false)
    expect(snapshotTree(source())).toEqual(before)
    expect(fs.readdirSync(appData).sort()).toEqual(['KAROX', 'Motrix'])

    const entries = fs.readdirSync(target())
    // Excluded entries and raw SQLite sidecars are not copied.
    for (const excluded of [
      'Cache',
      'Code Cache',
      'GPUCache',
      'DawnCache',
      'ShaderCache',
      'GrShaderCache',
      'Crashpad',
      'logs',
      'lockfile',
      'SingletonLock',
      'SingletonCookie',
      'aria2-owner.json',
      'appimage-integration.json',
      'motrix.db-wal',
      'motrix.db-shm',
    ]) {
      expect(entries).not.toContain(excluded)
    }
    expect(fs.readdirSync(path.join(target(), 'bridge')).sort()).toEqual([
      'local-token',
      'pairing.json',
    ])
    expect(
      fs.statSync(path.join(target(), 'bridge', 'local-token')).mode & 0o777
    ).toBe(0o600)
    expect(
      fs.statSync(path.join(target(), 'binaries', 'ffmpeg-verified')).mode &
        0o777
    ).toBe(0o700)
    expect(
      fs.readFileSync(
        path.join(target(), 'Local Storage', 'leveldb', 'CURRENT'),
        'utf8'
      )
    ).toBe('MANIFEST-1')

    const marker = readJson(path.join(target(), MIGRATION_MARKER_FILE))
    expect(marker).toMatchObject({
      schema: 1,
      outcome: 'migrated',
      from: source(),
      appVersion: '9.9.9-test',
      at: new Date(T0).toISOString(),
      preMigrationBackup: null,
    })

    // settings.json: in-profile paths (values and keys) move, the rest stays.
    const settingsText = fs.readFileSync(
      path.join(target(), 'settings.json'),
      'utf8'
    )
    expect(settingsText.startsWith('{\n  "app"')).toBe(true)
    expect(settingsText.endsWith('}\n')).toBe(true)
    const settings = JSON.parse(settingsText)
    expect(settings.app.defaultSaveDir).toBe('/home/user/Downloads')
    expect(settings.app.ffmpegPath).toBe(
      path.join(target(), 'binaries', 'ffmpeg')
    )
    expect(settings.app.lookalike).toBe(`${source()}-old/file`)
    expect(settings.app.mention).toBe(`see ${source()}/x`)
    expect(settings.app.byPath).toEqual({
      [path.join(target(), 'torrents', 'a.torrent')]: 1,
    })
    expect(settings.engine.sqlite3DbPath).toBe(path.join(target(), 'aria2.db'))

    // Signed or plugin-owned JSON is never rewritten.
    expect(
      readJson(path.join(target(), 'plugins', 'demo', 'motrix-plugin.json'))
    ).toEqual({ dataDir: path.join(source(), 'plugins', 'demo') })
    expect(
      readJson(
        path.join(target(), 'binaries', 'ffmpeg-verified', 'current.json')
      )
    ).toEqual({ at: path.join(source(), 'binaries') })

    expect(fs.readFileSync(path.join(target(), 'aria2.session'), 'utf8')).toBe(
      [
        'https://example.com/file.iso',
        ' dir=/home/user/Downloads',
        ' out=file.iso',
        path.join(target(), 'torrents', 'a.torrent'),
        ` dir=${path.join(target(), 'inprofile')}`,
        '',
      ].join('\n')
    )
    expect(fs.readFileSync(path.join(target(), 'aria2.conf'), 'utf8')).toBe(
      `# ${source()}\ndht-file-path=${path.join(target(), 'dht.dat')}\nmax-concurrent-downloads=5\n`
    )

    // motrix.db: WAL-only rows survive the snapshot; path columns move.
    const db = new Database(path.join(target(), 'motrix.db'), {
      readonly: true,
    })
    const task = db
      .prepare('SELECT * FROM tasks WHERE motrix_id = ?')
      .get('t1') as Record<string, unknown>
    expect(task.torrent_meta_path).toBe(
      path.join(target(), 'torrents', 'a.torrent')
    )
    expect(task.final_path).toBe('/home/user/Downloads/a')
    expect(task.save_dir).toBe('/home/user/Downloads')
    expect(task.error_message).toBe(
      `failed to read ${path.join(source(), 'torrents', 'a.torrent')}`
    )
    const instance = db.prepare('SELECT * FROM task_instances').get() as Record<
      string,
      string
    >
    expect(instance.disk_path).toBe(path.join(target(), 'inprofile', 'part'))
    expect(JSON.parse(instance.payload)).toEqual({
      meta: path.join(target(), 'media', 'm.json'),
      n: 1,
    })
    expect(db.prepare('SELECT path FROM task_files').pluck().get()).toBe(
      '/home/user/Downloads/a/file.bin'
    )
    expect(db.pragma('quick_check', { simple: true })).toBe('ok')
    db.close()
    // The schema still passes the app's own validation on open.
    initMotrixDb(path.join(target(), 'motrix.db'))

    const aria2Db = new Database(path.join(target(), 'aria2.db'), {
      readonly: true,
    })
    expect(aria2Db.prepare('SELECT dir FROM downloads').pluck().get()).toBe(
      path.join(target(), 'inprofile')
    )
    aria2Db.close()

    const logs = result.logs.map((entry) => entry.msg)
    expect(logs).toContain('imported the Motrix profile into KAROX')
  })

  it('never merges into a KAROX profile that already holds data', () => {
    seedMotrixProfile(source())
    write(path.join(target(), 'settings.json'), '{"app":{}}')
    write(path.join(target(), 'Cache', 'x'), 'c')
    const before = snapshotTree(target())

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('target-has-data')
    expect(snapshotTree(target())).toEqual(before)
  })

  it('treats an unknown entry in the KAROX profile as data', () => {
    seedMotrixProfile(source())
    write(path.join(target(), 'something-new'), 'x')
    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())
    expect(result.outcome).toBe('target-has-data')
  })

  it('sets a residue-only KAROX profile aside and migrates', () => {
    seedMotrixProfile(source())
    write(path.join(target(), 'GPUPersistentCache', 'x'), 'gpu')
    write(path.join(target(), 'logs', 'motrix.log'), 'log')
    write(path.join(target(), 'DIPS'), 'dips')

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('migrated')
    const backups = fs
      .readdirSync(appData)
      .filter((name) => name.startsWith('KAROX.pre-migration-'))
    expect(backups).toHaveLength(1)
    const backup = path.join(appData, backups[0])
    expect(fs.readdirSync(backup).sort()).toEqual([
      'DIPS',
      'GPUPersistentCache',
      'logs',
    ])
    expect(
      readJson(path.join(target(), MIGRATION_MARKER_FILE)).preMigrationBackup
    ).toBe(backup)
    expect(fs.existsSync(path.join(target(), 'settings.json'))).toBe(true)
  })

  it('recovers from a crash between staging and the commit rename', () => {
    seedMotrixProfile(source())
    fs.mkdirSync(target())
    write(path.join(appData, 'KAROX.migrating-12345', 'settings.json'), 'half')
    write(path.join(appData, 'KAROX.migrating-12345-sqlite-scratch', 'x'), 'x')

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('migrated')
    expect(fs.readdirSync(appData).sort()).toEqual(['KAROX', 'Motrix'])
    expect(readJson(path.join(target(), 'settings.json'))).toHaveProperty('app')
  })

  it('recovers when the crash left the KAROX profile set aside', () => {
    seedMotrixProfile(source())
    write(path.join(appData, 'KAROX.pre-migration-earlier', 'logs', 'a'), 'x')
    write(path.join(appData, 'KAROX.migrating-777', 'settings.json'), '{}')

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('migrated')
    expect(fs.readdirSync(appData).sort()).toEqual([
      'KAROX',
      'KAROX.pre-migration-earlier',
      'Motrix',
    ])
  })

  it('removes staging and leaves both profiles alone when the copy fails', () => {
    seedMotrixProfile(source())
    // A file that claims to be SQLite but is not: motrix.db cannot be
    // snapshotted, which must abort the import.
    for (const suffix of ['-wal', '-shm']) {
      fs.rmSync(path.join(source(), `motrix.db${suffix}`))
    }
    fs.writeFileSync(
      path.join(source(), 'motrix.db'),
      Buffer.concat([
        Buffer.from('SQLite format 3\u0000'),
        Buffer.alloc(200, 7),
      ])
    )
    fs.mkdirSync(target())
    const before = snapshotTree(source())

    const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

    expect(result.outcome).toBe('failed')
    expect(snapshotTree(source())).toEqual(before)
    expect(fs.readdirSync(target())).toEqual([])
    expect(fs.readdirSync(appData).sort()).toEqual(['KAROX', 'Motrix'])
    expect(result.logs.some((entry) => entry.level === 'error')).toBe(true)
  })

  describe('a running Motrix', () => {
    it('skips, flags, and defers when the bridge pid is alive', () => {
      seedMotrixProfile(source())
      write(
        path.join(source(), 'bridge', 'endpoint.json'),
        JSON.stringify({ port: 16802, pid: LIVE_PID })
      )
      fs.mkdirSync(target())
      const before = snapshotTree(source())

      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

      expect(result).toMatchObject({
        outcome: 'motrix-running',
        motrixRunning: true,
        sourceDir: source(),
      })
      expect(fs.readdirSync(target())).toEqual([MIGRATION_DEFERRED_FILE])
      expect(snapshotTree(source())).toEqual(before)
    })

    it('detects the SingletonLock and aria2 owner pids', () => {
      seedMotrixProfile(source())
      fs.rmSync(path.join(source(), 'SingletonLock'))
      fs.symlinkSync(
        `test-host-${LIVE_PID}`,
        path.join(source(), 'SingletonLock')
      )
      expect(
        migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
      ).toBe('motrix-running')

      fs.rmSync(path.join(source(), 'SingletonLock'))
      write(
        path.join(source(), 'aria2-owner.json'),
        JSON.stringify({ version: 1, pid: LIVE_PID })
      )
      expect(
        migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
      ).toBe('motrix-running')
    })

    it('ignores a SingletonLock written by another host', () => {
      seedMotrixProfile(source())
      fs.rmSync(path.join(source(), 'SingletonLock'))
      fs.symlinkSync(
        `old-host-${LIVE_PID}`,
        path.join(source(), 'SingletonLock')
      )
      expect(
        migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
      ).toBe('migrated')
    })

    it('imports on the restart after Motrix quits, setting the unused session aside', () => {
      seedMotrixProfile(source())
      write(
        path.join(source(), 'bridge', 'endpoint.json'),
        JSON.stringify({ pid: LIVE_PID })
      )
      migrateLegacyProfile({ targetDir: target() }, makeDeps())
      // KAROX then ran on a fresh profile without adding a task.
      write(path.join(target(), 'settings.json'), '{"app":{"theme":"dark"}}')
      initMotrixDb(path.join(target(), 'motrix.db'))
      // Motrix quit; its bridge cleared endpoint.json.
      fs.rmSync(path.join(source(), 'bridge', 'endpoint.json'))

      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

      expect(result.outcome).toBe('migrated')
      expect(readJson(path.join(target(), 'settings.json'))).toMatchObject({
        app: { defaultSaveDir: '/home/user/Downloads' },
      })
      const backup = readJson(path.join(target(), MIGRATION_MARKER_FILE))
        .preMigrationBackup as string
      expect(readJson(path.join(backup, 'settings.json'))).toEqual({
        app: { theme: 'dark' },
      })
      expect(fs.existsSync(path.join(backup, MIGRATION_DEFERRED_FILE))).toBe(
        true
      )
    })

    it('abandons the deferred import once KAROX has its own tasks', () => {
      seedMotrixProfile(source())
      write(
        path.join(source(), 'bridge', 'endpoint.json'),
        JSON.stringify({ pid: LIVE_PID })
      )
      migrateLegacyProfile({ targetDir: target() }, makeDeps())
      write(path.join(target(), 'settings.json'), '{}')
      initMotrixDb(path.join(target(), 'motrix.db'))
      const db = new Database(path.join(target(), 'motrix.db'))
      db.prepare(
        `INSERT INTO tasks (motrix_id, name, task_type, created_at, updated_at)
         VALUES ('k1', 'karox task', 'http', 1, 1)`
      ).run()
      db.close()
      fs.rmSync(path.join(source(), 'bridge', 'endpoint.json'))

      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())

      expect(result.outcome).toBe('abandoned')
      expect(
        readJson(path.join(target(), MIGRATION_MARKER_FILE))
      ).toMatchObject({
        outcome: 'abandoned',
        from: source(),
      })
      expect(readJson(path.join(target(), 'settings.json'))).toEqual({})
      expect(
        migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
      ).toBe('already-decided')
    })
  })

  describe('the migration lock', () => {
    const lockPath = () => path.join(appData, 'KAROX.migration.lock')

    it('breaks a lock held by a dead process', () => {
      seedMotrixProfile(source())
      write(lockPath(), JSON.stringify({ pid: DEAD_PID, startedAt: T0 }))
      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())
      expect(result.outcome).toBe('migrated')
      expect(fs.existsSync(lockPath())).toBe(false)
    })

    it('breaks a lock older than the stale age even if its pid is alive', () => {
      seedMotrixProfile(source())
      write(
        lockPath(),
        JSON.stringify({ pid: LIVE_PID, startedAt: T0 - LOCK_STALE_MS - 1 })
      )
      expect(
        migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
      ).toBe('migrated')
    })

    it('waits for a live lock, then re-evaluates the profile', () => {
      seedMotrixProfile(source())
      write(lockPath(), JSON.stringify({ pid: LIVE_PID, startedAt: T0 }))
      const sleep = vi.fn((ms: number) => {
        clock += ms
        if (sleep.mock.calls.length === 3) {
          // The other process finished its import and released the lock.
          write(
            path.join(target(), MIGRATION_MARKER_FILE),
            JSON.stringify({ schema: 1, outcome: 'migrated' })
          )
          fs.rmSync(lockPath())
        }
      })

      const result = migrateLegacyProfile(
        { targetDir: target() },
        makeDeps({ sleep })
      )

      expect(sleep).toHaveBeenCalledTimes(3)
      expect(result.outcome).toBe('already-decided')
      expect(fs.existsSync(lockPath())).toBe(false)
    })

    it('takes over a live lock once it outlives the stale age', () => {
      seedMotrixProfile(source())
      write(lockPath(), JSON.stringify({ pid: LIVE_PID, startedAt: T0 }))
      const sleep = vi.fn((ms: number) => {
        clock += ms * 1000
      })
      const result = migrateLegacyProfile(
        { targetDir: target() },
        makeDeps({ sleep })
      )
      expect(sleep).toHaveBeenCalled()
      expect(result.outcome).toBe('migrated')
    })
  })

  describe('profile names', () => {
    it('reads the lowercase Linux profile', () => {
      seedMotrixProfile(path.join(appData, 'motrix'))
      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())
      expect(result).toMatchObject({
        outcome: 'migrated',
        sourceDir: path.join(appData, 'motrix'),
      })
      expect(readJson(path.join(target(), 'settings.json'))).toMatchObject({
        app: { ffmpegPath: path.join(target(), 'binaries', 'ffmpeg') },
      })
    })

    it('prefers the lowercase profile when Motrix holds no Turbo data', () => {
      write(path.join(source(), 'user.json'), '{}') // classic Motrix 1.x
      seedMotrixProfile(path.join(appData, 'motrix'))
      const result = migrateLegacyProfile({ targetDir: target() }, makeDeps())
      expect(result.sourceDir).toBe(path.join(appData, 'motrix'))
    })

    it('ignores the lowercase profile outside Linux', () => {
      seedMotrixProfile(path.join(appData, 'motrix'))
      const result = migrateLegacyProfile(
        { targetDir: target() },
        makeDeps({ platform: 'darwin' })
      )
      expect(result.outcome).toBe('no-source')
    })

    it('migrates Motrix-dev into KAROX-dev and never the packaged profile', () => {
      seedMotrixProfile(source())
      const devTarget = path.join(appData, 'KAROX-dev')
      expect(
        migrateLegacyProfile({ targetDir: devTarget }, makeDeps()).outcome
      ).toBe('no-source')

      seedMotrixProfile(path.join(appData, 'Motrix-dev'))
      const result = migrateLegacyProfile({ targetDir: devTarget }, makeDeps())
      expect(result).toMatchObject({
        outcome: 'migrated',
        sourceDir: path.join(appData, 'Motrix-dev'),
      })
      expect(fs.existsSync(target())).toBe(false)
    })

    it('never migrates into KAROX-Store or a custom location', () => {
      seedMotrixProfile(source())
      for (const name of ['KAROX-Store', 'custom']) {
        const result = migrateLegacyProfile(
          { targetDir: path.join(appData, name) },
          makeDeps()
        )
        expect(result.outcome).toBe('skipped')
      }
    })

    it.each([
      'user-data-override',
      'snap',
      'flatpak',
      'windows-package',
    ] as const)('skips when the distribution says %s', (skipReason) => {
      seedMotrixProfile(source())
      fs.mkdirSync(target())
      const result = migrateLegacyProfile(
        { targetDir: target(), skipReason },
        makeDeps()
      )
      expect(result.outcome).toBe('skipped')
      expect(fs.readdirSync(target())).toEqual([])
    })
  })

  it('is idempotent', () => {
    seedMotrixProfile(source())
    expect(
      migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
    ).toBe('migrated')
    const after = snapshotTree(target())
    const sourceAfter = snapshotTree(source())
    expect(
      migrateLegacyProfile({ targetDir: target() }, makeDeps()).outcome
    ).toBe('already-decided')
    expect(snapshotTree(target())).toEqual(after)
    expect(snapshotTree(source())).toEqual(sourceAfter)
  })
})

describe('runPostMigrationTasks', () => {
  it('runs each one-shot task exactly once, failed tasks included', async () => {
    seedMotrixProfile(source())
    migrateLegacyProfile({ targetDir: target() }, makeDeps())
    const handlers = {
      legacyNote: vi.fn(),
      appImageIntegration: vi.fn(() => {
        throw new Error('boom')
      }),
      defaultApps: vi.fn(async () => {}),
    }

    const first = await runPostMigrationTasks(
      target(),
      handlers,
      makeDeps(),
      silentLogger
    )
    expect(first).toEqual([...POST_MIGRATION_TASK_IDS])
    expect(handlers.legacyNote).toHaveBeenCalledWith(
      expect.objectContaining({ from: source() })
    )
    const marker = readJson(
      path.join(target(), MIGRATION_MARKER_FILE)
    ) as unknown as MigrationMarker
    expect(marker.tasks).toEqual({
      legacyNote: 'done',
      appImageIntegration: 'failed',
      defaultApps: 'done',
    })
    expect(silentLogger.warn).toHaveBeenCalledTimes(1)

    const second = await runPostMigrationTasks(
      target(),
      handlers,
      makeDeps(),
      silentLogger
    )
    expect(second).toEqual([])
    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1)
    }
  })

  it('does nothing without a migrated marker', async () => {
    fs.mkdirSync(target())
    const handlers = {
      legacyNote: vi.fn(),
      appImageIntegration: vi.fn(),
      defaultApps: vi.fn(),
    }
    expect(
      await runPostMigrationTasks(target(), handlers, makeDeps(), silentLogger)
    ).toEqual([])
    expect(handlers.legacyNote).not.toHaveBeenCalled()
  })
})

describe('path rewriting helpers', () => {
  const rewrite = createProfilePathRewrite('/a/Motrix', '/a/KAROX', '/')

  it('rewrites only the directory itself and paths under it', () => {
    expect(rewrite('/a/Motrix')).toBe('/a/KAROX')
    expect(rewrite('/a/Motrix/x/y')).toBe('/a/KAROX/x/y')
    expect(rewrite('/a/Motrix-dev/x')).toBe('/a/Motrix-dev/x')
    expect(rewrite('/a/motrix/x')).toBe('/a/motrix/x')
    expect(rewrite('x /a/Motrix/y')).toBe('x /a/Motrix/y')
  })

  it('uses the Windows separator exactly', () => {
    const win = createProfilePathRewrite(
      'C:\\Users\\u\\AppData\\Roaming\\Motrix',
      'C:\\Users\\u\\AppData\\Roaming\\KAROX',
      '\\'
    )
    expect(win('C:\\Users\\u\\AppData\\Roaming\\Motrix\\torrents\\a')).toBe(
      'C:\\Users\\u\\AppData\\Roaming\\KAROX\\torrents\\a'
    )
    expect(win('C:\\Users\\u\\AppData\\Roaming\\MotrixOld\\a')).toBe(
      'C:\\Users\\u\\AppData\\Roaming\\MotrixOld\\a'
    )
  })

  it('keeps JSON formatting and reports unchanged text as null', () => {
    expect(rewriteJsonText('{"a":"/a/Motrix/x"}', rewrite)).toBe(
      '{"a":"/a/KAROX/x"}'
    )
    expect(rewriteJsonText('{\n\t"a": ["/a/Motrix"]\n}\n', rewrite)).toBe(
      '{\n\t"a": [\n\t\t"/a/KAROX"\n\t]\n}\n'
    )
    expect(rewriteJsonText('{"a":"/elsewhere"}', rewrite)).toBeNull()
    expect(rewriteJsonText('not json /a/Motrix/x', rewrite)).toBeNull()
  })

  it('rewrites aria2 option and URI lines, keeping comments and CRLF', () => {
    expect(
      rewriteAria2Text(
        '# /a/Motrix\r\nhttp://x\t/a/Motrix/t.torrent\r\n dir=/a/Motrix/d\r\n',
        rewrite
      )
    ).toBe('# /a/Motrix\r\nhttp://x\t/a/KAROX/t.torrent\r\n dir=/a/KAROX/d\r\n')
  })
})
