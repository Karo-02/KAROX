import type { DownloadCaptureCoordinator } from '@core/capture/download-capture-coordinator'
import type { EventBus } from '@core/events/event-bus'
import { captureRequestToAddTaskParams } from '@shared/lib/download-capture-add-task'
import { Events } from '@shared/protocol/events'
import type { AddTaskUrlParams } from '@shared/schemas/add-task'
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

export interface CaptureWindowPresenterDeps {
  eventBus: Pick<EventBus, 'on' | 'off'>
  coordinator: Pick<DownloadCaptureCoordinator, 'resolve' | 'listPending'>
  /** Shows the add-task window and dispatches `Events.SetAddTaskMode`. */
  present: (params: AddTaskUrlParams) => void
  setTimer?: (callback: () => void, ms: number) => TimerHandle
  clearTimer?: (handle: TimerHandle) => void
}

export interface CaptureWindowPresenter {
  /**
   * Another view (a pasted link, a protocol URL, the add-task button)
   * replaced the window content. A capture it displaced stays pending and is
   * shown again first once the window is dismissed.
   */
  notePresented(params: Pick<AddTaskUrlParams, 'captureId'>): void
  /**
   * The add-task window was closed or hidden. A capture still shown in it
   * resolves `cancel`, then the next pending capture is shown.
   */
  noteDismissed(): void
  dispose(): void
}

/**
 * Presents pending browser captures in the Electron add-task window one at
 * a time, in arrival order. The renderer cannot intercept the window's close
 * button, so the shell resolves a capture the window was closed on as
 * `cancel`.
 */
export function createCaptureWindowPresenter(
  deps: CaptureWindowPresenterDeps
): CaptureWindowPresenter {
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle))
  const queue: DownloadCaptureRequest[] = []
  let current: string | null = null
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
      const next = queue.shift() as DownloadCaptureRequest
      if (!pending.has(next.captureId)) continue
      current = next.captureId
      deps.present(captureRequestToAddTaskParams(next))
      return
    }
  }

  const onRequested = (payload: unknown) => {
    const request = payload as DownloadCaptureRequest
    queue.push(request)
    if (current === null && advanceTimer === null) presentNext()
  }

  const onSettled = (payload: unknown) => {
    const { captureId } = payload as DownloadCaptureSettled
    if (captureId === current) {
      current = null
      cancelAdvance()
      advanceTimer = setTimer(() => {
        advanceTimer = null
        presentNext()
      }, CAPTURE_ADVANCE_DELAY_MS)
      return
    }
    const index = queue.findIndex((request) => request.captureId === captureId)
    if (index >= 0) queue.splice(index, 1)
  }

  deps.eventBus.on(Events.DownloadCaptureRequested, onRequested)
  deps.eventBus.on(Events.DownloadCaptureSettled, onSettled)

  return {
    notePresented(params) {
      if (disposed || params.captureId !== undefined) return
      if (current === null) return
      const displaced = deps.coordinator
        .listPending()
        .find((request) => request.captureId === current)
      current = null
      if (displaced) queue.unshift(displaced)
    },
    noteDismissed() {
      if (disposed) return
      const shown = current
      current = null
      // Settles synchronously; onSettled ignores it because `current` is
      // already cleared. A no-op when the capture had settled.
      if (shown !== null) deps.coordinator.resolve(shown, { action: 'cancel' })
      presentNext()
    },
    dispose() {
      disposed = true
      cancelAdvance()
      queue.length = 0
      current = null
      deps.eventBus.off(Events.DownloadCaptureRequested, onRequested)
      deps.eventBus.off(Events.DownloadCaptureSettled, onSettled)
    },
  }
}
