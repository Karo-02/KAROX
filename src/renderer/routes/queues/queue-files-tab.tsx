import { useSelectableList } from '@renderer/components/desktop-kit/hooks/use-selectable-list'
import { createSelectionStore } from '@renderer/components/desktop-kit/selection/create-selection-store'
import { VirtualList } from '@renderer/components/desktop-kit/virtual-list/virtual-list'
import { MoveDownIcon, MoveUpIcon, QueueIcon } from '@renderer/components/icons'
import { QueueSelect } from '@renderer/components/queue/queue-select'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Switch } from '@renderer/components/ui/switch'
import { toast } from '@renderer/components/ui/toast'
import { useByteFormat } from '@renderer/hooks/use-byte-format'
import { useQueues } from '@renderer/hooks/use-queues'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { Commands } from '@shared/protocol/commands'
import {
  type DownloadQueueView,
  MAIN_QUEUE_ID,
  type QueueEntry,
  type QueueMoveDirection,
} from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { getOutputSize } from '@shared/utils/media-progress'
import {
  type MouseEvent,
  type ReactNode,
  useId,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { StatusPill } from '../downloads/status-pill'
import { queueMembers } from './queue-stats'

const ROW_HEIGHT = 36
const HEADER_HEIGHT = 36
const GRID_COLUMNS = 'minmax(160px, 1fr) 88px 168px 72px'

const getRowId = (row: MemberRow) => row.id

interface MemberRow {
  /** The task id; the selection and the virtual list key on it. */
  id: string
  entry: QueueEntry
  task: DownloadTask | undefined
}

export function QueueFilesTab({ queue }: { queue: DownloadQueueView }) {
  const { t } = useTranslation()
  const { formatBytes } = useByteFormat()
  const { snapshot } = useQueues()
  const { tasks } = useTaskList()
  const [showCompleted, setShowCompleted] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const showCompletedId = useId()
  // One selection per tab instance; the page remounts the tab per queue.
  const selection = useMemo(
    () => createSelectionStore<MemberRow>((row) => row.id),
    []
  )

  const rows = useMemo<MemberRow[]>(() => {
    const byId = new Map(tasks.map((task) => [task.id, task]))
    return queueMembers(snapshot.entries, queue.id)
      .map((entry) => ({
        id: entry.taskId,
        entry,
        task: byId.get(entry.taskId),
      }))
      .filter(
        (row) => showCompleted || row.task?.status !== TaskStatus.Completed
      )
  }, [snapshot.entries, tasks, queue.id, showCompleted])

  const macOS = transport.platform === 'darwin'
  const { listRef, listProps, getRowProps, onKeyDown } = useSelectableList({
    items: rows,
    getId: getRowId,
    rowHeight: ROW_HEIGHT,
    headerHeight: HEADER_HEIGHT,
    store: selection,
    marquee: false,
    nativeSelection: true,
    macOS,
  })

  const selectedIds = selection((state) => state.committedSelectedIds)
  // Position order, restricted to the rows still shown.
  const selectedTaskIds = useMemo(
    () => rows.filter((row) => selectedIds.has(row.id)).map((row) => row.id),
    [rows, selectedIds]
  )
  const hasSelection = selectedTaskIds.length > 0
  const [pending, setPending] = useState(false)

  const run = async (
    channel:
      | typeof Commands.MoveQueueEntries
      | typeof Commands.RemoveTasksFromQueue
      | typeof Commands.AssignTasksToQueue,
    payload: unknown
  ): Promise<boolean> => {
    if (pending) return false
    setPending(true)
    const result = await invokeQueueCommand(channel, payload)
    setPending(false)
    if (!result.ok) {
      toast.add({ type: 'error', title: t(queueErrorKey(result.error.code)) })
    }
    return result.ok
  }

  const move = (direction: QueueMoveDirection) =>
    void run(Commands.MoveQueueEntries, {
      taskIds: selectedTaskIds,
      direction,
    })

  const moveButtons: ReadonlyArray<{
    direction: QueueMoveDirection
    label: string
    icon?: typeof MoveUpIcon
  }> = [
    { direction: 'up', label: t('queues.files.moveUp'), icon: MoveUpIcon },
    {
      direction: 'down',
      label: t('queues.files.moveDown'),
      icon: MoveDownIcon,
    },
    { direction: 'top', label: t('queues.files.moveTop') },
    { direction: 'bottom', label: t('queues.files.moveBottom') },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 py-3">
      <div
        role="toolbar"
        aria-label={t('queues.tabs.files')}
        className="flex shrink-0 flex-wrap items-center gap-1.5"
      >
        {moveButtons.map(({ direction, label, icon: Icon }) => (
          <Button
            key={direction}
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasSelection || pending}
            onClick={() => move(direction)}
          >
            {Icon ? <Icon data-icon="inline-start" aria-hidden="true" /> : null}
            {label}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasSelection || pending}
          onClick={() => setMoveOpen(true)}
        >
          <QueueIcon data-icon="inline-start" aria-hidden="true" />
          {t('queues.files.moveTo')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasSelection || pending || queue.id === MAIN_QUEUE_ID}
          onClick={() =>
            void run(Commands.RemoveTasksFromQueue, {
              taskIds: selectedTaskIds,
            })
          }
        >
          {t('queues.files.remove')}
        </Button>
        <label
          htmlFor={showCompletedId}
          className="ms-auto flex cursor-default items-center gap-2 text-xs"
        >
          {t('queues.files.showCompleted')}
          <Switch
            id={showCompletedId}
            checked={showCompleted}
            onCheckedChange={setShowCompleted}
          />
        </label>
      </div>

      {/* biome-ignore lint/a11y/useSemanticElements: A native table cannot contain the virtualizer positioning wrappers. */}
      <div
        role="grid"
        aria-label={t('queues.tabs.files')}
        aria-multiselectable="true"
        aria-rowcount={rows.length + 1}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <VirtualList
          ref={listRef}
          {...listProps}
          scrollbar="custom"
          className="min-h-0 flex-1"
          renderHeader={() => (
            <GridRow
              rowIndex={1}
              className="sticky top-0 z-10 h-9 border-b border-border bg-background font-medium text-muted-foreground"
            >
              <GridCell header>{t('panel.downloads.column.name')}</GridCell>
              <GridCell header numeric>
                {t('panel.downloads.column.size')}
              </GridCell>
              <GridCell header>{t('panel.downloads.column.status')}</GridCell>
              <GridCell header numeric>
                {t('queues.files.attempts')}
              </GridCell>
            </GridRow>
          )}
          renderEmpty={() => (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {t('queues.files.empty')}
            </p>
          )}
          renderRow={({ item, index }) => {
            const rowProps = getRowProps(index)
            const size = item.task ? getOutputSize(item.task) : null
            const name = item.task?.name ?? item.id
            return (
              <GridRow
                rowIndex={index + 2}
                taskId={item.id}
                label={name}
                selected={rowProps.selected}
                onClick={rowProps.onClick}
                className="h-9 cursor-default select-none aria-selected:bg-accent"
              >
                <GridCell className="font-medium">
                  <span dir="ltr" className="block truncate" title={name}>
                    {name}
                  </span>
                </GridCell>
                <GridCell numeric>
                  <bdi>{size === null ? '—' : formatBytes(size)}</bdi>
                </GridCell>
                <GridCell>
                  {item.task ? (
                    <StatusPill
                      status={item.task.status}
                      task={item.task}
                      waitingLabel="generic"
                      compact
                    />
                  ) : (
                    '—'
                  )}
                </GridCell>
                <GridCell numeric>{item.entry.attempts}</GridCell>
              </GridRow>
            )
          }}
        />
      </div>

      <MoveToQueueDialog
        open={moveOpen}
        sourceQueueId={queue.id}
        count={selectedTaskIds.length}
        onOpenChange={setMoveOpen}
        onConfirm={async (queueId) => {
          const ok = await run(Commands.AssignTasksToQueue, {
            taskIds: selectedTaskIds,
            queueId,
          })
          if (ok) setMoveOpen(false)
        }}
      />
    </div>
  )
}

function GridRow({
  rowIndex,
  taskId,
  label,
  selected,
  onClick,
  className,
  children,
}: {
  rowIndex: number
  taskId?: string
  label?: string
  selected?: boolean
  onClick?: (event: MouseEvent) => void
  className?: string
  children: ReactNode
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: Rows are positioned by the virtual ARIA grid.
    <div
      role="row"
      data-task-id={taskId}
      aria-rowindex={rowIndex}
      aria-selected={selected}
      aria-label={label}
      tabIndex={-1}
      onClick={onClick}
      onKeyDown={onClick ? () => {} : undefined}
      style={{ gridTemplateColumns: GRID_COLUMNS }}
      className={cn('grid items-center px-3 text-xs', className)}
    >
      {children}
    </div>
  )
}

function GridCell({
  header = false,
  numeric = false,
  className,
  children,
}: {
  header?: boolean
  numeric?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role={header ? 'columnheader' : 'gridcell'}
      tabIndex={-1}
      className={cn(
        'min-w-0 px-2',
        header && 'truncate',
        numeric && 'text-end tabular-nums',
        className
      )}
    >
      {children}
    </div>
  )
}

function MoveToQueueDialog({
  open,
  sourceQueueId,
  count,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  sourceQueueId: string
  count: number
  onOpenChange: (open: boolean) => void
  onConfirm: (queueId: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const { queues } = useQueues()
  const firstOther =
    queues.find((candidate) => candidate.id !== sourceQueueId)?.id ??
    MAIN_QUEUE_ID
  const [chosen, setChosen] = useState<string | null>(null)
  const target = chosen ?? firstOther
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setChosen(null)
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-sm" initialFocus={false}>
        <DialogHeader>
          <DialogTitle>{t('queues.files.moveTo')}</DialogTitle>
        </DialogHeader>
        <QueueSelect
          value={target}
          onValueChange={setChosen}
          aria-label={t('queues.files.moveTo')}
          className="w-full"
        />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={count === 0 || target === sourceQueueId}
            onClick={() => void onConfirm(target)}
          >
            {t('common.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
