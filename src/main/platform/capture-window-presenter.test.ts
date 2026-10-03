import {
  type CaptureDecision,
  DownloadCaptureCoordinator,
} from '@core/capture/download-capture-coordinator'
import { EventBus } from '@core/events/event-bus'
import type { AddTaskUrlParams } from '@shared/schemas/add-task'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTURE_ADVANCE_DELAY_MS,
  type CaptureWindowPresenter,
  createCaptureWindowPresenter,
} from './capture-window-presenter'

const ID_1 = '00000000-0000-4000-8000-000000000001'
const ID_2 = '00000000-0000-4000-8000-000000000002'

function capture(name: string) {
  return {
    url: `https://example.com/${name}`,
    suggestedName: name,
    saveDir: '/downloads',
    sizeBytes: null,
    queueId: 'main',
  }
}

let eventBus: EventBus
let coordinator: DownloadCaptureCoordinator
let present: ReturnType<typeof vi.fn<(params: AddTaskUrlParams) => void>>
let presenter: CaptureWindowPresenter

beforeEach(() => {
  vi.useFakeTimers()
  eventBus = new EventBus()
  const ids = [ID_1, ID_2]
  coordinator = new DownloadCaptureCoordinator({
    emit: (channel, payload) => eventBus.emit(channel, payload),
    mintId: () => ids.shift() as string,
  })
  present = vi.fn()
  presenter = createCaptureWindowPresenter({ eventBus, coordinator, present })
})

afterEach(() => {
  presenter.dispose()
  coordinator.cancelAll()
  vi.useRealTimers()
})

describe('createCaptureWindowPresenter', () => {
  it('presents a capture in the add-task window with its details', () => {
    void coordinator.request(capture('a.zip'))
    expect(present).toHaveBeenCalledOnce()
    expect(present.mock.calls[0]?.[0]).toMatchObject({
      mode: 'links',
      intent: 'capture',
      source: 'browser',
      captureId: ID_1,
      url: 'https://example.com/a.zip',
      filename: 'a.zip',
    })
  })

  it('resolves the shown capture as cancel when the window is closed', async () => {
    const decision = coordinator.request(capture('a.zip'))
    presenter.noteDismissed()
    await expect(decision).resolves.toEqual({ action: 'cancel' })
    expect(coordinator.listPending()).toEqual([])
  })

  it('does nothing on close when the capture already settled', async () => {
    const decision = coordinator.request(capture('a.zip'))
    expect(coordinator.resolve(ID_1, { action: 'start' })).toBe(true)
    const resolve = vi.spyOn(coordinator, 'resolve')
    presenter.noteDismissed()
    expect(resolve).not.toHaveBeenCalled()
    await expect(decision).resolves.toEqual<CaptureDecision>({
      action: 'start',
    })
  })

  it('queues a second capture and presents it after the first settles', () => {
    void coordinator.request(capture('a.zip'))
    void coordinator.request(capture('b.zip'))
    expect(present).toHaveBeenCalledOnce()

    coordinator.resolve(ID_1, { action: 'later' })
    // The renderer closes the window after resolving; that shows the next.
    presenter.noteDismissed()
    expect(present).toHaveBeenCalledTimes(2)
    expect(present.mock.calls[1]?.[0]).toMatchObject({ captureId: ID_2 })
    // The second capture is still pending; it was not cancelled by the close.
    expect(coordinator.listPending().map((r) => r.captureId)).toEqual([ID_2])
  })

  it('presents the next capture in a window that stays open', () => {
    void coordinator.request(capture('a.zip'))
    void coordinator.request(capture('b.zip'))
    coordinator.resolve(ID_1, { action: 'start' })
    expect(present).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(CAPTURE_ADVANCE_DELAY_MS)
    expect(present).toHaveBeenCalledTimes(2)
    expect(present.mock.calls[1]?.[0]).toMatchObject({ captureId: ID_2 })
  })

  it('cancels the shown capture and presents the next one on close', async () => {
    const first = coordinator.request(capture('a.zip'))
    void coordinator.request(capture('b.zip'))
    presenter.noteDismissed()
    await expect(first).resolves.toEqual({ action: 'cancel' })
    expect(present).toHaveBeenCalledTimes(2)
    expect(present.mock.calls[1]?.[0]).toMatchObject({ captureId: ID_2 })
  })

  it('skips queued captures that settled before their turn', () => {
    void coordinator.request(capture('a.zip'))
    void coordinator.request(capture('b.zip'))
    coordinator.resolve(ID_2, { action: 'cancel' })
    coordinator.resolve(ID_1, { action: 'start' })
    presenter.noteDismissed()
    vi.advanceTimersByTime(CAPTURE_ADVANCE_DELAY_MS)
    expect(present).toHaveBeenCalledOnce()
  })

  it('keeps a capture displaced by another add-task view pending and shows it again', () => {
    const decision = vi.fn()
    void coordinator.request(capture('a.zip')).then(decision)
    presenter.notePresented({})
    presenter.noteDismissed()
    expect(coordinator.listPending().map((r) => r.captureId)).toEqual([ID_1])
    expect(present).toHaveBeenCalledTimes(2)
    expect(present.mock.calls[1]?.[0]).toMatchObject({ captureId: ID_1 })
  })
})
