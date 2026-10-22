import type { CompletionActionContext } from '@core/task/completion-shutdown-controller'
import { type DownloadTask, TaskStatus } from '@shared/types/task'

export interface CompletionSaveDeps {
  getGlobalStats(): Promise<{ activeTasks: number; waitingTasks: number }>
  getTasks(): readonly Pick<DownloadTask, 'status'>[]
  save(): Promise<void>
}

/**
 * The completion controller's final `save` step on the desktop.
 *
 * A manual arm waits for every download, so it also refuses while the engine
 * still reports unfinished work that may not have a task row yet (an add in
 * flight). A queue arm waits only for that queue's completed tasks; other
 * queues may legitimately keep downloading, so the global check is skipped.
 */
export function createCompletionSave(
  deps: CompletionSaveDeps
): (context: Pick<CompletionActionContext, 'origin'>) => Promise<void> {
  return async (context) => {
    if (context.origin !== 'queue') {
      const stats = await deps.getGlobalStats()
      const seeding = deps
        .getTasks()
        .filter((task) => task.status === TaskStatus.Seeding).length
      if (stats.waitingTasks > 0 || stats.activeTasks > seeding)
        throw new Error('Engine still has unfinished downloads')
    }
    await deps.save()
  }
}
