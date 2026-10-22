import { zodResolver } from '@hookform/resolvers/zod'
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
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaViewport,
  ScrollBar,
} from '@renderer/components/ui/scroll-area'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@renderer/components/ui/tabs'
import { invalidateTaskList } from '@renderer/hooks/use-task-list'
import {
  type ProbeHeaders,
  type UrlProbeResult,
  useUrlProbe,
} from '@renderer/hooks/use-url-probe'
import type { ParsedTorrentFile } from '@renderer/lib/parse-torrent-file'
import { resolveDownloadCapture } from '@renderer/lib/resolve-download-capture'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import {
  type PlatformServices,
  usePlatformServices,
} from '@renderer/platform/services'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import {
  type AddTaskFormValues,
  addTaskFormSchema,
  formValuesToTaskCreateRequests,
  type TaskCreateCommandResult,
  type TaskCreateRequest,
  type TorrentBatchCreateOptions,
  type TorrentBatchCreateResult,
  type TorrentQueueAdvanceResult,
} from '@shared/schemas/add-task'
import type {
  DownloadCaptureSettled,
  ResolveDownloadCaptureRequest,
} from '@shared/schemas/download-capture'
import {
  MAIN_QUEUE_ID,
  queueCommandResultSchema,
} from '@shared/schemas/download-queue'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  type DeepPartial,
  FormProvider,
  type Resolver,
  useController,
  useForm,
  useFormContext,
  useWatch,
} from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { v4 as uuid } from 'uuid'
import { AddTaskLayoutProvider } from './add-task-layout-context'
import {
  type AddTaskPresentation,
  DEFAULT_ADD_TASK_PRESENTATION,
  singleFileUrl,
} from './add-task-presentation'
import { AddTaskSessionProvider } from './add-task-session-context'
import { FooterActions, type SubmitAction } from './footer-actions'
import { readLastQueueId, writeLastQueueId } from './last-queue-preference'
import { LinksTabPanel } from './links-tab-panel'
import {
  createInputIdentity,
  forgetPendingCreate,
  readPendingCreates,
  rememberPendingCreate,
} from './pending-create-inputs'
import { useQueueFormSync } from './queue-fields'
import {
  parsePathTooLong,
  parsePluginChainAbort,
  taskCreateFailureReason,
} from './task-create-failure'
import { TorrentTabPanel } from './torrent-tab-panel'
import { parseUrlLines } from './url-interpreters/multiline-url'
import { useCaptureLayout } from './use-capture-layout'
import {
  type AddTaskModeHydrationContext,
  type TorrentQueueState,
  type TorrentQueueUpdate,
  useExternalHydration,
} from './use-external-hydration'

interface AddTaskFormProps {
  initialTorrentFiles?: ParsedTorrentFile[]
  onDraftStateChange?: (dirty: boolean, busy: boolean) => void
  defaultValues?: DeepPartial<AddTaskFormValues>
  onSubmitSuccess?: (taskId: string) => void
  onCancel: () => void
  onAdvancedOpenChange?: (expanded: boolean) => void
  presentation?: 'dialog' | 'window'
  subscribeEvents?: boolean
  /** Plain "New task" dialog, or the capture ("download file info") dialog. */
  initialPresentation?: AddTaskPresentation
  /** Called when a later prefill event changes how the form presents itself. */
  onPresentationChange?: (presentation: AddTaskPresentation) => void
  /**
   * Dismiss the host without further confirmation. Used once a capture has
   * been cancelled or settled elsewhere; falls back to `onCancel`.
   */
  onClose?: () => void
}

const BASE_DEFAULTS: DeepPartial<AddTaskFormValues> = {
  tab: 'links',
  urls: '',
  saveDir: '',
}

interface LocalTorrentQueue {
  files: ParsedTorrentFile[]
  currentIndex: number
}

/**
 * Notify the failure, preferring the plugin-attributed message when the chain
 * was aborted by a plugin: the raw text names an internal chain and gives the
 * user no way to act, while the plugin id plus "disable it in Settings" does.
 */
function notifyTaskCreateFailure(
  notify: PlatformServices['notify'],
  reason: string | null
): void {
  if (!reason) {
    notify('error', 'task.add.createFailed')
    return
  }
  const abort = parsePluginChainAbort(reason)
  if (abort) {
    notify('error', 'task.add.createFailedByPlugin', {
      pluginId: abort.pluginId,
      detail: abort.detail,
    })
    return
  }
  const tooLong = parsePathTooLong(reason)
  if (tooLong) {
    notify('error', 'task.add.createFailedPathTooLong', { ...tooLong })
    return
  }
  notify('error', 'task.add.createFailedWithReason', { reason })
}

