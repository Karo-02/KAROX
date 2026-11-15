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
      await screen.findByText('دانلود همه لینکها توسط KAROX')
    ).toBeInTheDocument()
    expect(await screen.findByText('file1.rar')).toBeInTheDocument()
    expect(await screen.findByText('file2.mp4')).toBeInTheDocument()
    expect(await screen.findByText('page.html')).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: /علامت گذاری همه/i })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /تأیید/i })).toBeInTheDocument()
  })

  it('filters out HTML files when hideHtml is checked', async () => {
    render(<BatchDownloadWindow />)

    expect(await screen.findByText('page.html')).toBeInTheDocument()

    const hideHtmlLabel = screen.getByText(/عدم نمایش فایلهای HTML/i)
    fireEvent.click(hideHtmlLabel)

    expect(screen.queryByText('page.html')).not.toBeInTheDocument()
    expect(screen.getByText('file1.rar')).toBeInTheDocument()
  })

  it('submits selected tasks when clicking OK', async () => {
    render(<BatchDownloadWindow />)

    expect(await screen.findByText('file1.rar')).toBeInTheDocument()

    const submitBtn = screen.getByRole('button', { name: /تأیید/i })
    fireEvent.click(submitBtn)

    expect(transport.invoke).toHaveBeenCalledWith(
      Commands.CreateTask,
      expect.objectContaining({
        source: { type: 'uri', uri: 'https://example.com/file1.rar' },
        start: true,
      })
    )
  })
})
