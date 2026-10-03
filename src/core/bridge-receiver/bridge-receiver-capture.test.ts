import { NOOP_TASK_ACTIVITY_RECORDER } from '@core/activity'
import { createBridgeCaptureGate } from '@core/capture/bridge-capture-gate'
import { DownloadCaptureCoordinator } from '@core/capture/download-capture-coordinator'
import type { SegmentAria2 } from '@core/download/segment-downloader'
import { TaskManager } from '@core/task/task-manager'
import { type DownloadSubmitParams, ErrorCodes } from '@motrix/mdxp'
import { Events } from '@shared/protocol/events'
import { taskCreateRequestSchema } from '@shared/schemas/add-task'
import type { DownloadCaptureRequest } from '@shared/schemas/download-capture'
import { makeMediaMetaStoreStub } from '@test-utils/media-meta-store'
import { describe, expect, it, vi } from 'vitest'
import { CancellationTokenSource } from 'vscode-jsonrpc'
import { BridgeReceiver, type BridgeReceiverDeps } from './bridge-receiver'

const fakeSegmentAria2: SegmentAria2 = {
  addUri: vi.fn(async () => 'gid-seg'),
  forceRemove: vi.fn(async () => {}),
  removeDownloadResult: vi.fn(async () => {}),
  tellStatus: vi.fn(async () => null),
  onComplete: vi.fn(),
  onError: vi.fn(),
}

const extCtx = {
  identity: { kind: 'extension', extensionId: 'e', browser: 'chromium' },
} as never

function directParams(
  over: Partial<DownloadSubmitParams> = {},
  suggestedFilename = 'file.zip'
): DownloadSubmitParams {
  return {
    source: {
      pageUrl: 'https://example.com/page',
      pageTitle: 'Release page',
      detectedAt: 1,
    },
    selection: {
      kind: 'direct',
      primary: {
        url: 'https://cdn.example.com/file.zip',
        headers: {},
        cookies: [],
        refererPolicy: 'strict-origin-when-cross-origin',
      },
    },
    meta: {
      suggestedFilename,
      qualityLabel: 'file',
      estimatedBytes: 4096.7,
    },
    ...over,
  }
}

function setup(
  options: {
    enabled?: boolean
    timeoutMs?: number
    over?: Partial<BridgeReceiverDeps>
  } = {}
) {
  const emit = vi.fn()
  const coordinator = new DownloadCaptureCoordinator({
    emit,
    ...(options.timeoutMs === undefined
      ? {}
      : { timeoutMs: options.timeoutMs }),
  })
  let enabled = options.enabled ?? true
  const confirmCapture = createBridgeCaptureGate({
    coordinator,
    isEnabled: () => enabled,
  })
  let created = 0
  const createTask = vi.fn(
    async (_req: unknown, _deps: unknown, _options: unknown) => ({
      gid: 'gid',
      taskId: `task-${++created}`,
    })
  )
  const pickName = vi.fn(async (_dir: string, name: string) => name)
  const recordDirectory = vi.fn(async () => {})
  const deps = {
    mediaMetaStore: makeMediaMetaStoreStub(),
    getDefaultSaveDir: () => '/downloads',
    pickName,
    recordDirectory,
    createTask,
    removeTask: vi.fn(async () => {}),
    submitMagnetForFileSelection: vi.fn(async () => 'magnet-task'),
    isMagnetFileSelectionEnabled: () => false,
    eventBus: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
    bridgeBus: {
      emitTaskProgress: vi.fn(),
      emitTaskCompleted: vi.fn(),
      emitTaskError: vi.fn(),
    },
    localize: (code: string) => code,
    ffmpegBinaryPath: null,
    taskManager: new TaskManager(),
    activityRecorder: NOOP_TASK_ACTIVITY_RECORDER,
    segmentAria2: fakeSegmentAria2,
    tmpRoot: '/tmp/motrix-test',
    persistTask: vi.fn(async () => {}),
    publishTaskUpdate: vi.fn(),
    publishTaskUpdateNow: vi.fn(),
    confirmCapture,
    ...options.over,
  }
  const receiver = new BridgeReceiver(deps as never)
  const requested = () =>
    emit.mock.calls
      .filter(([channel]) => channel === Events.DownloadCaptureRequested)
      .map(([, payload]) => payload as DownloadCaptureRequest)
  const settled = () =>
    emit.mock.calls
      .filter(([channel]) => channel === Events.DownloadCaptureSettled)
      .map(([, payload]) => payload)
  const nextCapture = async () => {
    await vi.waitFor(() => expect(coordinator.listPending()).toHaveLength(1))
    return coordinator.listPending()[0] as DownloadCaptureRequest
  }
  return {
    receiver,
    coordinator,
    createTask,
    pickName,
    recordDirectory,
    requested,
    settled,
    nextCapture,
    setEnabled: (value: boolean) => {
      enabled = value
    },
  }
}

