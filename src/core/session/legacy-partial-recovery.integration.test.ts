// A partial download started under the legacy `.motrix` suffix (by Motrix, or
// by a build before the `.karox` rename) must survive the rename end to end
// against the real engine: interrupted with its `.motrix.aria2` control file,
// re-planned after a restart even when the persisted diskPath is lost,
// resumed from its checkpoint, finalized onto the final name, and — for a
// download the user deletes instead — cleaned up with its control file.

import { createHash, randomBytes } from 'node:crypto'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { finalizeTask } from '@core/task/actions/finalize-task'
import { FileCleanupServiceImpl } from '@core/task/file-cleanup-service'
import { defaultRecoveryFs } from '@core/task/task-recovery-service'
import { TaskStatus, TaskType, TransitionPhase } from '@shared/types/task'
import {
  type Aria2Handle,
  bundledAria2Exists,
  canBindLoopbackTcp,
  connectAdapter,
  spawnAria2ForTest,
} from '@test-utils/aria2'
import { makeDownloadTask } from '@test-utils/task'
import { directTaskUpdatePublication } from '@test-utils/task-update'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createEngineCheckpointProbe,
  DirectRecoveryPlanner,
} from './direct-recovery-planner'

const SIZE = 8 * 1024 * 1024
const CHUNK = 64 * 1024
const RESUMED_GID = 'cccccccccccccccc'

async function exists(filePath: string): Promise<boolean> {
  return access(filePath).then(
    () => true,
    () => false
  )
}

