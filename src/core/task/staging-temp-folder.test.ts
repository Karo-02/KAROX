import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  makeDownloadTask,
  TaskInstancePhase,
  TaskKind,
  TaskStatus,
  TaskType,
  TransitionPhase,
} from '@shared/types/task'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeTask } from './actions/finalize-task'
import { resolveHttpStagingDir } from './paths'

describe('IDM-style Download Data staging finalization', () => {
  let rootDir: string
  let saveDir: string

  beforeEach(() => {
    rootDir = mkdtempSync(path.join(tmpdir(), 'karox-staging-'))
    saveDir = path.join(rootDir, 'Downloads')
    mkdirSync(saveDir, { recursive: true })
  })

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true })
  })

  it('moves completed file from Download Data/<taskId> to saveDir and removes the temp subfolder', async () => {
    const taskId = 'task-idm-001'
    const stagingDir = resolveHttpStagingDir(taskId, saveDir)
    mkdirSync(stagingDir, { recursive: true })

    const diskPath = path.join(stagingDir, 'archive.zip.karox')
    const finalPath = path.join(saveDir, 'archive.zip')
    writeFileSync(diskPath, 'downloaded-payload-bytes')

    let stored = makeDownloadTask({
      id: taskId,
      engineTaskId: 'gid-idm-1',
      status: TaskStatus.Downloading,
      name: 'archive.zip',
      kind: TaskKind.Direct,
      type: TaskType.Http,
      saveDir,
      createdAt: 1,
      updatedAt: 1,
      uris: ['https://example.com/archive.zip'],
      filename: 'archive.zip',
      diskPath,
      finalPath,
      finalName: 'archive.zip',
      totalBytes: 24,
      downloadedBytes: 24,
      source: 'user',
      sourceMeta: null,
      instances: [
        {
          instanceId: `primary:${taskId}`,
          motrixId: taskId,
          gid: 'gid-idm-1',
          phase: TaskInstancePhase.HttpDownload,
          status: TaskStatus.Downloading,
          progress: 1,
          totalBytes: 24,
          downloadedBytes: 24,
          uploadedBytes: 0,
          diskPath,
          transitionPhase: TransitionPhase.Idle,
          uris: ['https://example.com/archive.zip'],
          uriHash: null,
          payload: {},
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    })

    await finalizeTask(taskId, {
      taskManager: {
        getById: (id) => (id === taskId ? stored : undefined),
        getAll: () => [stored],
        set: (_id, next) => {
          stored = next
        },
        setReservedEngineTaskOwner: vi.fn(),
        reserveEngineTaskId: vi.fn(),
        releaseEngineTaskIdReservation: vi.fn(() => true),
        retireEngineTaskIdReservation: vi.fn(() => true),
        persist: async () => {},
      },
      publishTaskUpdate: vi.fn(),
      publishTaskUpdateNow: vi.fn(),
      adapter: {
        removeDownloadResult: vi.fn().mockResolvedValue(undefined),
        forceRemoveTask: vi.fn().mockResolvedValue(undefined),
        getUploadLength: vi.fn().mockResolvedValue(0),
        getTaskStatus: vi.fn().mockResolvedValue(null),
        getTaskFiles: vi.fn().mockResolvedValue([]),
        addTorrent: vi.fn().mockResolvedValue('gid-new'),
      },
      fs: {
        renameAtomic: async (src, dst) => {
          await rename(src, dst)
        },
        removePathRecursive: async (absPath) => {
          await rm(absPath, { recursive: true, force: true })
        },
      },
      torrentMetaStore: {
        read: vi.fn(),
      },
      settings: {
        get: () => ({ bt: { seedTime: 0, seedRatio: 0 } }),
      },
      eventBus: { emit: vi.fn() },
      activityRecorder: {
        recordSubmitted: vi.fn(),
        recordDownloadCompleted: vi.fn(),
      },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    })

    expect(existsSync(finalPath)).toBe(true)
    expect(readFileSync(finalPath, 'utf8')).toBe('downloaded-payload-bytes')
    expect(existsSync(diskPath)).toBe(false)
    expect(existsSync(stagingDir)).toBe(false)
    expect(stored.status).toBe(TaskStatus.Completed)
    expect(stored.diskPath).toBe(finalPath)
  })
})
