import { QueueGlyph } from '@renderer/components/queue/queue-icon'
import { cn } from '@renderer/lib/utils'
import { QUEUE_ICONS, type QueueIcon } from '@shared/schemas/download-queue'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

export interface QueueIconPickerProps {
  value: QueueIcon
  onValueChange: (icon: QueueIcon) => void
  disabled?: boolean
  /** Accessible name of the radio group. */
  label?: string
  className?: string
}

/** Radio grid of the selectable queue icons. */
export function QueueIconPicker({
  value,
  onValueChange,
  disabled,
  label,
  className,
}: QueueIconPickerProps) {
  const { t } = useTranslation()
  const groupName = useId()
  return (
    <div
      role="radiogroup"
      aria-label={label ?? t('queues.icon')}
      className={cn('flex flex-wrap gap-1.5', className)}
    >
      {QUEUE_ICONS.map((icon) => {
        const name = t(`queues.icons.${icon}`)
        return (
          <label
            key={icon}
            title={name}
            className={cn(
              'relative inline-flex size-8 cursor-default items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-accent',
              'has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:checked]:text-primary',
              'has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
              disabled && 'pointer-events-none opacity-50'
            )}
          >
            <input
              type="radio"
              name={groupName}
              value={icon}
              checked={value === icon}
              disabled={disabled}
              aria-label={name}
              onChange={() => onValueChange(icon)}
              className="absolute inset-0 cursor-default opacity-0"
            />
            <QueueGlyph icon={icon} className="size-4" aria-hidden="true" />
          </label>
        )
      })}
    </div>
  )
}
