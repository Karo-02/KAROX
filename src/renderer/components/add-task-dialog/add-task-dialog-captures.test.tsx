import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { transport } from '@renderer/lib/transport'
import { webServices } from '@renderer/platform/web-services'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import type { DownloadCaptureRequest } from '@shared/schemas/download-capture'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { AddTaskDialogHost } from './add-task-dialog-host'
import { useAddTaskDialogStore } from './use-add-task-dialog-store'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

vi.mock('@renderer/hooks/use-task-list', () => ({
  useTaskList: () => ({ tasks: [] }),
  getTaskListSnapshot: () => ({ tasks: [] }),
  invalidateTaskList: vi.fn(),
}))

// The host's contract with the form: the props it passes, and the callbacks
// it expects back.
vi.mock('@renderer/components/add-task/add-task-form', () => ({
  AddTaskForm: ({
    onSubmitSuccess,
    onCancel,
    onClose,
    defaultValues,
    initialPresentation,
    onDraftStateChange,
  }: {
    onSubmitSuccess?: (taskId: string) => void
    onCancel: () => void
    onClose?: () => void
    defaultValues?: Record<string, unknown>
    initialPresentation?: { intent: string; captureId?: string }
    onDraftStateChange?: (dirty: boolean, busy: boolean) => void
  }) => {
    const [initialValues] = useState(defaultValues)
    return (
      <div data-testid="form">
        <span data-testid="intent">{initialPresentation?.intent}</span>
        <span data-testid="capture-id">{initialPresentation?.captureId}</span>
        <span data-testid="values">{JSON.stringify(initialValues)}</span>
        <button type="button" onClick={() => onDraftStateChange?.(true, false)}>
          stub-edit
        </button>
        <button type="button" onClick={() => onDraftStateChange?.(true, true)}>
          stub-busy
        </button>
        <button type="button" onClick={() => onSubmitSuccess?.('task-1')}>
          stub-submit
        </button>
        <button type="button" onClick={onCancel}>
          stub-cancel
        </button>
        <button type="button" onClick={() => onClose?.()}>
          stub-close
        </button>
      </div>
    )
  },
}))

