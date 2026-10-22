import type { EventBus } from '@core/events/event-bus'
import {
  type CompletionActionContext,
  CompletionShutdownController,
  type CompletionShutdownSnapshot,
  type ShutdownPreparation,
} from '@core/task/completion-shutdown-controller'
import { APP_NAME } from '@shared/constants'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import {
  type CompletionAction,
  type CompletionShutdownState,
  completionShutdownRequestSchema,
} from '@shared/schemas/completion-shutdown'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'
import {
  type BrowserWindow,
  dialog,
  ipcMain,
  powerMonitor,
  powerSaveBlocker,
} from 'electron'
import { registerTrustedIpcHandler } from '../ipc/trusted-ipc'
import type { QuitController } from '../quit/quit-controller'
import { createSystemShutdown } from './system-shutdown'

interface Dependencies {
  eventBus: EventBus
  getTasks(): DownloadTask[]
  isReady(): boolean
  waitForReady(): Promise<void>
  prepare(): ShutdownPreparation
  /**
   * Final persistence before the action. The controller passes the arm
   * context; for `origin: 'queue'` only the armed tasks are known finished.
   */
  save(context: CompletionActionContext): Promise<void>
  broadcast(state: CompletionShutdownState): void
  translate(key: string, params?: Record<string, unknown>): string
  logError(error: unknown): void
  getMainWindow(): BrowserWindow | null
  showMainWindow(): void
  /** Enables the `quit` action. Without it, `quit` is unsupported. */
  quitController?: Pick<QuitController, 'markForceQuit' | 'requestQuit'>
  /** Display name for a queue's countdown text; null for the builtin Main. */
  getQueueName?(queueId: string): string | null | undefined
}

export type QueuePowerAction = CompletionAction

export interface QueuePowerActionContext {
  queueId: string
  taskIds: readonly string[]
}

/**
 * Calling the handle disposes the wiring (the shape the composition root
 * already uses). The properties expose the queue entry point.
 */
export type CompletionShutdownHandle = (() => void) & {
  readonly supportedActions: readonly CompletionAction[]
  /**
   * Arms `action` for exactly `taskIds` through the same cancellable 60 s
   * countdown. Resolves once armed; rejects when the action is unsupported,
   * the request is invalid, an action is already requested, or authorization
   * failed or was cancelled.
   */
  requestQueuePowerAction(
    action: QueuePowerAction,
    context: QueuePowerActionContext
  ): Promise<void>
}

const KEY_PREFIX: Record<CompletionAction, string> = {
  shutdown: 'panel.downloads.completionShutdown',
  sleep: 'panel.downloads.completionShutdown.sleep',
  quit: 'panel.downloads.completionShutdown.quit',
}

