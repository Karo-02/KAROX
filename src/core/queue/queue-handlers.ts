import { getLogger } from '@core/logger'
import { Commands } from '@shared/protocol/commands'
import type {
  CommandHandlerMap,
  QueryHandlerMap,
} from '@shared/protocol/handler-types'
import { Queries } from '@shared/protocol/queries'
import {
  assignTasksToQueueRequestSchema,
  createQueueRequestSchema,
  moveQueueEntriesRequestSchema,
  type QueueCommandResult,
  type QueueErrorCode,
  type QueuesSnapshot,
  queueIdRequestSchema,
  removeTasksFromQueueRequestSchema,
  type SetTaskDescriptionResult,
  setTaskDescriptionRequestSchema,
  type TaskDescriptionResult,
  taskDescriptionRequestSchema,
  updateQueueRequestSchema,
} from '@shared/schemas/download-queue'
import type { z } from 'zod'
import type { DownloadQueueService, QueueResult } from './queue-service'

const log = getLogger('queue-handlers')

export interface QueueHandlerDeps {
  /** Runs a scheduler pass after a queue starts, so it releases at once. */
  evaluate?: () => void
}

function failure(code: QueueErrorCode): {
  ok: false
  error: { code: QueueErrorCode }
} {
  return { ok: false, error: { code } }
}

/**
 * Transport handlers for every download-queue channel, shared by both
 * shells. Each validates its payload with the shared schema and answers
 * with the `{ ok: false, error: { code } }` union instead of throwing.
 */
export function createQueueHandlers(
  service: DownloadQueueService,
  deps: QueueHandlerDeps = {}
): { commands: CommandHandlerMap; queries: QueryHandlerMap } {
  const respond = (result: QueueResult<unknown>): QueueCommandResult => {
    if (!result.ok) return failure(result.code)
    return { ok: true, snapshot: service.snapshot() }
  }

  /** Validates `raw`, runs `run`, and converts unexpected throws. */
  const command =
    <S extends z.ZodType>(
      schema: S,
      run: (
        request: z.infer<S>
      ) => QueueResult<unknown> | Promise<QueueResult<unknown>>
    ) =>
    async (raw: unknown): Promise<QueueCommandResult> => {
      const parsed = schema.safeParse(raw)
      if (!parsed.success) return failure('invalid')
      try {
        return respond(await run(parsed.data))
      } catch (err) {
        log.warn({ err }, 'queue command failed')
        return failure('unavailable')
      }
    }

  const commands: CommandHandlerMap = {
    [Commands.CreateQueue]: command(createQueueRequestSchema, (request) =>
      service.createQueue(request)
    ),
    [Commands.UpdateQueue]: command(updateQueueRequestSchema, (request) =>
      service.updateQueue(request)
    ),
    [Commands.DeleteQueue]: command(queueIdRequestSchema, ({ queueId }) =>
      service.deleteQueue(queueId)
    ),
    [Commands.StartQueue]: command(queueIdRequestSchema, ({ queueId }) => {
      const result = service.startQueue(queueId, 'user')
      if (result.ok) deps.evaluate?.()
      return result
    }),
    [Commands.StopQueue]: command(queueIdRequestSchema, ({ queueId }) => {
      const result = service.stopQueue(queueId)
      if (result.ok) deps.evaluate?.()
      return result
    }),
    [Commands.AssignTasksToQueue]: command(
      assignTasksToQueueRequestSchema,
      ({ taskIds, queueId, hold }) =>
        service.assignTasks(
          taskIds,
          queueId,
          hold === undefined ? {} : { hold }
        )
    ),
    [Commands.MoveQueueEntries]: command(
      moveQueueEntriesRequestSchema,
      ({ taskIds, direction }) => service.moveEntries(taskIds, direction)
    ),
    [Commands.RemoveTasksFromQueue]: command(
      removeTasksFromQueueRequestSchema,
      ({ taskIds }) => service.removeTasksFromQueue(taskIds)
    ),
    [Commands.SetTaskDescription]: async (
      raw: unknown
    ): Promise<SetTaskDescriptionResult> => {
      const parsed = setTaskDescriptionRequestSchema.safeParse(raw)
      if (!parsed.success) return failure('invalid')
      try {
        const result = service.setTaskDescription(
          parsed.data.taskId,
          parsed.data.description
        )
        return result.ok ? { ok: true } : failure(result.code)
      } catch (err) {
        log.warn({ err }, 'set task description failed')
        return failure('unavailable')
      }
    },
  }

  const queries: QueryHandlerMap = {
    [Queries.ListQueues]: async (): Promise<QueuesSnapshot> =>
      service.snapshot(),
    [Queries.GetTaskDescription]: async (
      raw: unknown
    ): Promise<TaskDescriptionResult> => {
      const parsed = taskDescriptionRequestSchema.safeParse(raw)
      if (!parsed.success) return { description: '' }
      return { description: service.getTaskDescription(parsed.data.taskId) }
    },
  }

  return { commands, queries }
}
