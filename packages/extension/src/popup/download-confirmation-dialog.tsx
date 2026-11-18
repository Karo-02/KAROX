import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TaskOptionsFields } from '@/popup/task-options-fields'
import { type Browser, extensionBrowser as browser } from '@/shared/browser'
import {
  CONFIRMATION_PORT,
  type ConfirmationDecision,
  type DownloadConfirmation,
} from '@/shared/download-confirmation'
import { DOWNLOAD_ERROR, type DownloadErrorReason } from '@/shared/integration'
import { supportsBrowserDownload } from '@/shared/platform-capabilities'
import { isMagnetUrl } from '@/shared/takeover'
import { taskOptionsSchema } from '@/shared/task-options'

export function DownloadConfirmationDialog() {
  const [draft, setDraft] = useState<DownloadConfirmation | null>(null)
  const portRef = useRef<Browser.runtime.Port | null>(null)
  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setInterval> | undefined
    let port: Browser.runtime.Port | undefined
    void (async () => {
      const window = await browser.windows.getCurrent()
      if (disposed || window.id === undefined) return
      port = browser.runtime.connect({ name: CONFIRMATION_PORT })
      portRef.current = port
      port.onMessage.addListener(
        (message: { draft?: DownloadConfirmation | null }) => {
          if (!disposed && 'draft' in message) setDraft(message.draft ?? null)
        }
      )
      port.onDisconnect.addListener(() => {
        if (!disposed) setDraft(null)
      })
      port.postMessage({ windowId: window.id })
      // Traffic, rather than merely holding a port, keeps the MV3 worker alive.
      timer = setInterval(() => {
        try {
          port?.postMessage({ heartbeat: true })
        } catch {
          /* Closed view. */
        }
      }, 20_000)
    })().catch(() => {})
    return () => {
      disposed = true
      clearInterval(timer)
      portRef.current = null
      port?.disconnect()
    }
  }, [])
  if (!draft) return null
  return (
    <ConfirmationForm
      key={draft.id}
      draft={draft}
      onDismiss={() => setDraft(null)}
      onDecide={(decision) => {
        try {
          portRef.current?.postMessage({ id: draft.id, decision })
        } catch {
          setDraft(null)
        }
      }}
    />
  )
}

