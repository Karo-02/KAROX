import { Button } from '@renderer/components/ui/button'
import { useTranslation } from 'react-i18next'

export type SubmitAction = 'start' | 'later'

interface FooterActionsProps {
  submitting: boolean
  canSubmit: boolean
  /** Whether the task may be created held ("Download later"). */
  canHold?: boolean
  torrentQueue?: { current: number; total: number }
  onCancel: () => void
  onDownloadAll: (action: SubmitAction) => void
  onSubmit: (action: SubmitAction) => void
}

export function FooterActions({
  submitting,
  canSubmit,
  canHold = true,
  torrentQueue,
  onCancel,
  onDownloadAll,
  onSubmit,
}: FooterActionsProps) {
  const { t } = useTranslation()
  const queuedCount = torrentQueue
    ? torrentQueue.total - torrentQueue.current + 1
    : 0
  const hasQueuedTorrents = queuedCount > 1

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <span className="min-w-0 truncate text-xs text-muted-foreground">
        {torrentQueue ? t('task.add.torrentQueueProgress', torrentQueue) : null}
      </span>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={submitting}
        >
          {hasQueuedTorrents ? t('task.add.skipTorrent') : t('common.cancel')}
        </Button>
        {hasQueuedTorrents && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDownloadAll('start')}
            disabled={!canSubmit || submitting}
          >
            {t('task.add.downloadAllTorrents', { count: queuedCount })}
          </Button>
        )}
        {hasQueuedTorrents && canHold && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDownloadAll('later')}
            disabled={!canSubmit || submitting}
          >
            {t('task.add.downloadAllTorrentsLater', { count: queuedCount })}
          </Button>
        )}
        {canHold && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSubmit('later')}
            disabled={!canSubmit || submitting}
          >
            {t('task.add.downloadLater')}
          </Button>
        )}
        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => onSubmit('start')}
          disabled={!canSubmit || submitting}
          className="gap-2"
        >
          <span>
            {submitting
              ? t('task.add.adding')
              : torrentQueue && torrentQueue.current < torrentQueue.total
                ? t('task.add.downloadAndContinue')
                : t('task.add.startDownload')}
          </span>
        </Button>
      </div>
    </div>
  )
}
