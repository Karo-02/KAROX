import { Queries } from '@shared/protocol/queries'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePasteCapture } from './use-paste-capture'

const { invokeMock, openMock, runtime } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  openMock: vi.fn(),
  runtime: { platform: 'web' },
}))

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: invokeMock,
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
    get platform() {
      return runtime.platform
    },
  },
}))
vi.mock('@renderer/lib/open-add-task-dialog', () => ({
  openAddTaskDialog: openMock,
}))

const ZIP = 'https://example.com/files/archive.zip'
const ISO = 'https://example.com/files/disk.iso'

interface Setup {
  settings?: Record<string, unknown>
  permission?: 'granted' | 'prompt' | 'denied' | 'unsupported'
  clipboard?: string
}

function setup({
  settings = { clipboardMonitoring: true, clipboardFileTypes: ['zip', 'iso'] },
  permission = 'unsupported',
  clipboard = '',
}: Setup = {}) {
  invokeMock.mockImplementation(async (channel: string) =>
    channel === Queries.GetSettings ? { app: settings } : undefined
  )
  const readText = vi.fn(async () => clipboard)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { readText },
  })
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value:
      permission === 'unsupported'
        ? undefined
        : { query: vi.fn(async () => ({ state: permission })) },
  })
  return { readText, clipboardRef: { text: clipboard } }
}

function paste(target: EventTarget, text: string): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => (type === 'text' ? text : '') },
  })
  target.dispatchEvent(event)
  return event
}

async function mountSettled() {
  const view = renderHook(() => usePasteCapture())
  await waitFor(() =>
    expect(invokeMock).toHaveBeenCalledWith(Queries.GetSettings)
  )
  // Let the settings answer land before events are fired.
  await act(async () => {
    await Promise.resolve()
  })
  return view
}

describe('usePasteCapture', () => {
  beforeEach(() => {
    runtime.platform = 'web'
    invokeMock.mockReset()
    openMock.mockReset()
    openMock.mockResolvedValue(undefined)
  })

  afterEach(() => {
    document.body.replaceChildren()
  })

  it('opens the capture dialog for a pasted link of a watched type', async () => {
    setup()
    await mountSettled()
    paste(document.body, ZIP)

    expect(openMock).toHaveBeenCalledTimes(1)
    expect(openMock).toHaveBeenCalledWith({
      mode: 'links',
      url: ZIP,
      intent: 'capture',
      source: 'clipboard',
    })
  })

  it('offers several pasted links on separate lines', async () => {
    setup()
    await mountSettled()
    paste(document.body, `${ZIP}\n${ISO}`)

    expect(openMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${ZIP}\n${ISO}` })
    )
  })

  it.each([
    ['an input', () => document.createElement('input')],
    ['a textarea', () => document.createElement('textarea')],
    ['a select', () => document.createElement('select')],
    [
      'a contenteditable element',
      () => {
        const element = document.createElement('div')
        element.setAttribute('contenteditable', 'true')
        return element
      },
    ],
    [
      'a child of a contenteditable element',
      () => {
        const host = document.createElement('div')
        host.setAttribute('contenteditable', 'true')
        const child = document.createElement('span')
        host.append(child)
        document.body.append(host)
        return child
      },
    ],
  ])('ignores a paste into %s', async (_name, create) => {
    setup()
    await mountSettled()
    const target = create()
    if (!target.isConnected) document.body.append(target)
    paste(target, ZIP)

    expect(openMock).not.toHaveBeenCalled()
  })

  it.each([
    ['prose', 'please download the file'],
    ['a link of another type', 'https://example.com/page.html'],
    ['prose around a link', `see ${ZIP} for details`],
    ['a bare hash', 'a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc'],
    ['nothing', ''],
  ])('ignores %s', async (_name, text) => {
    setup()
    await mountSettled()
    paste(document.body, text)

    expect(openMock).not.toHaveBeenCalled()
  })

  it('does nothing while clipboard monitoring is off', async () => {
    setup({
      settings: { clipboardMonitoring: false, clipboardFileTypes: ['zip'] },
    })
    await mountSettled()
    paste(document.body, ZIP)

    expect(openMock).not.toHaveBeenCalled()
  })

  it('follows the configured file types', async () => {
    setup({
      settings: { clipboardMonitoring: true, clipboardFileTypes: ['iso'] },
    })
    await mountSettled()
    paste(document.body, ZIP)
    expect(openMock).not.toHaveBeenCalled()
    paste(document.body, ISO)
    expect(openMock).toHaveBeenCalledTimes(1)
  })

  it('does nothing in the desktop shell', async () => {
    runtime.platform = 'darwin'
    setup({ permission: 'granted', clipboard: ZIP })
    renderHook(() => usePasteCapture())
    paste(document.body, ZIP)
    window.dispatchEvent(new Event('focus'))
    await act(async () => {
      await Promise.resolve()
    })

    expect(openMock).not.toHaveBeenCalled()
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('stops listening once unmounted', async () => {
    setup()
    const view = await mountSettled()
    view.unmount()
    paste(document.body, ZIP)

    expect(openMock).not.toHaveBeenCalled()
  })

  describe('on window focus', () => {
    const focus = async () => {
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    }

    it('reads the clipboard once when access was already granted', async () => {
      const { readText } = setup({ permission: 'granted', clipboard: '' })
      await mountSettled()
      // One read at startup records what is already there.
      await waitFor(() => expect(readText).toHaveBeenCalledTimes(1))
      readText.mockClear()
      readText.mockResolvedValue(ZIP)
      await focus()

      expect(readText).toHaveBeenCalledTimes(1)
      expect(openMock).toHaveBeenCalledWith(
        expect.objectContaining({ url: ZIP, source: 'clipboard' })
      )
    })

    it.each(['prompt', 'denied', 'unsupported'] as const)(
      'never reads when the permission is %s',
      async (permission) => {
        const { readText } = setup({ permission, clipboard: ZIP })
        await mountSettled()
        await focus()

        expect(readText).not.toHaveBeenCalled()
        expect(openMock).not.toHaveBeenCalled()
      }
    )

    it('does not offer the same content twice', async () => {
      const { readText } = setup({ permission: 'granted', clipboard: '' })
      await mountSettled()
      readText.mockResolvedValue(ZIP)
      await focus()
      await focus()
      expect(openMock).toHaveBeenCalledTimes(1)

      readText.mockResolvedValue(ISO)
      await focus()
      expect(openMock).toHaveBeenCalledTimes(2)
    })

    it('does not offer content that was already pasted', async () => {
      const { readText } = setup({ permission: 'granted', clipboard: '' })
      await mountSettled()
      paste(document.body, ZIP)
      expect(openMock).toHaveBeenCalledTimes(1)

      readText.mockResolvedValue(ZIP)
      await focus()
      expect(openMock).toHaveBeenCalledTimes(1)
    })

    it('treats content present at startup as already seen', async () => {
      const { readText } = setup({ permission: 'granted', clipboard: ZIP })
      await mountSettled()
      await waitFor(() => expect(readText).toHaveBeenCalledTimes(1))
      await focus()

      expect(openMock).not.toHaveBeenCalled()
    })

    it('survives a rejected read', async () => {
      const { readText } = setup({ permission: 'granted', clipboard: '' })
      await mountSettled()
      readText.mockRejectedValue(new Error('denied'))
      await focus()

      expect(openMock).not.toHaveBeenCalled()
    })
  })
})
