import '@test-utils/dom-animations'
import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { __resetQueuesStoreForTests } from '@renderer/hooks/use-queues'
import type { PlatformServices } from '@renderer/platform/services'
import { PlatformServicesProvider } from '@renderer/platform/services'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddTaskForm } from './add-task-form'
import type { AddTaskPresentation } from './add-task-presentation'

// Boundary check: this directory may not import the protocol command constants.
// These are the channels the form invokes.
const Commands = {
  CreateTask: 'command:createTask',
  ResolveDownloadCapture: 'command:resolveDownloadCapture',
  UpdateQueue: 'command:updateQueue',
} as const

const { invokeMock, onMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  onMock: vi.fn(),
}))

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
    on: onMock,
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const CAPTURE_ID = crypto.randomUUID()
const OTHER_CAPTURE_ID = crypto.randomUUID()
const URL_1 = 'https://example.com/files/archive.zip'

const services: PlatformServices = {
  kind: 'electron',
  pickSaveDir: vi.fn().mockResolvedValue('/picked'),
  closeHost: vi.fn(),
  readClipboard: vi.fn().mockResolvedValue(''),
  openExternal: vi.fn(),
  notify: vi.fn(),
}

type ProbeAnswer = unknown | (() => Promise<unknown>)

function serve(probe: ProbeAnswer) {
  invokeMock.mockImplementation(async (channel: string) => {
    if (channel === Queries.GetSettings) {
      return {
        app: { defaultSaveDir: '/downloads', autofillClipboardLinks: false },
      }
    }
    if (channel === Queries.ProbeDownloadUrl) {
      return typeof probe === 'function' ? await probe() : probe
    }
    if (channel === Commands.ResolveDownloadCapture) {
      return { ok: true, taskId: 'task-9' }
    }
    if (channel === Commands.CreateTask) {
      return { outcome: 'created', taskId: 't1', gid: 'g1' }
    }
    return undefined
  })
}

const PROBE_OK = {
  ok: true,
  filename: 'archive-from-server.zip',
  sizeBytes: 5_000_000,
  resumable: true,
}

function renderCapture(
  props: Record<string, unknown> = {},
  presentation: Partial<AddTaskPresentation> = {}
) {
  const onCancel = vi.fn()
  const onClose = vi.fn()
  const onSubmitSuccess = vi.fn()
  const view = render(
    <PlatformServicesProvider services={services}>
      <AddTaskForm
        onCancel={onCancel}
        onClose={onClose}
        onSubmitSuccess={onSubmitSuccess}
        defaultValues={{
          tab: 'links',
          urls: URL_1,
          saveDir: '/d',
          queueId: 'night',
        }}
        initialPresentation={{
          intent: 'capture',
          source: 'clipboard',
          ...presentation,
        }}
        subscribeEvents={false}
        {...props}
      />
    </PlatformServicesProvider>
  )
  return { ...view, onCancel, onClose, onSubmitSuccess }
}

function calls(channel: string): unknown[][] {
  return invokeMock.mock.calls.filter(([name]) => name === channel)
}

function sizeRow(): HTMLElement {
  const row = document.querySelector<HTMLElement>('[data-probe-status]')
  if (!row) throw new Error('no size row')
  return row
}

function settledListener() {
  const listener = onMock.mock.calls.find(
    ([channel]) => channel === Events.DownloadCaptureSettled
  )?.[1]
  if (!listener) throw new Error('no Settled listener registered')
  return listener as (...args: unknown[]) => void
}

