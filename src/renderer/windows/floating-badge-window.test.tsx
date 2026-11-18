import '@testing-library/jest-dom/vitest'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FloatingBadgeWindow } from './floating-badge-window'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  },
}))

describe('FloatingBadgeWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders nothing when count is 0', () => {
    vi.mocked(transport.invoke).mockResolvedValue([])
    const { container } = render(<FloatingBadgeWindow />)
    expect(container.firstChild).toBeNull()
  })

  it('renders link counter and triggers OpenBatchDownload on click', async () => {
    vi.mocked(transport.invoke).mockImplementation((channel) => {
      if (channel === Queries.GetAccumulatedLinks) {
        return Promise.resolve([
          'https://example.com/1.zip',
          'https://example.com/2.zip',
        ])
      }
      return Promise.resolve()
    })

    render(<FloatingBadgeWindow />)
    const countElement = await screen.findByText('2')
    expect(countElement).toBeInTheDocument()

    // Click badge to trigger batch download
    fireEvent.click(countElement)
    expect(transport.invoke).toHaveBeenCalledWith(Commands.OpenBatchDownload)
  })
})
