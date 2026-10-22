import type {
  QueueHostCapabilities,
  QueuePowerAction,
} from '@shared/schemas/download-queue'

/** A power action a queue can request once it completes. */
export type QueueHostPowerAction = Exclude<QueuePowerAction, 'none'>

/**
 * Host-specific effects of download queues. Each shell implements this:
 * the server reports no power actions and no `openPath`; Electron routes
 * power actions through its completion-shutdown countdown.
 */
export interface QueueHostActions {
  /** What this host can do after a queue completes. */
  capabilities(): QueueHostCapabilities
  /**
   * Validates and canonicalizes a queue's default save directory. Rejects
   * a directory the host does not accept.
   */
  resolveDirectory(dir: string): Promise<string>
  /** Opens a file or folder; only called when `capabilities().openPath`. */
  openPath?(path: string): Promise<void>
  /**
   * Starts a power action for a completed queue; only called for actions in
   * `capabilities().powerActions`. `taskIds` are the tasks that took part in
   * the run.
   */
  requestPowerAction?(
    action: QueueHostPowerAction,
    context: { queueId: string; taskIds: string[] }
  ): Promise<void>
}

/**
 * Engine-facing task controls the scheduler uses. Shells bind them to the
 * task actions with a dependency bundle that does NOT report user control,
 * so scheduler actions are never mistaken for the user's.
 */
export interface QueueTaskControls {
  /** Resume a held task (`resumeTask`). */
  start(taskId: string): Promise<void>
  /** Pause a released task (`pauseTask`). */
  hold(taskId: string): Promise<void>
  /** Retry a failed task (the `Commands.RetryTasks` body). */
  retry(taskId: string): Promise<void>
}

/** Capabilities of a host without power actions or file opening. */
export function noQueueHostCapabilities(): QueueHostCapabilities {
  return { powerActions: [], openPath: false }
}
