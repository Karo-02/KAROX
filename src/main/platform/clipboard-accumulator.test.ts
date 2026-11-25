import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WindowManager } from '../window/window-manager'
import { ClipboardLinkAccumulator } from './clipboard-accumulator'

describe('ClipboardLinkAccumulator', () => {
  let accumulator: ClipboardLinkAccumulator
  let mockWindowManager: any
  let onOpenSingleTask: any
  let onOpenBatchDownload: any

  beforeEach(() => {
    mockWindowManager = {
      get: vi.fn(),
      open: vi.fn(),
      broadcast: vi.fn(),
    }
    onOpenSingleTask = vi.fn()
    onOpenBatchDownload = vi.fn()

    accumulator = new ClipboardLinkAccumulator({
      windowManager: mockWindowManager as unknown as WindowManager,
      onOpenSingleTask,
      onOpenBatchDownload,
    })
  })

  it('opens single task prompt when 1st distinct link is copied', () => {
    const handled = accumulator.handleCopiedUrls([
      'https://example.com/file1.zip',
    ])
    expect(handled).toBe(true)
    expect(accumulator.count).toBe(1)
    expect(onOpenSingleTask).toHaveBeenCalledWith(
      'https://example.com/file1.zip'
    )
  })

  it('ignores duplicate link copies and does not trigger single or multi prompt', () => {
    accumulator.handleCopiedUrls(['https://example.com/file1.zip'])
    expect(onOpenSingleTask).toHaveBeenCalledTimes(1)

    // Re-copy same link
    const handled = accumulator.handleCopiedUrls([
      'https://example.com/file1.zip',
    ])
    expect(handled).toBe(false)
    expect(accumulator.count).toBe(1)
    expect(onOpenSingleTask).toHaveBeenCalledTimes(1)
  })

  it('transitions to multi-download mode when 2nd distinct link is copied', () => {
    accumulator.handleCopiedUrls(['https://example.com/file1.zip'])
    expect(onOpenSingleTask).toHaveBeenCalledTimes(1)

    // Copy second distinct link
    const handled = accumulator.handleCopiedUrls([
      'https://example.com/file2.zip',
    ])
    expect(handled).toBe(true)
    expect(accumulator.count).toBe(2)
    // Single task prompt should not be called again
    expect(onOpenSingleTask).toHaveBeenCalledTimes(1)
    // Badge broadcast should be sent
    expect(mockWindowManager.broadcast).toHaveBeenCalled()
  })

  it('immediately opens batch download dialog when multiple links are copied at once', () => {
    const handled = accumulator.handleCopiedUrls([
      'https://example.com/file1.zip',
      'https://example.com/file2.zip',
      'https://example.com/file3.zip',
    ])
    expect(handled).toBe(true)
    expect(accumulator.count).toBe(3)
    // Single task should NOT be opened
    expect(onOpenSingleTask).not.toHaveBeenCalled()
    // Batch download should be opened immediately
    expect(onOpenBatchDownload).toHaveBeenCalledWith([
      'https://example.com/file1.zip',
      'https://example.com/file2.zip',
      'https://example.com/file3.zip',
    ])
  })

  it('triggers batch download when requested and clears badge', () => {
    accumulator.handleCopiedUrls(['https://example.com/file1.zip'])
    accumulator.handleCopiedUrls(['https://example.com/file2.zip'])

    accumulator.openBatchDownloader()
    expect(onOpenBatchDownload).toHaveBeenCalledWith([
      'https://example.com/file1.zip',
      'https://example.com/file2.zip',
    ])
  })

  it('dismiss resets the accumulated state', () => {
    accumulator.handleCopiedUrls(['https://example.com/file1.zip'])
    accumulator.handleCopiedUrls(['https://example.com/file2.zip'])
    expect(accumulator.count).toBe(2)

    accumulator.dismiss()
    expect(accumulator.count).toBe(0)
    expect(accumulator.getAccumulatedUrls()).toEqual([])
  })
})
