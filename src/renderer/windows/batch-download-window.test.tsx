import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BatchDownloadWindow } from './batch-download-window'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  },
}))

vi.mock('@renderer/platform/electron-services', () => ({
  electronServices: {
    closeHost: vi.fn(),
    pickSaveDir: vi.fn(),
  },
}))

describe('BatchDownloadWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(transport.invoke).mockImplementation((channel) => {
      if (channel === Queries.GetAccumulatedLinks) {
        return Promise.resolve([
          'https://example.com/file1.rar',
          'https://example.com/file2.mp4',
          'https://example.com/page.html',
        ])
      }
      if (channel === Queries.GetSettings) {
        return Promise.resolve({ app: { defaultSaveDir: 'D:\\Downloads' } })
      }
      if (channel === Queries.ListQueues) {
        return Promise.resolve([{ id: 'default', name: 'General' }])
      }
      return Promise.resolve()
    })
  })

  it('renders table with items and selection controls', async () => {
    render(<BatchDownloadWindow />)

    expect(
      await screen.findByText('Download all links with Karox')
    ).toBeInTheDocument()
    expect(await screen.findByText('file1.rar')).toBeInTheDocument()
    expect(await screen.findByText('file2.mp4')).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: /Select all/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Start download/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Add to queue/i })
    ).toBeInTheDocument()
  })

  it('toggles HTML files visibility when Hide HTML pages is clicked', async () => {
    render(<BatchDownloadWindow />)

    expect(await screen.findByText('file1.rar')).toBeInTheDocument()
    expect(screen.queryByText('page.html')).not.toBeInTheDocument()

    const hideHtmlLabel = screen.getByText(/Hide HTML pages/i)
    fireEvent.click(hideHtmlLabel)

    expect(screen.getByText('page.html')).toBeInTheDocument()
    expect(screen.getByText('file1.rar')).toBeInTheDocument()
  })

  it('submits selected tasks when clicking Start Download', async () => {
    render(<BatchDownloadWindow />)

    expect(await screen.findByText('file1.rar')).toBeInTheDocument()

    const submitBtn = screen.getByRole('button', { name: /Start Download/i })
    fireEvent.click(submitBtn)

    expect(transport.invoke).toHaveBeenCalledWith(
      Commands.CreateTask,
      expect.objectContaining({
        type: 'http',
        uris: ['https://example.com/file1.rar'],
        start: true,
      })
    )
  })

  it('opens queue modal and adds tasks paused when clicking Add to Queue', async () => {
    render(<BatchDownloadWindow />)

    expect(await screen.findByText('file1.rar')).toBeInTheDocument()

    const addQueueBtn = screen.getByRole('button', { name: /Add to Queue/i })
    fireEvent.click(addQueueBtn)

    const modal = screen.getByTestId('queue-selection-modal')
    expect(modal).toBeInTheDocument()

    const confirmModalButtons = screen.getAllByRole('button', {
      name: /Add to queue/i,
    })
    fireEvent.click(confirmModalButtons[confirmModalButtons.length - 1])

    expect(transport.invoke).toHaveBeenCalledWith(
      Commands.CreateTask,
      expect.objectContaining({
        type: 'http',
        uris: ['https://example.com/file1.rar'],
        start: false,
      })
    )
  })
})
