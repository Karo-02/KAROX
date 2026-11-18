import { Commands } from '@shared/protocol/commands'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TauriTransport } from './tauri-transport'

describe('TauriTransport', () => {
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, result: { success: true } }),
    })
  })

  it('delegates rpc invocations to sidecar HTTP endpoint', async () => {
    const transport = new TauriTransport('http://127.0.0.1:16800', {
      fetch: mockFetch as unknown as typeof fetch,
    })

    const result = await transport.invoke(Commands.PauseTask, { taskId: 'task-1' })
    expect(result).toEqual({ ok: true, result: { success: true } })
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:16800/rpc/command/command%3ApauseTask',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      })
    )
  })

  it('identifies platform as win32 on Windows', () => {
    const transport = new TauriTransport('http://127.0.0.1:16800', {
      platform: 'win32',
    })
    expect(transport.platform).toBe('win32')
  })

  it('handles CloseCurrentWindow by invoking hide_add_task in add-task window', async () => {
    const invokeTauri = vi.fn().mockResolvedValue(undefined)
    // @ts-expect-error mock tauri internals
    window.__TAURI_INTERNALS__ = { invoke: invokeTauri }

    const transport = new TauriTransport('http://127.0.0.1:16800', {
      fetch: mockFetch as unknown as typeof fetch,
      isAddTaskWindow: true,
    })

    await transport.invoke(Commands.CloseCurrentWindow)
    expect(invokeTauri).toHaveBeenCalledWith('hide_add_task')

    // @ts-expect-error clean up mock
    delete window.__TAURI_INTERNALS__
  })
})
