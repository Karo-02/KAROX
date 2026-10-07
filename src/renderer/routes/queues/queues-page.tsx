import { HeaderActionButton } from '@renderer/components/desktop-kit/panel/header-action-button'
import { PanelShell } from '@renderer/components/desktop-kit/panel/panel-shell'
import {
  AddIcon,
  RemoveIcon,
  StartQueueIcon,
  StopQueueIcon,
} from '@renderer/components/icons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@renderer/components/ui/tabs'
import { toast } from '@renderer/components/ui/toast'
import { useQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { Commands } from '@shared/protocol/commands'
import {
  type DownloadQueueView,
  MAIN_QUEUE_ID,
} from '@shared/schemas/download-queue'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { NewQueueDialog } from './new-queue-dialog'
import { QueueEditDialog, type QueueEditTarget } from './queue-edit-dialog'
import { QueueFilesTab } from './queue-files-tab'
import { QueueList } from './queue-list'
import { QueueScheduleTab } from './queue-schedule-tab'
import { QueuesErrorBoundary } from './queues-error-boundary'

type QueueTab = 'schedule' | 'files'

export function QueuesPage() {
  return (
    <QueuesErrorBoundary>
      <QueuesPageContent />
    </QueuesErrorBoundary>
  )
}

function QueuesPageContent() {
  const { t } = useTranslation()
  const displayName = useQueueDisplayName()
  const { queues, snapshot, loading, error, refresh } = useQueues()
  const { tasks } = useTaskList()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<QueueTab>('schedule')
  const [newOpen, setNewOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<QueueEditTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DownloadQueueView | null>(
    null
  )
  const [pending, setPending] = useState(false)

  const requested = searchParams.get('queue')
  const selected =
    queues.find((queue) => queue.id === requested) ??
    queues.find((queue) => queue.id === MAIN_QUEUE_ID) ??
    queues[0]

  const select = useCallback(
    (queueId: string) => {
      const next = new URLSearchParams(searchParams)
      next.set('queue', queueId)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  const report = (code: string) =>
    toast.add({ type: 'error', title: t(queueErrorKey(code)) })

  const runQueueCommand = async (
    channel: typeof Commands.StartQueue | typeof Commands.StopQueue,
    queue: DownloadQueueView
  ) => {
    if (pending) return
    setPending(true)
    const result = await invokeQueueCommand(channel, { queueId: queue.id })
    setPending(false)
    if (!result.ok) report(result.error.code)
  }

  const confirmDelete = async () => {
    const target = deleteTarget
    if (!target) return
    setDeleteTarget(null)
    const result = await invokeQueueCommand(Commands.DeleteQueue, {
      queueId: target.id,
    })
    if (!result.ok) {
      report(result.error.code)
      return
    }
    if (selected?.id === target.id) select(MAIN_QUEUE_ID)
  }

  const running = selected?.runtime.running === true

  const actions = (
    <>
      <HeaderActionButton
        label={t('queues.newQueue')}
        onClick={() => setNewOpen(true)}
      >
        <AddIcon aria-hidden="true" />
      </HeaderActionButton>
      <HeaderActionButton
        label={t('queues.start')}
        disabled={!selected || running || pending}
        onClick={() =>
          selected && void runQueueCommand(Commands.StartQueue, selected)
        }
      >
        <StartQueueIcon aria-hidden="true" />
      </HeaderActionButton>
      <HeaderActionButton
        label={t('queues.stop')}
        disabled={!selected || !running || pending}
        onClick={() =>
          selected && void runQueueCommand(Commands.StopQueue, selected)
        }
      >
        <StopQueueIcon aria-hidden="true" />
      </HeaderActionButton>
      <HeaderActionButton
        label={t('queues.delete')}
        variant="outline"
        disabled={!selected || selected.builtin}
        onClick={() => selected && setDeleteTarget(selected)}
      >
        <RemoveIcon aria-hidden="true" />
      </HeaderActionButton>
    </>
  )

  return (
    <PanelShell
      title={t('queues.title')}
      actions={actions}
      actionsDraggable
      contentClassName="@container/queues px-6 pb-4"
    >
      {selected ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 @xl/queues:flex-row">
          <QueueList
            queues={queues}
            entries={snapshot.entries}
            tasks={tasks}
            selectedId={selected.id}
            onSelect={select}
            onRename={(queue) => setEditTarget({ queue, mode: 'rename' })}
            onChangeIcon={(queue) => setEditTarget({ queue, mode: 'icon' })}
            onDelete={setDeleteTarget}
          />
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as QueueTab)}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <TabsList className="shrink-0 bg-tab-background">
              <TabsTrigger value="schedule">
                {t('queues.tabs.schedule')}
              </TabsTrigger>
              <TabsTrigger value="files">{t('queues.tabs.files')}</TabsTrigger>
            </TabsList>
            <TabsContent
              value="schedule"
              keepMounted
              className="flex min-h-0 flex-1 flex-col [&[hidden]]:hidden"
            >
              <QueueScheduleTab key={selected.id} queue={selected} />
            </TabsContent>
            <TabsContent value="files" className="flex min-h-0 flex-1 flex-col">
              <QueueFilesTab key={selected.id} queue={selected} />
            </TabsContent>
          </Tabs>
        </div>
      ) : (
        <div
          role={error ? 'alert' : 'status'}
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-10 text-center"
        >
          <p className="text-sm text-muted-foreground">
            {loading ? t('common.loading') : t('queues.errors.unavailable')}
          </p>
          {error ? (
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              {t('common.retry')}
            </Button>
          ) : null}
        </div>
      )}

      <NewQueueDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={(queueId) => queueId && select(queueId)}
      />
      <QueueEditDialog
        target={editTarget}
        onClose={() => setEditTarget(null)}
      />
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('queues.deleteConfirm', {
                name: deleteTarget ? displayName(deleteTarget) : '',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('queues.deleteConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              variant="destructive"
              onClick={() => void confirmDelete()}
            >
              {t('queues.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PanelShell>
  )
}
