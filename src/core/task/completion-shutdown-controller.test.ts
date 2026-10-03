import type { CompletionAction } from '@shared/schemas/completion-shutdown'
import {
  type DownloadTask,
  TaskStatus,
  TransitionPhase,
} from '@shared/types/task'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CompletionArmRejectedError,
  CompletionShutdownController,
} from './completion-shutdown-controller'

function task(
  id: string,
  status = TaskStatus.Downloading,
  transitionPhase = TransitionPhase.Idle
): DownloadTask {
  return { id, status, transitionPhase } as DownloadTask
}

function fixture(initial = [task('one')]) {
  let tasks = initial
  const lease = {
    drain: vi.fn(async () => {}),
    hasIncomingWork: vi.fn(() => false),
    release: vi.fn(),
  }
  const deps = {
    supportedActions: ['quit', 'sleep', 'shutdown'] as CompletionAction[],
    getTasks: () => tasks,
    isReady: vi.fn(() => true),
    probe: vi.fn(async () => {}),
    prepare: vi.fn(() => lease),
    save: vi.fn(async () => {}),
    perform: vi.fn(async (_action: CompletionAction) => {}),
    onState: vi.fn(),
    onError: vi.fn(),
  }
  const controller = new CompletionShutdownController(deps)
  return {
    controller,
    deps,
    lease,
    setTasks: (next: DownloadTask[]) => {
      tasks = next
      controller.evaluate()
    },
  }
}