describe('AddTaskForm capture presentation', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    invokeMock.mockReset()
    onMock.mockReset()
    vi.mocked(services.notify).mockClear()
    localStorage.clear()
  })

  it('shows the file info layout without the tab switcher', async () => {
    serve(PROBE_OK)
    renderCapture()

    expect(screen.queryByRole('tab', { name: 'Torrent' })).toBeNull()
    expect(screen.getByText('From clipboard')).toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: 'Filename' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: 'Description' })
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Queue' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Download later' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start download' })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('probes on mount and shows the size once known', async () => {
    let answer: (value: unknown) => void = () => {}
    serve(() => new Promise((resolve) => (answer = resolve)))
    renderCapture()

    expect(await screen.findByText('Checking…')).toBeInTheDocument()
    expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(1)
    expect(calls(Queries.ProbeDownloadUrl)[0][1]).toEqual({ url: URL_1 })

    await act(async () => answer(PROBE_OK))
    await waitFor(() => expect(screen.queryByText('Checking…')).toBeNull())
    expect(sizeRow()).toHaveTextContent(/Size: .*(MB|MiB)/)
  })

  it('shows the size reported by the producer while the probe runs', async () => {
    serve(() => new Promise(() => {}))
    renderCapture({}, { sizeBytes: 2_000_000 })
    await waitFor(() => expect(sizeRow()).toHaveTextContent(/Size: .*(MB|MiB)/))
    expect(screen.queryByText('Checking…')).toBeNull()
  })

  it('shows Unknown when the probe fails', async () => {
    serve({ ok: false })
    renderCapture()
    expect(await screen.findByText('Unknown')).toBeInTheDocument()
  })

  it('sends the request headers with the probe', async () => {
    serve(PROBE_OK)
    renderCapture({
      defaultValues: {
        tab: 'links',
        urls: URL_1,
        saveDir: '/d',
        referer: 'https://example.com/page',
        userAgent: 'TestAgent/1.0',
        cookie: 'a=b',
      },
    })
    await waitFor(() => expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(1))
    expect(calls(Queries.ProbeDownloadUrl)[0][1]).toEqual({
      url: URL_1,
      referer: 'https://example.com/page',
      userAgent: 'TestAgent/1.0',
      cookie: 'a=b',
    })
  })

  it('pre-fills an empty file name from the probe', async () => {
    serve(PROBE_OK)
    renderCapture()
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Filename' })).toHaveValue(
        'archive-from-server.zip'
      )
    )
  })

  it('leaves a file name that was prefilled alone', async () => {
    serve(PROBE_OK)
    renderCapture({
      defaultValues: {
        tab: 'links',
        urls: URL_1,
        saveDir: '/d',
        filename: 'suggested.zip',
      },
    })
    await waitFor(() => expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(1))
    await waitFor(() =>
      expect(sizeRow()).toHaveAttribute('data-probe-status', 'done')
    )
    await waitFor(() =>
      expect(
        document.querySelector('[data-probe-status="done"]')
      ).not.toBeNull()
    )
    expect(screen.getByRole('textbox', { name: 'Filename' })).toHaveValue(
      'suggested.zip'
    )
  })

  it('leaves a file name the user typed before the answer arrived', async () => {
    let answer: (value: unknown) => void = () => {}
    serve(() => new Promise((resolve) => (answer = resolve)))
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderCapture()
    await screen.findByText('Checking…')
    await user.type(
      screen.getByRole('textbox', { name: 'Filename' }),
      'mine.zip'
    )

    await act(async () => answer(PROBE_OK))
    await waitFor(() => expect(screen.queryByText('Checking…')).toBeNull())
    expect(screen.getByRole('textbox', { name: 'Filename' })).toHaveValue(
      'mine.zip'
    )
  })

  it('probes again, debounced, when the link changes, and ignores stale answers', async () => {
    const answers: Array<(value: unknown) => void> = []
    serve(() => new Promise((resolve) => answers.push(resolve)))
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    renderCapture()
    await waitFor(() => expect(answers).toHaveLength(1))

    const url = screen.getByRole('textbox', { name: 'URLs' })
    await user.clear(url)
    await user.type(url, 'https://example.com/other.iso')
    // Typing waits for a pause; only the settled URL is probed.
    await waitFor(() => expect(answers).toHaveLength(2), { timeout: 2000 })
    expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(2)
    expect(calls(Queries.ProbeDownloadUrl)[1][1]).toEqual({
      url: 'https://example.com/other.iso',
    })

    // The answer for the first URL arrives last and must not be shown.
    await act(async () =>
      answers[1]({
        ok: true,
        filename: 'other.iso',
        sizeBytes: 1000,
        resumable: false,
      })
    )
    await act(async () =>
      answers[0]({
        ok: true,
        filename: 'stale.zip',
        sizeBytes: 9,
        resumable: false,
      })
    )
    expect(screen.getByRole('textbox', { name: 'Filename' })).toHaveValue(
      'other.iso'
    )
  })

  it('does not probe a draft with several links', async () => {
    serve(PROBE_OK)
    renderCapture({
      defaultValues: {
        tab: 'links',
        urls: `${URL_1}\nhttps://example.com/b.zip`,
        saveDir: '/d',
      },
    })
    await screen.findByRole('textbox', { name: 'URLs' })
    expect(screen.queryByRole('textbox', { name: 'Filename' })).toBeNull()
    expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(0)
  })

  it('creates a task for a capture without a captureId', async () => {
    serve(PROBE_OK)
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const { onSubmitSuccess } = renderCapture()
    await user.click(screen.getByRole('button', { name: 'Download later' }))
    await waitFor(() => expect(onSubmitSuccess).toHaveBeenCalledWith('t1'))
    expect(calls(Commands.CreateTask)[0][1]).toMatchObject({
      start: false,
      queueId: 'night',
    })
    expect(calls(Commands.ResolveDownloadCapture)).toHaveLength(0)
  })

  describe('with a captureId', () => {
    const withCapture = { captureId: CAPTURE_ID, source: 'browser' as const }

    it('shows the link read only and the browser as its source', async () => {
      serve(PROBE_OK)
      renderCapture({}, withCapture)
      expect(screen.getByText('From browser')).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'URLs' })).toHaveAttribute(
        'readonly'
      )
    })

    it('resolves Start download with the edited values', async () => {
      serve(PROBE_OK)
      const user = userEvent.setup({ pointerEventsCheck: 0 })
      const { onSubmitSuccess } = renderCapture({}, withCapture)
      await waitFor(() =>
        expect(sizeRow()).toHaveAttribute('data-probe-status', 'done')
      )
      await waitFor(() =>
        expect(screen.getByRole('textbox', { name: 'Filename' })).toHaveValue(
          'archive-from-server.zip'
        )
      )
      await user.type(
        screen.getByRole('textbox', { name: 'Description' }),
        'for later'
      )
      await user.click(screen.getByRole('button', { name: 'Start download' }))

      await waitFor(() =>
        expect(onSubmitSuccess).toHaveBeenCalledWith('task-9')
      )
      expect(calls(Commands.ResolveDownloadCapture)).toEqual([
        [
          Commands.ResolveDownloadCapture,
          {
            captureId: CAPTURE_ID,
            action: 'start',
            saveDir: '/d',
            filename: 'archive-from-server.zip',
            queueId: 'night',
            description: 'for later',
          },
        ],
      ])
      expect(calls(Commands.CreateTask)).toHaveLength(0)
    })

    it('resolves Download later', async () => {
      serve(PROBE_OK)
      const user = userEvent.setup({ pointerEventsCheck: 0 })
      const { onSubmitSuccess } = renderCapture({}, withCapture)
      await user.click(screen.getByRole('button', { name: 'Download later' }))

      await waitFor(() => expect(onSubmitSuccess).toHaveBeenCalled())
      expect(calls(Commands.ResolveDownloadCapture)[0][1]).toMatchObject({
        captureId: CAPTURE_ID,
        action: 'later',
        saveDir: '/d',
        queueId: 'night',
      })
      expect(calls(Commands.CreateTask)).toHaveLength(0)
    })

    it('resolves Cancel and closes without asking again', async () => {
      serve(PROBE_OK)
      const user = userEvent.setup({ pointerEventsCheck: 0 })
      const { onClose, onCancel } = renderCapture({}, withCapture)
      await user.click(screen.getByRole('button', { name: 'Cancel' }))

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
      expect(calls(Commands.ResolveDownloadCapture)).toEqual([
        [
          Commands.ResolveDownloadCapture,
          { captureId: CAPTURE_ID, action: 'cancel' },
        ],
      ])
      expect(onCancel).not.toHaveBeenCalled()
    })

    it('keeps the form open and reports a failed decision', async () => {
      serve(PROBE_OK)
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      invokeMock.mockImplementation(async (channel: string) => {
        if (channel === Commands.ResolveDownloadCapture)
          throw new Error('offline')
        if (channel === Queries.GetSettings) return { app: {} }
        return { ok: false }
      })
      const user = userEvent.setup({ pointerEventsCheck: 0 })
      const { onSubmitSuccess, onClose } = renderCapture({}, withCapture)
      await user.click(screen.getByRole('button', { name: 'Start download' }))

      await waitFor(() => expect(services.notify).toHaveBeenCalled())
      expect(onSubmitSuccess).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      expect(
        screen.getByRole('button', { name: 'Start download' })
      ).toBeEnabled()
    })

    it('closes with a toast when the capture is settled elsewhere', async () => {
      serve(PROBE_OK)
      const { onClose } = renderCapture({ subscribeEvents: true }, withCapture)
      await waitFor(() =>
        expect(sizeRow()).toHaveAttribute('data-probe-status', 'done')
      )

      act(() =>
        settledListener()({ captureId: OTHER_CAPTURE_ID, outcome: 'expired' })
      )
      expect(onClose).not.toHaveBeenCalled()

      act(() =>
        settledListener()({ captureId: CAPTURE_ID, outcome: 'expired' })
      )
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(services.notify).toHaveBeenCalledWith(
        'info',
        'task.add.capture.settled.expired'
      )
    })

    it('does not toast again for the settlement its own decision caused', async () => {
      serve(PROBE_OK)
      const user = userEvent.setup({ pointerEventsCheck: 0 })
      const { onClose } = renderCapture({ subscribeEvents: true }, withCapture)
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))

      act(() =>
        settledListener()({ captureId: CAPTURE_ID, outcome: 'cancelled' })
      )
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(services.notify).not.toHaveBeenCalledWith(
        'info',
        'task.add.capture.settled.cancelled'
      )
    })
  })

  it('switches to the capture layout when a capture is hydrated', async () => {
    serve(PROBE_OK)
    const onPresentationChange = vi.fn()
    render(
      <PlatformServicesProvider services={services}>
        <AddTaskForm
          onCancel={vi.fn()}
          onPresentationChange={onPresentationChange}
          defaultValues={{ tab: 'links', urls: '', saveDir: '/d' }}
          subscribeEvents
        />
      </PlatformServicesProvider>
    )
    expect(screen.getByRole('tab', { name: 'Torrent' })).toBeInTheDocument()

    const setMode = onMock.mock.calls.find(
      ([channel]) => channel === Events.SetAddTaskMode
    )?.[1] as (payload: unknown) => void
    act(() =>
      setMode({
        mode: 'links',
        url: URL_1,
        intent: 'capture',
        source: 'protocol',
        captureId: CAPTURE_ID,
        sizeBytes: 1234,
      })
    )

    expect(await screen.findByText('From link')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Torrent' })).toBeNull()
    expect(onPresentationChange).toHaveBeenCalledWith({
      intent: 'capture',
      captureId: CAPTURE_ID,
      source: 'protocol',
      sizeBytes: 1234,
    })
    await waitFor(() => expect(calls(Queries.ProbeDownloadUrl)).toHaveLength(1))
  })
})
