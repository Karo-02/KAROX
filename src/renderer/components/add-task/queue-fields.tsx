import { QueueSelect } from '@renderer/components/queue/queue-select'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Label } from '@renderer/components/ui/label'
import { useQueues } from '@renderer/hooks/use-queues'
import type { AddTaskFormValues } from '@shared/schemas/add-task'
import { useEffect, useId, useRef } from 'react'
import {
  Controller,
  type UseFormReturn,
  useFormContext,
  useWatch,
} from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useAddTaskSession } from './add-task-session-context'

/**
 * Keep the form's queue consistent with the queues the host reports: an id
 * that no longer exists (a stale last-used preference) falls back to Main,
 * and a preselected queue contributes its default folder once, as long as
 * the user has not chosen a folder and the field still holds the
 * application's default.
 */
export function useQueueFormSync(
  form: UseFormReturn<AddTaskFormValues>,
  getAppDefaultSaveDir: () => string
): void {
  const { queues, loading, error } = useQueues()
  const queueId = useWatch({ control: form.control, name: 'queueId' })
  const appliedDefaultDir = useRef<string | null>(null)

  useEffect(() => {
    if (loading || error || queues.length === 0 || !queueId) return
    const queue = queues.find((candidate) => candidate.id === queueId)
    if (!queue) {
      form.setValue('queueId', undefined, { shouldDirty: false })
      return
    }
    const dir = queue.config.defaultSaveDir
    if (!dir || appliedDefaultDir.current === queueId) return
    appliedDefaultDir.current = queueId
    if (form.getFieldState('saveDir').isDirty) return
    const current = form.getValues('saveDir')
    if (current === '' || current === getAppDefaultSaveDir()) {
      form.resetField('saveDir', { defaultValue: dir })
    }
  }, [error, form, getAppDefaultSaveDir, loading, queueId, queues])
}

interface QueueFieldsProps {
  /** The tab this instance belongs to; other tabs render nothing. */
  tab: AddTaskFormValues['tab']
}

/**
 * Queue picker plus the "remember this folder for this queue" action toggle.
 * Shared by the links and torrent tabs. Choosing a queue moves the save
 * folder to that queue's default folder, or the application default, unless
 * the user already picked a folder for this task.
 */
export function QueueFields({ tab }: QueueFieldsProps) {
  const { t } = useTranslation()
  const { control, resetField, getFieldState } =
    useFormContext<AddTaskFormValues>()
  const { getAppDefaultSaveDir } = useAddTaskSession()
  const { queues } = useQueues()
  const activeTab = useWatch({ control, name: 'tab' })
  const saveDir = useWatch({ control, name: 'saveDir' })
  const queueSelectId = useId()
  const rememberId = useId()
  if (activeTab !== tab) return null

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <Label
          htmlFor={queueSelectId}
          className="shrink-0 text-xs font-normal text-muted-foreground"
        >
          {t('task.add.queue')}
        </Label>
        <Controller
          control={control}
          name="queueId"
          render={({ field }) => (
            <QueueSelect
              id={queueSelectId}
              name={field.name}
              size="sm"
              value={field.value}
              onBlur={field.onBlur}
              onValueChange={(next) => {
                field.onChange(next)
                if (getFieldState('saveDir').isDirty) return
                const queue = queues.find((candidate) => candidate.id === next)
                const dir =
                  queue?.config.defaultSaveDir ?? getAppDefaultSaveDir()
                // A new baseline, not just a new value: later edits to other
                // fields must not make this folder look like the user's own.
                if (dir) resetField('saveDir', { defaultValue: dir })
              }}
            />
          )}
        />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <Controller
          control={control}
          name="rememberQueueDir"
          render={({ field }) => (
            <Checkbox
              id={rememberId}
              checked={field.value === true}
              disabled={!saveDir?.trim()}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
        <Label
          htmlFor={rememberId}
          className="min-w-0 cursor-pointer text-xs font-normal text-muted-foreground"
        >
          {t('task.add.rememberPath')}
        </Label>
      </div>
    </div>
  )
}
