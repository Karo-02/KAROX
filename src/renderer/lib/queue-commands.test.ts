import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invokeQueueCommand, queueErrorKey } from './queue-commands'

vi.mock('@renderer/lib/transport', () => ({
  transport: { invoke: vi.fn() },
}))

const SNAPSHOT = {
  revision: 3,
  queues: [],
  entries: [],
  capabilities: { powerActions: [], openPath: false },
}

describe('invokeQueueCommand', () => {
  beforeEach(() => {
    vi.mocked(transport.invoke).mockReset()
  })

  it('passes the payload through and returns a successful result', async () => {
    vi.mocked(transport.invoke).mockResolvedValue({
      ok: true,
      snapshot: SNAPSHOT,
    })
    const result = await invokeQueueCommand(Commands.StartQueue, {
      queueId: 'night',
    })
    expect(transport.invoke).toHaveBeenCalledWith(Commands.StartQueue, {
      queueId: 'night',
    })
    expect(result).toEqual({ ok: true, snapshot: SNAPSHOT })
  })

  it('keeps the host error code', async () => {
    vi.mocked(transport.invoke).mockResolvedValue({
      ok: false,
      error: { code: 'nameTaken' },
    })
    expect(await invokeQueueCommand(Commands.CreateQueue, {})).toEqual({
      ok: false,
      error: { code: 'nameTaken' },
    })
  })

  it('maps rejections and malformed replies to unavailable', async () => {
    const unavailable = { ok: false, error: { code: 'unavailable' } }
    vi.mocked(transport.invoke).mockRejectedValueOnce(new Error('no handler'))
    expect(await invokeQueueCommand(Commands.StopQueue, {})).toEqual(
      unavailable
    )
    vi.mocked(transport.invoke).mockResolvedValueOnce({ ok: 'maybe' })
    expect(await invokeQueueCommand(Commands.StopQueue, {})).toEqual(
      unavailable
    )
  })
})

describe('queueErrorKey', () => {
  it('maps known codes and falls back to unavailable', () => {
    expect(queueErrorKey('nameTaken')).toBe('queues.errors.nameTaken')
    expect(queueErrorKey('surprise')).toBe('queues.errors.unavailable')
  })
})