export function AddTaskForm({
  defaultValues,
  initialTorrentFiles,
  onDraftStateChange,
  onSubmitSuccess,
  onCancel,
  onAdvancedOpenChange,
  presentation = 'window',
  subscribeEvents = true,
  initialPresentation = DEFAULT_ADD_TASK_PRESENTATION,
  onPresentationChange,
  onClose,
}: AddTaskFormProps) {
  const platform = usePlatformServices()
  const { t } = useTranslation()
  const [submitting, setSubmitting] = useState(false)
  const [initialSubmissionInputs] = useState(readPendingCreates)
  const submissionInputs = useRef(initialSubmissionInputs)
  const [advancingTorrent, setAdvancingTorrent] = useState(false)
  const [batchSubmitting, setBatchSubmitting] = useState(false)
  const [torrentQueue, setTorrentQueue] = useState<TorrentQueueState | null>(
    null
  )
  const [localTorrentQueue, setLocalTorrentQueue] =
    useState<LocalTorrentQueue | null>(null)
  const [duplicateConflict, setDuplicateConflict] = useState<{
    request: TaskCreateRequest
    result: Extract<TaskCreateCommandResult, { outcome: 'conflict' }>
    draft?: string
    line?: number
  } | null>(null)

  const [lastQueueId] = useState(readLastQueueId)
  const [addPresentation, setAddPresentation] = useState(initialPresentation)
  const presentationRef = useRef(addPresentation)
  presentationRef.current = addPresentation
  const onPresentationChangeRef = useRef(onPresentationChange)
  onPresentationChangeRef.current = onPresentationChange
  const onCloseRef = useRef(onClose ?? onCancel)
  onCloseRef.current = onClose ?? onCancel
  // True once this form has sent the user's decision on a capture, so the
  // `Settled` event that decision causes does not close the form twice.
  const resolvingCapture = useRef(false)
  const appDefaultSaveDir = useRef('')
  const getAppDefaultSaveDir = useCallback(() => appDefaultSaveDir.current, [])

  const form = useForm<AddTaskFormValues>({
    resolver: zodResolver(addTaskFormSchema) as Resolver<AddTaskFormValues>,
    mode: 'onTouched',
    defaultValues: {
      ...BASE_DEFAULTS,
      ...defaultValues,
      queueId: defaultValues?.queueId ?? lastQueueId,
    } as AddTaskFormValues,
  })
  // The folder picker edits `saveDir` through setValue only. Registering the
  // field lets defaults chosen by the app (the application default, a queue's
  // folder) become the field's baseline through resetField, so that only the
  // user's own pick counts as dirty.
  useController({ control: form.control, name: 'saveDir' })
  useQueueFormSync(form, getAppDefaultSaveDir)

  const dirty = form.formState.isDirty
  useEffect(() => {
    onDraftStateChange?.(
      dirty,
      submitting || batchSubmitting || advancingTorrent
    )
  }, [dirty, submitting, batchSubmitting, advancingTorrent, onDraftStateChange])

  const openHydrationRequest = useRef(0)

  // Refresh open-scoped settings for each actual open. The desktop add-task
  // window is precreated while hidden, so its mount-time default directory can
  // be stale by the time the user opens it. In-page dialogs are already visible
  // when this form mounts and only need clipboard hydration here.
  const hydrateOpenState = useCallback(
    async (context?: AddTaskModeHydrationContext) => {
      const request = ++openHydrationRequest.current
      try {
        const settings = (await transport.invoke(Queries.GetSettings)) as {
          app?: {
            autofillClipboardLinks?: boolean
            defaultSaveDir?: string
          }
        }
        if (request !== openHydrationRequest.current) return
        if (typeof settings?.app?.defaultSaveDir === 'string') {
          appDefaultSaveDir.current = settings.app.defaultSaveDir
        }

        if (
          context?.refreshDefaultSaveDir &&
          !form.getFieldState('saveDir').isDirty &&
          typeof settings?.app?.defaultSaveDir === 'string'
        ) {
          form.resetField('saveDir', {
            defaultValue: settings.app.defaultSaveDir,
          })
        }

        if (form.getValues('tab') !== 'links') return
        if (form.getValues('urls')) return
        if (settings?.app?.autofillClipboardLinks === false) return

        const content = (await platform.readClipboard()).trim()
        if (request !== openHydrationRequest.current || !content) return
        const lines = parseUrlLines(content)
        if (lines.length === 0 || !lines.every((line) => line.valid)) return
        if (form.getValues('urls')) return
        form.setValue(
          'urls' as never,
          lines.map((line) => line.url).join('\n') as never,
          { shouldValidate: true }
        )
      } catch {
        // Best effort — local defaults keep the form usable and the clipboard
        // may be unreadable under web permissions.
      }
    },
    [form, platform]
  )

  const handleTorrentQueueChanged = useCallback(
    (update: TorrentQueueUpdate) => {
      setLocalTorrentQueue(null)
      if (!update) {
        setTorrentQueue(null)
        setAdvancingTorrent(false)
        return
      }
      setTorrentQueue((current) => ({
        queuePosition:
          'queuePosition' in update
            ? update.queuePosition
            : (current?.queuePosition ?? 1),
        queueTotal: update.queueTotal,
      }))
      if ('queuePosition' in update) setAdvancingTorrent(false)
    },
    []
  )

  const hydrateLocalTorrent = useCallback(
    (torrent: ParsedTorrentFile) => {
      form.setValue('tab' as never, 'torrent' as never, { shouldDirty: true })
      form.setValue('torrentMeta' as never, torrent.meta as never, {
        shouldDirty: true,
      })
      form.setValue('source' as never, 'file' as never, { shouldDirty: true })
      form.setValue('base64' as never, torrent.base64 as never, {
        shouldDirty: true,
      })
      form.setValue('magnetUri' as never, undefined as never, {
        shouldDirty: true,
      })
      form.setValue(
        'selectedFiles' as never,
        torrent.meta.files.map((file) => file.index) as never,
        { shouldDirty: true, shouldValidate: true }
      )
    },
    [form]
  )

  const handleLocalTorrentFilesLoaded = useCallback(
    (files: ParsedTorrentFile[]) => {
      if (files.length === 0) return
      setLocalTorrentQueue({ files, currentIndex: 0 })
      setTorrentQueue(
        files.length > 1 ? { queuePosition: 1, queueTotal: files.length } : null
      )
      setAdvancingTorrent(false)
    },
    []
  )

  useEffect(() => {
    if (!initialTorrentFiles?.length) return
    hydrateLocalTorrent(initialTorrentFiles[0])
    handleLocalTorrentFilesLoaded(initialTorrentFiles)
  }, [initialTorrentFiles, hydrateLocalTorrent, handleLocalTorrentFilesLoaded])

  const handlePresentationChanged = useCallback((next: AddTaskPresentation) => {
    resolvingCapture.current = false
    setAddPresentation(next)
    onPresentationChangeRef.current?.(next)
  }, [])

  // The capture was settled without this form (its timeout ran out, or the
  // browser extension withdrew the request): nothing is left to decide.
  const handleCaptureSettled = useCallback(
    (settled: DownloadCaptureSettled) => {
      const { captureId } = presentationRef.current
      if (!captureId || settled.captureId !== captureId) return
      if (resolvingCapture.current) return
      if (settled.outcome === 'expired' || settled.outcome === 'cancelled') {
        platform.notify('info', `task.add.capture.settled.${settled.outcome}`)
      }
      onCloseRef.current()
    },
    [platform]
  )

  useExternalHydration(
    form,
    subscribeEvents,
    hydrateOpenState,
    handleTorrentQueueChanged,
    onSubmitSuccess,
    handlePresentationChanged,
    handleCaptureSettled
  )

  // Backfill the default save directory for the initially mounted form.
  // Desktop opens refresh it again through hydrateOpenState above.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const settings = (await transport.invoke(Queries.GetSettings)) as {
          app?: { defaultSaveDir?: string }
        }
        const dir = settings?.app?.defaultSaveDir
        if (!cancelled && dir) appDefaultSaveDir.current = dir
        if (!cancelled && dir && !form.getValues('saveDir')) {
          form.resetField('saveDir', { defaultValue: dir })
        }
      } catch {
        // Best effort — local defaults keep the form usable.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [form])

  // Only immediately visible in-page dialogs read the clipboard on mount.
  // Desktop opens are triggered after SetAddTaskMode resets the precreated
  // form, so precreation never accesses the clipboard and external prefill wins.
  useEffect(() => {
    if (!subscribeEvents) void hydrateOpenState()
    return () => {
      openHydrationRequest.current += 1
    }
  }, [hydrateOpenState, subscribeEvents])

  const hasNextQueuedTorrent = useCallback(
    () =>
      Boolean(
        torrentQueue && torrentQueue.queuePosition < torrentQueue.queueTotal
      ),
    [torrentQueue]
  )

  const advanceTorrentQueue = useCallback(async () => {
    setAdvancingTorrent(true)
    if (localTorrentQueue) {
      const nextIndex = localTorrentQueue.currentIndex + 1
      const next = localTorrentQueue.files[nextIndex]
      if (!next) {
        setLocalTorrentQueue(null)
        setTorrentQueue(null)
        setAdvancingTorrent(false)
        return false
      }
      hydrateLocalTorrent(next)
      setLocalTorrentQueue({ ...localTorrentQueue, currentIndex: nextIndex })
      setTorrentQueue({
        queuePosition: nextIndex + 1,
        queueTotal: localTorrentQueue.files.length,
      })
      setAdvancingTorrent(false)
      return true
    }
    try {
      const result = (await transport.invoke(
        Commands.NextTorrent
      )) as TorrentQueueAdvanceResult
      if (!result.advanced) {
        setTorrentQueue(null)
        setAdvancingTorrent(false)
      }
      return result.advanced
    } catch (error) {
      console.error(error)
      setAdvancingTorrent(false)
      platform.notify('error', 'task.add.queueAdvanceFailed')
      return true
    }
  }, [hydrateLocalTorrent, localTorrentQueue, platform])

  const completeCurrentSubmission = useCallback(
    async (taskId: string) => {
      const values = form.getValues()
      if (
        hasNextQueuedTorrent() &&
        values.tab === 'torrent' &&
        values.source === 'file'
      ) {
        if (await advanceTorrentQueue()) return
      }
      setLocalTorrentQueue(null)
      setTorrentQueue(null)
      onSubmitSuccess?.(taskId)
    },
    [advanceTorrentQueue, form, hasNextQueuedTorrent, onSubmitSuccess]
  )

  const handleCancel = useCallback(async () => {
    const { captureId } = presentationRef.current
    if (captureId) {
      resolvingCapture.current = true
      try {
        await resolveDownloadCapture({ captureId, action: 'cancel' })
      } catch (error) {
        // The capture falls back to "download later" when its timeout runs.
        console.error(error)
      }
      onCloseRef.current()
      return
    }
    if (hasNextQueuedTorrent()) {
      if (await advanceTorrentQueue()) return
    }
    onCancel()
  }, [advanceTorrentQueue, hasNextQueuedTorrent, onCancel])

  const handleDownloadAllTorrents = useCallback(
    async (action: SubmitAction = 'start') => {
      if (!hasNextQueuedTorrent()) return
      setBatchSubmitting(true)
      try {
        const parsedValues = addTaskFormSchema.safeParse(form.getValues())
        if (!parsedValues.success) return
        const values = parsedValues.data
        if (values.tab !== 'torrent' || values.source !== 'file') return
        const currentRequest = formValuesToTaskCreateRequests(
          values,
          action === 'later' ? { start: false } : undefined
        )[0]
        if (currentRequest?.type !== 'bt') return
        // Every torrent of the batch is placed like the current one.
        const placement = {
          ...(currentRequest.queueId === undefined
            ? {}
            : { queueId: currentRequest.queueId }),
          ...(currentRequest.start === undefined
            ? {}
            : { start: currentRequest.start }),
          ...(currentRequest.description === undefined
            ? {}
            : { description: currentRequest.description }),
        }

        let result: TorrentBatchCreateResult
        if (localTorrentQueue) {
          const requests: TaskCreateRequest[] = [
            currentRequest,
            ...localTorrentQueue.files
              .slice(localTorrentQueue.currentIndex + 1)
              .map((torrent) => ({
                type: 'bt' as const,
                payload: {
                  kind: 'torrent-base64' as const,
                  base64: torrent.base64,
                },
                selectedFiles: torrent.meta.files.map((file) => file.index),
                saveDir: values.saveDir,
                dlLimit: values.dlLimit,
                ulLimit: values.ulLimit,
                seedRatio: values.seedRatio,
                displayName: torrent.meta.name,
                ...placement,
              })),
          ]
          let succeeded = 0
          let failed = 0
          let firstTaskId: string | null = null
          for (const request of requests) {
            try {
              const created = (await transport.invoke(
                Commands.CreateTask,
                request
              )) as TaskCreateCommandResult
              if (
                created.outcome === 'conflict' ||
                created.outcome === 'invalid-source'
              ) {
                failed += 1
                continue
              }
              invalidateTaskList()
              succeeded += 1
              firstTaskId ??= created.taskId ?? created.gid
            } catch (error) {
              console.error(error)
              failed += 1
            }
          }
          result = {
            total: requests.length,
            succeeded,
            failed,
            firstTaskId,
          }
        } else {
          const options: TorrentBatchCreateOptions = {
            selectedFiles: values.selectedFiles,
            saveDir: currentRequest.saveDir,
            dlLimit: currentRequest.dlLimit,
            ulLimit: currentRequest.ulLimit,
            seedRatio: currentRequest.seedRatio,
            ...placement,
          }
          result = (await transport.invoke(
            Commands.DownloadAllTorrents,
            options
          )) as TorrentBatchCreateResult
          if (result.succeeded > 0) {
            invalidateTaskList()
          }
        }
        setLocalTorrentQueue(null)
        setTorrentQueue(null)
        if (result.succeeded > 0) {
          if (result.failed > 0) {
            platform.notify('warn', 'task.add.createdPartial', {
              ok: result.succeeded,
              failed: result.failed,
            })
          } else {
            platform.notify('info', 'task.add.batchCreated', {
              count: result.succeeded,
            })
          }
          if (result.firstTaskId) onSubmitSuccess?.(result.firstTaskId)
        } else {
          platform.notify('error', 'task.add.createFailed')
        }
      } catch (error) {
        console.error(error)
        platform.notify('error', 'task.add.createFailed')
      } finally {
        setBatchSubmitting(false)
      }
    },
    [form, hasNextQueuedTorrent, localTorrentQueue, onSubmitSuccess, platform]
  )

  /** Bookkeeping that follows a task the user just created. */
  const finishCreate = useCallback(
    async (values: AddTaskFormValues) => {
      writeLastQueueId(
        values.queueId && values.queueId !== MAIN_QUEUE_ID
          ? values.queueId
          : undefined
      )
      const defaultSaveDir = values.saveDir.trim()
      if (!values.rememberQueueDir || !defaultSaveDir) return
      try {
        const result = queueCommandResultSchema.safeParse(
          await transport.invoke(Commands.UpdateQueue, {
            queueId: values.queueId ?? MAIN_QUEUE_ID,
            patch: { defaultSaveDir },
          })
        )
        if (result.success && !result.data.ok) {
          platform.notify('warn', `queues.errors.${result.data.error.code}`)
        }
      } catch (error) {
        console.error(error)
      }
    },
    [platform]
  )

  /** Send the user's decision on a pending browser capture. */
  const submitCapture = useCallback(
    async (values: AddTaskFormValues, action: SubmitAction) => {
      const { captureId } = presentationRef.current
      if (!captureId) return
      const saveDir = values.saveDir.trim()
      const filename = values.tab === 'links' ? values.filename?.trim() : ''
      const description = values.description?.trim()
      const request: ResolveDownloadCaptureRequest = {
        captureId,
        action,
        ...(saveDir ? { saveDir } : {}),
        ...(filename ? { filename } : {}),
        ...(values.queueId ? { queueId: values.queueId } : {}),
        ...(description ? { description } : {}),
      }
      resolvingCapture.current = true
      let result: Awaited<ReturnType<typeof resolveDownloadCapture>>
      try {
        result = await resolveDownloadCapture(request)
      } catch (error) {
        resolvingCapture.current = false
        console.error(error)
        notifyTaskCreateFailure(platform.notify, taskCreateFailureReason(error))
        return
      }
      if (!result.ok) {
        platform.notify('info', 'task.add.capture.settled.expired')
        onCloseRef.current()
        return
      }
      invalidateTaskList()
      await finishCreate(values)
      platform.notify('info', 'task.add.created')
      if (result.taskId && onSubmitSuccess) onSubmitSuccess(result.taskId)
      else onCloseRef.current()
    },
    [finishCreate, onSubmitSuccess, platform]
  )

  const onSubmit = useCallback(
    async (values: AddTaskFormValues, action: SubmitAction = 'start') => {
      if (submitting || advancingTorrent || batchSubmitting) return
      setSubmitting(true)
      try {
        if (presentationRef.current.captureId) {
          await submitCapture(values, action)
          return
        }
        form.clearErrors('urls')
        const requests = formValuesToTaskCreateRequests(
          values,
          action === 'later' ? { start: false } : undefined
        )
        const lines = values.tab === 'links' ? parseUrlLines(values.urls) : []
        const validLines = lines.filter((line) => line.valid)
        const unused = [
          ...new Map(
            [...readPendingCreates(), ...submissionInputs.current].map(
              (input) => [input.id, input]
            )
          ).values(),
        ]
        const inputs = requests.map((request) => {
          const identity = createInputIdentity(request)
          const index = unused.findIndex((input) => input.identity === identity)
          return index < 0
            ? { id: uuid(), identity }
            : unused.splice(index, 1)[0]
        })
        submissionInputs.current = inputs
        const completedLines = new Set<number>()
        const successes: Array<
          Extract<TaskCreateCommandResult, { gid: string }>
        > = []
        let failed = lines.length - validLines.length
        let firstFailureReason: string | null = null
        let unconfirmed = false
        let blockedByConflict = false
        for (const [index, originalRequest] of requests.entries()) {
          const request =
            originalRequest.type === 'http'
              ? { ...originalRequest, requestId: inputs[index].id }
              : originalRequest
          try {
            if (request.type === 'http') rememberPendingCreate(inputs[index])
            const result = (await transport.invoke(
              Commands.CreateTask,
              request
            )) as TaskCreateCommandResult
            if (result.outcome === 'invalid-source') {
              if (request.type === 'http') forgetPendingCreate(inputs[index].id)
              failed += 1
              firstFailureReason ??= t(
                `task.add.sourceErrors.${result.failure.diagnostic.reason}`
              )
              continue
            }
            if (result.outcome === 'conflict') {
              setDuplicateConflict({
                request,
                result,
                draft: values.tab === 'links' ? values.urls : undefined,
                line: validLines[index]?.line,
              })
              blockedByConflict = true
              break
            }
            invalidateTaskList()
            successes.push(result)
            if (request.type === 'http') forgetPendingCreate(inputs[index].id)
            if (validLines[index]) completedLines.add(validLines[index].line)
          } catch (err) {
            failed += 1
            if (request.type === 'http') unconfirmed = true
            firstFailureReason ??= taskCreateFailureReason(err)
            console.error(err)
          }
        }
        if (values.tab === 'links' && form.getValues('urls') === values.urls) {
          form.setValue(
            'urls',
            values.urls
              .split('\n')
              .filter((_, index) => !completedLines.has(index))
              .join('\n'),
            // A concurrent resolver pass would erase the submission error below.
            { shouldDirty: true, shouldValidate: false }
          )
          submissionInputs.current = inputs.filter(
            (_, index) => !completedLines.has(validLines[index]?.line)
          )
          if (blockedByConflict)
            setDuplicateConflict((current) =>
              current
                ? {
                    ...current,
                    draft: form.getValues('urls'),
                    line:
                      current.line === undefined
                        ? undefined
                        : current.line -
                          [...completedLines].filter(
                            (line) => line < (current.line ?? 0)
                          ).length,
                  }
                : null
            )
        }
        if (firstFailureReason)
          form.setError('urls', {
            type: 'submission',
            message: unconfirmed
              ? `${firstFailureReason}\n${t('task.add.submissionUnconfirmed')}`
              : firstFailureReason,
          })
        if (blockedByConflict) return
        if (successes.length > 0) await finishCreate(values)
        if (failed === 0 && successes.length > 0) {
          platform.notify('info', 'task.add.created')
        } else if (successes.length > 0) {
          platform.notify('warn', 'task.add.createdPartial', {
            ok: successes.length,
            failed,
          })
        } else if (failed > 0) {
          notifyTaskCreateFailure(platform.notify, firstFailureReason)
        }
        if (successes.length > 0 && failed === 0) {
          await completeCurrentSubmission(
            successes[0].taskId ?? successes[0].gid
          )
        }
      } finally {
        setSubmitting(false)
      }
    },
    [
      advancingTorrent,
      batchSubmitting,
      completeCurrentSubmission,
      finishCreate,
      platform,
      submitCapture,
      submitting,
      form,
      t,
    ]
  )

  const submitWith = useCallback(
    (action: SubmitAction) =>
      void form.handleSubmit((values) => onSubmit(values, action))(),
    [form, onSubmit]
  )

  const completeConflict = useCallback(
    async (taskId: string) => {
      const conflict = duplicateConflict
      setDuplicateConflict(null)
      if (conflict?.draft !== undefined && conflict.line !== undefined) {
        if (form.getValues('urls') !== conflict.draft) return
        const remaining = conflict.draft
          .split('\n')
          .filter((_, index) => index !== conflict.line)
          .join('\n')
        form.setValue('urls', remaining, {
          shouldDirty: true,
          shouldValidate: true,
        })
        if (remaining.trim()) return
      }
      await completeCurrentSubmission(taskId)
    },
    [duplicateConflict, form, completeCurrentSubmission]
  )

  const createSeparateCopy = useCallback(async () => {
    if (!duplicateConflict) return
    setSubmitting(true)
    try {
      const result = (await transport.invoke(Commands.CreateTask, {
        ...duplicateConflict.request,
        duplicatePolicy: 'create-copy',
      })) as TaskCreateCommandResult
      if (result.outcome === 'invalid-source') {
        platform.notify(
          'error',
          `task.add.sourceErrors.${result.failure.diagnostic.reason}`
        )
        return
      }
      if (result.outcome === 'conflict') {
        setDuplicateConflict({ ...duplicateConflict, result })
        return
      }
      invalidateTaskList()
      setDuplicateConflict(null)
      platform.notify('info', 'task.add.createdCopy')
      await completeConflict(result.taskId)
    } catch (error) {
      console.error(error)
      notifyTaskCreateFailure(platform.notify, taskCreateFailureReason(error))
    } finally {
      setSubmitting(false)
    }
  }, [completeConflict, duplicateConflict, platform])

  // ⌘↵ / Ctrl+Enter submit
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        const values = form.getValues()
        if (
          values.tab === 'links' &&
          !parseUrlLines(values.urls).some((line) => line.valid)
        )
          return
        submitWith('start')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [form, submitWith])

  return (
    <AddTaskLayoutProvider onAdvancedOpenChange={onAdvancedOpenChange}>
      <FormProvider {...form}>
        <AddTaskSessionBridge
          presentation={addPresentation}
          getAppDefaultSaveDir={getAppDefaultSaveDir}
        >
          <ScrollArea
            data-slot="add-task-form-body"
            className={cn(presentation === 'dialog' ? 'flex-auto' : 'flex-1')}
          >
            <ScrollAreaViewport
              tabIndex={-1}
              className="overscroll-contain focus-visible:ring-0"
            >
              <ScrollAreaContent
                data-adaptive-content
                className={cn(
                  'px-4 pt-2',
                  presentation === 'dialog' ? 'pb-4' : 'pb-[72px]'
                )}
                style={{ minWidth: '100%' }}
              >
                <TabsSection
                  onTorrentFilesLoaded={handleLocalTorrentFilesLoaded}
                />
              </ScrollAreaContent>
            </ScrollAreaViewport>
            <ScrollBar />
          </ScrollArea>
          <div
            data-slot="add-task-form-footer"
            className={cn(
              'w-full shrink-0 border-t-[0.5px] border-border bg-background px-4 py-3',
              presentation === 'window' && 'fixed bottom-0 left-0'
            )}
          >
            <FooterActionsBridge
              onCancel={() => void handleCancel()}
              onDownloadAll={handleDownloadAllTorrents}
              onSubmit={submitWith}
              submitting={submitting || advancingTorrent || batchSubmitting}
              torrentQueue={torrentQueue}
            />
          </div>
          <AlertDialog
            open={duplicateConflict !== null}
            onOpenChange={(open) => !open && setDuplicateConflict(null)}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t('task.add.duplicate.title')}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    `task.add.duplicate.${duplicateConflict?.result.conflict.reason}`,
                    {
                      name:
                        duplicateConflict?.result.conflict.existingTaskName ??
                        t('task.add.duplicate.filesOnDisk'),
                    }
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                {duplicateConflict?.result.conflict.existingTaskId && (
                  <AlertDialogAction
                    onClick={() => {
                      const taskId =
                        duplicateConflict.result.conflict.existingTaskId
                      setDuplicateConflict(null)
                      if (taskId) void completeConflict(taskId)
                    }}
                  >
                    {t('task.add.duplicate.showExisting')}
                  </AlertDialogAction>
                )}
                {duplicateConflict?.result.conflict.canCreateCopy && (
                  <AlertDialogAction onClick={() => void createSeparateCopy()}>
                    {t('task.add.duplicate.createCopy')}
                  </AlertDialogAction>
                )}
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </AddTaskSessionBridge>
      </FormProvider>
    </AddTaskLayoutProvider>
  )
}

