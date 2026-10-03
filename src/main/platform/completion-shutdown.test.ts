import { EventBus } from '@core/events/event-bus'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import {
  type DownloadTask,
  TaskStatus,
  TransitionPhase,
} from '@shared/types/task'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  dialog: vi.fn(),
  errorBox: vi.fn(),
  poweroff: vi.fn(async () => {}),
  sleep: vi.fn(async () => {}),
  systemSupported: true,
  probe: vi.fn(async () => {}),
  start: vi.fn(() => 42),
  stop: vi.fn(),
  monitorOn: vi.fn(),
  monitorOff: vi.fn(),
  remove: vi.fn(),
}))
vi.mock('electron', () => ({
  dialog: { showMessageBox: mocks.dialog, showErrorBox: mocks.errorBox },
  ipcMain: { removeHandler: mocks.remove },
  powerSaveBlocker: { start: mocks.start, stop: mocks.stop },
  powerMonitor: { on: mocks.monitorOn, off: mocks.monitorOff },
}))
vi.mock('../ipc/trusted-ipc', () => ({
  registerTrustedIpcHandler: (
    channel: string,
    handler: (...args: unknown[]) => unknown
  ) => mocks.handlers.set(channel, handler),
}))
vi.mock('./system-shutdown', () => ({
  createSystemShutdown: () => ({
    supported: mocks.systemSupported,
    probe: mocks.probe,
    requestShutdown: mocks.poweroff,
    requestSleep: mocks.sleep,
  }),
}))

import { setupCompletionShutdown } from './completion-shutdown'