function ConfirmationForm({
  draft,
  onDecide,
  onDismiss,
}: {
  draft: DownloadConfirmation
  onDecide: (decision: ConfirmationDecision) => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  const [options, setOptions] = useState(draft.options)
  const [invalid, setInvalid] = useState(false)
  const [submittedDraft, setSubmittedDraft] =
    useState<DownloadConfirmation | null>(null)
  const [remaining, setRemaining] = useState(
    Math.ceil((draft.expiresAt - Date.now()) / 1000)
  )
  const [showQueueModal, setShowQueueModal] = useState(false)
  const [selectedQueueId, setSelectedQueueId] = useState('main')
  const [alwaysUseQueue, setAlwaysUseQueue] = useState(false)

  const doSubmitQueue = (qId: string) => {
    const parsed = taskOptionsSchema.safeParse(options)
    setInvalid(!parsed.success)
    if (!parsed.success || disabled) return
    setSubmittedDraft(draft)
    onDecide({
      action: 'submit',
      options: {
        ...parsed.data,
        start: false,
        queueId: qId,
      },
    })
  }

  const handleQueueClick = () => {
    const savedAlways =
      localStorage.getItem('karox:extension:always-use-queue') === 'true'
    const savedQueue =
      localStorage.getItem('karox:extension:preferred-queue-id') || 'main'
    if (savedAlways) {
      doSubmitQueue(savedQueue)
      return
    }
    setSelectedQueueId(savedQueue)
    setShowQueueModal(true)
  }

  useEffect(() => {
    const update = () =>
      setRemaining(
        Math.max(0, Math.ceil((draft.expiresAt - Date.now()) / 1000))
      )
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [draft.expiresAt])
  const sending = submittedDraft === draft || draft.phase === 'submitting'
  const disabled = sending || draft.phase === 'unknown' || remaining <= 0
  const browserDownloadContinues =
    draft.target.origin === 'auto' && !draft.target.nativeDownloadCancelled
  const browserAllowed =
    !isMagnetUrl(draft.target.url) &&
    (draft.target.origin === 'auto' || supportsBrowserDownload())
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDismiss()
      }}
    >
      <DialogContent
        className="relative flex max-h-[min(560px,calc(100dvh-24px))] w-[calc(100%-24px)] max-w-[376px] flex-col overflow-hidden p-5 sm:max-w-[376px]"
        showCloseButton={false}
      >
        {showQueueModal && (
          <div className="absolute inset-0 z-50 flex flex-col justify-between bg-background p-5">
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-sm font-semibold">
                  {t('popup.confirmDownload.addToQueue', 'Add to Queue')}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(
                    'popup.confirmDownload.selectQueueDesc',
                    'Choose a queue for this download. Tasks remain paused until manually started.'
                  )}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="queue-select" className="text-xs font-medium">
                  {t('popup.confirmDownload.selectQueue', 'Select Queue')}
                </label>
                <select
                  id="queue-select"
                  value={selectedQueueId}
                  onChange={(e) => setSelectedQueueId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-muted/40 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="main">
                    {t('queues.mainQueue', 'Main Queue (Default)')}
                  </option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  checked={alwaysUseQueue}
                  onChange={(e) => setAlwaysUseQueue(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-primary accent-primary focus:ring-primary"
                />
                <span className="select-none text-xs text-muted-foreground">
                  {t(
                    'popup.confirmDownload.alwaysUseQueue',
                    'Always use this queue'
                  )}
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowQueueModal(false)}
              >
                {t('popup.quickAdd.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (alwaysUseQueue) {
                    localStorage.setItem(
                      'karox:extension:always-use-queue',
                      'true'
                    )
                    localStorage.setItem(
                      'karox:extension:preferred-queue-id',
                      selectedQueueId
                    )
                  }
                  setShowQueueModal(false)
                  doSubmitQueue(selectedQueueId)
                }}
              >
                {t('popup.confirmDownload.addToQueue', 'Add to Queue')}
              </Button>
            </div>
          </div>
        )}
        <form
          className="flex min-h-0 min-w-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            const parsed = taskOptionsSchema.safeParse(options)
            setInvalid(!parsed.success)
            if (!parsed.success || disabled) return
            setSubmittedDraft(draft)
            onDecide({
              action: 'submit',
              options: {
                ...parsed.data,
                start: true,
              },
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('options.downloadMode.confirm')}</DialogTitle>
            <DialogDescription className="text-xs/5">
              {t(
                draft.target.origin === 'auto'
                  ? draft.target.nativeDownloadCancelled
                    ? 'popup.confirmDownload.earlyInterceptedDescription'
                    : 'popup.confirmDownload.interceptedDescription'
                  : 'popup.confirmDownload.description'
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-3 -my-1 grid min-h-0 min-w-0 grid-cols-1 gap-4 overflow-x-hidden overflow-y-auto px-3 py-1 scroll-py-1">
            <div className="grid min-w-0 gap-1.5">
              <label htmlFor="confirmation-url" className="text-xs font-medium">
                {t('popup.quickAdd.inputLabel')}
              </label>
              <textarea
                id="confirmation-url"
                dir="ltr"
                readOnly
                rows={3}
                value={draft.target.url}
                className="min-w-0 w-full resize-none rounded-md border bg-muted/30 p-2 text-xs [overflow-wrap:anywhere]"
              />
            </div>
            <TaskOptionsFields
              value={options}
              onChange={(value) => {
                setOptions(value)
                setInvalid(false)
                onDecide({ action: 'edit', options: value })
              }}
              disabled={disabled}
              magnet={isMagnetUrl(draft.target.url)}
              browserCookies
            />
          </div>
          {invalid && (
            <p role="alert" className="shrink-0 text-xs text-destructive">
              {t('popup.taskForm.invalidOptions')}
            </p>
          )}
          {draft.error && (
            <p role="alert" className="shrink-0 text-xs text-destructive">
              {t(confirmationErrorKey(draft.error))}
            </p>
          )}
          {browserAllowed && !browserDownloadContinues && (
            <p
              id="confirmation-browser-hint"
              className="shrink-0 text-xs text-muted-foreground"
            >
              {t('popup.confirmDownload.browserHint')}
            </p>
          )}
          <p className="shrink-0 text-xs text-muted-foreground">
            {sending
              ? t('popup.quickAdd.submitting')
              : t('popup.confirmDownload.expires', { seconds: remaining })}
          </p>
          <DialogFooter className="shrink-0 flex flex-col gap-2 sm:flex-col">
            <Button
              type="submit"
              size="sm"
              disabled={disabled}
              className="h-9 w-full rounded-[10px] bg-[#2E6BEA] text-white shadow-[0_6px_18px_rgba(46,107,234,0.38)] hover:bg-[#3A78F5]"
            >
              {t('popup.confirmDownload.startDownload', 'Start Download')}
            </Button>
            <div
              className={
                browserAllowed ? 'grid w-full grid-cols-2 gap-2' : 'w-full'
              }
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={handleQueueClick}
                className="h-9 w-full rounded-[10px]"
              >
                {t('popup.confirmDownload.addToQueue', 'Add to Queue')}
              </Button>
              {browserAllowed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  className="h-9 w-full rounded-[10px]"
                  aria-describedby={
                    browserDownloadContinues
                      ? undefined
                      : 'confirmation-browser-hint'
                  }
                  onClick={() => {
                    setSubmittedDraft(draft)
                    onDecide({ action: 'browser' })
                  }}
                >
                  {t(
                    browserDownloadContinues
                      ? 'popup.confirmDownload.keepBrowser'
                      : 'popup.confirmDownload.browser'
                  )}
                </Button>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 w-full rounded-[10px]"
              onClick={() => onDecide({ action: 'cancel' })}
            >
              {t(
                sending || draft.phase === 'unknown'
                  ? 'popup.confirmDownload.close'
                  : 'popup.quickAdd.cancel'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function confirmationErrorKey(error: DownloadErrorReason): string {
  switch (error) {
    case DOWNLOAD_ERROR.directoryUnavailable:
      return 'popup.taskForm.directoryUnavailable'
    case DOWNLOAD_ERROR.resultUnknown:
      return 'popup.integration.resultUnknown'
    case DOWNLOAD_ERROR.endpointChanged:
    case DOWNLOAD_ERROR.contextChanged:
      return 'popup.integration.contextChanged'
    case DOWNLOAD_ERROR.pairingRequired:
      return 'popup.integration.pairingRequired'
    case DOWNLOAD_ERROR.connectionFailed:
    case DOWNLOAD_ERROR.preparationTimeout:
      return 'popup.integration.connectionFailed'
    default:
      return 'popup.quickAdd.error.submitFailed'
  }
}
