import '@renderer/lib/i18n'
import { QUEUE_ICONS } from '@shared/schemas/download-queue'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { QueueGlyph } from './queue-icon'

describe('QueueGlyph', () => {
  it.each(QUEUE_ICONS)('renders a distinct semantic icon for %s', (icon) => {
    const { container } = render(<QueueGlyph icon={icon} />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('data-icon')).toBe(`queue-${icon}`)
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })

  it('falls back to the default glyph for an unknown icon', () => {
    const { container } = render(<QueueGlyph icon="from-the-future" />)
    expect(container.querySelector('svg')?.getAttribute('data-icon')).toBe(
      'queue-default'
    )
  })

  it('forwards size, class and an accessible title', () => {
    const { container, getByRole } = render(
      <QueueGlyph
        icon="night"
        size={20}
        className="text-primary"
        title="Night"
      />
    )
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('20')
    expect(svg?.classList.contains('text-primary')).toBe(true)
    expect(getByRole('img', { name: 'Night' })).toBeTruthy()
  })
})
