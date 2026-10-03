import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { queueHostCapabilitiesSchema } from '@shared/schemas/download-queue'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ openPath: vi.fn(async () => '') }))
vi.mock('electron', () => ({ shell: { openPath: mocks.openPath } }))
vi.mock('@core/logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn() }),
}))

import { CompletionArmRejectedError } from '@core/task/completion-shutdown-controller'
import { createDesktopQueueHostActions } from './queue-host-actions'

function setup(supportedActions: ('quit' | 'sleep' | 'shutdown')[] = []) {
  const completion = {
    supportedActions,
    requestQueuePowerAction: vi.fn(async () => {}),
  }
  const log = { info: vi.fn(), warn: vi.fn() }
  const host = createDesktopQueueHostActions({ completion, log })
  return { host, completion, log }
}

const absolute = path.resolve('/downloads/report.pdf')

describe('desktop queue host actions', () => {
  afterEach(() => vi.clearAllMocks())

  it('reports the platform power actions and openPath support', () => {
    const full = setup(['quit', 'sleep', 'shutdown']).host.capabilities()
    expect(queueHostCapabilitiesSchema.parse(full)).toEqual({
      powerActions: ['quit', 'sleep', 'shutdown'],
      openPath: true,
    })
    expect(setup(['quit']).host.capabilities()).toEqual({
      powerActions: ['quit'],
      openPath: true,
    })
  })

  it('opens absolute paths through the Electron shell', async () => {
    const { host, log } = setup()
    await host.openPath(absolute)
    expect(mocks.openPath).toHaveBeenCalledExactlyOnceWith(absolute)
    expect(log.warn).not.toHaveBeenCalled()
  })

  it.each([
    'relative/file.txt',
    '',
    `${absolute}\0.exe`,
    '\\\\?\\C:\\Windows\\notepad.exe',
    '\\\\.\\PhysicalDrive0',
  ])('rejects %j without opening it', async (target) => {
    const { host, log } = setup()
    await expect(host.openPath(target)).resolves.toBeUndefined()
    expect(mocks.openPath).not.toHaveBeenCalled()
    expect(log.warn).toHaveBeenCalledOnce()
  })

  it.each([
    ['an error string', () => Promise.resolve('No application')],
    ['a rejection', () => Promise.reject(new Error('boom'))],
  ])('logs %s from the shell without throwing', async (_name, impl) => {
    const { host, log } = setup()
    mocks.openPath.mockImplementationOnce(impl)
    await expect(host.openPath(absolute)).resolves.toBeUndefined()
    expect(log.warn).toHaveBeenCalledOnce()
  })

  it('forwards power actions to the completion controller', async () => {
    const { host, completion } = setup(['sleep'])
    const taskIds = ['a', 'b']
    await host.requestPowerAction('sleep', { queueId: 'night', taskIds })
    expect(completion.requestQueuePowerAction).toHaveBeenCalledWith('sleep', {
      queueId: 'night',
      taskIds: ['a', 'b'],
    })
  })

  it('logs and propagates a power action that could not be armed', async () => {
    const { host, completion, log } = setup(['shutdown'])
    completion.requestQueuePowerAction.mockRejectedValueOnce(
      new Error('unsupported')
    )
    await expect(
      host.requestPowerAction('shutdown', { queueId: 'q', taskIds: ['a'] })
    ).rejects.toThrow('unsupported')
    expect(log.warn).toHaveBeenCalledOnce()
  })

  it('logs a manualActive refusal at info level without failing', async () => {
    const { host, completion, log } = setup(['shutdown'])
    completion.requestQueuePowerAction.mockRejectedValueOnce(
      new CompletionArmRejectedError('manualActive')
    )
    await expect(
      host.requestPowerAction('shutdown', { queueId: 'q', taskIds: ['a'] })
    ).resolves.toBeUndefined()
    expect(log.info).toHaveBeenCalledOnce()
    expect(log.warn).not.toHaveBeenCalled()
  })

  it.each(['unsupported', 'requested', 'invalid'] as const)(
    'logs and re-throws a %s refusal',
    async (reason) => {
      const { host, completion, log } = setup(['shutdown'])
      completion.requestQueuePowerAction.mockRejectedValueOnce(
        new CompletionArmRejectedError(reason)
      )
      await expect(
        host.requestPowerAction('shutdown', { queueId: 'q', taskIds: ['a'] })
      ).rejects.toMatchObject({ reason })
      expect(log.warn).toHaveBeenCalledOnce()
      expect(log.info).not.toHaveBeenCalled()
    }
  )

  describe('resolveDirectory', () => {
    let dir: string | null = null
    afterEach(async () => {
      if (dir) await rm(dir, { recursive: true, force: true })
      dir = null
    })

    it('reuses the desktop directory resolution', async () => {
      dir = await mkdtemp(path.join(tmpdir(), 'queue-host-'))
      const { host } = setup()
      await expect(host.resolveDirectory(dir)).resolves.toBeTypeOf('string')
      await expect(host.resolveDirectory('relative')).rejects.toMatchObject({
        code: 'EINVAL',
      })
      await expect(
        host.resolveDirectory(path.join(dir, 'missing'))
      ).rejects.toMatchObject({ code: 'ENOENT' })
    })
  })
})
