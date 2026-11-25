import { CAPTURE_TIMEOUT_MS } from '@shared/constants/capture'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CancellationTokenSource } from 'vscode-jsonrpc'
import {
  createCaptureHandlers,
  DownloadCaptureCoordinator,
  type DownloadCaptureInput,
} from './download-capture-coordinator'

const ID_1 = '00000000-0000-4000-8000-000000000001'
const ID_2 = '00000000-0000-4000-8000-000000000002'

function input(over: Partial<DownloadCaptureInput> = {}): DownloadCaptureInput {
  return {
    url: 'https://example.com/file.zip',
    suggestedName: 'file.zip',
    saveDir: '/downloads',
    sizeBytes: 1024,
    queueId: 'main',
    ...over,
  }
}

function makeCoordinator() {
  const emit = vi.fn()
  const ids = [ID_1, ID_2]
  const coordinator = new DownloadCaptureCoordinator({
    emit,
    now: () => 1_700_000_000_000,
    mintId: () => ids.shift() ?? 'unexpected',
  })
  const settledEvents = () =>
    emit.mock.calls
      .filter(([channel]) => channel === Events.DownloadCaptureSettled)
      .map(([, payload]) => payload)
  return { coordinator, emit, settledEvents }
}

describe('DownloadCaptureCoordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('publishes a request and resolves with the user decision', async () => {
    const { coordinator, emit, settledEvents } = makeCoordinator()
    const decision = coordinator.request(input({ pageTitle: 'Page' }))

    expect(emit).toHaveBeenCalledWith(Events.DownloadCaptureRequested, {
      captureId: ID_1,
      source: 'browser',
      url: 'https://example.com/file.zip',
      suggestedName: 'file.zip',
      saveDir: '/downloads',
      sizeBytes: 1024,
      queueId: 'main',
      pageTitle: 'Page',
      createdAt: 1_700_000_000_000,
    })
    expect(
      coordinator.resolve(ID_1, {
        action: 'later',
        queueId: 'night',
        filename: 'renamed.zip',
      })
    ).toBe(true)
    await expect(decision).resolves.toEqual({
      action: 'later',
      queueId: 'night',
      filename: 'renamed.zip',
    })
    expect(settledEvents()).toEqual([{ captureId: ID_1, outcome: 'queued' }])
    expect(coordinator.listPending()).toEqual([])
  })

  it('maps start and cancel decisions to their settled outcomes', async () => {
    const { coordinator, settledEvents } = makeCoordinator()
    const first = coordinator.request(input())
    const second = coordinator.request(input())
    coordinator.resolve(ID_1, { action: 'start' })
    coordinator.resolve(ID_2, { action: 'cancel' })
    await expect(first).resolves.toEqual({ action: 'start' })
    await expect(second).resolves.toEqual({ action: 'cancel' })
    expect(settledEvents()).toEqual([
      { captureId: ID_1, outcome: 'started' },
      { captureId: ID_2, outcome: 'cancelled' },
    ])
  })

  it('lists pending captures in arrival order', () => {
    const { coordinator } = makeCoordinator()
    void coordinator.request(input({ suggestedName: 'a.zip' }))
    void coordinator.request(input({ suggestedName: 'b.zip' }))
    expect(
      coordinator.listPending().map((capture) => capture.suggestedName)
    ).toEqual(['a.zip', 'b.zip'])
    coordinator.resolve(ID_1, { action: 'start' })
    expect(coordinator.listPending().map((c) => c.captureId)).toEqual([ID_2])
  })

  it('settles each capture once', async () => {
    const { coordinator, settledEvents } = makeCoordinator()
    const decision = coordinator.request(input())
    expect(coordinator.resolve(ID_1, { action: 'start' })).toBe(true)
    expect(coordinator.resolve(ID_1, { action: 'cancel' })).toBe(false)
    expect(coordinator.resolve(ID_2, { action: 'start' })).toBe(false)
    await expect(decision).resolves.toEqual({ action: 'start' })
    vi.advanceTimersByTime(CAPTURE_TIMEOUT_MS)
    expect(settledEvents()).toHaveLength(1)
  })

  it('falls back to later and publishes expired after the timeout', async () => {
    const { coordinator, settledEvents } = makeCoordinator()
    const decision = coordinator.request(input())
    vi.advanceTimersByTime(CAPTURE_TIMEOUT_MS - 1)
    expect(settledEvents()).toEqual([])
    vi.advanceTimersByTime(1)
    await expect(decision).resolves.toEqual({ action: 'later' })
    expect(settledEvents()).toEqual([{ captureId: ID_1, outcome: 'expired' }])
    expect(coordinator.resolve(ID_1, { action: 'start' })).toBe(false)
  })

  it('cancels when the requester cancellation token fires', async () => {
    const { coordinator, settledEvents } = makeCoordinator()
    const source = new CancellationTokenSource()
    const decision = coordinator.request(input(), source.token)
    source.cancel()
    await expect(decision).resolves.toEqual({ action: 'cancel' })
    expect(settledEvents()).toEqual([{ captureId: ID_1, outcome: 'cancelled' }])
    expect(coordinator.listPending()).toEqual([])
  })

  it('does not publish a capture whose token is already cancelled', async () => {
    const { coordinator, emit } = makeCoordinator()
    const source = new CancellationTokenSource()
    source.cancel()
    await expect(coordinator.request(input(), source.token)).resolves.toEqual({
      action: 'cancel',
    })
    expect(emit).not.toHaveBeenCalled()
  })

  it('cancelAll settles every pending capture as cancelled', async () => {
    const { coordinator, settledEvents } = makeCoordinator()
    const first = coordinator.request(input())
    const second = coordinator.request(input())
    coordinator.cancelAll()
    await expect(first).resolves.toEqual({ action: 'cancel' })
    await expect(second).resolves.toEqual({ action: 'cancel' })
    expect(settledEvents()).toEqual([
      { captureId: ID_1, outcome: 'cancelled' },
      { captureId: ID_2, outcome: 'cancelled' },
    ])
  })

  it('rejects input the shared schema refuses without publishing', async () => {
    const { coordinator, emit } = makeCoordinator()
    await expect(
      coordinator.request(input({ saveDir: '' }))
    ).rejects.toBeDefined()
    expect(emit).not.toHaveBeenCalled()
    expect(coordinator.listPending()).toEqual([])
  })
})

