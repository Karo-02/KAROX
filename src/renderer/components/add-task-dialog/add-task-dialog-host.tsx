import { AddTaskForm } from '@renderer/components/add-task/add-task-form'
import {
  type AddTaskPresentation,
  presentationFromParams,
} from '@renderer/components/add-task/add-task-presentation'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { WindowChromeCaptionIcon } from '@renderer/components/window-chrome/window-chrome'
import { MenuConfirmation } from '@renderer/features/application-menu/menu-confirmation'
import { WebDirectoryPickerDialog } from '@renderer/features/web-directory-picker/web-directory-picker-dialog'
import { showMagnetFileSelection } from '@renderer/lib/open-magnet-file-selection'
import { resolveDownloadCapture } from '@renderer/lib/resolve-download-capture'
import { transport } from '@renderer/lib/transport'
import { PlatformServicesProvider } from '@renderer/platform/services'
import {
  __setWebCloseHandler,
  webServices,
} from '@renderer/platform/web-services'
import {
  ADD_TASK_COLLAPSED_HEIGHT,
  ADD_TASK_MAX_HEIGHT,
} from '@shared/constants/add-task'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import {
  magnetFileSelectionPayloadSchema,
  magnetFileSelectionSettledPayloadSchema,
  protocolTorrentFilePayloadSchema,
  setAddTaskModeEventPayloadSchema,
  urlParamsToFormDefaults,
} from '@shared/schemas/add-task'
import {
  type DownloadCaptureRequest,
  downloadCaptureSettledSchema,
  pendingDownloadCapturesSchema,
} from '@shared/schemas/download-capture'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useAdaptiveDialogHeight } from './use-adaptive-dialog-height'
import { useAddTaskDialogStore } from './use-add-task-dialog-store'
import { usePendingMagnetSelection } from './use-pending-magnet-selection'

/** Form values and presentation for a browser capture awaiting a decision. */
function captureToOpenArgs(request: DownloadCaptureRequest): {
  prefill: ReturnType<typeof urlParamsToFormDefaults>
  presentation: AddTaskPresentation
} {
  return {
    prefill: {
      tab: 'links',
      urls: request.url,
      saveDir: request.saveDir,
      queueId: request.queueId,
      ...(request.suggestedName ? { filename: request.suggestedName } : {}),
      ...(request.referer ? { referer: request.referer } : {}),
    },
    presentation: {
      intent: 'capture',
      captureId: request.captureId,
      source: 'browser',
      ...(request.sizeBytes === null ? {} : { sizeBytes: request.sizeBytes }),
    },
  }
}

