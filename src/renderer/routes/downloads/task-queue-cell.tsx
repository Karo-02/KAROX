import { QueueGlyph } from '@renderer/components/queue/queue-icon'
import {
  useQueueDisplayName,
  useQueueEntry,
  useQueueView,
} from '@renderer/hooks/use-queues'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'

/**
 * Queue column of one task row: the queue's icon and localized name. A task
 * without a membership is in the Main queue. Until the host reports queues
 * the cell shows a dash. Reads one entry, so a row only rerenders when its
 * own membership or queue changes.
 */
export function TaskQueueCell({ taskId }: { taskId: string }) {
  const entry = useQueueEntry(taskId)
  const queue = useQueueView(entry?.queueId ?? MAIN_QUEUE_ID)
  const displayName = useQueueDisplayName()
  if (!queue) return <span className="text-muted-foreground">–</span>
  const name = displayName(queue)
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={name}>
      <QueueGlyph
        icon={queue.config.icon}
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span className="truncate">{name}</span>
    </span>
  )
}
