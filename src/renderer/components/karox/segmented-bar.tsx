import { cn } from '@renderer/lib/utils'
import { TaskStatus } from '@shared/types/task'

export type SegmentTone =
  | 'run'
  | 'done'
  | 'seed'
  | 'paused'
  | 'queued'
  | 'error'

export function statusToTone(status: TaskStatus): SegmentTone {
  switch (status) {
    case TaskStatus.Downloading:
    case TaskStatus.FetchingMetadata:
    case TaskStatus.Finalizing:
      return 'run'
    case TaskStatus.Completed:
      return 'done'
    case TaskStatus.Seeding:
      return 'seed'
    case TaskStatus.Paused:
      return 'paused'
    case TaskStatus.Queued:
    case TaskStatus.MetadataReady:
      return 'queued'
    default:
      return 'error'
  }
}

/**
 * Generates deterministic per-connection segment fill levels matching the
 * multi-connection visual bar from the Karox redesign spec.
 */
export function computeLaneProgress(
  percent: number,
  lanes = 8,
  seed = 1
): number[] {
  const clamped = Math.max(0, Math.min(100, percent))
  if (clamped <= 0) return Array.from({ length: lanes }, () => 0)
  if (clamped >= 100) return Array.from({ length: lanes }, () => 100)

  return Array.from({ length: lanes }, (_, i) => {
    const wave = Math.sin((i + 1) * 1.9 + seed * 0.7) * 8
    return Math.max(4, Math.min(99, Math.round(clamped + wave)))
  })
}

export interface SegmentedBarProps {
  percent: number
  tone: SegmentTone
  lanes?: number
  seed?: number
  className?: string
}

export function SegmentedBar({
  percent,
  tone,
  lanes = 8,
  seed = 1,
  className,
}: SegmentedBarProps) {
  const entries = computeLaneProgress(percent, lanes, seed).map((v, n) => ({
    id: `seg-${n}`,
    v,
  }))
  return (
    <span className={cn('kx-seg', `kx-f-${tone}`, className)} dir="ltr">
      {entries.map((item) => (
        <span key={item.id}>
          <i style={{ width: `${item.v}%` }} />
        </span>
      ))}
    </span>
  )
}
