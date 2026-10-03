import { StartQueueIcon } from '@renderer/components/icons'
import { QueueGlyph } from '@renderer/components/queue/queue-icon'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { toast } from '@renderer/components/ui/toast'
import { useQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { Commands } from '@shared/protocol/commands'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

/** A finished or removed task has nothing left to schedule. */
export function canAssignToQueue(task: DownloadTask): boolean {
  return (
    task.status !== TaskStatus.Completed && task.status !== TaskStatus.Removed
  )
}

/**
 * "Move to queue" submenu, plus "Start now" for a single task whose queue is
 * holding it back while stopped. Mount it only inside open menu content: it
 * subscribes to the shared queue mirror.
 */
export function TaskQueueMenuItems({
  tasks,
  separated = false,
}: {
  tasks: readonly DownloadTask[]
  /** Draw a separator before the group; omitted while the group is empty. */
  separated?: boolean
}) {
  const { t } = useTranslation()
  const displayName = useQueueDisplayName()
  const { queues, entryMap } = useQueues()
  const [pending, setPending] = useState(false)
  const assignable = tasks.filter(canAssignToQueue)
  if (queues.length === 0 || assignable.length === 0) return null

  const queueOf = (task: DownloadTask) =>
    entryMap.get(task.id)?.queueId ?? MAIN_QUEUE_ID
  const single = assignable.length === 1 ? assignable[0] : null
  const singleEntry = single ? entryMap.get(single.id) : undefined
  const singleQueue = singleEntry
    ? queues.find((queue) => queue.id === singleEntry.queueId)
    : undefined
  const canStartQueue =
    singleEntry?.state === 'waiting' &&
    singleQueue !== undefined &&
    !singleQueue.runtime.running

  const run = async (
    channel: typeof Commands.AssignTasksToQueue | typeof Commands.StartQueue,
    payload: unknown
  ) => {
    if (pending) return
    setPending(true)
    const result = await invokeQueueCommand(channel, payload)
    setPending(false)
    if (!result.ok) {
      toast.add({ type: 'error', title: t(queueErrorKey(result.error.code)) })
    }
  }

  return (
    <>
      {separated ? <DropdownMenuSeparator /> : null}
      <DropdownMenuGroup>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={pending}>
            {t('panel.downloads.queue.moveTo')}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            data-menu-density="compact"
            className="w-max min-w-44 max-w-[min(18rem,var(--available-width))]"
          >
            {queues.map((queue) => (
              <DropdownMenuItem
                key={queue.id}
                disabled={
                  pending ||
                  assignable.every((task) => queueOf(task) === queue.id)
                }
                onClick={() =>
                  void run(Commands.AssignTasksToQueue, {
                    taskIds: assignable.map((task) => task.id),
                    queueId: queue.id,
                  })
                }
              >
                <QueueGlyph icon={queue.config.icon} aria-hidden="true" />
                <span className="truncate">{displayName(queue)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {canStartQueue && singleQueue ? (
          <DropdownMenuItem
            disabled={pending}
            title={displayName(singleQueue)}
            onClick={() =>
              void run(Commands.StartQueue, { queueId: singleQueue.id })
            }
          >
            <StartQueueIcon aria-hidden="true" />
            {t('queues.start')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuGroup>
    </>
  )
}