/**
 * Supplies the presentation, the application default folder and the file
 * probe to the tab panels. The probe runs only while the capture layout
 * shows a single http(s)/ftp URL; its answer prefills the file name when the
 * user has not typed one.
 */
function AddTaskSessionBridge({
  presentation,
  getAppDefaultSaveDir,
  children,
}: {
  presentation: AddTaskPresentation
  getAppDefaultSaveDir: () => string
  children: ReactNode
}) {
  const form = useFormContext<AddTaskFormValues>()
  const tab = useWatch<AddTaskFormValues, 'tab'>({ name: 'tab' })
  const urls = useWatch<AddTaskFormValues, 'urls'>({ name: 'urls' })
  const fileUrl =
    presentation.intent === 'capture' && tab === 'links'
      ? singleFileUrl(urls)
      : null
  const autoFilename = useRef<string | null>(null)

  const getHeaders = useCallback((): ProbeHeaders => {
    const values = form.getValues()
    return values.tab === 'links'
      ? {
          referer: values.referer,
          userAgent: values.userAgent,
          cookie: values.cookie,
        }
      : {}
  }, [form])

  const onProbeResult = useCallback(
    ({ filename }: UrlProbeResult) => {
      if (!filename || form.getFieldState('filename').isDirty) return
      const current = form.getValues('filename' as never) as unknown
      // Replace only what no one typed: nothing, or an earlier probe's name.
      if (current && current !== autoFilename.current) return
      autoFilename.current = filename
      form.setValue('filename' as never, filename as never, {
        shouldDirty: false,
        shouldValidate: false,
      })
    },
    [form]
  )

  const probe = useUrlProbe({
    url: fileUrl,
    getHeaders,
    onResult: onProbeResult,
  })
  const value = useMemo(
    () => ({ presentation, getAppDefaultSaveDir, probe }),
    [presentation, getAppDefaultSaveDir, probe]
  )
  return (
    <AddTaskSessionProvider value={value}>{children}</AddTaskSessionProvider>
  )
}

