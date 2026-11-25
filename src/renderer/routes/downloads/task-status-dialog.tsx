import { KaroxIcon } from '@renderer/components/karox/karox-icon'
import { computeLaneProgress } from '@renderer/components/karox/segmented-bar'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import {
  useQueueDisplayName,
  useQueueEntry,
  useQueueView,
} from '@renderer/hooks/use-queues'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { Commands } from '@shared/protocol/commands'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { formatBytes, formatSpeed } from '@shared/utils/format-bytes'
import { useState } from 'react'

export interface TaskStatusDialogProps {
  task: DownloadTask | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function calculateEta(remainingBytes: number, speed: number): string {
  if (speed <= 0 || remainingBytes <= 0) return '–'
  const seconds = Math.ceil(remainingBytes / speed)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const remSecs = seconds % 60
  if (minutes < 60) return `${minutes} min ${remSecs} s`
  const hours = Math.floor(minutes / 60)
  const remMins = minutes % 60
  return `${hours} h ${remMins} min`
}

function hashSeed(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0
  }
  return Math.abs(h % 97) + 1
}

export function TaskStatusDialog({
  task,
  open,
  onOpenChange,
}: TaskStatusDialogProps) {
  const [openFolderWhenDone, setOpenFolderWhenDone] = useState(false)
  const [shutdownWhenDone, setShutdownWhenDone] = useState(false)
  const [copied, setCopied] = useState(false)

  const entry = useQueueEntry(task?.id ?? '')
  const queue = useQueueView(entry?.queueId)
  const displayName = useQueueDisplayName()

  if (!task) return null

  const isDownloading = task.status === TaskStatus.Downloading
  const isPaused = task.status === TaskStatus.Paused
  const isComplete = task.status === TaskStatus.Completed
  const isError = task.status === TaskStatus.Error
  const isWaiting =
    (entry?.state === 'waiting' && isPaused) ||
    task.status === TaskStatus.Queued
  const canResume = isPaused || task.status === TaskStatus.Queued || isError

  const total =
    task.totalBytes ||
    (task as unknown as { totalLength?: number }).totalLength ||
    0
  const downloaded =
    task.downloadedBytes ||
    (task as unknown as { completedLength?: number }).completedLength ||
    0

  const percent = isComplete
    ? 100
    : total > 0
      ? Math.min(100, Math.max(0, (downloaded / total) * 100))
      : 0

  const remainingBytes = Math.max(0, total - downloaded)
  const eta = isDownloading
    ? calculateEta(remainingBytes, task.downloadSpeed)
    : '–'
  const speedText =
    isDownloading && task.downloadSpeed > 0
      ? formatSpeed(task.downloadSpeed)
      : '–'

  const connections = Math.max(1, task.connections || (isDownloading ? 8 : 1))
  const lanes = computeLaneProgress(percent, 8, hashSeed(task.id)).map(
    (val, n) => ({ id: `lane-${n}`, val })
  )
  const savePath = task.finalPath || task.diskPath || task.saveDir
  const queueName = queue ? displayName(queue) : 'Main queue'

  const tagClass = isDownloading
    ? 'kx-t-run'
    : isComplete
      ? 'kx-t-done'
      : isError
        ? 'kx-t-error'
        : isWaiting
          ? 'kx-t-queued'
          : ''

  const tagText = isDownloading
    ? 'Downloading'
    : isComplete
      ? 'Complete'
      : isError
        ? 'Failed'
        : isWaiting
          ? `Waiting in ${queueName}`
          : 'Paused'

  const statusDetail = isDownloading
    ? 'Receiving data'
    : isComplete
      ? 'Finished'
      : isError
        ? task.errorMessage || 'Download failed'
        : isWaiting
          ? 'Waiting for its turn'
          : 'Paused'

  const handleTogglePause = () => {
    if (isDownloading) {
      void transport.invoke(Commands.PauseTask, task.id)
    } else if (canResume) {
      void transport.invoke(Commands.ResumeTask, task.id)
    } else if (isComplete) {
      void transport.invoke(Commands.OpenTaskFile, { taskId: task.id })
    }
  }

  const handleCancel = () => {
    void transport.invoke(Commands.RemoveTask, {
      taskId: task.id,
      deleteWithFiles: false,
    })
    onOpenChange(false)
  }

  const handleOpenFolder = () => {
    void transport.invoke(Commands.RevealInFolder, { taskId: task.id })
  }

  const handleCopyPath = () => {
    if (!savePath) return
    void navigator.clipboard?.writeText(savePath)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Dialog modal={true} open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        dir="ltr"
        data-testid="task-status-dialog"
        className={cn(
          'flex w-[640px] max-w-[95vw] sm:max-w-[640px]! flex-col gap-0 overflow-hidden rounded-[16px] border-0 p-0 outline-none isolate',
          isComplete ? 'kx-done' : !isDownloading && 'kx-paused'
        )}
        style={{
          background: 'var(--kx-panel)',
          color: 'var(--kx-text)',
          boxShadow: 'var(--kx-shadow), var(--kx-hi)',
          fontFamily: 'var(--kx-sans)',
          fontSize: 13,
        }}
        overlayClassName="bg-black/60 backdrop-blur-[2px]"
      >
        {/* Top Row: Protocol Tag, File Name, Status Tag, Close */}
        <div className="flex items-center gap-2.5 px-5 pt-4 pe-2.5">
          <span className="kx-tag kx-mono" style={{ fontWeight: 500 }}>
            {task.type.toUpperCase()}
          </span>
          <DialogTitle
            className="min-w-0 flex-1 truncate text-[15px] font-bold"
            style={{ color: 'var(--kx-text)' }}
            title={task.name}
          >
            {task.name}
          </DialogTitle>
          <span className={cn('kx-tag kx-dot', tagClass)}>{tagText}</span>
          <button
            type="button"
            className="kx-ib"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
          >
            <KaroxIcon name="x" size={16} />
          </button>
        </div>

        {/* Source URL */}
        <DialogDescription
          className="kx-mono truncate px-5 pt-1 text-left"
          style={{ color: 'var(--kx-muted)' }}
          title={task.uris?.[0] || task.name}
        >
          {task.uris?.[0] || task.name}
        </DialogDescription>

        {/* Body */}
        <div className="flex flex-col gap-4 px-5 py-[18px]">
          {/* Big Percentage + Bytes + Live Speed */}
          <div className="flex items-baseline gap-3">
            <b
              className="kx-num text-[30px] font-bold"
              style={{ letterSpacing: '-0.02em', lineHeight: 1.1 }}
            >
              {Math.round(percent)}%
            </b>
            <span className="kx-num" style={{ color: 'var(--kx-muted)' }}>
              {isComplete
                ? formatBytes(total || downloaded)
                : `${formatBytes(downloaded)} of ${formatBytes(total)}`}
            </span>
            <div className="flex-1" />
            <span className="kx-num font-semibold">
              {isDownloading && task.downloadSpeed > 0 ? speedText : ''}
            </span>
          </div>

          {/* Main 10px Progress Bar */}
          <div
            className="kx-bigbar"
            role="progressbar"
            aria-valuenow={Math.round(percent)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${percent}%` }} />
          </div>

          {/* 8-Lane Vertical Connection Visualizer */}
          <div data-testid="task-segments-bar">
            <div
              className="mb-2 flex justify-between text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              <span>{connections} connections</span>
              <span>Each bar is one part of the file</span>
            </div>
            <div className="kx-lanes">
              {lanes.map((lane) => (
                <div key={lane.id} className="kx-lane">
                  <i style={{ height: `${lane.val}%` }} />
                </div>
              ))}
            </div>
          </div>

          {/* 2-Column Metrics Card */}
          <div className="kx-metrics">
            <div>
              <span>Status</span>
              <span className="truncate">{statusDetail}</span>
            </div>
            <div>
              <span>Transfer rate</span>
              <span>{speedText}</span>
            </div>
            <div>
              <span>File size</span>
              <span>{formatBytes(total)}</span>
            </div>
            <div>
              <span>Time left</span>
              <span>{eta}</span>
            </div>
            <div>
              <span>Downloaded</span>
              <span>{formatBytes(downloaded)}</span>
            </div>
            <div>
              <span>Resume</span>
              <span>Supported</span>
            </div>
            {savePath && (
              <div
                style={{
                  gridColumn: 'span 2',
                  borderTop: '1px solid var(--kx-line)',
                  marginTop: 4,
                  paddingTop: 12,
                }}
              >
                <span className="shrink-0">Save to</span>
                <span
                  className="kx-mono flex min-w-0 items-center gap-2 font-medium"
                  title={savePath}
                >
                  <span className="truncate">{savePath}</span>
                  <button
                    type="button"
                    className="kx-ib shrink-0"
                    style={{ width: 28, height: 28 }}
                    aria-label="Copy path"
                    title={copied ? 'Copied' : 'Copy path'}
                    onClick={handleCopyPath}
                  >
                    <KaroxIcon name={copied ? 'okc' : 'copy'} size={14} />
                  </button>
                </span>
              </div>
            )}
          </div>

          {/* Completion Checkboxes */}
          <div className="flex flex-wrap gap-6">
            <label
              className="flex cursor-pointer items-center gap-2.5 text-[13px]"
              style={{ color: 'var(--kx-text2)' }}
            >
              <input
                type="checkbox"
                checked={openFolderWhenDone}
                onChange={(e) => setOpenFolderWhenDone(e.target.checked)}
                style={{
                  accentColor: 'var(--kx-accent)',
                  width: 16,
                  height: 16,
                  margin: 0,
                }}
              />
              Open the folder when done
            </label>
            <label
              className="flex cursor-pointer items-center gap-2.5 text-[13px]"
              style={{ color: 'var(--kx-text2)' }}
            >
              <input
                type="checkbox"
                checked={shutdownWhenDone}
                onChange={(e) => setShutdownWhenDone(e.target.checked)}
                style={{
                  accentColor: 'var(--kx-accent)',
                  width: 16,
                  height: 16,
                  margin: 0,
                }}
              />
              Shut down the PC when done
            </label>
          </div>
        </div>

        {/* Footer Controls */}
        <div
          className="flex items-center gap-2 px-5 py-3.5"
          style={{ borderTop: '1px solid var(--kx-line)' }}
        >
          <button type="button" className="kx-btn" onClick={handleTogglePause}>
            <KaroxIcon
              name={isDownloading ? 'pause' : isComplete ? 'folder' : 'play'}
              size={16}
            />
            <span>
              {isDownloading
                ? 'Pause'
                : isComplete
                  ? 'Open file'
                  : isWaiting
                    ? 'Start now'
                    : 'Resume'}
            </span>
          </button>

          {!isComplete && (
            <button
              type="button"
              className="kx-btn kx-d"
              onClick={handleCancel}
            >
              <KaroxIcon name="stop" size={16} />
              Cancel
            </button>
          )}

          <button type="button" className="kx-btn" onClick={handleOpenFolder}>
            <KaroxIcon name="folder" size={16} />
            Open folder
          </button>

          <div className="flex-1" />

          <button
            type="button"
            className="kx-btn kx-p"
            style={{ minWidth: 80 }}
            onClick={() => onOpenChange(false)}
          >
            OK
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