describe('BridgeReceiver browser-download confirmation', () => {
  it('gate off: submits exactly as a receiver without a confirmer', async () => {
    const gated = setup({ enabled: false })
    const plain = setup({ over: { confirmCapture: undefined } })

    const gatedResult = await gated.receiver.handle(directParams(), extCtx)
    const plainResult = await plain.receiver.handle(directParams(), extCtx)

    expect(gatedResult).toEqual(plainResult)
    expect(gated.requested()).toEqual([])
    const [gatedReq, , gatedOptions] = gated.createTask.mock.calls[0] ?? []
    const [plainReq, , plainOptions] = plain.createTask.mock.calls[0] ?? []
    expect(gatedReq).toStrictEqual(plainReq)
    expect(gatedReq).not.toHaveProperty('start')
    expect(gatedReq).not.toHaveProperty('queueId')
    expect({
      ...(gatedOptions as object),
      sourceMeta: { submittedAt: 0 },
    }).toStrictEqual({
      ...(plainOptions as object),
      sourceMeta: { submittedAt: 0 },
    })
  })

  it('publishes the captured download details', async () => {
    const { receiver, coordinator, nextCapture } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    const capture = await nextCapture()
    expect(capture).toMatchObject({
      source: 'browser',
      url: 'https://cdn.example.com/file.zip',
      referer: 'https://example.com/page',
      suggestedName: 'file.zip',
      saveDir: '/downloads',
      sizeBytes: 4096,
      queueId: 'main',
      pageTitle: 'Release page',
    })
    coordinator.resolve(capture.captureId, { action: 'start' })
    await expect(pending).resolves.toEqual({ taskId: 'task-1' })
  })

  it('cancel rejects the submit with RequestCancelled and creates nothing', async () => {
    const { receiver, coordinator, createTask, nextCapture, settled } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    const capture = await nextCapture()
    coordinator.resolve(capture.captureId, { action: 'cancel' })
    await expect(pending).rejects.toMatchObject({
      code: ErrorCodes.RequestCancelled,
    })
    expect(createTask).not.toHaveBeenCalled()
    expect(settled()).toEqual([
      { captureId: capture.captureId, outcome: 'cancelled' },
    ])
  })

  it('later creates a paused task in the chosen queue', async () => {
    const { receiver, coordinator, createTask, nextCapture } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    const capture = await nextCapture()
    coordinator.resolve(capture.captureId, {
      action: 'later',
      queueId: 'night',
      description: '  nightly build  ',
    })
    await expect(pending).resolves.toEqual({ taskId: 'task-1' })
    const [req] = createTask.mock.calls[0] ?? []
    expect(req).toMatchObject({
      start: false,
      queueId: 'night',
      description: 'nightly build',
      saveDir: '/downloads',
      filename: 'file.zip',
    })
    const parsed = taskCreateRequestSchema.parse(req)
    expect(parsed).toMatchObject({ start: false, queueId: 'night' })
  })

  it('start creates a running task', async () => {
    const { receiver, coordinator, createTask, nextCapture } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    coordinator.resolve((await nextCapture()).captureId, { action: 'start' })
    await pending
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({ start: true })
    expect(createTask.mock.calls[0]?.[0]).not.toHaveProperty('queueId')
  })

  it('overrides re-resolve the directory and re-pick the name', async () => {
    const resolveSaveDir = vi.fn(async (dir: string) => `/real${dir}`)
    const {
      receiver,
      coordinator,
      createTask,
      pickName,
      nextCapture,
      recordDirectory,
    } = setup({ over: { resolveSaveDir } })
    pickName.mockImplementation(async (dir, name) =>
      dir === '/real/chosen' ? `${name}.picked` : name
    )
    const pending = receiver.handle(directParams(), extCtx)
    const capture = await nextCapture()
    coordinator.resolve(capture.captureId, {
      action: 'start',
      saveDir: '/chosen',
      filename: 'renamed.zip',
    })
    await pending
    expect(resolveSaveDir).toHaveBeenCalledWith('/chosen')
    expect(pickName).toHaveBeenLastCalledWith('/real/chosen', 'renamed.zip')
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      saveDir: '/real/chosen',
      filename: 'renamed.zip.picked',
    })
    await vi.waitFor(() =>
      expect(recordDirectory).toHaveBeenCalledWith('/real/chosen')
    )
  })

  it('re-picks an unchanged name in the original directory', async () => {
    const { receiver, coordinator, createTask, pickName, nextCapture } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    const capture = await nextCapture()
    // A file with the captured name appeared while the dialog was open.
    pickName.mockImplementation(async (_dir, name) => `fresh-${name}`)
    coordinator.resolve(capture.captureId, {
      action: 'later',
      saveDir: '/downloads',
      filename: 'file.zip',
    })
    await pending
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({
      saveDir: '/downloads',
      filename: 'fresh-file.zip',
    })
  })

  it('keeps filename discovery when the user leaves the name unchanged', async () => {
    const { receiver, coordinator, createTask, nextCapture } = setup()
    const pending = receiver.handle(directParams({}, ''), extCtx)
    const capture = await nextCapture()
    coordinator.resolve(capture.captureId, {
      action: 'start',
      filename: capture.suggestedName,
    })
    await pending
    expect(createTask.mock.calls[0]?.[0]).not.toHaveProperty('filename')
  })

  it('refuses a directory override when the shell cannot validate one', async () => {
    const { receiver, coordinator, createTask, nextCapture } = setup()
    const pending = receiver.handle(directParams(), extCtx)
    coordinator.resolve((await nextCapture()).captureId, {
      action: 'start',
      saveDir: '/elsewhere',
    })
    await expect(pending).rejects.toMatchObject({
      code: ErrorCodes.CapabilityNotSupported,
    })
    expect(createTask).not.toHaveBeenCalled()
  })

  it('a retried idempotencyKey joins the pending capture', async () => {
    const { receiver, coordinator, createTask, nextCapture, requested } =
      setup()
    const params = directParams({ idempotencyKey: 'key-aaaaaaaa' })
    const first = receiver.handle(params, extCtx)
    const capture = await nextCapture()
    const retry = receiver.handle(params, extCtx)
    expect(requested()).toHaveLength(1)
    coordinator.resolve(capture.captureId, { action: 'start' })
    const [r1, r2] = await Promise.all([first, retry])
    expect(r1).toEqual({ taskId: 'task-1' })
    expect(r2).toEqual(r1)
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(requested()).toHaveLength(1)
  })

  it('times out to later and publishes expired', async () => {
    const { receiver, createTask, settled, requested } = setup({
      timeoutMs: 20,
    })
    await expect(receiver.handle(directParams(), extCtx)).resolves.toEqual({
      taskId: 'task-1',
    })
    const [capture] = requested()
    if (!capture) throw new Error('capture was not requested')
    expect(settled()).toEqual([
      { captureId: capture.captureId, outcome: 'expired' },
    ])
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({ start: false })
  })

  it('a cancelled request token cancels the pending capture', async () => {
    const { receiver, createTask, settled, nextCapture } = setup()
    const source = new CancellationTokenSource()
    const pending = receiver.handle(directParams(), extCtx, source.token)
    const capture = await nextCapture()
    source.cancel()
    await expect(pending).rejects.toMatchObject({
      code: ErrorCodes.RequestCancelled,
    })
    expect(settled()).toEqual([
      { captureId: capture.captureId, outcome: 'cancelled' },
    ])
    expect(createTask).not.toHaveBeenCalled()
  })

  it('never asks about magnet submits', async () => {
    const { receiver, createTask, requested } = setup()
    await receiver.handle(
      {
        source: {
          pageUrl: 'https://example.com/p',
          pageTitle: 'P',
          detectedAt: 1,
        },
        selection: {
          kind: 'magnet',
          uri: 'magnet:?xt=urn:btih:a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc',
        },
        meta: { suggestedFilename: 'm', qualityLabel: 'file' },
      },
      extCtx
    )
    expect(requested()).toEqual([])
    expect(createTask).toHaveBeenCalledTimes(1)
  })

  it('reads the setting on every submit', async () => {
    const { receiver, coordinator, requested, setEnabled, nextCapture } = setup(
      { enabled: false }
    )
    await receiver.handle(directParams(), extCtx)
    expect(requested()).toEqual([])
    setEnabled(true)
    const pending = receiver.handle(directParams(), extCtx)
    coordinator.resolve((await nextCapture()).captureId, { action: 'start' })
    await pending
    expect(requested()).toHaveLength(1)
  })

  it('falls back to later when the capture cannot be presented', async () => {
    const { receiver, createTask, requested } = setup({
      over: { getDefaultSaveDir: () => '' },
    })
    await receiver.handle(directParams(), extCtx)
    expect(requested()).toEqual([])
    expect(createTask.mock.calls[0]?.[0]).toMatchObject({ start: false })
  })
})
