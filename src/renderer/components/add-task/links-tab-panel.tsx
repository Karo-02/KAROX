import { DirectoryPicker } from '@renderer/components/desktop-kit/directory-picker'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import type { AddTaskFormValues } from '@shared/schemas/add-task'
import { Controller, useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useAddTaskSession } from './add-task-session-context'
import { AdvancedPanel } from './advanced-panel'
import { CaptureHeader } from './capture-header'
import { QueueFields } from './queue-fields'
import { UrlTextarea } from './url-textarea'
import { useCaptureLayout } from './use-capture-layout'

export function LinksTabPanel() {
  const { t } = useTranslation()
  const { presentation, probe } = useAddTaskSession()
  const { capture, fileInfo } = useCaptureLayout()
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {capture && (
        <CaptureHeader
          source={presentation.source}
          probe={probe}
          knownSizeBytes={presentation.sizeBytes}
          showSize={fileInfo}
        />
      )}
      <UrlTextarea
        name="urls"
        autoFocus={!capture}
        compact={fileInfo}
        readOnly={Boolean(presentation.captureId)}
      />
      <QueueFields tab="links" />
      {fileInfo ? (
        <SaveAsRow />
      ) : (
        <DirectoryPicker
          name="saveDir"
          variant="compact"
          showHistory
          prefixLabel={t('task.add.saveTo')}
          placeholder={t('task.add.saveDirEmpty')}
        />
      )}
      {fileInfo && <CaptureDescription />}
      <AdvancedPanel />
    </div>
  )
}

/** "Save as": the folder with its browse button, and the file name beside it. */
function SaveAsRow() {
  const { t } = useTranslation()
  const { control } = useFormContext<AddTaskFormValues>()
  return (
    <div className="flex min-w-0 flex-wrap gap-2 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-60">
        <DirectoryPicker
          name="saveDir"
          variant="compact"
          showHistory
          prefixLabel={t('task.add.saveTo')}
          placeholder={t('task.add.saveDirEmpty')}
        />
      </div>
      <Controller
        control={control}
        name="filename"
        render={({ field }) => (
          <Input
            name={field.name}
            ref={field.ref}
            onBlur={field.onBlur}
            value={field.value ?? ''}
            onChange={(event) => field.onChange(event.target.value)}
            aria-label={t('task.add.filename')}
            placeholder={t('task.add.filenameAuto')}
            spellCheck={false}
            className="h-auto min-w-0 flex-1 basis-40 text-xs md:text-xs sm:max-w-56"
          />
        )}
      />
    </div>
  )
}

function CaptureDescription() {
  const { t } = useTranslation()
  const { control } = useFormContext<AddTaskFormValues>()
  return (
    <Controller
      control={control}
      name="description"
      render={({ field }) => (
        <Textarea
          name={field.name}
          ref={field.ref}
          onBlur={field.onBlur}
          value={field.value ?? ''}
          onChange={(event) => field.onChange(event.target.value)}
          aria-label={t('task.add.description')}
          placeholder={t('task.add.description')}
          rows={2}
          className="min-h-14 max-h-24 resize-y py-1.5 text-xs"
        />
      )}
    />
  )
}
