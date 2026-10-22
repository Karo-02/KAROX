import { EditIcon, RemoveIcon } from '@renderer/components/icons'
import { QueueGlyph } from '@renderer/components/queue/queue-icon'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@renderer/components/ui/context-menu'
import { useQueueDisplayName } from '@renderer/hooks/use-queues'
import { cn } from '@renderer/lib/utils'
import type {
  DownloadQueueView,
  QueueEntry,
} from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { countQueueMembers } from './queue-stats'

export interface QueueListProps {
  queues: readonly DownloadQueueView[]
  entries: readonly QueueEntry[]
  tasks: readonly DownloadTask[]
  selectedId: string
  onSelect: (queueId: string) => void
  onRename: (queue: DownloadQueueView) => void
  onChangeIcon: (queue: DownloadQueueView) => void
  onDelete: (queue: DownloadQueueView) => void
}

/** Left pane of the Queue Manager. Only this list scrolls. */
export function QueueList({
  queues,
  entries,
  tasks,
  selectedId,
  onSelect,
  onRename,
  onChangeIcon,
  onDelete,
}: QueueListProps) {
  const { t } = useTranslation()
  const displayName = useQueueDisplayName()
  const counts = useMemo(
    () =>
      countQueueMembers(entries, new Map(tasks.map((task) => [task.id, task]))),
    [entries, tasks]
  )

  return (
    <nav
      aria-label={t('queues.title')}
      className="max-h-40 w-full shrink-0 overflow-auto rounded-md border border-border p-1 @xl/queues:max-h-none @xl/queues:min-h-0 @xl/queues:w-56"
    >
      <ul className="flex flex-col gap-0.5">
        {queues.map((queue) => {
          const name = displayName(queue)
          const selected = queue.id === selectedId
          const count = counts.get(queue.id)
          return (
            <li key={queue.id}>
              <ContextMenu>
                <ContextMenuTrigger
                  render={
                    <button
                      type="button"
                      data-queue-id={queue.id}
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => onSelect(queue.id)}
                      className={cn(
                        'flex w-full cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none',
                        'hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                        selected && 'bg-accent font-medium'
                      )}
                    />
                  }
                >
                  <QueueGlyph
                    icon={queue.config.icon}
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{name}</span>
                    {count && (count.waiting > 0 || count.active > 0) ? (
                      <span className="truncate text-xs font-normal text-muted-foreground tabular-nums">
                        {[
                          count.active > 0
                            ? t('queues.activeCount', { count: count.active })
                            : null,
                          count.waiting > 0
                            ? t('queues.waitingCount', {
                                count: count.waiting,
                              })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    ) : null}
                  </span>
                  {queue.runtime.running ? (
                    <span
                      role="img"
                      aria-label={t('queues.running')}
                      title={t('queues.running')}
                      className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
                    />
                  ) : null}
                </ContextMenuTrigger>
                <ContextMenuContent className="min-w-44">
                  <ContextMenuItem
                    disabled={queue.builtin}
                    onClick={() => onRename(queue)}
                  >
                    <EditIcon aria-hidden="true" />
                    {t('queues.rename')}
                  </ContextMenuItem>
                  <ContextMenuItem onClick={() => onChangeIcon(queue)}>
                    <QueueGlyph icon={queue.config.icon} aria-hidden="true" />
                    {t('queues.changeIcon')}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    disabled={queue.builtin}
                    onClick={() => onDelete(queue)}
                  >
                    <RemoveIcon aria-hidden="true" />
                    {t('queues.delete')}
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
