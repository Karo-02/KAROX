import type { DownloadCaptureCoordinator } from '@core/capture/download-capture-coordinator'
import type { EventBus } from '@core/events/event-bus'
import { captureRequestToAddTaskParams } from '@shared/lib/download-capture-add-task'
import { Events } from '@shared/protocol/events'
import type {
  AddTaskUrlParams,
  MagnetFileSelectionPayload,
} from '@shared/schemas/add-task'
import type {
  DownloadCaptureRequest,
  DownloadCaptureSettled,
} from '@shared/schemas/download-capture'

/**
 * How long a settled capture's window may stay open before the next queued
 * capture is shown in it. The renderer normally closes the window right
 * after resolving; that dismissal presents the next capture sooner.
 */
export const CAPTURE_ADVANCE_DELAY_MS = 500

type TimerHandle = ReturnType<typeof setTimeout>

type Entry =
  | { kind: 'capture'; id: string; request: DownloadCaptureRequest }
  | { kind: 'magnet'; id: string; selection: MagnetFileSelectionPayload }

/** What the window shows: a capture by its id, a selection by its task id. */
type Shown = Pick<Entry, 'kind' | 'id'>

const is = (entry: Shown, kind: Shown['kind'], id: string) =>
  entry.kind === kind && entry.id === id

export interface CaptureWindowPresenterDeps {
  eventBus: Pick<EventBus, 'on' | 'off'>
  coordinator: Pick<DownloadCaptureCoordinator, 'resolve' | 'listPending'>
  /** Shows the add-task window and dispatches `Events.SetAddTaskMode`. */
  present: (params: AddTaskUrlParams) => void
  /**
   * Shows the add-task window with a resolved magnet's file selection and
   * dispatches `Events.MagnetFileSelection` to it. Supplying it makes the
   * presenter the only path that delivers that event to the window, so the
   * shell must not forward the event to the window itself.
   */
  presentMagnetSelection?: (selection: MagnetFileSelectionPayload) => void
  /**
   * Whether a queued selection still awaits the user: its task is still in
   * the metadata-ready state. Selections that no longer do are skipped.
   * Without it every queued selection is presented.
   */
  isMagnetSelectionPending?: (taskId: string) => boolean
  setTimer?: (callback: () => void, ms: number) => TimerHandle
  clearTimer?: (handle: TimerHandle) => void
}

export interface CaptureWindowPresenter {
  /**
   * Another view (a pasted link, a protocol URL, the add-task button)
   * replaced the window content. A capture it displaced stays pending and is
   * shown again first once the window is dismissed; a displaced file
   * selection is dropped, and its task can be reopened from the task list.
   */
  notePresented(params: Pick<AddTaskUrlParams, 'captureId'>): void
  /**
   * The add-task window was closed or hidden. A capture still shown in it
   * resolves `cancel`, then the next pending entry is shown.
   */
  noteDismissed(): void
  dispose(): void
}

/**
 * Presents pending browser captures and resolved magnets' file selections in
 * the Electron add-task window one at a time, in arrival order. The renderer
 * cannot intercept the window's close button, so the shell resolves a capture
 * the window was closed on as `cancel`. Closing a file selection needs no
 * resolution: its task stays metadata-ready and can be reopened from the task
 * list, so the close only lets the next entry through.
 *
 * Only the add-task window is shared this way. A selection that the user
 * reopens from the task list waits its turn like any other entry; a view that
 * replaces the window content (`notePresented`) keeps a displaced capture
 * pending but drops a displaced selection, which the task list can reopen.
 */
