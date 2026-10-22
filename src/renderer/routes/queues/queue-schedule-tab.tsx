import { zodResolver } from '@hookform/resolvers/zod'
import { FolderIcon } from '@renderer/components/icons'
import { SettingsFormRow } from '@renderer/components/settings-kit/settings-form-row'
import { Button } from '@renderer/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
} from '@renderer/components/ui/form'
import { Input } from '@renderer/components/ui/input'
import {
  NativeSelect,
  NativeSelectOption,
} from '@renderer/components/ui/native-select'
import { NumberInput } from '@renderer/components/ui/number-input'
import { Switch } from '@renderer/components/ui/switch'
import { Toggle } from '@renderer/components/ui/toggle'
import { useByteFormat } from '@renderer/hooks/use-byte-format'
import {
  useQueueCapabilities,
  useQueueDisplayName,
} from '@renderer/hooks/use-queues'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import {
  type DownloadQueueView,
  MAX_QUEUE_CONCURRENT,
  MAX_QUEUE_NAME_LENGTH,
  MAX_QUEUE_RETRIES,
  pickOpenPathResultSchema,
  type QueuePowerAction,
} from '@shared/schemas/download-queue'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { CompactLimitInput } from '../settings/cards/compact-limit-input'
import {
  buildQueuePatch,
  createQueueFormSchema,
  type QueueFormValues,
  type QueueScheduleMode,
  valuesFromConfig,
} from './queue-form'
import { QueueIconPicker } from './queue-icon-picker'

const SCHEDULE_MODES: readonly QueueScheduleMode[] = ['none', 'once', 'daily']
const POWER_ACTIONS: readonly QueuePowerAction[] = [
  'none',
  'quit',
  'sleep',
  'shutdown',
]
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const
const DEFAULT_STOP_TIME = '06:00'

function SectionTitle({ children }: { children: string }) {
  return <h3 className="text-sm font-semibold">{children}</h3>
}

/** Short weekday label in the UI language; 2023-01-01 is a Sunday. */
function shortWeekday(day: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
    new Date(2023, 0, 1 + day)
  )
}