describe('CompletionShutdownController', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('retains tasks that finish while authorization is pending', async () => {
    const f = fixture()
    const authorization = Promise.withResolvers<void>()
    f.deps.probe.mockReturnValue(authorization.promise)
    const enabling = f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    authorization.resolve()
    await enabling
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('tracks new tasks even if their first published snapshot is already completed', async () => {
    const f = fixture([])
    await f.controller.setEnabled(true)
    f.setTasks([task('new', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('does not treat restored completed history as newly finished work', async () => {
    const f = fixture([])
    f.deps.isReady.mockReturnValue(false)
    const authorization = Promise.withResolvers<void>()
    f.deps.probe.mockReturnValue(authorization.promise)
    const enabling = f.controller.setEnabled(true)
    f.setTasks([task('restored', TaskStatus.Completed)])
    f.deps.isReady.mockReturnValue(true)
    authorization.resolve()
    await enabling
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.controller.dispose()
  })

  it('cancels authorization when an enrolled task is removed', async () => {
    const f = fixture()
    const authorization = Promise.withResolvers<void>()
    f.deps.probe.mockReturnValue(authorization.promise)
    const enabling = f.controller.setEnabled(true)
    f.setTasks([])
    authorization.resolve()
    await enabling
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.controller.getState().phase).toBe('off')
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.controller.dispose()
  })

  it('checks clock jumps on task events before the interval can run', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(1_000)
    vi.setSystemTime(Date.now() + 3_600_000)
    f.controller.evaluate()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('invalidates preparation if the clock jumps while saving', async () => {
    const f = fixture()
    f.deps.save.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 3_600_000)
    })
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    expect(f.controller.getState().phase).toBe('waiting')
    f.controller.dispose()
  })

  it('does not allow a cancelled save to execute or release a newer preparation', async () => {
    const f = fixture()
    const newLease = { ...f.lease, release: vi.fn() }
    f.deps.prepare.mockReturnValueOnce(f.lease).mockReturnValueOnce(newLease)
    const oldSave = Promise.withResolvers<void>()
    const newSave = Promise.withResolvers<void>()
    f.deps.save
      .mockReturnValueOnce(oldSave.promise)
      .mockReturnValueOnce(newSave.promise)
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Seeding)])
    await vi.advanceTimersByTimeAsync(60_000)
    f.controller.cancel()
    await f.controller.setEnabled(true)
    await vi.advanceTimersByTimeAsync(60_000)
    oldSave.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(f.deps.perform).not.toHaveBeenCalled()
    expect(newLease.release).not.toHaveBeenCalled()
    newSave.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    expect(newLease.release).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('restarts the grace period for newly observed work that already completed', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(59_000)
    f.setTasks([
      task('one', TaskStatus.Completed),
      task('two', TaskStatus.Completed),
    ])
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it.each(['event', 'snapshot'] as const)(
    'invalidates a save when new completed work is observed by %s',
    async (delivery) => {
      const f = fixture()
      f.deps.save.mockImplementationOnce(async () => {
        const tasks = [
          task('one', TaskStatus.Completed),
          task('two', TaskStatus.Completed),
        ]
        if (delivery === 'event') f.setTasks(tasks)
        else f.deps.getTasks = () => tasks
      })
      await f.controller.setEnabled(true)
      f.setTasks([task('one', TaskStatus.Completed)])
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.deps.perform).not.toHaveBeenCalled()
      expect(f.controller.getState().phase).toBe('waiting')
      f.controller.dispose()
    }
  )

  it('cancels preparation when an existing task becomes unfinished even if it completes again before save returns', async () => {
    const f = fixture()
    f.deps.save.mockImplementationOnce(async () => {
      f.setTasks([task('one', TaskStatus.Downloading)])
      f.setTasks([task('one', TaskStatus.Completed)])
    })
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('waits for file finalization, saves before shutdown, and submits only once', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Finalizing, TransitionPhase.Renaming)])
    await vi.advanceTimersByTimeAsync(70_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.save).toHaveBeenCalledOnce()
    expect(f.deps.perform).toHaveBeenCalledOnce()
    expect(f.deps.save.mock.invocationCallOrder[0]).toBeLessThan(
      f.deps.perform.mock.invocationCallOrder[0]
    )
    await vi.advanceTimersByTimeAsync(90_000)
    f.controller.evaluate()
    expect(f.deps.perform).toHaveBeenCalledOnce()
    expect(f.lease.release).toHaveBeenCalledOnce()
  })

  it.each([
    TaskStatus.Paused,
    TaskStatus.Error,
    TaskStatus.Queued,
    TaskStatus.MetadataReady,
    TaskStatus.FetchingMetadata,
  ])('does not treat %s as completion', async (status) => {
    const f = fixture([task('one', status)])
    await f.controller.setEnabled(true)
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.controller.getState().phase).toBe('waiting')
    expect(f.deps.perform).not.toHaveBeenCalled()
  })

  it.each([{ tasks: [] }, { tasks: [task('old', TaskStatus.Completed)] }])(
    'does not shut down an empty or historical queue',
    async ({ tasks }) => {
      const f = fixture(tasks)
      await f.controller.setEnabled(true)
      await vi.advanceTimersByTimeAsync(90_000)
      expect(f.deps.perform).not.toHaveBeenCalled()
    }
  )

  it('cancels when participating tasks are removed', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.setTasks([])
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.controller.getState().phase).toBe('off')
    expect(f.deps.perform).not.toHaveBeenCalled()
  })

  it('restarts the full countdown after a new task completes', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(50_000)
    f.setTasks([task('one', TaskStatus.Completed), task('two')])
    expect(f.controller.getState().phase).toBe('waiting')
    f.setTasks([
      task('one', TaskStatus.Completed),
      task('two', TaskStatus.Completed),
    ])
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
  })

  it('allows finalized seeding and blocks reseeding transitions', async () => {
    const f = fixture([
      task('one', TaskStatus.Seeding, TransitionPhase.Reseeding),
    ])
    await f.controller.setEnabled(true)
    expect(f.controller.getState().phase).toBe('waiting')
    f.setTasks([task('one', TaskStatus.Seeding)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
  })

  it('cancels while an asynchronous save is in flight', async () => {
    const f = fixture()
    let resolve!: () => void
    f.deps.save.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done
        })
    )
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    await f.controller.setEnabled(false)
    resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    expect(f.controller.getState().phase).toBe('off')
  })

  it('does not execute after incoming work, persistence failure, or engine loss', async () => {
    for (const cause of ['incoming', 'save', 'engine'] as const) {
      const f = fixture()
      f.deps.save.mockImplementation(async () => {
        if (cause === 'incoming') f.lease.hasIncomingWork.mockReturnValue(true)
        if (cause === 'engine') f.deps.isReady.mockReturnValue(false)
        if (cause === 'save') throw new Error('disk full')
      })
      await f.controller.setEnabled(true)
      f.setTasks([task('one', TaskStatus.Completed)])
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.deps.perform).not.toHaveBeenCalled()
      expect(f.lease.release).toHaveBeenCalled()
      f.controller.dispose()
    }
  })

  it('times out preparation without letting its late continuation submit shutdown', async () => {
    const f = fixture()
    let resolve!: () => void
    f.lease.drain.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done
        })
    )
    await f.controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(70_000)
    expect(f.controller.getState().phase).toBe('failed')
    resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.save).not.toHaveBeenCalled()
    expect(f.deps.perform).not.toHaveBeenCalled()
  })

  it('cancels pending authorization and never arms after disposal', async () => {
    const f = fixture()
    let resolve!: () => void
    f.deps.probe.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done
        })
    )
    const enabling = f.controller.setEnabled(true)
    f.controller.dispose()
    resolve()
    await enabling
    expect(f.controller.getState().phase).toBe('off')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resets the countdown after a sleep or wall-clock discontinuity', async () => {
    const f = fixture([task('one', TaskStatus.Seeding)])
    await f.controller.setEnabled(true)
    await vi.advanceTimersByTimeAsync(50_000)
    vi.setSystemTime(Date.now() + 3600_000)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.controller.getState().deadline).toBe(Date.now() + 60_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.controller.interrupt()
    expect(f.controller.getState().phase).toBe('waiting')
  })

  it('reports platform rejection without retrying automatically', async () => {
    const f = fixture([task('one', TaskStatus.Seeding)])
    f.deps.perform.mockRejectedValue(new Error('permission denied'))
    await f.controller.setEnabled(true)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(f.controller.getState().phase).toBe('failed')
    expect(f.deps.perform).toHaveBeenCalledOnce()
  })
})

