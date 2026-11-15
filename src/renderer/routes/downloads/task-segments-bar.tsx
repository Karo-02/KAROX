import { cn } from '@renderer/lib/utils'
import { type DownloadTask, TaskStatus } from '@shared/types/task'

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
  const percent =
    task.totalLength > 0
      ? Math.min(
          100,
          Math.max(0, (task.completedLength / task.totalLength) * 100)
        )
      : 0

  const activeConnections = Math.max(
    1,
    task.connections || (isDownloading ? 8 : 0)
  )
  const filledSegments = Math.round((percent / 100) * numSegments)

  return (
    <div
      data-testid="task-segments-bar"
      className={cn('flex flex-col gap-1.5 w-full', className)}
    >
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {percent.toFixed(1)}%
        </span>
        <span>{activeConnections} connections</span>
      </div>

      {/* IDM-style segmented bar */}
      <div
        className="flex gap-1 h-3.5 w-full rounded p-0.5 bg-muted/30 border border-border/50 overflow-hidden"
        role="progressbar"
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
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
                  'flex-1 rounded-xs transition-all duration-300',
                  isFilled
                    ? 'bg-gradient-to-b from-sky-400 to-blue-600 shadow-xs'
                    : isCurrent
                      ? 'bg-sky-500/70 animate-pulse'
                      : 'bg-muted/40'
                )}
              />
            )
          }
        )}
      </div>
    </div>
  )
}
