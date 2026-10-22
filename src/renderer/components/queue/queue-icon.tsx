import {
  type MotrixIcon,
  type MotrixIconProps,
  QueueArchiveIcon,
  QueueDefaultIcon,
  QueueLimitedIcon,
  QueueNightIcon,
  QueuePeriodicIcon,
  QueuePriorityIcon,
  QueueScheduledIcon,
} from '@renderer/components/icons'
import type { QueueIcon as QueueIconName } from '@shared/schemas/download-queue'

const QUEUE_ICON_COMPONENTS: Record<QueueIconName, MotrixIcon> = {
  default: QueueDefaultIcon,
  scheduled: QueueScheduledIcon,
  periodic: QueuePeriodicIcon,
  night: QueueNightIcon,
  limited: QueueLimitedIcon,
  priority: QueuePriorityIcon,
  archive: QueueArchiveIcon,
}

export type QueueGlyphProps = MotrixIconProps & {
  /** The queue's configured icon; unknown values render the default glyph. */
  icon: QueueIconName | string
}

/**
 * Renders the semantic icon for a queue's `config.icon`. Decorative unless a
 * `title` or `aria-label` is passed, like every icon from the icon barrel.
 */
export function QueueGlyph({ icon, ...props }: QueueGlyphProps) {
  const Icon = QUEUE_ICON_COMPONENTS[icon as QueueIconName] ?? QueueDefaultIcon
  return <Icon {...props} />
}
