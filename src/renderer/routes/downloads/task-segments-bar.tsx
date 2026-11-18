import { cn } from '@renderer/lib/utils'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { formatBytes } from '@shared/utils/format-bytes'

export interface TaskSegmentsBarProps {
  task: DownloadTask
  className?: string
  numSegments?: number
}

export function TaskSegmentsBar({
  task,
  className,
  numSegments = 16,
}: TaskSegmentsBarProps) {
  const isDownloading = task.status === TaskStatus.Downloading
  const total =
    task.totalBytes ||
    (task as unknown as { totalLength?: number }).totalLength ||
    0
  const downloaded =
    task.downloadedBytes ||
    (task as unknown as { completedLength?: number }).completedLength ||
    0

  const percent =
    total > 0 ? Math.min(100, Math.max(0, (downloaded / total) * 100)) : 0

  const activeConnections = Math.max(
    1,
    task.connections || (isDownloading ? 8 : 1)
  )
  const filledSegments = Math.round((percent / 100) * numSegments)

  return (
    <div
      data-testid="task-segments-bar"
      dir="ltr"
      className={cn('flex flex-col gap-2 w-full select-none', className)}
    >
      {/* Top info: Percent & Size */}
      <div className="flex items-baseline justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold text-foreground font-mono">
            {percent.toFixed(1)}%
          </span>
          {isDownloading && (
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
          )}
        </div>
        <div className="text-muted-foreground font-mono text-[11px]">
          <span className="text-foreground font-semibold">
            {formatBytes(downloaded)}
          </span>
          <span className="mx-1 text-muted-foreground/60">/</span>
          <span>{formatBytes(total)}</span>
        </div>
      </div>

      {/* Main continuous progress bar (IDM-style high speed wave) */}
      <div
        className="h-6 w-full rounded-md bg-zinc-950/90 border border-border/80 p-0.5 overflow-hidden shadow-inner relative flex items-center"
        role="progressbar"
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn(
            'h-full rounded-[4px] transition-[width] duration-300 relative overflow-hidden flex items-center justify-end pe-2',
            percent > 0
              ? 'bg-gradient-to-r from-emerald-600 via-teal-500 to-cyan-400 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
              : 'w-0'
          )}
          style={{ width: `${Math.max(percent > 0 ? 1 : 0, percent)}%` }}
        >
          {/* Active speed wave overlay */}
          {isDownloading && (
            <div className="absolute inset-0 karox-speed-wave pointer-events-none" />
          )}
        </div>
      </div>

      {/* IDM-style connection thread segments */}
      <div className="flex flex-col gap-1 pt-0.5">
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Connection Threads ({activeConnections})</span>
          <span>{Math.round(percent)}%</span>
        </div>
        <div className="flex gap-1 h-2 w-full rounded p-[1px] bg-zinc-950/60 border border-border/40 overflow-hidden">
          {Array.from({ length: numSegments }, (_, i) => `seg-${i}`).map(
            (segId, index) => {
              const isFilled = index < filledSegments
              const isCurrent =
                isDownloading &&
                index === filledSegments &&
                filledSegments < numSegments

              return (
                <div
                  key={segId}
                  className={cn(
                    'flex-1 rounded-[2px] transition-all duration-200',
                    isFilled
                      ? 'bg-gradient-to-b from-teal-400 to-emerald-600 shadow-xs'
                      : isCurrent
                        ? 'bg-cyan-400/80 animate-pulse'
                        : 'bg-muted/20'
                  )}
                />
              )
            }
          )}
        </div>
      </div>
    </div>
  )
}