function formatLocalTime(epochMs: number, locale: string): string {
  return new Date(epochMs).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function QueueScheduleTab({ queue }: { queue: DownloadQueueView }) {
  const { t, i18n } = useTranslation()
  const { unitSystem, formatByteUnit } = useByteFormat()
  const capabilities = useQueueCapabilities()
  const displayName = useQueueDisplayName()
  const kiloByte = unitSystem === 'binary' ? 1024 : 1000
  const [submitError, setSubmitError] = useState<string | null>(null)

  const schema = useMemo(
    () =>
      createQueueFormSchema({
        builtin: queue.builtin,
        message: t('queues.errors.invalid'),
      }),
    [queue.builtin, t]
  )
  const form = useForm<QueueFormValues>({
    defaultValues: valuesFromConfig(queue.config),
    resolver: zodResolver(schema),
    mode: 'onBlur',
  })
  const {
    formState: { dirtyFields, isDirty, isSubmitting },
  } = form

  // Follow changes made elsewhere (another window, the server) while the form
  // has no pending edits of its own.
  const { config } = queue
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a changed persisted config may reset the form; `form` is stable and its dirty state is read on demand
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(valuesFromConfig(config))
  }, [config])

  const scheduleMode = form.watch('scheduleMode')
  const stopTime = form.watch('stopTime')
  const days = form.watch('days')
  const power = form.watch('power')

  const unavailablePower = POWER_ACTIONS.filter(
    (action) => action !== 'none' && !capabilities.powerActions.includes(action)
  )

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitError(null)
    const patch = buildQueuePatch(values, dirtyFields, !queue.builtin)
    if (Object.keys(patch).length === 0) return
    const result = await invokeQueueCommand(Commands.UpdateQueue, {
      queueId: queue.id,
      patch,
    })
    if (!result.ok) {
      setSubmitError(t(queueErrorKey(result.error.code)))
      return
    }
    form.reset(values)
  })

  const browse = async () => {
    try {
      const picked = pickOpenPathResultSchema.parse(
        await transport.invoke(Commands.PickOpenPath, { kind: 'file' })
      )
      if (picked)
        form.setValue('openPath', picked, {
          shouldDirty: true,
          shouldValidate: true,
        })
    } catch {
      // A failed or unsupported picker leaves the typed path unchanged.
    }
  }

  const toggleDay = (day: number, pressed: boolean) => {
    const next = pressed
      ? [...new Set([...days, day])]
      : days.filter((value) => value !== day)
    form.setValue('days', next, { shouldDirty: true, shouldValidate: true })
  }

  const nextStart = queue.nextStartAt
  const nextStop = queue.nextStopAt

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={(event) => void onSubmit(event)}
        onReset={(event) => {
          event.preventDefault()
          setSubmitError(null)
          form.reset(valuesFromConfig(queue.config))
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <fieldset disabled={isSubmitting} className="contents">
          <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-auto px-1 py-3">
            <section className="space-y-4">
              <SectionTitle>{t('queues.schedule.general')}</SectionTitle>
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <SettingsFormRow>
                    <FormLabel>{t('queues.name')}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        value={queue.builtin ? displayName(queue) : field.value}
                        disabled={queue.builtin}
                        maxLength={MAX_QUEUE_NAME_LENGTH}
                        autoComplete="off"
                        className="h-8 w-60 max-w-full"
                      />
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
              <FormField
                control={form.control}
                name="icon"
                render={({ field }) => (
                  <SettingsFormRow>
                    <FormLabel>{t('queues.icon')}</FormLabel>
                    <QueueIconPicker
                      value={field.value}
                      onValueChange={field.onChange}
                      className="max-w-72 justify-end"
                    />
                  </SettingsFormRow>
                )}
              />
              <FormField
                control={form.control}
                name="maxConcurrent"
                render={({ field }) => (
                  <SettingsFormRow>
                    <div className="min-w-0 space-y-1">
                      <FormLabel>
                        {t('queues.schedule.maxConcurrent')}
                      </FormLabel>
                      <FormDescription className="text-xs">
                        {t('queues.schedule.maxConcurrentDesc')}
                      </FormDescription>
                    </div>
                    <FormControl>
                      <NumberInput
                        value={field.value}
                        onChange={(value) => field.onChange(value ?? 1)}
                        onBlur={field.onBlur}
                        min={1}
                        max={MAX_QUEUE_CONCURRENT}
                        fallback={1}
                        className="w-32 shrink-0"
                      />
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
              <FormField
                control={form.control}
                name="retries"
                render={({ field }) => (
                  <SettingsFormRow>
                    <FormLabel>{t('queues.schedule.retries')}</FormLabel>
                    <FormControl>
                      <NumberInput
                        value={field.value}
                        onChange={(value) => field.onChange(value ?? 0)}
                        onBlur={field.onBlur}
                        min={0}
                        max={MAX_QUEUE_RETRIES}
                        fallback={0}
                        className="w-32 shrink-0"
                      />
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
              <FormField
                control={form.control}
                name="speedLimit"
                render={({ field }) => (
                  <SettingsFormRow>
                    <FormLabel>{t('queues.schedule.speedLimit')}</FormLabel>
                    <FormControl>
                      <CompactLimitInput
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value / kiloByte}
                        onValueChange={(value) =>
                          field.onChange(
                            Number.isFinite(value)
                              ? Math.round(value * kiloByte)
                              : 0
                          )
                        }
                        unit={formatByteUnit(
                          unitSystem === 'binary' ? 'KiB' : 'KB',
                          true
                        )}
                        zeroLabel={t('settings.downloads.speedLimit.unlimited')}
                        resetLabel={t(
                          'settings.downloads.speedLimit.setUnlimited'
                        )}
                      />
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
            </section>

            <section className="space-y-4">
              <SectionTitle>{t('queues.schedule.mode')}</SectionTitle>
              <FormField
                control={form.control}
                name="scheduleMode"
                render={({ field }) => (
                  <SettingsFormRow className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div
                      role="radiogroup"
                      aria-label={t('queues.schedule.mode')}
                      className="flex flex-wrap gap-x-5 gap-y-2"
                    >
                      {SCHEDULE_MODES.map((mode) => (
                        <label
                          key={mode}
                          className="flex cursor-default items-center gap-2 text-sm"
                        >
                          <input
                            type="radio"
                            name={field.name}
                            value={mode}
                            checked={field.value === mode}
                            onChange={() => field.onChange(mode)}
                            onBlur={field.onBlur}
                            className="size-3.5 accent-primary"
                          />
                          {t(
                            `queues.schedule.mode${mode[0].toUpperCase()}${mode.slice(1)}`
                          )}
                        </label>
                      ))}
                    </div>
                  </SettingsFormRow>
                )}
              />
              {scheduleMode === 'once' ? (
                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <SettingsFormRow>
                      <FormLabel>{t('queues.schedule.date')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="date"
                          className="h-8 w-40 bg-background tabular-nums"
                        />
                      </FormControl>
                    </SettingsFormRow>
                  )}
                />
              ) : null}
              {scheduleMode === 'daily' ? (
                <FormField
                  control={form.control}
                  name="days"
                  render={() => (
                    <SettingsFormRow>
                      <FormLabel>{t('queues.schedule.days')}</FormLabel>
                      <div className="flex flex-wrap justify-end gap-1">
                        {WEEKDAYS.map((day) => (
                          <Toggle
                            key={day}
                            variant="outline"
                            size="sm"
                            aria-label={t(`queues.schedule.weekday.${day}`)}
                            pressed={days.includes(day)}
                            onPressedChange={(pressed) =>
                              toggleDay(day, pressed)
                            }
                            className="min-w-10 text-xs"
                          >
                            {shortWeekday(day, i18n.language)}
                          </Toggle>
                        ))}
                      </div>
                    </SettingsFormRow>
                  )}
                />
              ) : null}
              {scheduleMode !== 'none' ? (
                <>
                  <FormField
                    control={form.control}
                    name="startTime"
                    render={({ field }) => (
                      <SettingsFormRow>
                        <FormLabel>{t('queues.schedule.startTime')}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="time"
                            className="h-8 w-32 bg-background tabular-nums"
                          />
                        </FormControl>
                      </SettingsFormRow>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="stopTime"
                    render={({ field }) => (
                      <SettingsFormRow>
                        <FormLabel>{t('queues.schedule.stopTime')}</FormLabel>
                        <div className="flex items-center gap-2">
                          <Switch
                            aria-label={t('queues.schedule.stopTime')}
                            checked={field.value !== ''}
                            onCheckedChange={(checked) =>
                              field.onChange(checked ? DEFAULT_STOP_TIME : '')
                            }
                          />
                          <FormControl>
                            <Input
                              {...field}
                              type="time"
                              disabled={stopTime === ''}
                              className="h-8 w-32 bg-background tabular-nums"
                            />
                          </FormControl>
                        </div>
                      </SettingsFormRow>
                    )}
                  />
                </>
              ) : null}
              <FormField
                control={form.control}
                name="startOnAppStartup"
                render={({ field }) => (
                  <SettingsFormRow>
                    <FormLabel>
                      {t('queues.schedule.startOnAppStartup')}
                    </FormLabel>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
              {nextStart !== null || nextStop !== null ? (
                <div className="space-y-0.5 text-xs text-muted-foreground tabular-nums">
                  {nextStart !== null ? (
                    <p>
                      {t('queues.schedule.nextStart', {
                        time: formatLocalTime(nextStart, i18n.language),
                      })}
                    </p>
                  ) : null}
                  {nextStop !== null ? (
                    <p>
                      {t('queues.schedule.nextStop', {
                        time: formatLocalTime(nextStop, i18n.language),
                      })}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section className="space-y-4">
              <SectionTitle>{t('queues.postActions.title')}</SectionTitle>
              {capabilities.openPath ? (
                <FormField
                  control={form.control}
                  name="openPath"
                  render={({ field }) => (
                    <SettingsFormRow>
                      <FormLabel>{t('queues.postActions.openPath')}</FormLabel>
                      <div className="flex items-center gap-2">
                        <FormControl>
                          <Input
                            {...field}
                            autoComplete="off"
                            className="h-8 w-60 max-w-full"
                          />
                        </FormControl>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void browse()}
                        >
                          <FolderIcon data-icon="inline-start" />
                          {t('queues.postActions.browse')}
                        </Button>
                      </div>
                    </SettingsFormRow>
                  )}
                />
              ) : null}
              <FormField
                control={form.control}
                name="power"
                render={({ field }) => (
                  <SettingsFormRow>
                    <div className="min-w-0 space-y-1">
                      <FormLabel>{t('queues.postActions.power')}</FormLabel>
                      {unavailablePower.length > 0 ? (
                        <FormDescription className="text-xs">
                          {t('queues.postActions.unavailableOnServer')}
                        </FormDescription>
                      ) : null}
                    </div>
                    <FormControl>
                      <NativeSelect
                        size="sm"
                        name={field.name}
                        ref={field.ref}
                        value={power}
                        onBlur={field.onBlur}
                        onChange={(event) =>
                          field.onChange(event.target.value as QueuePowerAction)
                        }
                      >
                        {POWER_ACTIONS.map((action) => (
                          <NativeSelectOption
                            key={action}
                            value={action}
                            disabled={
                              action !== 'none' &&
                              !capabilities.powerActions.includes(action)
                            }
                          >
                            {t(`queues.postActions.${action}`)}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </FormControl>
                  </SettingsFormRow>
                )}
              />
            </section>
          </div>
        </fieldset>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border py-3">
          {submitError ? (
            <p role="alert" className="me-auto text-xs text-destructive">
              {submitError}
            </p>
          ) : null}
          <Button
            type="reset"
            variant="outline"
            size="sm"
            disabled={!isDirty || isSubmitting}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!isDirty || isSubmitting}>
            {t('common.apply')}
          </Button>
        </div>
      </form>
    </Form>
  )
}