export function AddTaskDialogHost() {
  const { t } = useTranslation()
  const open = useAddTaskDialogStore((s) => s.open)
  const revision = useAddTaskDialogStore((s) => s.revision)
  const torrentFiles = useAddTaskDialogStore((s) => s.torrentFiles)
  const [draft, setDraft] = useState({ dirty: false, busy: false })
  const [discard, setDiscard] = useState(false)
  const onDraftStateChange = useCallback(
    (dirty: boolean, busy: boolean) => setDraft({ dirty, busy }),
    []
  )
  const prefill = useAddTaskDialogStore((s) => s.prefill)
  const presentation = useAddTaskDialogStore((s) => s.presentation)
  const openWith = useAddTaskDialogStore((s) => s.openWith)
  const close = useAddTaskDialogStore((s) => s.close)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const requestClose = useCallback(() => {
    if (draft.busy) return
    // Dismissing a capture (browser, clipboard or link) is a decision: cancel
    // it, without asking whether to discard a draft that was never the
    // user's own. Only a browser capture has a pending decision to resolve.
    const { captureId, intent } = useAddTaskDialogStore.getState().presentation
    if (captureId) {
      void resolveDownloadCapture({ captureId, action: 'cancel' }).catch(
        (error) => console.error(error)
      )
      close()
      return
    }
    if (intent === 'capture') {
      close()
      return
    }
    if (draft.dirty) setDiscard(true)
    else close()
  }, [draft, close])
  useEffect(() => {
    if (!open) {
      setDraft({ dirty: false, busy: false })
      setDiscard(false)
    }
  }, [open])
  const navigate = useNavigate()
  const dialogRef = useRef<HTMLDivElement>(null)
  const {
    height: dialogHeight,
    resetHeight: resetDialogHeight,
    scheduleMeasurement: scheduleDialogHeightMeasurement,
  } = useAdaptiveDialogHeight(dialogRef, {
    collapsedHeight: ADD_TASK_COLLAPSED_HEIGHT,
    maxHeight: ADD_TASK_MAX_HEIGHT,
    open,
  })
  const onAdvancedOpenChange = useCallback(
    (expanded: boolean) => {
      if (expanded) scheduleDialogHeightMeasurement()
      else resetDialogHeight()
    },
    [resetDialogHeight, scheduleDialogHeightMeasurement]
  )

  // Web mirror of AddTaskWindow's electron behavior: after a successful
  // submit, close the dialog and route the main view to /downloads so
  // the user lands on the list with the new task visible.
  //
  // Guard against the cancelled-submit race: CreateTask is in-flight for
  // ~300-500ms, and the user can close the dialog (Esc / outside-click)
  // during that window. If they did, the store is already closed —
  // navigating would yank them off whatever route they switched to.
  const onSubmitSuccess = useCallback(
    (taskId: string) => {
      const current = useAddTaskDialogStore.getState()
      if (!current.open || current.revision !== revision) return
      close()
      navigate(`/downloads/all?task=${encodeURIComponent(taskId)}`)
    },
    [close, navigate, revision]
  )

  usePendingMagnetSelection(onSubmitSuccess)

  // Browser captures wait here, oldest first, until the dialog is free. An
  // open dialog is never replaced: the user may be typing in it.
  const waitingCaptures = useRef<DownloadCaptureRequest[]>([])
  // Captures that are waiting or on screen and not yet settled.
  const knownCaptures = useRef(new Set<string>())

  const presentNextCapture = useCallback(() => {
    const store = useAddTaskDialogStore.getState()
    if (store.open) return
    const next = waitingCaptures.current.shift()
    if (!next) return
    const { prefill: capturePrefill, presentation: capturePresentation } =
      captureToOpenArgs(next)
    store.openWith(capturePrefill, undefined, capturePresentation)
  }, [])

  const enqueueCaptures = useCallback(
    (requests: readonly DownloadCaptureRequest[]) => {
      for (const request of requests) {
        if (knownCaptures.current.has(request.captureId)) continue
        knownCaptures.current.add(request.captureId)
        waitingCaptures.current.push(request)
      }
      waitingCaptures.current.sort((a, b) => a.createdAt - b.createdAt)
      presentNextCapture()
    },
    [presentNextCapture]
  )

  // Replace what this window knows with the host's list: pick up captures
  // whose event was missed, and forget ones settled while disconnected.
  const syncPendingCaptures = useCallback(async () => {
    let pending: DownloadCaptureRequest[]
    try {
      const parsed = pendingDownloadCapturesSchema.safeParse(
        await transport.invoke(Queries.ListPendingDownloadCaptures)
      )
      if (!parsed.success) return
      pending = parsed.data
    } catch {
      return
    }
    const ids = new Set(pending.map((request) => request.captureId))
    const shown = useAddTaskDialogStore.getState()
    waitingCaptures.current = waitingCaptures.current.filter((request) =>
      ids.has(request.captureId)
    )
    knownCaptures.current = new Set(
      [...knownCaptures.current].filter(
        (id) => ids.has(id) || id === shown.presentation.captureId
      )
    )
    if (
      shown.open &&
      shown.presentation.captureId &&
      !ids.has(shown.presentation.captureId) &&
      !draftRef.current.busy
    ) {
      knownCaptures.current.delete(shown.presentation.captureId)
      shown.close()
    }
    enqueueCaptures(pending)
  }, [enqueueCaptures])

  useEffect(() => {
    if (open) return
    presentNextCapture()
    void syncPendingCaptures()
  }, [open, presentNextCapture, syncPendingCaptures])

  useEffect(
    () =>
      transport.onConnectionChange?.((event) => {
        if (event.state === 'connected') void syncPendingCaptures()
      }),
    [syncPendingCaptures]
  )

  // Register the web close handler so webServices.closeHost() works.
  useEffect(() => {
    __setWebCloseHandler(requestClose)
    return () => __setWebCloseHandler(null)
  }, [requestClose])

  // Global event subscription — even when Dialog is closed.
  useEffect(() => {
    const onMagnet = (...args: unknown[]) => {
      const p = magnetFileSelectionPayloadSchema.safeParse(args[0])
      if (!p.success) return
      // The snapshot recovery hook offers this task after the current form
      // closes. Never overwrite user input or an in-flight submission.
      if (useAddTaskDialogStore.getState().open) return
      showMagnetFileSelection(p.data)
    }
    const onSelectionSettled = (...args: unknown[]) => {
      const parsed = magnetFileSelectionSettledPayloadSchema.safeParse(args[0])
      const current = useAddTaskDialogStore.getState()
      if (
        !parsed.success ||
        !current.open ||
        current.prefill?.tab !== 'torrent' ||
        current.prefill.existingTaskId !== parsed.data.taskId
      )
        return
      current.close()
    }
    const onProtocol = (...args: unknown[]) => {
      const p = protocolTorrentFilePayloadSchema.safeParse(args[0])
      if (!p.success) return
      openWith({
        tab: 'torrent',
        source: 'file',
        base64: p.data.payload.dataBase64,
        torrentMeta: p.data.meta,
        selectedFiles: p.data.meta.files.map((f) => f.index),
      })
    }
    const onSetMode = (...args: unknown[]) => {
      const p = setAddTaskModeEventPayloadSchema.safeParse(args[0])
      if (!p.success) return
      openWith(
        urlParamsToFormDefaults(p.data),
        undefined,
        presentationFromParams(p.data)
      )
    }
    const onCaptureRequested = (...args: unknown[]) => {
      const parsed = pendingDownloadCapturesSchema.element.safeParse(args[0])
      if (parsed.success) enqueueCaptures([parsed.data])
    }
    const onCaptureSettled = (...args: unknown[]) => {
      const parsed = downloadCaptureSettledSchema.safeParse(args[0])
      if (!parsed.success) return
      const { captureId, outcome } = parsed.data
      knownCaptures.current.delete(captureId)
      waitingCaptures.current = waitingCaptures.current.filter(
        (request) => request.captureId !== captureId
      )
      const shown = useAddTaskDialogStore.getState()
      // A decision this dialog is sending settles the capture too; the form
      // finishes that itself.
      if (
        !shown.open ||
        shown.presentation.captureId !== captureId ||
        draftRef.current.busy
      )
        return
      if (outcome === 'expired' || outcome === 'cancelled') {
        webServices.notify('info', `task.add.capture.settled.${outcome}`)
      }
      shown.close()
    }

    transport.on(Events.MagnetFileSelection, onMagnet)
    transport.on(Events.MagnetFileSelectionSettled, onSelectionSettled)
    transport.on(Events.ProtocolTorrentFile, onProtocol)
    transport.on(Events.SetAddTaskMode, onSetMode)
    transport.on(Events.DownloadCaptureRequested, onCaptureRequested)
    transport.on(Events.DownloadCaptureSettled, onCaptureSettled)
    return () => {
      transport.off(Events.MagnetFileSelection, onMagnet)
      transport.off(Events.MagnetFileSelectionSettled, onSelectionSettled)
      transport.off(Events.ProtocolTorrentFile, onProtocol)
      transport.off(Events.SetAddTaskMode, onSetMode)
      transport.off(Events.DownloadCaptureRequested, onCaptureRequested)
      transport.off(Events.DownloadCaptureSettled, onCaptureSettled)
    }
  }, [openWith, enqueueCaptures])

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && requestClose()}>
        <DialogContent
          ref={dialogRef}
          showCloseButton={false}
          overlayClassName="transition-opacity duration-150 data-open:animate-none data-closed:animate-none data-starting-style:opacity-0 data-ending-style:opacity-0"
          className="flex w-[calc(100%-2rem)] max-w-[640px] flex-col gap-0 overflow-hidden p-0 transition-[height] duration-200 ease-out motion-reduce:transition-none sm:max-w-[640px]"
          style={{
            height: dialogHeight,
            maxHeight: `min(${ADD_TASK_MAX_HEIGHT}px, calc(100vh - 2rem))`,
          }}
        >
          <DialogHeader className="h-10 shrink-0 justify-center px-4 pe-14">
            <DialogTitle className="pt-[14px] text-[13px] font-semibold">
              {presentation.intent === 'capture'
                ? t('task.add.capture.title')
                : t('task.add.title')}
            </DialogTitle>
          </DialogHeader>
          <PlatformServicesProvider services={webServices}>
            <AddTaskForm
              key={revision}
              defaultValues={prefill}
              initialTorrentFiles={torrentFiles}
              onDraftStateChange={onDraftStateChange}
              onSubmitSuccess={onSubmitSuccess}
              onCancel={requestClose}
              onClose={close}
              initialPresentation={presentation}
              onAdvancedOpenChange={onAdvancedOpenChange}
              presentation="dialog"
              subscribeEvents={false}
            />
          </PlatformServicesProvider>
          <DialogClose
            disabled={draft.busy}
            aria-label={t('chrome.close')}
            className="app-no-drag absolute top-3.5 end-3.5 flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-foreground outline-none transition-colors [&>svg]:opacity-65 hover:bg-accent hover:text-accent-foreground hover:[&>svg]:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:[&>svg]:opacity-90 dark:hover:bg-accent/50"
          >
            <WindowChromeCaptionIcon name="close" />
          </DialogClose>
        </DialogContent>
      </Dialog>
      <MenuConfirmation
        request={
          discard
            ? {
                kind: 'discard',
                run: async () => {
                  setDiscard(false)
                  close()
                },
              }
            : null
        }
        close={() => setDiscard(false)}
      />
      <WebDirectoryPickerDialog />
    </>
  )
}