describe('CompletionShutdownController manual action mapping', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('maps the legacy manual request to shutdown with manual origin', async () => {
    const f = fixture()
    expect(f.controller.getState()).toEqual({
      supported: true,
      phase: 'off',
      deadline: null,
      error: null,
      action: 'shutdown',
      origin: 'manual',
      queueId: null,
      supportedActions: ['quit', 'sleep', 'shutdown'],
    })
    await f.controller.setEnabled(true)
    expect(f.deps.probe).toHaveBeenCalledWith('shutdown')
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
    expect(f.deps.save).toHaveBeenCalledWith({
      action: 'shutdown',
      origin: 'manual',
      queueId: null,
      taskIds: ['one'],
    })
    expect(f.controller.getState()).toMatchObject({
      phase: 'requested',
      origin: 'manual',
    })
    f.controller.dispose()
  })

  it('keeps the legacy shutdown-only dependency shape working', async () => {
    const f = fixture()
    const { supportedActions: _a, perform: _p, ...common } = f.deps
    const requestShutdown = vi.fn(async () => {})
    const controller = new CompletionShutdownController({
      ...common,
      supported: true,
      requestShutdown,
    })
    expect(controller.supportedActions).toEqual(['shutdown'])
    await expect(
      controller.armForTasks(['one'], 'sleep', { queueId: 'q' })
    ).rejects.toMatchObject({ reason: 'unsupported' })
    await controller.setEnabled(true)
    f.setTasks([task('one', TaskStatus.Completed)])
    controller.evaluate()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(requestShutdown).toHaveBeenCalledOnce()
    controller.dispose()
    f.controller.dispose()
  })

  it('reports supported as shutdown support and fails unsupported manual actions', async () => {
    const f = fixture()
    f.deps.supportedActions = ['quit']
    const controller = new CompletionShutdownController(f.deps)
    expect(controller.getState().supported).toBe(false)
    expect(controller.supportedActions).toEqual(['quit'])
    const state = await controller.setEnabled(true)
    expect(state).toMatchObject({ phase: 'failed', error: 'unavailable' })
    expect(f.deps.probe).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('returns to off after a sleep request so the intent can be armed again', async () => {
    const f = fixture()
    await f.controller.setEnabled(true, 'sleep')
    f.setTasks([task('one', TaskStatus.Completed)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('sleep')
    expect(f.deps.onState).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'requested', action: 'sleep' })
    )
    expect(f.controller.getState()).toMatchObject({
      phase: 'off',
      action: 'sleep',
    })
    expect(f.lease.release).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })
})