describe('desktop completion shutdown wiring', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.handlers.clear()
    mocks.systemSupported = true
  })
  afterEach(() => vi.useRealTimers())

  function setup(
    overrides: Partial<Parameters<typeof setupCompletionShutdown>[0]> = {}
  ) {
    const eventBus = new EventBus()
    const parent = { isDestroyed: () => false } as BrowserWindow
    let tasks = [
      {
        id: 'one',
        status: TaskStatus.Downloading,
        transitionPhase: TransitionPhase.Idle,
      },
    ] as DownloadTask[]
    const broadcast = vi.fn()
    const dispose = setupCompletionShutdown({
      eventBus,
      getTasks: () => tasks,
      isReady: () => true,
      waitForReady: async () => {},
      prepare: () => ({
        drain: async () => {},
        hasIncomingWork: () => false,
        release: () => {},
      }),
      save: async () => {},
      broadcast,
      translate: (key) => key,
      logError: vi.fn(),
      getMainWindow: () => parent,
      showMainWindow: vi.fn(),
      ...overrides,
    })
    return {
      parent,
      dispose,
      handle: dispose,
      broadcast,
      finish: () => {
        tasks = tasks.map((task) => ({ ...task, status: TaskStatus.Completed }))
        eventBus.emit(Events.TaskUpdated, tasks)
      },
      enable: () =>
        mocks.handlers.get(Commands.SetCompletionShutdown)?.(
          {},
          { enabled: true }
        ),
    }
  }

  it('enrolls restored active work before waiting for system authorization', async () => {
    const restored = Promise.withResolvers<void>()
    const authorized = Promise.withResolvers<void>()
    mocks.probe.mockReturnValueOnce(authorized.promise)
    mocks.dialog.mockImplementation(() => new Promise(() => {}))
    const f = setup({ waitForReady: () => restored.promise })
    const enabling = f.enable()
    restored.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.probe).toHaveBeenCalledOnce()
    f.finish()
    authorized.resolve()
    await enabling
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.poweroff).toHaveBeenCalledOnce()
    f.dispose()
  })

  it.each(['missing', 'destroyed', 'show-failure'])(
    'cancels when the window is %s',
    async (failure) => {
      const f = setup(
        failure === 'missing'
          ? { getMainWindow: () => null }
          : failure === 'destroyed'
            ? {
                getMainWindow: () =>
                  ({ isDestroyed: () => true }) as BrowserWindow,
              }
            : {
                showMainWindow: () => {
                  throw new Error('window failed')
                },
              }
      )
      await f.enable()
      f.finish()
      await vi.advanceTimersByTimeAsync(65_000)
      expect(mocks.poweroff).not.toHaveBeenCalled()
      expect(mocks.dialog).not.toHaveBeenCalled()
      f.dispose()
    }
  )

  it('publishes the initial snapshot, validates IPC, and uses a cancellable parented dialog', async () => {
    let close!: () => void
    mocks.dialog.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          close = resolve
        })
    )
    const f = setup()
    expect(f.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'off' })
    )
    expect(() =>
      mocks.handlers.get(Commands.SetCompletionShutdown)?.(
        {},
        { enabled: 'yes' }
      )
    ).toThrow()
    await f.enable()
    f.finish()
    expect(mocks.dialog).toHaveBeenCalledWith(
      f.parent,
      expect.objectContaining({ signal: expect.any(AbortSignal), cancelId: 0 })
    )
    close()
    await vi.advanceTimersByTimeAsync(65_000)
    expect(mocks.poweroff).not.toHaveBeenCalled()
    expect(mocks.stop).toHaveBeenCalledWith(42)
    f.dispose()
    expect(mocks.remove).toHaveBeenCalledWith(Commands.SetCompletionShutdown)
    expect(mocks.remove).toHaveBeenCalledWith(Queries.GetCompletionShutdown)
  })

  it('closes the native countdown at the deadline without interpreting its abort as user cancellation', async () => {
    let signal!: AbortSignal
    mocks.dialog.mockImplementation(
      (_parent, options) =>
        new Promise<void>((resolve) => {
          signal = options.signal
          signal.addEventListener('abort', () => resolve())
        })
    )
    const f = setup()
    await f.enable()
    f.finish()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(signal.aborted).toBe(true)
    expect(mocks.poweroff).toHaveBeenCalledOnce()
    f.dispose()
  })

  it('honors cancellation on the last second of the countdown', async () => {
    const dismissed = Promise.withResolvers<void>()
    mocks.dialog.mockReturnValueOnce(dismissed.promise)
    const f = setup()
    await f.enable()
    f.finish()
    await vi.advanceTimersByTimeAsync(59_000)
    dismissed.resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(mocks.poweroff).not.toHaveBeenCalled()
    expect(f.broadcast).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'off' })
    )
    f.dispose()
  })

  it('ignores the late result from a dialog aborted by suspend/resume', async () => {
    const oldDialog = Promise.withResolvers<void>()
    const newDialog = Promise.withResolvers<void>()
    mocks.dialog
      .mockReturnValueOnce(oldDialog.promise)
      .mockReturnValueOnce(newDialog.promise)
    const f = setup()
    await f.enable()
    f.finish()
    await vi.advanceTimersByTimeAsync(59_000)
    const suspend = mocks.monitorOn.mock.calls.find(
      ([event]) => event === 'suspend'
    )?.[1]
    expect(suspend).toBeTypeOf('function')
    suspend()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(mocks.dialog).toHaveBeenCalledTimes(2)
    oldDialog.resolve()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(mocks.poweroff).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(mocks.poweroff).toHaveBeenCalledOnce()
    newDialog.resolve()
    f.dispose()
  })

  it.each(['reject', 'throw'])(
    'cancels the power action if its dialog fails with %s',
    async (failure) => {
      if (failure === 'reject')
        mocks.dialog.mockRejectedValue(new Error('dialog failed'))
      else
        mocks.dialog.mockImplementation(() => {
          throw new Error('dialog failed')
        })
      const f = setup()
      await f.enable()
      f.finish()
      await vi.advanceTimersByTimeAsync(65_000)
      expect(mocks.poweroff).not.toHaveBeenCalled()
      f.dispose()
    }
  )

  describe('power actions', () => {
    function quitController() {
      return { markForceQuit: vi.fn(), requestQuit: vi.fn() }
    }

    it('derives supported actions from the system adapter and quit wiring', () => {
      const withQuit = setup({ quitController: quitController() })
      expect(withQuit.handle.supportedActions).toEqual([
        'quit',
        'sleep',
        'shutdown',
      ])
      withQuit.dispose()
      mocks.systemSupported = false
      const confined = setup({ quitController: quitController() })
      expect(confined.handle.supportedActions).toEqual(['quit'])
      expect(confined.broadcast).toHaveBeenCalledWith(
        expect.objectContaining({
          supported: false,
          supportedActions: ['quit'],
        })
      )
      confined.dispose()
      const legacy = setup()
      expect(legacy.handle.supportedActions).toEqual([])
      legacy.dispose()
    })

    it('arms a queue sleep with queue-aware dialog text and sleeps once', async () => {
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const f = setup({
        getQueueName: (id) => (id === 'night' ? 'Night' : null),
      })
      await f.handle.requestQueuePowerAction('sleep', {
        queueId: 'night',
        taskIds: ['one'],
      })
      expect(mocks.probe).toHaveBeenCalledWith('sleep')
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({
          phase: 'waiting',
          action: 'sleep',
          origin: 'queue',
          queueId: 'night',
        })
      )
      f.finish()
      expect(mocks.dialog).toHaveBeenCalledWith(
        f.parent,
        expect.objectContaining({
          message: 'panel.downloads.completionShutdown.sleep.countdown',
          detail: 'panel.downloads.completionShutdown.queue.detail',
        })
      )
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.sleep).toHaveBeenCalledOnce()
      expect(mocks.poweroff).not.toHaveBeenCalled()
      f.dispose()
    })

    it('names the builtin Main queue through its locale key', async () => {
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const translate = vi.fn((key: string) => key)
      const f = setup({ translate, getQueueName: () => null })
      await f.handle.requestQueuePowerAction('shutdown', {
        queueId: 'main',
        taskIds: ['one'],
      })
      f.finish()
      expect(translate).toHaveBeenCalledWith(
        'panel.downloads.completionShutdown.queue.detail',
        { name: 'queues.main' }
      )
      f.dispose()
    })

    it('falls back to the action detail when a queue name is unknown', async () => {
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const f = setup({ quitController: quitController() })
      await f.handle.requestQueuePowerAction('quit', {
        queueId: 'gone',
        taskIds: ['one'],
      })
      f.finish()
      expect(mocks.dialog).toHaveBeenCalledWith(
        f.parent,
        expect.objectContaining({
          message: 'panel.downloads.completionShutdown.quit.countdown',
          detail: 'panel.downloads.completionShutdown.quit.detail',
        })
      )
      f.dispose()
    })

    it('quits through the quit controller without probing the system', async () => {
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const quit = quitController()
      const f = setup({ quitController: quit })
      await f.handle.requestQueuePowerAction('quit', {
        queueId: 'night',
        taskIds: ['one'],
      })
      expect(mocks.probe).not.toHaveBeenCalled()
      f.finish()
      await vi.advanceTimersByTimeAsync(59_000)
      expect(quit.requestQuit).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(quit.markForceQuit).toHaveBeenCalledOnce()
      expect(quit.requestQuit).toHaveBeenCalledOnce()
      expect(quit.markForceQuit.mock.invocationCallOrder[0]).toBeLessThan(
        quit.requestQuit.mock.invocationCallOrder[0]
      )
      expect(mocks.poweroff).not.toHaveBeenCalled()
      expect(mocks.sleep).not.toHaveBeenCalled()
      f.dispose()
    })

    it('aborts a queue action when its countdown dialog is cancelled', async () => {
      const dismissed = Promise.withResolvers<void>()
      mocks.dialog.mockReturnValueOnce(dismissed.promise)
      const f = setup()
      await f.handle.requestQueuePowerAction('shutdown', {
        queueId: 'night',
        taskIds: ['one'],
      })
      f.finish()
      await vi.advanceTimersByTimeAsync(30_000)
      dismissed.resolve()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.poweroff).not.toHaveBeenCalled()
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({ phase: 'off', origin: 'queue' })
      )
      expect(mocks.stop).toHaveBeenCalledWith(42)
      f.dispose()
    })

    it('rejects unsupported, unauthorized, or cancelled queue arms', async () => {
      const f = setup()
      await expect(
        f.handle.requestQueuePowerAction('quit', {
          queueId: 'night',
          taskIds: ['one'],
        })
      ).rejects.toThrow('unsupported')
      mocks.probe.mockRejectedValueOnce(new Error('not authorized'))
      await expect(
        f.handle.requestQueuePowerAction('sleep', {
          queueId: 'night',
          taskIds: ['one'],
        })
      ).rejects.toThrow('not armed (failed)')
      await expect(
        f.handle.requestQueuePowerAction('shutdown', {
          queueId: 'night',
          taskIds: ['missing'],
        })
      ).rejects.toThrow('not armed (off)')
      await vi.advanceTimersByTimeAsync(90_000)
      expect(mocks.poweroff).not.toHaveBeenCalled()
      expect(mocks.sleep).not.toHaveBeenCalled()
      f.dispose()
    })

    it('refuses a queue arm while a manual arm is pending', async () => {
      const f = setup()
      await f.enable()
      await expect(
        f.handle.requestQueuePowerAction('sleep', {
          queueId: 'night',
          taskIds: ['one'],
        })
      ).rejects.toMatchObject({ reason: 'manualActive' })
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({ phase: 'waiting', origin: 'manual' })
      )
      f.dispose()
    })

    it('lets a manual IPC enable replace a pending queue arm', async () => {
      const f = setup()
      await f.handle.requestQueuePowerAction('sleep', {
        queueId: 'night',
        taskIds: ['one'],
      })
      const state = await f.enable()
      expect(state).toMatchObject({ phase: 'waiting', origin: 'manual' })
      expect(f.broadcast).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'off', origin: 'queue' })
      )
      f.dispose()
    })

    it('treats a Windows sleep still running at its deadline as done, and ignores its late failure', async () => {
      const actual =
        await vi.importActual<typeof import('./system-shutdown')>(
          './system-shutdown'
        )
      const exit = Promise.withResolvers<void>()
      const log = { debug: vi.fn() }
      mocks.sleep.mockImplementationOnce(() =>
        actual
          .createSystemShutdown('win32', {}, vi.fn(), {
            launch: () => exit.promise,
            log,
          })
          .requestSleep()
      )
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const f = setup()
      await f.handle.requestQueuePowerAction('sleep', {
        queueId: 'night',
        taskIds: ['one'],
      })
      f.finish()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.sleep).toHaveBeenCalledOnce()
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({ phase: 'requested', action: 'sleep' })
      )
      await vi.advanceTimersByTimeAsync(15_000)
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({ phase: 'off', action: 'sleep', error: null })
      )
      const calls = f.broadcast.mock.calls.length
      exit.reject(new Error('Command failed: exit code 1'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(log.debug).toHaveBeenCalledOnce()
      expect(f.broadcast).toHaveBeenCalledTimes(calls)
      expect(mocks.errorBox).not.toHaveBeenCalled()
      f.dispose()
    })

    it('shows the sleep failure dialog when the command fails inside its window', async () => {
      const actual =
        await vi.importActual<typeof import('./system-shutdown')>(
          './system-shutdown'
        )
      const exit = Promise.withResolvers<void>()
      mocks.sleep.mockImplementationOnce(() =>
        actual
          .createSystemShutdown('win32', {}, vi.fn(), {
            launch: () => exit.promise,
            log: { debug: vi.fn() },
          })
          .requestSleep()
      )
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const f = setup()
      await f.handle.requestQueuePowerAction('sleep', {
        queueId: 'night',
        taskIds: ['one'],
      })
      f.finish()
      await vi.advanceTimersByTimeAsync(62_000)
      exit.reject(new Error('Command failed: exit code 1'))
      await vi.advanceTimersByTimeAsync(0)
      expect(f.broadcast).toHaveBeenLastCalledWith(
        expect.objectContaining({ phase: 'failed', error: 'failed' })
      )
      expect(mocks.errorBox).toHaveBeenCalledExactlyOnceWith(
        'Motrix',
        'panel.downloads.completionShutdown.sleep.failed'
      )
      f.dispose()
    })

    it('passes the manual action from IPC and keeps shutdown as the default', async () => {
      mocks.dialog.mockImplementation(() => new Promise(() => {}))
      const f = setup()
      const state = await mocks.handlers.get(Commands.SetCompletionShutdown)?.(
        {},
        { enabled: true, action: 'sleep' }
      )
      expect(state).toMatchObject({
        phase: 'waiting',
        action: 'sleep',
        origin: 'manual',
      })
      f.finish()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.sleep).toHaveBeenCalledOnce()
      expect(mocks.poweroff).not.toHaveBeenCalled()
      f.dispose()
    })
  })
})