export function setupCompletionShutdown(
  deps: Dependencies
): CompletionShutdownHandle {
  const system = createSystemShutdown()
  const supportedActions: CompletionAction[] = [
    ...(deps.quitController ? (['quit'] as const) : []),
    ...(system.supported ? (['sleep', 'shutdown'] as const) : []),
  ]
  let blocker: number | null = null
  let countdownDialog: AbortController | null = null
  let previousPhase: CompletionShutdownState['phase'] = 'off'
  let startupSettled = false
  let disposed = false

  const queueName = (queueId: string | null): string | null => {
    if (queueId === null) return null
    const name = deps.getQueueName?.(queueId)
    if (name) return name
    return queueId === MAIN_QUEUE_ID ? deps.translate('queues.main') : null
  }
  const detailFor = (state: CompletionShutdownSnapshot): string => {
    const name = state.origin === 'queue' ? queueName(state.queueId) : null
    return name === null
      ? deps.translate(`${KEY_PREFIX[state.action]}.detail`)
      : deps.translate('panel.downloads.completionShutdown.queue.detail', {
          name,
        })
  }

  const controller = new CompletionShutdownController({
    ...deps,
    supportedActions,
    isReady: () => startupSettled && deps.isReady(),
    probe: async (action) => {
      await deps.waitForReady()
      if (disposed) return
      startupSettled = true
      controller.evaluate()
      if (action !== 'quit') await system.probe(action)
    },
    perform: async (action) => {
      if (action === 'shutdown') return system.requestShutdown()
      if (action === 'sleep') return system.requestSleep()
      if (!deps.quitController) throw new Error('Quit is unavailable')
      deps.quitController.markForceQuit()
      deps.quitController.requestQuit()
    },
    onError: deps.logError,
    onState: (state) => {
      const active = ['waiting', 'countdown', 'preparing'].includes(state.phase)
      if (active && blocker === null)
        blocker = powerSaveBlocker.start('prevent-app-suspension')
      if (!active && blocker !== null) {
        powerSaveBlocker.stop(blocker)
        blocker = null
      }
      deps.broadcast(state)
      if (state.phase !== 'countdown') {
        countdownDialog?.abort()
        countdownDialog = null
      }
      if (state.phase === 'countdown' && previousPhase !== 'countdown') {
        const abort = new AbortController()
        countdownDialog = abort
        // Native window/dialog APIs may throw before returning a Promise.
        // Any failure must cancel the power action, including synchronous ones.
        void (async () => {
          const parent = deps.getMainWindow()
          if (!parent || parent.isDestroyed())
            throw new Error('Shutdown cancellation window is unavailable')
          deps.showMainWindow()
          return dialog.showMessageBox(parent, {
            type: 'warning',
            title: APP_NAME,
            message: deps.translate(`${KEY_PREFIX[state.action]}.countdown`, {
              seconds: 60,
            }),
            detail: detailFor(state),
            buttons: [deps.translate('common.cancel')],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
            signal: abort.signal,
          })
        })()
          .then(() => {
            if (!abort.signal.aborted) controller.cancel()
          })
          .catch((error) => {
            deps.logError(error)
            if (!abort.signal.aborted) controller.cancel()
          })
      }
      if (
        state.phase === 'failed' &&
        ['preparing', 'requested'].includes(previousPhase)
      ) {
        dialog.showErrorBox(
          APP_NAME,
          deps.translate(`${KEY_PREFIX[state.action]}.failed`)
        )
      }
      previousPhase = state.phase
    },
  })
  void deps.waitForReady().then(() => {
    if (!disposed) startupSettled = true
  })
  const evaluate = () => controller.evaluate()
  const interrupt = () => controller.interrupt()
  deps.eventBus.on(Events.TaskUpdated, evaluate)
  deps.eventBus.on(Events.EngineDisconnected, interrupt)
  deps.eventBus.on(Events.EngineStateChanged, evaluate)
  powerMonitor.on('suspend', interrupt)
  powerMonitor.on('resume', interrupt)
  registerTrustedIpcHandler(Queries.GetCompletionShutdown, () =>
    controller.getState()
  )
  registerTrustedIpcHandler(
    Commands.SetCompletionShutdown,
    (_event, payload: unknown) => {
      const { enabled, action } = completionShutdownRequestSchema.parse(payload)
      return controller.setEnabled(enabled, action)
    }
  )
  deps.broadcast(controller.getState())
  const dispose = () => {
    disposed = true
    controller.dispose()
    deps.eventBus.off(Events.TaskUpdated, evaluate)
    deps.eventBus.off(Events.EngineDisconnected, interrupt)
    deps.eventBus.off(Events.EngineStateChanged, evaluate)
    powerMonitor.off('suspend', interrupt)
    powerMonitor.off('resume', interrupt)
    ipcMain.removeHandler(Queries.GetCompletionShutdown)
    ipcMain.removeHandler(Commands.SetCompletionShutdown)
  }
  return Object.assign(dispose, {
    supportedActions: controller.supportedActions,
    async requestQueuePowerAction(
      action: QueuePowerAction,
      context: QueuePowerActionContext
    ): Promise<void> {
      const state = await controller.armForTasks(context.taskIds, action, {
        queueId: context.queueId,
      })
      // `off`/`failed`, or another arm took over while this one authorized.
      if (
        state.phase === 'off' ||
        state.phase === 'failed' ||
        state.origin !== 'queue' ||
        state.queueId !== context.queueId
      )
        throw new Error(`Queue power action was not armed (${state.phase})`)
    },
  })
}
