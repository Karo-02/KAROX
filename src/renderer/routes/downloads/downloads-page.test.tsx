import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueView,
  MAIN_QUEUE_ID,
} from '@shared/schemas/download-queue'
import {
  type DownloadTask,
  makeDownloadTask,
  TaskKind,
  TaskStatus,
  TaskType,
} from '@shared/types/task'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invokeMock, refreshQueuesMock, mockTasks, mockQueues } = vi.hoisted(
  () => ({
    invokeMock: vi.fn(),
    refreshQueuesMock: vi.fn().mockResolvedValue(undefined),
    mockTasks: { current: [] as DownloadTask[] },
    mockQueues: { current: [] as DownloadQueueView[] },
  })
)

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: invokeMock,
    on: vi.fn(),
    off: vi.fn(),
  },
}))

vi.mock('@renderer/hooks/use-task-list', () => ({
  useTaskList: () => ({ tasks: mockTasks.current }),
}))

vi.mock('@renderer/hooks/use-queues', () => ({
  useQueues: () => ({
    queues: mockQueues.current,
    refresh: refreshQueuesMock,
  }),
  useQueueEntryMap: () => new Map(),
  useQueueDisplayName: () => (q: DownloadQueueView) =>
    q.config.name ?? 'Main queue',
}))

vi.mock('./task-status-dialog', () => ({
  TaskStatusDialog: () => null,
}))

import { DownloadsPage } from './downloads-page'

function makeQueue(
  id: string,
  name: string | null,
  running = false
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, name },
    runtime: { ...DEFAULT_QUEUE_RUNTIME, running },
    nextStartAt: null,
    nextStopAt: null,
  }
}

function makeTask(id: string, status: TaskStatus): DownloadTask {
  return makeDownloadTask({
    id,
    engineTaskId: `gid-${id}`,
    status,
    name: `${id}.zip`,
    kind: TaskKind.Direct,
    type: TaskType.Http,
    saveDir: 'D:\\Downloads',
    createdAt: 1,
    updatedAt: 1,
    uris: [`https://example.com/${id}.zip`],
    filename: `${id}.zip`,
    diskPath: `D:\\Downloads\\${id}.zip`,
    finalPath: `D:\\Downloads\\${id}.zip`,
    finalName: `${id}.zip`,
    totalBytes: 1000,
    downloadedBytes: status === TaskStatus.Completed ? 1000 : 100,
    progress: status === TaskStatus.Completed ? 1 : 0.1,
    source: 'user',
    sourceMeta: null,
    instances: [],
  })
}

describe('DownloadsPage queue menus and Delete All Completed', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    refreshQueuesMock.mockClear()
    invokeMock.mockImplementation(async (channel: string) => {
      if (channel === Queries.GetSettings) {
        return { app: { defaultSaveDir: 'D:\\Downloads' } }
      }
      return { ok: true }
    })
    mockQueues.current = [
      makeQueue(MAIN_QUEUE_ID, null, true),
      makeQueue('sync-q', 'Sync', false),
    ]
    mockTasks.current = [
      makeTask('done-1', TaskStatus.Completed),
      makeTask('done-2', TaskStatus.Completed),
      makeTask('active-1', TaskStatus.Downloading),
    ]
  })

  it('opens Start Queue dropdown with Start All and per-queue items and starts only the picked queue', async () => {
    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /Start Queue/i }))
    expect(screen.getByRole('menuitem', { name: 'Start All' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Start Main' })).toBeTruthy()
    const startSync = screen.getByRole('menuitem', { name: 'Start Sync' })
    fireEvent.click(startSync)

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(Commands.StartQueue, {
        queueId: 'sync-q',
      })
    })
    expect(invokeMock).not.toHaveBeenCalledWith(Commands.StartQueue, {
      queueId: MAIN_QUEUE_ID,
    })
  })

  it('opens Pause Queue dropdown and pauses all queues when Pause All is clicked', async () => {
    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /Pause Queue/i }))
    expect(screen.getByRole('menuitem', { name: 'Pause Main' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Pause Sync' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pause All' }))

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(Commands.StopQueue, {
        queueId: MAIN_QUEUE_ID,
      })
      expect(invokeMock).toHaveBeenCalledWith(Commands.StopQueue, {
        queueId: 'sync-q',
      })
    })
  })

  it('removes all completed tasks without deleting disk files when Delete All Completed is clicked', async () => {
    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>
    )

    fireEvent.click(
      screen.getByRole('button', { name: /Delete All Completed/i })
    )

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(Commands.ClearStoppedTasks, [
        'done-1',
        'done-2',
      ])
      expect(refreshQueuesMock).toHaveBeenCalled()
    })
  })

  it('shows direct contextual action buttons when a specific queue is selected', async () => {
    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>
    )

    // Select the "Sync" queue in the sidebar
    const syncNavBtn = screen.getByRole('button', { name: /^Sync/i })
    fireEvent.click(syncNavBtn)

    // Direct buttons should appear instead of dropdowns
    const startSyncBtn = screen.getByRole('button', {
      name: /Start Sync queue/i,
    })
    const stopSyncBtn = screen.getByRole('button', { name: /Stop Sync queue/i })
    expect(startSyncBtn).toBeTruthy()
    expect(stopSyncBtn).toBeTruthy()

    // Since mock queue sync-q is not running, start is enabled and stop is disabled
    expect((startSyncBtn as HTMLButtonElement).disabled).toBe(false)
    expect((stopSyncBtn as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(startSyncBtn)
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(Commands.StartQueue, {
        queueId: 'sync-q',
      })
    })
  })

  it('shows direct contextual action buttons when a file type category is selected', async () => {
    // Add a paused task matching the compressed category
    mockTasks.current.push(
      makeDownloadTask({
        id: 'zip-task-1',
        url: 'https://example.com/archive.zip',
        filename: 'archive.zip',
        status: TaskStatus.Paused,
        type: TaskType.Direct,
        kind: TaskKind.Http,
      })
    )

    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>
    )

    // Select Compressed category
    const compressedNavBtn = screen.getByRole('button', {
      name: /^Compressed/i,
    })
    fireEvent.click(compressedNavBtn)

    const startCompressedBtn = screen.getByRole('button', {
      name: /Start Compressed queue/i,
    })
    const stopCompressedBtn = screen.getByRole('button', {
      name: /Stop Compressed queue/i,
    })
    expect(startCompressedBtn).toBeTruthy()
    expect(stopCompressedBtn).toBeTruthy()

    expect((startCompressedBtn as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(startCompressedBtn)

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        Commands.ResumeTask,
        'zip-task-1'
      )
    })
  })
})
