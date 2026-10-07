import '@test-utils/dom-animations'
import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { __resetQueuesStoreForTests } from '@renderer/hooks/use-queues'
import type { PlatformServices } from '@renderer/platform/services'
import { PlatformServicesProvider } from '@renderer/platform/services'
import { Queries } from '@shared/protocol/queries'
import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueView,
  MAIN_QUEUE_ID,
  type QueuesSnapshot,
} from '@shared/schemas/download-queue'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { AddTaskForm } from './add-task-form'
import { LAST_QUEUE_STORAGE_KEY } from './last-queue-preference'

// Boundary check: this directory may not import the protocol command constants.
// These are the channels the form invokes.
const Commands = {
  CreateTask: 'command:createTask',
  ResolveDownloadCapture: 'command:resolveDownloadCapture',
  UpdateQueue: 'command:updateQueue',
} as const

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }))

vi.mock('@renderer/hooks/use-task-list', () => ({
  invalidateTaskList: vi.fn(),
}))
vi.mock('@renderer/lib/directory-preferences', () => ({
  recordRecentDirectory: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@renderer/components/desktop-kit/directory-history-menu', () => ({
  DirectoryHistoryMenu: () => null,
}))
vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: invokeMock,
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function queue(
  id: string,
  overrides: Partial<DownloadQueueView['config']> = {}
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, ...overrides },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
  }
}

const SNAPSHOT: QueuesSnapshot = {
  revision: 1,
  queues: [
    queue(MAIN_QUEUE_ID),
    queue('night', {
      name: 'Night run',
      icon: 'night',
      defaultSaveDir: '/night',
    }),
    queue('weekend', { name: 'Weekend', icon: 'scheduled' }),
  ],
  entries: [],
  capabilities: { powerActions: [], openPath: false },
}

const services: PlatformServices = {
  kind: 'electron',
  pickSaveDir: vi.fn().mockResolvedValue('/picked'),
  closeHost: vi.fn(),
  readClipboard: vi.fn().mockResolvedValue(''),
  openExternal: vi.fn(),
  notify: vi.fn(),
}

type Handler = Mock<(request: unknown) => Promise<unknown>>

interface Served {
  createTask: Handler
  updateQueue: Handler
}

function serve(overrides: Partial<Served> = {}): Served {
  const served: Served = {
    createTask: vi
      .fn<(request: unknown) => Promise<unknown>>()
      .mockResolvedValue({ outcome: 'created', taskId: 't1', gid: 'g1' }),
    updateQueue: vi
      .fn<(request: unknown) => Promise<unknown>>()
      .mockResolvedValue({ ok: true, snapshot: SNAPSHOT }),
    ...overrides,
  }
  invokeMock.mockImplementation(async (channel: string, request: unknown) => {
    if (channel === Queries.ListQueues) return SNAPSHOT
    if (channel === Queries.GetSettings) {
      return {
        app: { defaultSaveDir: '/downloads', autofillClipboardLinks: false },
      }
    }
    if (channel === Commands.CreateTask) return served.createTask(request)
    if (channel === Commands.UpdateQueue) return served.updateQueue(request)
    return undefined
  })
  return served
}

function renderForm(props: Record<string, unknown> = {}) {
  return render(
    <PlatformServicesProvider services={services}>
      <AddTaskForm
        onCancel={vi.fn()}
        onSubmitSuccess={vi.fn()}
        defaultValues={{
          tab: 'links',
          urls: 'https://a/file.zip',
          saveDir: '/d',
        }}
        subscribeEvents={false}
        {...props}
      />
    </PlatformServicesProvider>
  )
}

function createRequests(served: Served): Array<Record<string, unknown>> {
  return served.createTask.mock.calls.map(
    ([request]) => request as Record<string, unknown>
  )
}

async function chooseQueue(
  user: ReturnType<typeof userEvent.setup>,
  name: string
) {
  const trigger = await screen.findByRole('combobox', { name: 'Queue' })
  await user.click(trigger)
  await user.click(await screen.findByRole('option', { name }))
}

const TORRENT_VALUES = {
  tab: 'torrent',
  source: 'file',
  base64: 'dG9ycmVudA==',
  torrentMeta: {
    name: 'current.bin',
    infoHash: 'a'.repeat(40),
    totalSize: 2,
    files: [{ index: 0, path: 'keep.bin', size: 2, extension: '.bin' }],
  },
  selectedFiles: [0],
  saveDir: '/d',
}

