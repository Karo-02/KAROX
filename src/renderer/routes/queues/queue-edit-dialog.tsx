import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { Commands } from '@shared/protocol/commands'
import {
  type DownloadQueueView,
  MAX_QUEUE_NAME_LENGTH,
  type QueueIcon,
  updateQueueRequestSchema,
} from '@shared/schemas/download-queue'
import { type FormEvent, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { QueueIconPicker } from './queue-icon-picker'

export type QueueEditMode = 'rename' | 'icon'

export interface QueueEditTarget {
  queue: DownloadQueueView
  mode: QueueEditMode
}

/** Rename a queue or change its icon from the queue list's context menu. */
export function QueueEditDialog({
  target,
  onClose,
}: {
  target: QueueEditTarget | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-sm" initialFocus={false}>
        {target ? (
          <QueueEditForm
            key={`${target.queue.id}:${target.mode}`}
            target={target}
            title={t(
              target.mode === 'rename' ? 'queues.rename' : 'queues.changeIcon'
            )}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function QueueEditForm({
  target,
  title,
  onClose,
}: {
  target: QueueEditTarget
  title: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const nameId = useId()
  const { queue, mode } = target
  const [name, setName] = useState(queue.config.name ?? '')
  const [icon, setIcon] = useState<QueueIcon>(queue.config.icon)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    const request = updateQueueRequestSchema.safeParse({
      queueId: queue.id,
      patch: mode === 'rename' ? { name: name.trim() } : { icon },
    })
    if (!request.success) {
      setError(t('queues.errors.invalid'))
      return
    }
    setSubmitting(true)
    setError(null)
    const result = await invokeQueueCommand(Commands.UpdateQueue, request.data)
    setSubmitting(false)
    if (!result.ok) {
      setError(t(queueErrorKey(result.error.code)))
      return
    }
    onClose()
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="grid gap-4"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      {mode === 'rename' ? (
        <div className="grid gap-2">
          <Label htmlFor={nameId}>{t('queues.name')}</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={MAX_QUEUE_NAME_LENGTH}
            autoComplete="off"
            autoFocus
            aria-invalid={error !== null}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      ) : (
        <QueueIconPicker value={icon} onValueChange={setIcon} />
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={
            submitting ||
            (mode === 'rename'
              ? !name.trim() || name.trim() === queue.config.name
              : icon === queue.config.icon)
          }
        >
          {t('common.apply')}
        </Button>
      </DialogFooter>
    </form>
  )
}