function request(
  n: number,
  overrides: Partial<DownloadCaptureRequest> = {}
): DownloadCaptureRequest {
  return {
    captureId: `00000000-0000-4000-8000-00000000000${n}`,
    source: 'browser',
    url: `https://example.com/file-${n}.zip`,
    suggestedName: `file-${n}.zip`,
    saveDir: '/downloads',
    sizeBytes: 100 * n,
    queueId: 'main',
    createdAt: n,
    ...overrides,
  }
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const A = request(1)
const B = request(2)
const C = request(3)

let pending: DownloadCaptureRequest[] = []
let invoked: Array<[string, unknown]> = []

function listener<T extends (...args: never[]) => void>(channel: string): T {
  const found = vi
    .mocked(transport.on)
    .mock.calls.find(([name]) => name === channel)?.[1]
  if (!found) throw new Error(`no listener for ${channel}`)
  return found as unknown as T
}
const connectionMock = () =>
  transport.onConnectionChange as unknown as Mock<
    (cb: (event: { state: string }) => void) => () => void
  >

function connectionListener() {
  const found = connectionMock().mock.calls[0]?.[0]
  if (!found) throw new Error('no connection listener')
  return found
}
const emit = (channel: string, payload: unknown) =>
  act(() => listener<(p: unknown) => void>(channel)(payload))

function renderHost() {
  return render(
    <MemoryRouter>
      <AddTaskDialogHost />
    </MemoryRouter>
  )
}

const shownCapture = () => screen.queryByTestId('capture-id')?.textContent
const resolveCalls = () =>
  invoked.filter(([channel]) => channel === Commands.ResolveDownloadCapture)

describe('AddTaskDialogHost browser captures', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    useAddTaskDialogStore.getState().close()
    pending = []
    invoked = []
    vi.mocked(transport.on).mockClear()
    vi.mocked(transport.off).mockClear()
    connectionMock().mockClear()
    vi.mocked(transport.invoke).mockImplementation(
      async (channel: string, payload?: unknown) => {
        invoked.push([channel, payload])
        if (channel === Queries.ListPendingDownloadCaptures) return [...pending]
        if (channel === Commands.ResolveDownloadCapture) return { ok: true }
        return { app: { defaultSaveDir: '/downloads' } }
      }
    )
    vi.spyOn(webServices, 'notify').mockImplementation(() => undefined)
  })

  it('presents a capture that is already pending on mount', async () => {
    pending = [A]
    renderHost()

    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
    expect(screen.getByTestId('intent')).toHaveTextContent('capture')
    expect(
      screen.getByRole('heading', { name: 'Download file info' })
    ).toBeVisible()
    expect(
      JSON.parse(screen.getByTestId('values').textContent ?? '')
    ).toMatchObject({
      tab: 'links',
      urls: A.url,
      saveDir: '/downloads',
      filename: 'file-1.zip',
      queueId: 'main',
    })
    expect(useAddTaskDialogStore.getState().presentation).toEqual({
      intent: 'capture',
      captureId: A.captureId,
      source: 'browser',
      sizeBytes: 100,
    })
  })

  it('presents a capture announced by an event', async () => {
    renderHost()
    await waitFor(() =>
      expect(invoked.map(([channel]) => channel)).toContain(
        Queries.ListPendingDownloadCaptures
      )
    )
    expect(screen.queryByTestId('form')).toBeNull()

    emit(Events.DownloadCaptureRequested, A)
    expect(shownCapture()).toBe(A.captureId)
  })

  it('presents captures in arrival order, one at a time', async () => {
    pending = [B, A, C]
    renderHost()

    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
    // Neither the others nor a repeated announcement replace what is shown.
    emit(Events.DownloadCaptureRequested, A)
    emit(Events.DownloadCaptureRequested, B)
    expect(shownCapture()).toBe(A.captureId)

    pending = [B, C]
    fireEvent.click(screen.getByText('stub-close'))
    await waitFor(() => expect(shownCapture()).toBe(B.captureId))

    pending = [C]
    fireEvent.click(screen.getByText('stub-close'))
    await waitFor(() => expect(shownCapture()).toBe(C.captureId))

    pending = []
    fireEvent.click(screen.getByText('stub-close'))
    await waitFor(() => expect(screen.queryByTestId('form')).toBeNull())
  })

  it('never interrupts an open form that has been edited', async () => {
    useAddTaskDialogStore.getState().openWith({ tab: 'links', urls: 'draft' })
    renderHost()
    fireEvent.click(screen.getByText('stub-edit'))

    emit(Events.DownloadCaptureRequested, A)
    expect(screen.getByTestId('intent')).toHaveTextContent('add')
    expect(screen.getByTestId('values')).toHaveTextContent('draft')

    // It waits, and is shown once the draft is gone.
    pending = [A]
    fireEvent.click(screen.getByText('stub-cancel'))
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
  })

  it('does not replace an open form that has not been edited either', async () => {
    useAddTaskDialogStore.getState().openWith({ tab: 'links' })
    renderHost()

    emit(Events.DownloadCaptureRequested, A)
    expect(screen.getByTestId('intent')).toHaveTextContent('add')

    pending = [A]
    fireEvent.click(screen.getByText('stub-cancel'))
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
  })

  it('closes the shown capture with a notice when it expires', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))

    pending = []
    emit(Events.DownloadCaptureSettled, {
      captureId: A.captureId,
      outcome: 'expired',
    })

    expect(screen.queryByTestId('form')).toBeNull()
    expect(webServices.notify).toHaveBeenCalledWith(
      'info',
      'task.add.capture.settled.expired'
    )
  })

  it('ignores a settlement of some other capture', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))

    emit(Events.DownloadCaptureSettled, {
      captureId: B.captureId,
      outcome: 'expired',
    })
    expect(shownCapture()).toBe(A.captureId)
    expect(webServices.notify).not.toHaveBeenCalled()
  })

  it('leaves a capture to the form while its own decision is in flight', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
    fireEvent.click(screen.getByText('stub-busy'))

    emit(Events.DownloadCaptureSettled, {
      captureId: A.captureId,
      outcome: 'started',
    })
    expect(shownCapture()).toBe(A.captureId)
  })

  it('drops a waiting capture that settles before it is shown', async () => {
    pending = [A, B]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))

    pending = [A]
    emit(Events.DownloadCaptureSettled, {
      captureId: B.captureId,
      outcome: 'cancelled',
    })
    fireEvent.click(screen.getByText('stub-close'))
    await waitFor(() => expect(screen.queryByTestId('form')).toBeNull())
  })

  it('cancels the capture when the dialog is dismissed, without a discard prompt', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
    fireEvent.click(screen.getByText('stub-edit'))

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(resolveCalls()).toEqual([
      [
        Commands.ResolveDownloadCapture,
        { captureId: A.captureId, action: 'cancel' },
      ],
    ])
    expect(
      screen.queryByRole('dialog', { name: 'Discard this task draft?' })
    ).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('form')).toBeNull())
  })

  it('cancels a clipboard or link capture without a discard prompt or a decision to resolve', async () => {
    renderHost()
    emit(Events.SetAddTaskMode, {
      mode: 'links',
      url: 'https://example.com/a.zip',
      intent: 'capture',
      source: 'clipboard',
    })
    fireEvent.click(screen.getByText('stub-edit'))

    fireEvent.click(screen.getByText('stub-cancel'))

    expect(resolveCalls()).toHaveLength(0)
    expect(screen.queryByText('Discard this task draft?')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('form')).toBeNull())
  })

  it('still asks before discarding an edited plain new-task draft', async () => {
    renderHost()
    emit(Events.SetAddTaskMode, {
      mode: 'links',
      url: 'https://example.com/a.zip',
    })
    fireEvent.click(screen.getByText('stub-edit'))

    fireEvent.click(screen.getByText('stub-cancel'))

    expect(
      await screen.findByText('Discard this task draft?')
    ).toBeInTheDocument()
    expect(screen.getByTestId('form')).toBeInTheDocument()
  })

  it('lets the form finish a capture it already resolved', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))

    fireEvent.click(screen.getByText('stub-close'))
    expect(resolveCalls()).toHaveLength(0)
    expect(useAddTaskDialogStore.getState().open).toBe(false)
  })

  it('asks the host again after a reconnect', async () => {
    renderHost()
    await waitFor(() => expect(connectionMock()).toHaveBeenCalled())
    expect(shownCapture()).toBeUndefined()

    pending = [A]
    const onConnection = connectionListener()
    act(() => onConnection({ state: 'connected' }))
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))
  })

  it('forgets a shown capture that settled while disconnected', async () => {
    pending = [A]
    renderHost()
    await waitFor(() => expect(shownCapture()).toBe(A.captureId))

    pending = []
    const onConnection = connectionListener()
    act(() => onConnection({ state: 'connected' }))
    await waitFor(() => expect(screen.queryByTestId('form')).toBeNull())
  })

  it('opens the capture presentation for a link-style SetAddTaskMode event', async () => {
    renderHost()
    emit(Events.SetAddTaskMode, {
      mode: 'links',
      url: 'https://example.com/a.zip',
      intent: 'capture',
      source: 'clipboard',
    })

    expect(screen.getByTestId('intent')).toHaveTextContent('capture')
    expect(useAddTaskDialogStore.getState().presentation).toEqual({
      intent: 'capture',
      source: 'clipboard',
    })
  })
})
