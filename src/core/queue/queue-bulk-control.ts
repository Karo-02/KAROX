import type { BulkQueueControl } from '@core/task/actions/pause-all-tasks'
import type { QueueScheduler } from './queue-scheduler'
import type { DownloadQueueService } from './queue-service'

export interface QueueBulkControlDeps {
  service: Pick<
    DownloadQueueService,
    'stopAllQueuesForPauseAll' | 'restartPauseAllQueues'
  >
  scheduler: Pick<
    QueueScheduler,
    'runExclusive' | 'holdTask' | 'forgetPendingStarts'
  >
}

/**
 * The download queues' part in Pause all and Resume all. Both shells pass
 * it as `queueBulkControl` in the deps of every Pause all / Resume all
 * entry point.
 */
export function createQueueBulkControl(
  deps: QueueBulkControlDeps
): BulkQueueControl {
  const { service, scheduler } = deps
  return {
    runExclusive: (operation) => scheduler.runExclusive(operation),
    stopAllQueues: () => {
      const held = service.stopAllQueuesForPauseAll()
      scheduler.forgetPendingStarts(held)
      return held
    },
    holdTask: (taskId) => scheduler.holdTask(taskId),
    restartStoppedQueues: () => {
      service.restartPauseAllQueues()
    },
  }
}
