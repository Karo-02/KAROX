import { TaskStatus } from '@shared/types/task'
import { describe, expect, it, vi } from 'vitest'
import { createCompletionSave } from './completion-save'

function deps(stats: { activeTasks: number; waitingTasks: number }) {
  return {
    getGlobalStats: vi.fn(async () => stats),
    getTasks: () => [{ status: TaskStatus.Seeding }],
    save: vi.fn(async () => {}),
  }
}

describe('createCompletionSave', () => {
  it('refuses a manual action while the engine has unfinished downloads', async () => {
    const d = deps({ activeTasks: 2, waitingTasks: 0 })
    await expect(createCompletionSave(d)({ origin: 'manual' })).rejects.toThrow(
      'Engine still has unfinished downloads'
    )
    expect(d.save).not.toHaveBeenCalled()
  })

  it('saves a manual action once only seeding remains', async () => {
    const d = deps({ activeTasks: 1, waitingTasks: 0 })
    await createCompletionSave(d)({ origin: 'manual' })
    expect(d.save).toHaveBeenCalledOnce()
  })

  it('skips the global unfinished check for a queue action', async () => {
    const d = deps({ activeTasks: 5, waitingTasks: 3 })
    await createCompletionSave(d)({ origin: 'queue' })
    expect(d.getGlobalStats).not.toHaveBeenCalled()
    expect(d.save).toHaveBeenCalledOnce()
  })
})
