import { Button } from '@renderer/components/ui/button'
import { Label } from '@renderer/components/ui/label'
import { Textarea } from '@renderer/components/ui/textarea'
import { queueErrorKey } from '@renderer/lib/queue-commands'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  setTaskDescriptionResultSchema,
  taskDescriptionResultSchema,
} from '@shared/schemas/download-queue'
import { type KeyboardEvent, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

type LoadState = 'loading' | 'ready' | 'unavailable'

/**
 * Editable description of one task. The text loads from the host and is
 * written back only by the Save button (or Ctrl/Cmd+Enter), never while
 * typing. A host that cannot serve descriptions leaves the field out.
 * Remount per task (`key={taskId}`) so one task's draft never reaches another.
 */
export function TaskDescriptionField({ taskId }: { taskId: string }) {
  const { t } = useTranslation()
  const fieldId = useId()
  const [load, setLoad] = useState<LoadState>('loading')
  const [saved, setSaved] = useState('')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void (async () => {
      try {
        const result = taskDescriptionResultSchema.parse(
          await transport.invoke(Queries.GetTaskDescription, { taskId })
        )
        if (!current) return
        setSaved(result.description)
        setDraft(result.description)
        setLoad('ready')
      } catch {
        if (current) setLoad('unavailable')
      }
    })()
    return () => {
      current = false
    }
  }, [taskId])

  if (load === 'unavailable') return null

  const dirty = draft !== saved
  const save = async () => {
    if (!dirty || saving || load !== 'ready') return
    setSaving(true)
    setError(null)
    let code: string | null = null
    try {
      const result = setTaskDescriptionResultSchema.parse(
        await transport.invoke(Commands.SetTaskDescription, {
          taskId,
          description: draft,
        })
      )
      if (!result.ok) code = result.error.code
    } catch {
      code = 'unavailable'
    }
    setSaving(false)
    if (code === null) setSaved(draft)
    else setError(t(queueErrorKey(code)))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      void save()
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-3">
      <Label
        htmlFor={fieldId}
        className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t('task.add.description')}
      </Label>
      <Textarea
        id={fieldId}
        value={draft}
        disabled={load !== 'ready' || saving}
        maxLength={MAX_TASK_DESCRIPTION_LENGTH}
        rows={2}
        className="min-h-14 bg-background text-xs md:text-xs"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="flex items-center justify-between gap-2">
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : (
          <span />
        )}
        {dirty || saving ? (
          <Button
            type="button"
            size="xs"
            disabled={saving}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
