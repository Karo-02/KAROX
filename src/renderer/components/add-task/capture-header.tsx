import { CaptureIcon } from '@renderer/components/icons'
import { useByteFormat } from '@renderer/hooks/use-byte-format'
import type { UrlProbeState } from '@renderer/hooks/use-url-probe'
import type { AddTaskSource } from '@shared/schemas/add-task'
import { useTranslation } from 'react-i18next'

interface CaptureHeaderProps {
  source?: AddTaskSource
  probe: UrlProbeState
  /** Size reported by the producer; shown until the probe answers. */
  knownSizeBytes?: number
  /** Whether the draft has a single file URL, so a size is meaningful. */
  showSize: boolean
}

/** Where a captured link came from, and how big the file is. */
export function CaptureHeader({
  source,
  probe,
  knownSizeBytes,
  showSize,
}: CaptureHeaderProps) {
  const { t } = useTranslation()
  const { formatBytes } = useByteFormat()

  let size: string
  if (probe.status === 'done' && probe.sizeBytes !== null) {
    size = formatBytes(probe.sizeBytes)
  } else if (knownSizeBytes !== undefined) {
    size = formatBytes(knownSizeBytes)
  } else if (probe.status === 'done') {
    size = t('task.add.capture.sizeUnknown')
  } else {
    size = t('task.add.capture.probing')
  }

  return (
    <div
      data-slot="capture-header"
      className="flex min-w-0 items-center justify-between gap-3 text-xs text-muted-foreground"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <CaptureIcon className="size-3.5 shrink-0" aria-hidden="true" />
        {source && source !== 'user' ? (
          <span className="truncate">
            {t(`task.add.capture.source.${source}`)}
          </span>
        ) : null}
      </span>
      {showSize ? (
        <span
          className="shrink-0 tabular-nums"
          data-probe-status={probe.status}
          aria-live="polite"
        >
          <span>{t('task.add.capture.size')}</span>
          {': '}
          <span className="text-foreground">{size}</span>
        </span>
      ) : null}
    </div>
  )
}
