import { QueueGlyph } from '@renderer/components/queue/queue-icon'
import { getQueueDisplayName } from '@renderer/hooks/use-queues'
import { TASK_TYPE_META, TASK_TYPE_ORDER } from '@renderer/lib/task-type-meta'
import { cn } from '@renderer/lib/utils'
import type { DownloadQueueView } from '@shared/schemas/download-queue'
import type { TaskType } from '@shared/types/task'
import { useTranslation } from 'react-i18next'

const CHIP_CLASS =
  'inline-flex min-h-6 items-center gap-1 rounded-full border px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-40'
const CHIP_SELECTED_CLASS =
  'border-[#7388a3]/50 bg-[#e4ebf3] text-[#31577d] dark:border-[#97aac4]/50 dark:bg-[#303d50] dark:text-[#b4c9e5]'

export interface FilterSearchPanelProps {
  types: readonly TaskType[]
  onTypesChange: (next: TaskType[]) => void
  typeCounts: Record<TaskType, number>
  /** Queues to offer as chips; the row is hidden while only one exists. */
  queues?: readonly Pick<DownloadQueueView, 'id' | 'config'>[]
  /** The queue the list is narrowed to, or `null`/absent for all queues. */
  queueId?: string | null
  onQueueChange?: (queueId: string | null) => void
  /** Tasks per queue id under the other active filters. */
  queueCounts?: ReadonlyMap<string, number>
}

export function FilterSearchPanel({
  types,
  onTypesChange,
  typeCounts,
  queues = [],
  queueId = null,
  onQueueChange,
  queueCounts,
}: FilterSearchPanelProps) {
  const { t } = useTranslation()
  const showQueues = queues.length > 1 && onQueueChange !== undefined
  return (
    <div className="space-y-2 p-3">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium">
          {t('panel.downloads.search.scopeLabel')}
        </span>
        <button
          type="button"
          disabled={types.length === 0}
          onClick={() => onTypesChange([])}
          className="rounded px-1 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:opacity-40"
        >
          {t('panel.downloads.search.resetFilters')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {TASK_TYPE_ORDER.map((type) => {
          const meta = TASK_TYPE_META[type]
          const Icon = meta.icon
          const selected = types.includes(type)
          const count = typeCounts[type]
          return (
            <button
              key={type}
              type="button"
              aria-pressed={selected}
              disabled={count === 0 && !selected}
              onClick={() =>
                onTypesChange(
                  selected
                    ? types.filter((value) => value !== type)
                    : [...types, type]
                )
              }
              className={cn(
                CHIP_CLASS,
                selected
                  ? CHIP_SELECTED_CLASS
                  : 'border-border text-muted-foreground hover:bg-accent'
              )}
            >
              <Icon className="size-3" />
              {t(meta.labelKey)}
              <span className="opacity-60 tabular-nums">{count}</span>
            </button>
          )
        })}
      </div>
      {showQueues ? (
        <fieldset className="m-0 min-w-0 space-y-2 border-0 border-t border-border p-0 pt-2">
          <legend className="sr-only">
            {t('panel.downloads.queue.filterLabel')}
          </legend>
          <span aria-hidden="true" className="block text-xs font-medium">
            {t('panel.downloads.queue.filterLabel')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {queues.map((queue) => {
              const selected = queue.id === queueId
              const count = queueCounts?.get(queue.id) ?? 0
              return (
                <button
                  key={queue.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={count === 0 && !selected}
                  onClick={() => onQueueChange(selected ? null : queue.id)}
                  className={cn(
                    CHIP_CLASS,
                    selected
                      ? CHIP_SELECTED_CLASS
                      : 'border-border text-muted-foreground hover:bg-accent'
                  )}
                >
                  <QueueGlyph
                    icon={queue.config.icon}
                    className="size-3"
                    aria-hidden="true"
                  />
                  {getQueueDisplayName(queue, t)}
                  <span className="opacity-60 tabular-nums">{count}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      ) : null}
    </div>
  )
}
