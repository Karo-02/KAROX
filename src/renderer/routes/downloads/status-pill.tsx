import { QueuedIcon } from '@renderer/components/icons'
import {
  useQueueDisplayName,
  useQueueEntry,
  useQueueView,
} from '@renderer/hooks/use-queues'
import { getStatusTone } from '@renderer/lib/task-status-ui'
import { cn } from '@renderer/lib/utils'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import {
  getMediaPhaseLabel,
  isMediaProcessing,
} from '@shared/utils/media-progress'
import { useTranslation } from 'react-i18next'

const LABEL_KEY: Record<TaskStatus, string> = {
  [TaskStatus.Queued]: 'panel.downloads.status.queued',
  [TaskStatus.FetchingMetadata]: 'panel.downloads.status.fetchingMetadata',
  [TaskStatus.MetadataReady]: 'panel.downloads.status.metadataReady',
  [TaskStatus.Downloading]: 'panel.downloads.status.downloading',
  [TaskStatus.Finalizing]: 'panel.downloads.status.finalizing',
  [TaskStatus.Seeding]: 'panel.downloads.status.seeding',
  [TaskStatus.Paused]: 'panel.downloads.status.paused',
  [TaskStatus.Completed]: 'panel.downloads.status.completed',
  [TaskStatus.Error]: 'panel.downloads.status.error',
  [TaskStatus.Removed]: 'panel.downloads.status.error',
}

interface StatusPillProps {
  status: TaskStatus
  task?: DownloadTask
  compact?: boolean
  className?: string
  /**
   * Text of a task a queue is holding back: `queue` names the queue ("Waiting
   * in Night run"); `generic` is the plain "Waiting" for views that already
   * sit inside one queue.
   */
  waitingLabel?: 'queue' | 'generic'
}

export function StatusPill(props: StatusPillProps) {
  // Only a pill for a known task reads the shared queue mirror.
  return props.task ? (
    <TaskStatusPill {...props} task={props.task} />
  ) : (
    <PillView {...props} waitingText={null} />
  )
}

function TaskStatusPill({
  task,
  waitingLabel = 'queue',
  ...props
}: StatusPillProps & { task: DownloadTask }) {
  const { t } = useTranslation()
  const entry = useQueueEntry(task.id)
  const queue = useQueueView(entry?.queueId)
  const displayName = useQueueDisplayName()
  const waiting =
    entry?.state === 'waiting' && props.status === TaskStatus.Paused
  const waitingText = !waiting
    ? null
    : waitingLabel === 'queue' && queue
      ? t('panel.downloads.queue.waitingIn', { queue: displayName(queue) })
      : t('queues.state.waiting')
  return <PillView {...props} task={task} waitingText={waitingText} />
}

function PillView({
  status,
  compact = false,
  task,
  className,
  waitingText,
}: StatusPillProps & { waitingText: string | null }) {
  const { t } = useTranslation()
  const waiting = waitingText !== null
  const tone = getStatusTone(
    waiting
      ? TaskStatus.Queued
      : task && isMediaProcessing(task)
        ? TaskStatus.Finalizing
        : status
  )
  const label = (task && getMediaPhaseLabel(task)) || LABEL_KEY[status]
  const text = waitingText ?? t(label)
  return (
    <span
      data-testid="task-status-pill"
      data-queue-waiting={waiting || undefined}
      title={text}
      className={cn(
        compact
          ? 'inline-flex w-fit max-w-full items-center rounded px-1.5 py-0.5 text-[11px] leading-4'
          : 'inline-flex w-fit max-w-full shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        tone.bg,
        tone.text,
        className
      )}
    >
      {waiting ? (
        <QueuedIcon className="me-1 size-3 shrink-0" aria-hidden="true" />
      ) : null}
      <span className="truncate">{text}</span>
    </span>
  )
}