function TabsSection({
  onTorrentFilesLoaded,
}: {
  onTorrentFilesLoaded: (files: ParsedTorrentFile[]) => void
}) {
  const { t } = useTranslation()
  const { setValue } = useFormContext<AddTaskFormValues>()
  const tab = useWatch<AddTaskFormValues, 'tab'>({ name: 'tab' })
  const { capture } = useCaptureLayout()
  return (
    <Tabs
      value={tab ?? 'links'}
      onValueChange={(v) =>
        setValue('tab' as never, v as never, { shouldDirty: true })
      }
      className="flex min-h-0 flex-1 flex-col"
    >
      {!capture && (
        <TabsList className="shrink-0 bg-tab-background">
          <TabsTrigger value="links">{t('task.add.links')}</TabsTrigger>
          <TabsTrigger value="torrent">{t('task.add.torrent')}</TabsTrigger>
        </TabsList>
      )}
      <TabsContent
        value="links"
        keepMounted
        className="mt-2 flex min-h-0 min-w-0 flex-1 data-hidden:hidden"
      >
        <LinksTabPanel />
      </TabsContent>
      <TabsContent
        value="torrent"
        keepMounted
        className="mt-2 flex min-h-0 min-w-0 flex-1 data-hidden:hidden"
      >
        <TorrentTabPanel onFilesLoaded={onTorrentFilesLoaded} />
      </TabsContent>
    </Tabs>
  )
}