describe('CompletionShutdownController.armForTasks', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const queue = { queueId: 'night' }

  it('gates readiness only on the armed tasks', async () => {
    const f = fixture([
      task('a', TaskStatus.Completed),
      task('b', TaskStatus.Seeding),
      task('unrelated-paused', TaskStatus.Paused),
      task('unrelated-active', TaskStatus.Downloading),
    ])
    const state = await f.controller.armForTasks(['a', 'b'], 'sleep', queue)
    expect(state).toMatchObject({
      phase: 'countdown',
      action: 'sleep',
      origin: 'queue',
      queueId: 'night',
    })
    expect(f.deps.probe).toHaveBeenCalledWith('sleep')
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('sleep')
    expect(f.deps.save).toHaveBeenCalledWith({
      action: 'sleep',
      origin: 'queue',
      queueId: 'night',
      taskIds: ['a', 'b'],
    })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it('ignores restored history: armed tasks count even if already completed', async () => {
    const f = fixture([task('done', TaskStatus.Completed)])
    await f.controller.armForTasks(['done'], 'shutdown', queue)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
    f.controller.dispose()
  })

  it('waits while an armed task is unfinished and restarts the countdown when it regresses', async () => {
    const f = fixture([task('a'), task('other', TaskStatus.Paused)])
    await f.controller.armForTasks(['a'], 'quit', queue)
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.controller.getState().phase).toBe('waiting')
    f.setTasks([task('a', TaskStatus.Completed), task('other')])
    await vi.advanceTimersByTimeAsync(30_000)
    f.setTasks([task('a', TaskStatus.Downloading), task('other')])
    expect(f.controller.getState().phase).toBe('waiting')
    f.setTasks([task('a', TaskStatus.Completed), task('other')])
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('quit')
    f.controller.dispose()
  })

  it('aborts on cancellation during the countdown without performing anything', async () => {
    const f = fixture([task('a', TaskStatus.Completed)])
    await f.controller.armForTasks(['a'], 'shutdown', queue)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.controller.getState().phase).toBe('countdown')
    await f.controller.setEnabled(false)
    expect(f.controller.getState()).toMatchObject({
      phase: 'off',
      origin: 'queue',
      queueId: 'night',
    })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels when an armed task is removed', async () => {
    const f = fixture([task('a', TaskStatus.Completed), task('b')])
    await f.controller.armForTasks(['a'], 'shutdown', queue)
    f.setTasks([task('b')])
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.controller.getState().phase).toBe('off')
    expect(f.deps.perform).not.toHaveBeenCalled()
  })

  it('resets the countdown after a clock jump', async () => {
    const f = fixture([task('a', TaskStatus.Completed)])
    await f.controller.armForTasks(['a'], 'shutdown', queue)
    await vi.advanceTimersByTimeAsync(30_000)
    vi.setSystemTime(Date.now() + 3_600_000)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.controller.getState().deadline).toBe(Date.now() + 60_000)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.deps.perform).toHaveBeenCalledOnce()
    f.controller.dispose()
  })

  it.each([
    {
      name: 'an unsupported action',
      supportedActions: ['quit'] as CompletionAction[],
      ids: ['a'],
      queueId: 'night',
      reason: 'unsupported',
    },
    {
      name: 'an empty task list',
      supportedActions: ['shutdown'] as CompletionAction[],
      ids: ['', ''],
      queueId: 'night',
      reason: 'invalid',
    },
    {
      name: 'an empty queue id',
      supportedActions: ['shutdown'] as CompletionAction[],
      ids: ['a'],
      queueId: '',
      reason: 'invalid',
    },
  ])(
    'rejects $name up front without touching an active manual arm',
    async ({ supportedActions, ids, queueId, reason }) => {
      const f = fixture([task('a')])
      f.deps.supportedActions = supportedActions
      const controller = new CompletionShutdownController(f.deps)
      await controller.setEnabled(true, 'quit')
      const before = controller.getState()
      f.deps.onState.mockClear()
      f.deps.probe.mockClear()
      const arming = controller.armForTasks(ids, 'shutdown', { queueId })
      await expect(arming).rejects.toBeInstanceOf(CompletionArmRejectedError)
      await expect(arming).rejects.toMatchObject({ reason })
      expect(controller.getState()).toEqual(before)
      expect(f.deps.onState).not.toHaveBeenCalled()
      expect(f.deps.probe).not.toHaveBeenCalled()
      controller.dispose()
    }
  )

  it('rejects after disposal and while an action is already requested', async () => {
    const f = fixture([task('a', TaskStatus.Completed)])
    await f.controller.armForTasks(['a'], 'shutdown', queue)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.controller.getState().phase).toBe('requested')
    await expect(
      f.controller.armForTasks(['a'], 'quit', { queueId: 'other' })
    ).rejects.toMatchObject({ reason: 'requested' })
    expect(f.controller.getState()).toMatchObject({
      phase: 'requested',
      queueId: 'night',
    })
    f.controller.dispose()
    await expect(
      f.controller.armForTasks(['a'], 'quit', queue)
    ).rejects.toMatchObject({ reason: 'disposed' })
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
  })

  it('reports authorization failure as failed/unavailable', async () => {
    const f = fixture([task('a', TaskStatus.Completed)])
    f.deps.probe.mockRejectedValueOnce(new Error('not authorized'))
    const state = await f.controller.armForTasks(['a'], 'sleep', queue)
    expect(state).toMatchObject({
      phase: 'failed',
      error: 'unavailable',
      origin: 'queue',
    })
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
  })

  it('rejects a queue arm while a manual arm is pending and keeps the manual arm', async () => {
    const f = fixture([task('a', TaskStatus.Completed), task('b')])
    await f.controller.setEnabled(true)
    const before = f.controller.getState()
    expect(before).toMatchObject({ phase: 'waiting', origin: 'manual' })
    f.deps.onState.mockClear()
    f.deps.probe.mockClear()
    const arming = f.controller.armForTasks(['a'], 'sleep', queue)
    await expect(arming).rejects.toBeInstanceOf(CompletionArmRejectedError)
    await expect(arming).rejects.toMatchObject({ reason: 'manualActive' })
    expect(f.controller.getState()).toEqual(before)
    expect(f.deps.onState).not.toHaveBeenCalled()
    expect(f.deps.probe).not.toHaveBeenCalled()
    // The manual arm still waits for every download, including `b`.
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.setTasks([
      task('a', TaskStatus.Completed),
      task('b', TaskStatus.Completed),
    ])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
    f.controller.dispose()
  })

  it.each(['countdown', 'preparing'] as const)(
    'rejects a queue arm while a manual arm is in %s',
    async (phase) => {
      const f = fixture([task('a')])
      const save = Promise.withResolvers<void>()
      f.deps.save.mockReturnValueOnce(save.promise)
      await f.controller.setEnabled(true, 'quit')
      f.setTasks([task('a', TaskStatus.Completed)])
      await vi.advanceTimersByTimeAsync(phase === 'countdown' ? 30_000 : 60_000)
      expect(f.controller.getState().phase).toBe(phase)
      await expect(
        f.controller.armForTasks(['a'], 'sleep', queue)
      ).rejects.toMatchObject({ reason: 'manualActive' })
      expect(f.controller.getState()).toMatchObject({ phase, origin: 'manual' })
      save.resolve()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('quit')
      f.controller.dispose()
    }
  )

  it('rejects a queue arm while manual authorization is still pending', async () => {
    const f = fixture([task('a')])
    const authorization = Promise.withResolvers<void>()
    f.deps.probe.mockReturnValueOnce(authorization.promise)
    const manual = f.controller.setEnabled(true)
    f.setTasks([task('a', TaskStatus.Completed)])
    await expect(
      f.controller.armForTasks(['a'], 'quit', queue)
    ).rejects.toMatchObject({ reason: 'manualActive' })
    authorization.resolve()
    expect(await manual).toMatchObject({ phase: 'countdown', origin: 'manual' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
    f.controller.dispose()
  })

  it('accepts a queue arm after a manual arm was cancelled or failed', async () => {
    const f = fixture([task('a', TaskStatus.Completed)])
    await f.controller.setEnabled(true)
    await f.controller.setEnabled(false)
    await f.controller.armForTasks(['a'], 'sleep', queue)
    expect(f.controller.getState()).toMatchObject({ origin: 'queue' })
    f.controller.dispose()
  })

  it('supersedes an earlier queue arm in preparation without letting it perform', async () => {
    const f = fixture([
      task('a', TaskStatus.Completed),
      task('b', TaskStatus.Completed),
    ])
    const oldSave = Promise.withResolvers<void>()
    f.deps.save.mockReturnValueOnce(oldSave.promise)
    await f.controller.armForTasks(['a'], 'shutdown', { queueId: 'first' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.controller.getState().phase).toBe('preparing')
    await f.controller.armForTasks(['b'], 'quit', { queueId: 'second' })
    expect(f.deps.onState).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'off', queueId: 'first' })
    )
    expect(f.lease.release).toHaveBeenCalled()
    oldSave.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(f.deps.perform).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('quit')
    expect(f.controller.getState()).toMatchObject({ queueId: 'second' })
    f.controller.dispose()
  })

  it('lets a manual enable replace a pending queue arm and announces it', async () => {
    const f = fixture([task('a'), task('b')])
    await f.controller.armForTasks(['a'], 'sleep', queue)
    f.deps.onState.mockClear()
    const state = await f.controller.setEnabled(true, 'shutdown')
    expect(state).toMatchObject({
      phase: 'waiting',
      origin: 'manual',
      action: 'shutdown',
      queueId: null,
    })
    const phases = f.deps.onState.mock.calls.map(([s]) => ({
      phase: s.phase,
      origin: s.origin,
      action: s.action,
      queueId: s.queueId,
    }))
    expect(phases.slice(0, 2)).toEqual([
      { phase: 'off', origin: 'queue', action: 'sleep', queueId: 'night' },
      { phase: 'waiting', origin: 'manual', action: 'shutdown', queueId: null },
    ])
    // Manual now waits for every task, so `a` alone no longer suffices.
    f.setTasks([task('a', TaskStatus.Completed), task('b')])
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.setTasks([
      task('a', TaskStatus.Completed),
      task('b', TaskStatus.Completed),
    ])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('shutdown')
    f.controller.dispose()
  })

  it('lets a manual enable replace a queue arm in countdown', async () => {
    const f = fixture([task('a', TaskStatus.Completed), task('b')])
    await f.controller.armForTasks(['a'], 'quit', queue)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(f.controller.getState().phase).toBe('countdown')
    await f.controller.setEnabled(true, 'sleep')
    expect(f.deps.onState).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'off', origin: 'queue' })
    )
    await vi.advanceTimersByTimeAsync(90_000)
    expect(f.deps.perform).not.toHaveBeenCalled()
    f.setTasks([
      task('a', TaskStatus.Completed),
      task('b', TaskStatus.Completed),
    ])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.deps.perform).toHaveBeenCalledExactlyOnceWith('sleep')
    f.controller.dispose()
  })

  it('keeps a repeated manual enable a no-op', async () => {
    const f = fixture()
    await f.controller.setEnabled(true)
    f.deps.onState.mockClear()
    f.deps.probe.mockClear()
    const state = await f.controller.setEnabled(true, 'sleep')
    expect(state).toMatchObject({ phase: 'waiting', action: 'shutdown' })
    expect(f.deps.onState).not.toHaveBeenCalled()
    expect(f.deps.probe).not.toHaveBeenCalled()
    f.controller.dispose()
  })

  it('populates supportedActions in every snapshot without sharing the array', () => {
    const f = fixture()
    const state = f.controller.getState()
    expect(state.supportedActions).toEqual(['quit', 'sleep', 'shutdown'])
    state.supportedActions.push('quit')
    expect(f.controller.getState().supportedActions).toHaveLength(3)
  })
})