export function createCaptureWindowPresenter(
  deps: CaptureWindowPresenterDeps
): CaptureWindowPresenter {
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle))
  const queue: Entry[] = []
  let current: Shown | null = null
  let advanceTimer: TimerHandle | null = null
  let disposed = false

  const cancelAdvance = () => {
    if (advanceTimer !== null) clearTimer(advanceTimer)
    advanceTimer = null
  }

  const presentNext = () => {
    cancelAdvance()
    if (disposed || current !== null) return
    const pending = new Set(
      deps.coordinator.listPending().map((request) => request.captureId)
    )
    while (queue.length > 0) {
      const next = queue.shift() as Entry
      if (next.kind === 'capture') {
        if (!pending.has(next.id)) continue
        current = { kind: 'capture', id: next.id }
        deps.present(captureRequestToAddTaskParams(next.request))
        return
      }
      if (deps.isMagnetSelectionPending?.(next.id) === false) {
        continue
      }
      current = { kind: 'magnet', id: next.id }
      deps.presentMagnetSelection?.(next.selection)
      return
    }
  }

  const enqueue = (entry: Entry) => {
    queue.push(entry)
    if (current === null && advanceTimer === null) presentNext()
  }

  const onRequested = (payload: unknown) => {
    const request = payload as DownloadCaptureRequest
    enqueue({ kind: 'capture', id: request.captureId, request })
  }

  const onMagnetSelection = (payload: unknown) => {
    const selection = payload as MagnetFileSelectionPayload
    if (disposed) return
    if (current !== null && is(current, 'magnet', selection.taskId)) {
      // The user asked for the selection the window is showing; bring the
      // window forward with the latest payload.
      deps.presentMagnetSelection?.(selection)
      return
    }
    const entry: Entry = { kind: 'magnet', id: selection.taskId, selection }
    const queued = queue.findIndex((item) => is(item, 'magnet', entry.id))
    if (queued >= 0) {
      queue[queued] = entry
      return
    }
    enqueue(entry)
  }

  const advanceAfterSettle = () => {
    current = null
    cancelAdvance()
    advanceTimer = setTimer(() => {
      advanceTimer = null
      presentNext()
    }, CAPTURE_ADVANCE_DELAY_MS)
  }

  const onSettled = (payload: unknown) => {
    const { captureId } = payload as DownloadCaptureSettled
    if (current !== null && is(current, 'capture', captureId)) {
      advanceAfterSettle()
      return
    }
    const index = queue.findIndex((entry) => is(entry, 'capture', captureId))
    if (index >= 0) queue.splice(index, 1)
  }

  const onMagnetSettled = (payload: unknown) => {
    const { taskId } = payload as { taskId: string }
    if (current !== null && is(current, 'magnet', taskId)) {
      advanceAfterSettle()
      return
    }
    const index = queue.findIndex((entry) => is(entry, 'magnet', taskId))
    if (index >= 0) queue.splice(index, 1)
  }

  deps.eventBus.on(Events.DownloadCaptureRequested, onRequested)
  deps.eventBus.on(Events.DownloadCaptureSettled, onSettled)
  const handlesMagnets = deps.presentMagnetSelection !== undefined
  if (handlesMagnets) {
    deps.eventBus.on(Events.MagnetFileSelection, onMagnetSelection)
    deps.eventBus.on(Events.MagnetFileSelectionSettled, onMagnetSettled)
  }

  return {
    notePresented(params) {
      if (disposed || params.captureId !== undefined) return
      if (current === null) return
      const shown = current
      current = null
      // A displaced selection is not re-queued: its task stays metadata-ready
      // and can be reopened, as before the presenter handled selections.
      if (shown.kind !== 'capture') return
      const displaced = deps.coordinator
        .listPending()
        .find((request) => request.captureId === shown.id)
      if (displaced) {
        queue.unshift({
          kind: 'capture',
          id: displaced.captureId,
          request: displaced,
        })
      }
    },
    noteDismissed() {
      if (disposed) return
      const shown = current
      current = null
      // Settles synchronously; onSettled ignores it because `current` is
      // already cleared. A no-op when the capture had settled. A selection
      // has nothing to resolve: closing it leaves its task reopenable.
      if (shown?.kind === 'capture') {
        deps.coordinator.resolve(shown.id, { action: 'cancel' })
      }
      presentNext()
    },
    dispose() {
      disposed = true
      cancelAdvance()
      queue.length = 0
      current = null
      deps.eventBus.off(Events.DownloadCaptureRequested, onRequested)
      deps.eventBus.off(Events.DownloadCaptureSettled, onSettled)
      if (handlesMagnets) {
        deps.eventBus.off(Events.MagnetFileSelection, onMagnetSelection)
        deps.eventBus.off(Events.MagnetFileSelectionSettled, onMagnetSettled)
      }
    },
  }
}
