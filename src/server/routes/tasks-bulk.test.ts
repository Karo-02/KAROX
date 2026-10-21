import Fastify from 'fastify'
import { describe, expect, it, vi } from 'vitest'
import { registerTasksBulkRoutes, type TasksBulkDeps } from './tasks-bulk'

function createDeps(): TasksBulkDeps & {
  pauseAll: ReturnType<typeof vi.fn>
  resumeAll: ReturnType<typeof vi.fn>
} {
  return {
    pauseAll: vi.fn(async () => ({ succeeded: [], failed: [] })),
    resumeAll: vi.fn(async () => ({ succeeded: [], failed: [] })),
  }
}

describe('tasks-bulk routes', () => {
  it('POST /api/tasks/pause-all runs the shared Pause all action', async () => {
    const app = Fastify()
    const deps = createDeps()
    registerTasksBulkRoutes(app, deps)
    const res = await app.inject({
      method: 'POST',
      url: '/api/tasks/pause-all',
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true })
    expect(deps.pauseAll).toHaveBeenCalledTimes(1)
    expect(deps.resumeAll).not.toHaveBeenCalled()
    await app.close()
  })

  it('POST /api/tasks/resume-all runs the shared Resume all action', async () => {
    const app = Fastify()
    const deps = createDeps()
    registerTasksBulkRoutes(app, deps)
    const res = await app.inject({
      method: 'POST',
      url: '/api/tasks/resume-all',
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true })
    expect(deps.resumeAll).toHaveBeenCalledTimes(1)
    expect(deps.pauseAll).not.toHaveBeenCalled()
    await app.close()
  })
})
