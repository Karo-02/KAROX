import { CopyButton } from '@renderer/components/desktop-kit/copy-button'
import {
  CloseIcon,
  FolderIcon,
  PauseIcon,
  ResumeIcon,
  StopIcon,
} from '@renderer/components/icons'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { formatBytes, formatSpeed } from '@shared/utils/format-bytes'
import { useTranslation } from 'react-i18next'
import { StatusPill } from './status-pill'
import { TaskSegmentsBar } from './task-segments-bar'

export interface TaskStatusDialogProps {
  task: DownloadTask | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function calculateEta(remainingBytes: number, speed: number): string {
  if (speed <= 0 || remainingBytes <= 0) return '--'
  const seconds = Math.ceil(remainingBytes / speed)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remainingSecs = seconds % 60
  if (minutes < 60) return `${minutes}m ${remainingSecs}s`
  const hours = Math.floor(seconds / 60)
  const remainingMins = minutes % 60
  return `${hours}h ${remainingMins}m`
}

export function TaskStatusDialog({
  task,
  open,
  onOpenChange,
}: TaskStatusDialogProps) {
  const { t } = useTranslation()

  if (!task) return null

  const isDownloading = task.status === TaskStatus.Downloading
  const isPaused = task.status === TaskStatus.Paused
  const isComplete = task.status === TaskStatus.Completed
  const canResume =
    isPaused ||
    task.status === TaskStatus.Queued ||
    task.status === TaskStatus.Error

  const total =
    task.totalBytes ||
    (task as unknown as { totalLength?: number }).totalLength ||
    0
  const downloaded =
    task.downloadedBytes ||
    (task as unknown as { completedLength?: number }).completedLength ||
    0

  const remainingBytes = Math.max(0, total - downloaded)
  const eta = isDownloading
    ? calculateEta(remainingBytes, task.downloadSpeed)
    : '--'
  const speedText =
    isDownloading && task.downloadSpeed > 0
      ? formatSpeed(task.downloadSpeed)
      : '--'

  const handleTogglePause = () => {
    if (isDownloading) {
      void transport.invoke(Commands.PauseTask, task.id)
    } else if (canResume) {
      void transport.invoke(Commands.ResumeTask, task.id)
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

  const handleOpenFile = () => {
    void transport.invoke(Commands.OpenTaskFile, { taskId: task.id })
  }

  const savePath = task.finalPath || task.diskPath || task.saveDir

  return (
    <Dialog modal={true} open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex flex-col gap-0 w-[580px] max-w-[95vw] sm:max-w-[580px]! p-5 border border-border/80 bg-zinc-950 text-foreground shadow-[0_25px_70px_rgba(0,0,0,0.95)] rounded-xl outline-none overflow-hidden isolate"
        overlayClassName="bg-black/75 backdrop-blur-xs"
        dir="ltr"
        data-testid="task-status-dialog"
      >
        <DialogHeader className="gap-2 pb-3 border-b border-border/50 shrink-0">
          <div className="flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Badge
                variant="outline"
                className="text-[10px] px-2 py-0.5 font-bold uppercase tracking-wider shrink-0 bg-secondary/50"
              >
                {task.type}
              </Badge>
              <DialogTitle
                className="text-base font-semibold truncate text-foreground min-w-0 flex-1"
                title={task.name}
              >
                {task.name}
              </DialogTitle>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <StatusPill
                status={task.status}
                task={task}
                waitingLabel="generic"
              />
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => onOpenChange(false)}
                className="text-muted-foreground hover:text-foreground size-7 rounded-md"
                title="Close"
              >
                <CloseIcon className="size-4" />
              </Button>
            </div>
          </div>
          <DialogDescription
            className="text-xs text-muted-foreground/80 truncate font-mono text-left"
            dir="ltr"
            title={task.uris?.[0] || task.name}
          >
            {task.uris?.[0] || task.name}
          </DialogDescription>
        </DialogHeader>

        {/* Live IDM-style Speed Progress Bar */}
        <div className="py-2.5 shrink-0" dir="ltr">
          <TaskSegmentsBar task={task} />
        </div>

        {/* Metrics Grid */}
        <div
          className="grid grid-cols-2 gap-x-6 gap-y-2.5 py-3 text-xs border border-border/60 bg-zinc-900/60 rounded-lg px-4 my-2 shrink-0"
          dir="ltr"
        >
          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.status', 'Status')}:
            </span>
            <span className="font-semibold text-foreground capitalize truncate">
              {task.status}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.speed', 'Transfer Rate')}:
            </span>
            <span className="font-bold text-sky-400 font-mono truncate">
              {speedText}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.fileSize', 'File Size')}:
            </span>
            <span className="font-semibold text-foreground font-mono truncate">
              {formatBytes(total)}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.eta', 'Time Left')}:
            </span>
            <span className="font-semibold text-foreground font-mono truncate">
              {eta}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.downloaded', 'Downloaded')}:
            </span>
            <span className="font-semibold text-emerald-400 font-mono truncate">
              {formatBytes(downloaded)}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 min-w-0">
            <span className="text-muted-foreground shrink-0">
              {t('panel.downloads.inspector.connections', 'Connections')}:
            </span>
            <span className="font-semibold text-foreground font-mono truncate">
              {task.connections || (isDownloading ? 8 : 1)}
            </span>
          </div>

          {savePath && (
            <div className="col-span-2 flex items-center justify-between gap-2 pt-2 border-t border-border/40 min-w-0">
              <span className="text-muted-foreground shrink-0">
                {t('panel.downloads.inspector.saveTo', 'Save To')}:
              </span>
              <div
                className="flex items-center gap-1.5 min-w-0 flex-1 justify-end"
                dir="ltr"
              >
                <span
                  className="truncate text-foreground/90 font-mono text-[11px] max-w-[380px]"
                  title={savePath}
                >
                  {savePath}
                </span>
                <CopyButton
                  content={savePath}
                  className="size-4 shrink-0 text-muted-foreground hover:text-foreground"
                />
              </div>
            </div>
          )}
        </div>

        {/* Action Controls (IDM-style) */}
        <DialogFooter
          className="flex items-center justify-between pt-3 gap-2 shrink-0 sm:justify-between"
          dir="ltr"
        >
          <div className="flex items-center gap-2">
            {(isDownloading || canResume) && (
              <Button
                variant={isDownloading ? 'outline' : 'default'}
                size="sm"
                onClick={handleTogglePause}
                className="gap-1.5"
              >
                {isDownloading ? (
                  <>
                    <PauseIcon className="size-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <ResumeIcon className="size-3.5" />
                    <span>Resume</span>
                  </>
                )}
              </Button>
            )}

            {!isComplete && (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleCancel}
                className="gap-1.5"
              >
                <StopIcon className="size-3.5" />
                <span>Cancel</span>
              </Button>
            )}

            {isComplete && (
              <Button
                variant="default"
                size="sm"
                onClick={handleOpenFile}
                className="gap-1.5"
              >
                <span>Open File</span>
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenFolder}
              className="gap-1.5"
            >
              <FolderIcon className="size-3.5" />
              <span>Open Folder</span>
            </Button>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="px-5"
          >
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