describe('AddTaskForm queue placement', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    invokeMock.mockReset()
    vi.mocked(services.notify).mockClear()
    vi.mocked(services.pickSaveDir).mockResolvedValue('/picked')
    localStorage.clear()
  })

  it('offers the queue selector on the links tab', async () => {
    serve()
    renderForm()
    const select = await screen.findByRole('combobox', { name: 'Queue' })
    await waitFor(() => expect(select).toHaveTextContent('Main queue'))
  })

  it('offers the queue selector on the torrent tab', async () => {
    serve()
    renderForm({ defaultValues: TORRENT_VALUES })
    const select = await screen.findByRole('combobox', { name: 'Queue' })
    expect(select).toBeInTheDocument()
    expect(screen.getAllByRole('combobox', { name: 'Queue' })).toHaveLength(1)
  })

  it('creates a held task in the chosen queue for Download later', async () => {
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await chooseQueue(user, 'Weekend')
    await user.click(screen.getByRole('button', { name: 'Download later' }))

    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    expect(createRequests(served)[0]).toMatchObject({
      type: 'http',
      uris: ['https://a/file.zip'],
      queueId: 'weekend',
      start: false,
    })
  })

  it('holds every line of a multi-line draft, in line order', async () => {
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm({
      defaultValues: {
        tab: 'links',
        urls: 'https://a/one.zip\nhttps://a/two.zip',
        saveDir: '/d',
      },
    })
    await user.click(screen.getByRole('button', { name: 'Download later' }))

    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(2))
    expect(
      createRequests(served).map((request) => [request.uris, request.start])
    ).toEqual([
      [['https://a/one.zip'], false],
      [['https://a/two.zip'], false],
    ])
  })

  it('does not hold the task for Start download', async () => {
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await chooseQueue(user, 'Weekend')
    await user.click(screen.getByRole('button', { name: 'Start download' }))

    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    const [request] = createRequests(served)
    expect(request.queueId).toBe('weekend')
    expect(request.start).not.toBe(false)
  })

  it('moves a folder the user has not chosen to the queue default', async () => {
    serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await chooseQueue(user, 'Night run')
    await waitFor(() => expect(screen.getByTitle('/night')).toBeInTheDocument())
    // A queue without its own folder falls back to the application default.
    await chooseQueue(user, 'Weekend')
    await waitFor(() =>
      expect(screen.getByTitle('/downloads')).toBeInTheDocument()
    )
  })

  it('follows the queue after the default folder was filled in and a link typed', async () => {
    serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm({ defaultValues: { tab: 'links', urls: '', saveDir: '' } })
    await waitFor(() =>
      expect(screen.getByTitle('/downloads')).toBeInTheDocument()
    )
    await user.type(
      screen.getByRole('textbox', { name: 'URLs' }),
      'https://a/file.zip'
    )
    await chooseQueue(user, 'Night run')
    await waitFor(() => expect(screen.getByTitle('/night')).toBeInTheDocument())
  })

  it('keeps a folder the user has chosen when the queue changes', async () => {
    serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await user.click(screen.getByRole('button', { name: /change directory/i }))
    await waitFor(() =>
      expect(screen.getByTitle('/picked')).toBeInTheDocument()
    )

    await chooseQueue(user, 'Night run')
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Queue' })).toHaveTextContent(
        'Night run'
      )
    )
    expect(screen.getByTitle('/picked')).toBeInTheDocument()
    expect(screen.queryByTitle('/night')).toBeNull()
  })

  it('saves the folder as the queue default only after the task is created', async () => {
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await chooseQueue(user, 'Weekend')
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Remember this folder for this queue',
      })
    )
    expect(served.updateQueue).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Download later' }))

    await waitFor(() => expect(served.updateQueue).toHaveBeenCalledTimes(1))
    // Weekend has no folder of its own, so the untouched folder became the
    // application default when it was chosen.
    expect(served.updateQueue).toHaveBeenCalledWith({
      queueId: 'weekend',
      patch: { defaultSaveDir: '/downloads' },
    })
    const channels = invokeMock.mock.calls.map(([channel]) => channel)
    expect(channels.indexOf(Commands.CreateTask)).toBeLessThan(
      channels.indexOf(Commands.UpdateQueue)
    )
  })

  it('does not touch the queue when the task could not be created', async () => {
    const served = serve({
      createTask: vi
        .fn<(request: unknown) => Promise<unknown>>()
        .mockRejectedValue(new Error('engine down')),
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Remember this folder for this queue',
      })
    )
    await user.click(screen.getByRole('button', { name: 'Start download' }))

    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(services.notify).toHaveBeenCalled())
    expect(served.updateQueue).not.toHaveBeenCalled()
  })

  it('keeps the last used queue under the product storage namespace', () => {
    // Every other renderer preference lives under `motrix.`; a private
    // codename in a public browser-storage key leaks and orphans the entry.
    expect(LAST_QUEUE_STORAGE_KEY).toMatch(/^motrix\./)
  })

  it('preselects the last used queue and remembers a new choice', async () => {
    localStorage.setItem(LAST_QUEUE_STORAGE_KEY, 'weekend')
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Queue' })).toHaveTextContent(
        'Weekend'
      )
    )
    await chooseQueue(user, 'Night run')
    await user.click(screen.getByRole('button', { name: 'Start download' }))

    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    expect(createRequests(served)[0].queueId).toBe('night')
    expect(localStorage.getItem(LAST_QUEUE_STORAGE_KEY)).toBe('night')
  })

  it('falls back to Main when the last used queue no longer exists', async () => {
    localStorage.setItem(LAST_QUEUE_STORAGE_KEY, 'deleted')
    const served = serve()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(Queries.ListQueues)
    )
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Queue' })).toHaveTextContent(
        'Main queue'
      )
    )
    await user.click(screen.getByRole('button', { name: 'Start download' }))
    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(createRequests(served)[0].queueId).toBeUndefined()
    )
  })

  it('works when browser storage is unavailable', async () => {
    const served = serve()
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked')
      })
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked')
      })
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderForm()
    await chooseQueue(user, 'Weekend')
    await user.click(screen.getByRole('button', { name: 'Start download' }))
    await waitFor(() => expect(served.createTask).toHaveBeenCalledTimes(1))
    getItem.mockRestore()
    setItem.mockRestore()
  })
})