describe.skipIf(!bundledAria2Exists() || !canBindLoopbackTcp())(
  'legacy .motrix partials across the .karox rename',
  () => {
    const payload = randomBytes(SIZE)
    const digest = createHash('sha256').update(payload).digest('hex')
    const ranges: string[] = []
    let root: string
    let server: Server | undefined
    let port = 0
    let engine: Aria2Handle | undefined
    let wired: Awaited<ReturnType<typeof connectAdapter>> | undefined

    // Throttled (~2 MiB/s per connection) so a pause lands mid-download.
    function listen(): Promise<void> {
      server = createServer((req, res) => {
        ranges.push(req.headers.range ?? 'none')
        const match = /bytes=(\d+)-/.exec(req.headers.range ?? '')
        const start = match ? Number(match[1]) : 0
        const headers = {
          'Accept-Ranges': 'bytes',
          ETag: '"v1"',
          'Content-Length': String(SIZE - start),
        }
        if (match) {
          res.writeHead(206, {
            ...headers,
            'Content-Range': `bytes ${start}-${SIZE - 1}/${SIZE}`,
          })
        } else {
          res.writeHead(200, headers)
        }
        if (req.method === 'HEAD') return res.end()
        let pos = start
        const tick = setInterval(() => {
          if (pos >= SIZE) {
            clearInterval(tick)
            res.end()
            return
          }
          const chunk = payload.subarray(pos, Math.min(pos + CHUNK, SIZE))
          pos += chunk.length
          res.write(chunk)
        }, 30)
        res.on('close', () => clearInterval(tick))
      })
      return new Promise((resolve) =>
        server?.listen(port, '127.0.0.1', () => {
          const address = server?.address()
          if (address && typeof address !== 'string') port = address.port
          resolve()
        })
      )
    }

    async function until<T>(
      read: () => Promise<T | false>,
      label: string
    ): Promise<T> {
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        const value = await read()
        if (value !== false) return value
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error(`timed out waiting for ${label}`)
    }

    async function startEngine(): Promise<
      Awaited<ReturnType<typeof connectAdapter>>
    > {
      engine = await spawnAria2ForTest({
        baseDir: root,
        extraArgs: [
          '--split=1',
          '--max-connection-per-server=1',
          '--file-allocation=none',
        ],
      })
      wired = await connectAdapter(engine)
      return wired
    }

    async function stopEngine(): Promise<void> {
      wired?.disconnect()
      wired = undefined
      await engine?.kill()
      engine = undefined
    }

    const uriFor = (name: string) => `http://127.0.0.1:${port}/${name}`

    beforeAll(async () => {
      root = await mkdtemp(path.join(tmpdir(), 'karox-legacy-partial-'))
      await listen()

      // A legacy engine session: two downloads written exactly as Motrix
      // writes them (`out=<final>.motrix`), paused mid-transfer so aria2
      // persists each `.motrix.aria2` control file, then the engine exits.
      const { adapter, rpc } = await startEngine()
      const legacy = [
        { gid: 'aaaaaaaaaaaaaaaa', name: 'resume.bin' },
        { gid: 'bbbbbbbbbbbbbbbb', name: 'delete.bin' },
      ]
      for (const { gid, name } of legacy) {
        await adapter.createDownload({
          uris: [uriFor(name)],
          saveDir: root,
          filename: `${name}.motrix`,
          gid,
        })
      }
      for (const { gid } of legacy) {
        await until(async () => {
          const s = await rpc.tellStatus(gid, ['completedLength'])
          return Number(s.completedLength) > 1024 * 1024
        }, `first MiB of ${gid}`)
        await rpc.forcePause(gid)
        await until(async () => {
          const s = await rpc.tellStatus(gid, ['status'])
          return s.status === 'paused'
        }, `${gid} paused`)
      }
      await stopEngine()
    }, 60_000)

    afterAll(async () => {
      await stopEngine()
      server?.closeAllConnections()
      await new Promise<void>((resolve) =>
        server ? server.close(() => resolve()) : resolve()
      )
      if (root) await rm(root, { recursive: true, force: true })
    })

    it('restores, resumes and finalizes a .motrix task whose diskPath was lost', async () => {
      const finalPath = path.join(root, 'resume.bin')
      const legacyPartial = `${finalPath}.motrix`
      expect(await exists(legacyPartial)).toBe(true)
      expect(await exists(`${legacyPartial}.aria2`)).toBe(true)
      expect(await exists(`${finalPath}.karox`)).toBe(false)

      const { adapter, rpc } = await startEngine()
      const planner = new DirectRecoveryPlanner(undefined, undefined, () =>
        createEngineCheckpointProbe(adapter)
      )
      // The persisted partial resumes verbatim ...
      await expect(
        planner.plan({ primary: { diskPath: legacyPartial }, finalPath })
      ).resolves.toMatchObject({
        kind: 'checkpoint',
        diskPath: legacyPartial,
        filename: 'resume.bin.motrix',
      })
      // ... and without one, the planner finds the legacy partial on disk
      // instead of starting a fresh `.karox` download beside it.
      const plan = await planner.plan({ primary: { diskPath: '' }, finalPath })
      expect(plan).toMatchObject({
        kind: 'checkpoint',
        reason: 'checkpoint-present',
        diskPath: legacyPartial,
        saveDir: root,
        filename: 'resume.bin.motrix',
        checkpointPath: `${legacyPartial}.aria2`,
        diskPathSource: 'final-path',
      })
      expect(plan.bytesBefore).toBeGreaterThan(0)

      const resumeFrom = ranges.length
      await adapter.createDownload({
        uris: [uriFor('resume.bin')],
        saveDir: plan.saveDir as string,
        filename: plan.filename as string,
        gid: RESUMED_GID,
        resumePolicy: 'checkpoint',
      })
      await until(async () => {
        const s = await rpc.tellStatus(RESUMED_GID, ['status'])
        if (s.status === 'error') throw new Error('resume errored')
        return s.status === 'complete'
      }, 'resume to complete')
      const resumed = ranges
        .slice(resumeFrom)
        .map((range) => /bytes=(\d+)-/.exec(range)?.[1])
        .filter((start): start is string => start !== undefined)
        .map(Number)
      expect(Math.max(...resumed)).toBeGreaterThan(0)
      // aria2 retires the control file once the download completes.
      expect(await exists(`${legacyPartial}.aria2`)).toBe(false)

      // Finalize renames the legacy partial onto the user's final name.
      const task = makeDownloadTask({
        id: 'legacy-resume',
        engineTaskId: RESUMED_GID,
        type: TaskType.Http,
        status: TaskStatus.Downloading,
        transitionPhase: TransitionPhase.Idle,
        saveDir: root,
        diskPath: legacyPartial,
        finalPath,
        finalName: 'resume.bin',
        filename: 'resume.bin',
      })
      const taskManager = {
        getById: vi.fn(() => task),
        getAll: vi.fn(() => [task]),
        set: vi.fn((_id: string, next: typeof task) => {
          Object.assign(task, structuredClone(next))
        }),
        setReservedEngineTaskOwner: vi.fn(),
        reserveEngineTaskId: vi.fn(),
        releaseEngineTaskIdReservation: vi.fn(() => true),
        retireEngineTaskIdReservation: vi.fn(() => true),
        persist: vi.fn(async () => {}),
      }
      const base = {
        taskManager,
        adapter,
        fs: defaultRecoveryFs,
        torrentMetaStore: { read: vi.fn(async () => new Uint8Array()) },
        settings: { get: () => ({ bt: { seedTime: 0, seedRatio: 0 } }) },
        eventBus: { emit: vi.fn() },
        activityRecorder: {
          recordSubmitted: vi.fn(),
          recordDownloadCompleted: vi.fn(),
        },
        log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      }
      await finalizeTask(task.id, {
        ...base,
        ...directTaskUpdatePublication(base),
      })

      expect(task.status).toBe(TaskStatus.Completed)
      expect(task.diskPath).toBe(finalPath)
      expect(task.finalPath).toBe(finalPath)
      expect(await exists(legacyPartial)).toBe(false)
      expect(await exists(`${finalPath}.karox`)).toBe(false)
      const file = await readFile(finalPath)
      expect(createHash('sha256').update(file).digest('hex')).toBe(digest)
    }, 60_000)

    it('deletes a .motrix partial together with its .motrix.aria2 control file', async () => {
      const legacyPartial = path.join(root, 'delete.bin.motrix')
      expect(await exists(legacyPartial)).toBe(true)
      expect(await exists(`${legacyPartial}.aria2`)).toBe(true)

      await new FileCleanupServiceImpl(defaultRecoveryFs).cleanup(
        legacyPartial,
        TaskType.Http
      )

      expect(await exists(legacyPartial)).toBe(false)
      expect(await exists(`${legacyPartial}.aria2`)).toBe(false)
    })
  }
)
