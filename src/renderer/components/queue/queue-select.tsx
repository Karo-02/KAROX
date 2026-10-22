import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/components/ui/select'
import { getQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { cn } from '@renderer/lib/utils'
import {
  DEFAULT_QUEUE_CONFIG,
  type DownloadQueueView,
  MAIN_QUEUE_ID,
} from '@shared/schemas/download-queue'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { QueueGlyph } from './queue-icon'

export interface QueueSelectProps {
  /** Queue id. Unknown or missing ids are shown as the Main queue. */
  value: string | null | undefined
  onValueChange: (queueId: string) => void
  disabled?: boolean
  id?: string
  /** Form field name and blur handler, so `Controller` fields spread in. */
  name?: string
  onBlur?: () => void
  className?: string
  size?: 'sm' | 'default'
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-invalid'?: boolean
}

type QueueOption = Pick<DownloadQueueView, 'id' | 'config'>

/** Shown until the host reports queues, and when it cannot. */
const FALLBACK_OPTIONS: readonly QueueOption[] = [
  { id: MAIN_QUEUE_ID, config: DEFAULT_QUEUE_CONFIG },
]

/**
 * Queue picker with the queue's icon and localized name. Works as a plain
 * controlled input and as the body of a react-hook-form `Controller` field.
 */
export function QueueSelect({
  value,
  onValueChange,
  disabled,
  id,
  name,
  onBlur,
  className,
  size,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
}: QueueSelectProps) {
  const { t } = useTranslation()
  const { queues } = useQueues()

  const options = queues.length > 0 ? queues : FALLBACK_OPTIONS
  const byId = useMemo(
    () => new Map(options.map((option) => [option.id, option])),
    [options]
  )
  const selectedId = value && byId.has(value) ? value : MAIN_QUEUE_ID
  const items = useMemo(
    () =>
      options.map((option) => ({
        value: option.id,
        label: getQueueDisplayName(option, t),
      })),
    [options, t]
  )

  const renderOption = (option: QueueOption) => (
    <>
      <QueueGlyph icon={option.config.icon} />
      <span className="truncate">{getQueueDisplayName(option, t)}</span>
    </>
  )

  return (
    <Select
      items={items}
      value={selectedId}
      disabled={disabled}
      name={name}
      onValueChange={(next) => {
        if (typeof next === 'string') onValueChange(next)
      }}
    >
      <SelectTrigger
        id={id}
        size={size}
        onBlur={onBlur}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={ariaInvalid}
        className={cn('min-w-40 max-w-full', className)}
      >
        <SelectValue>
          {(current: string | null) => {
            const option = byId.get(current ?? selectedId)
            return option ? renderOption(option) : null
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {renderOption(option)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
