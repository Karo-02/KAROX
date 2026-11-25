import type { FastifyInstance } from 'fastify'

/**
 * Pause all / Resume all for the HTTP routes. The server binds these to the
 * `Commands.PauseAllTasks` / `Commands.ResumeAllTasks` handlers, so the
 * routes also stop and restart download queues exactly like the UI.
 */
export interface TasksBulkDeps {
  pauseAll: () => Promise<unknown>
  resumeAll: () => Promise<unknown>
}

export function registerTasksBulkRoutes(
  app: FastifyInstance,
  deps: TasksBulkDeps
): void {
  app.post('/api/tasks/pause-all', async (_req, reply) => {
    await deps.pauseAll()
    reply.send({ ok: true })
  })

  app.post('/api/tasks/resume-all', async (_req, reply) => {
    await deps.resumeAll()
    reply.send({ ok: true })
  })
}