describe('createCaptureHandlers', () => {
  it('resolves through the command and lists through the query', async () => {
    const { coordinator } = makeCoordinator()
    const decision = coordinator.request(input())
    const { commands, queries } = createCaptureHandlers(coordinator)

    const pending = await queries[Queries.ListPendingDownloadCaptures]?.()
    expect(pending).toEqual([expect.objectContaining({ captureId: ID_1 })])

    await expect(
      commands[Commands.ResolveDownloadCapture]?.({
        captureId: ID_1,
        action: 'start',
        saveDir: '/elsewhere',
        description: 'note',
      })
    ).resolves.toEqual({ ok: true })
    await expect(decision).resolves.toEqual({
      action: 'start',
      saveDir: '/elsewhere',
      description: 'note',
    })
  })

  it('drops overrides from a cancel decision', async () => {
    const { coordinator } = makeCoordinator()
    const decision = coordinator.request(input())
    const { commands } = createCaptureHandlers(coordinator)
    await commands[Commands.ResolveDownloadCapture]?.({
      captureId: ID_1,
      action: 'cancel',
      filename: 'ignored.zip',
    })
    await expect(decision).resolves.toEqual({ action: 'cancel' })
  })

  it('answers ok:false for invalid or unknown requests', async () => {
    const { coordinator } = makeCoordinator()
    const { commands } = createCaptureHandlers(coordinator)
    const resolve = commands[Commands.ResolveDownloadCapture]
    await expect(
      resolve?.({ captureId: 'nope', action: 'start' })
    ).resolves.toEqual({
      ok: false,
    })
    await expect(
      resolve?.({ captureId: ID_1, action: 'start', extra: true })
    ).resolves.toEqual({ ok: false })
    await expect(
      resolve?.({ captureId: ID_2, action: 'start' })
    ).resolves.toEqual({
      ok: false,
    })
  })
})
