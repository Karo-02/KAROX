import path from 'node:path'
import { getLogger } from '@core/logger'
import type { QueueHostActions } from '@core/queue/queue-host-actions'
import { resolveDesktopDirectory } from '@core/settings/directory-preferences'
import { CompletionArmRejectedError } from '@core/task/completion-shutdown-controller'
import { shell } from 'electron'
import type { CompletionShutdownHandle } from './completion-shutdown'

interface Logger {
  info(details: object, message: string): void
  warn(details: object, message: string): void
}

export interface DesktopQueueHostActionsDeps {
  completion: Pick<
    CompletionShutdownHandle,
    'supportedActions' | 'requestQueuePowerAction'
  >
  shell?: { openPath(path: string): Promise<string> }
  resolveDirectory?(dir: string): Promise<string>
  log?: Logger
}

/** Absolute local paths only; device and NT namespace prefixes are refused. */
function isOpenablePath(target: string): boolean {
  if (target.length === 0 || target.includes('\0')) return false
  if (!path.isAbsolute(target)) return false
  const normalized = target.replaceAll('\\', '/')
  return !['//?/', '//./', '/??/', '//??/'].some((prefix) =>
    normalized.startsWith(prefix)
  )
}

export function createDesktopQueueHostActions(
  deps: DesktopQueueHostActionsDeps
): Required<QueueHostActions> {
  const opener = deps.shell ?? shell
  const resolveDirectory = deps.resolveDirectory ?? resolveDesktopDirectory
  const log = deps.log ?? getLogger('queue-host')
  return {
    capabilities: () => ({
      powerActions: [...deps.completion.supportedActions],
      openPath: true,
    }),
    resolveDirectory: (dir) => resolveDirectory(dir),
    // A post-action must never fail the scheduler: every failure is logged.
    async openPath(target) {
      if (!isOpenablePath(target)) {
        log.warn({}, 'queue post-action path rejected')
        return
      }
      try {
        const error = await opener.openPath(target)
        if (error) log.warn({ error }, 'queue post-action open failed')
      } catch (err) {
        log.warn({ err }, 'queue post-action open failed')
      }
    },
    /**
     * A pending manual arm takes precedence and already waits for every
     * download, including this queue's, so `manualActive` resolves after an
     * info log. Every other refusal is logged and re-thrown.
     */
    async requestPowerAction(action, ctx) {
      try {
        await deps.completion.requestQueuePowerAction(action, {
          queueId: ctx.queueId,
          taskIds: [...ctx.taskIds],
        })
      } catch (err) {
        if (
          err instanceof CompletionArmRejectedError &&
          err.reason === 'manualActive'
        ) {
          log.info(
            { action, queueId: ctx.queueId },
            'queue power action skipped: a manual completion action is active'
          )
          return
        }
        log.warn(
          { err, action, queueId: ctx.queueId },
          'queue power action was not armed'
        )
        throw err
      }
    },
  }
}