function FooterActionsBridge({
  onCancel,
  onDownloadAll,
  onSubmit,
  submitting,
  torrentQueue,
}: {
  onCancel: () => void
  onDownloadAll: (action: SubmitAction) => void
  onSubmit: (action: SubmitAction) => void
  submitting: boolean
  torrentQueue: TorrentQueueState | null
}) {
  const tab = useWatch<AddTaskFormValues, 'tab'>({ name: 'tab' })
  const urls = useWatch<AddTaskFormValues, 'urls'>({ name: 'urls' })
  const saveDir = useWatch<AddTaskFormValues, 'saveDir'>({ name: 'saveDir' })
  const selectedFiles = useWatch<AddTaskFormValues, 'selectedFiles'>({
    name: 'selectedFiles',
  })
  const torrentMeta = useWatch<AddTaskFormValues, 'torrentMeta'>({
    name: 'torrentMeta',
  })
  const existingTaskId = useWatch<AddTaskFormValues, 'existingTaskId'>({
    name: 'existingTaskId',
  })

  const hasSaveDir = Boolean((saveDir ?? '').trim())
  const inputLines = tab === 'links' ? parseUrlLines(urls ?? '') : []
  const validLinks = inputLines.filter((line) => line.valid).length
  const canSubmit =
    hasSaveDir &&
    (tab === 'links'
      ? validLinks > 0
      : Boolean(torrentMeta) && (selectedFiles ?? []).length > 0)

  return (
    <FooterActions
      submitting={submitting}
      canSubmit={canSubmit}
      // A magnet whose metadata is already being fetched has a running task
      // that this submit takes over; it cannot be created held.
      canHold={tab !== 'torrent' || !existingTaskId}
      torrentQueue={
        torrentQueue
          ? {
              current: torrentQueue.queuePosition,
              total: torrentQueue.queueTotal,
            }
          : undefined
      }
      onCancel={onCancel}
      onDownloadAll={onDownloadAll}
      onSubmit={onSubmit}
    />
  )
}
