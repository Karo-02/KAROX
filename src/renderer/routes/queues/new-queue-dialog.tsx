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
  createQueueRequestSchema,
  MAX_QUEUE_NAME_LENGTH,
  type QueueIcon,
} from '@shared/schemas/download-queue'
import { type FormEvent, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { QueueIconPicker } from './queue-icon-picker'

export interface NewQueueDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the id of the created queue when the host reports it. */
  onCreated?: (queueId: string | null) => void
}

export function NewQueueDialog({
  open,
  onOpenChange,
  onCreated,
}: NewQueueDialogProps) {
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm" initialFocus={false}>
        {/* Mounted only while open so every opening starts from a clean form. */}
        {open ? (
          <NewQueueForm
            title={t('queues.newQueue')}
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function NewQueueForm({
  title,
  onClose,
  onCreated,
}: {
  title: string
  onClose: () => void
  onCreated?: (queueId: string | null) => void
}) {
  const { t } = useTranslation()
  const nameId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<QueueIcon>('default')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    const request = createQueueRequestSchema.safeParse({
      name: name.trim(),
      icon,
    })
    if (!request.success) {
      setError(t('queues.errors.invalid'))
      nameRef.current?.focus()
      return
    }
    setSubmitting(true)
    setError(null)
    const result = await invokeQueueCommand(Commands.CreateQueue, request.data)
    setSubmitting(false)
    if (!result.ok) {
      setError(t(queueErrorKey(result.error.code)))
      return
    }
    const created = result.snapshot.queues.find(
      (queue) => queue.config.name === request.data.name
    )
    onCreated?.(created?.id ?? null)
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
      <div className="grid gap-2">
        <Label htmlFor={nameId}>{t('queues.name')}</Label>
        <Input
          id={nameId}
          ref={nameRef}
          value={name}
          maxLength={MAX_QUEUE_NAME_LENGTH}
          autoComplete="off"
          autoFocus
          aria-invalid={error !== null}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <span className="text-sm font-medium">{t('queues.icon')}</span>
        <QueueIconPicker value={icon} onValueChange={setIcon} />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={submitting || !name.trim()}>
          {t('queues.newQueue')}
        </Button>
      </DialogFooter>
    </form>
  )
}
