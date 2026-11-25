import { describe, expect, it, vi } from 'vitest'
import { cancelCapturesBeforeShutdown } from './capture-bridge-shutdown'
import { DownloadCaptureCoordinator } from './download-capture-coordinator'

const CAPTURE = {
  url: 'https://example.com/file.zip',
  suggestedName: 'file.zip',
  saveDir: '/downloads',
  sizeBytes: null,
  queueId: 'main',
}

describe('cancelCapturesBeforeShutdown', () => {
  it('settles pending captures before the runtime stops', async () => {
    const coordinator = new DownloadCaptureCoordinator({
      emit: () => {},
      mintId: () => '00000000-0000-4000-8000-000000000001',
    })
    const decision = coordinator.request(CAPTURE)
    const cancelAll = vi.spyOn(coordinator, 'cancelAll')
    let pendingAtStop: number | null = null
    const runtime = {
      port: 16802,
      shutdown: vi.fn(async () => {
        pendingAtStop = coordinator.listPending().length
      }),
    }

    const wrapped = cancelCapturesBeforeShutdown(runtime, coordinator)
    expect(wrapped.port).toBe(16802)
    await wrapped.shutdown()

    expect(cancelAll).toHaveBeenCalledOnce()
    expect(runtime.shutdown).toHaveBeenCalledOnce()
    expect(cancelAll.mock.invocationCallOrder[0]).toBeLessThan(
      runtime.shutdown.mock.invocationCallOrder[0] ?? 0
    )
    // The held submit is settled before the server stops.
    expect(pendingAtStop).toBe(0)
    await expect(decision).resolves.toEqual({ action: 'cancel' })
  })
})
