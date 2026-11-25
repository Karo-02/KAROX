import { transport } from '@renderer/lib/transport'
import type { Commands } from '@shared/protocol/commands'
import {
  type QueueCommandResult,
  type QueueErrorCode,
  queueCommandResultSchema,
  queueErrorCodeSchema,
} from '@shared/schemas/download-queue'

type QueueCommandChannel =
  | typeof Commands.CreateQueue
  | typeof Commands.UpdateQueue
  | typeof Commands.DeleteQueue
  | typeof Commands.StartQueue
  | typeof Commands.StopQueue
  | typeof Commands.AssignTasksToQueue
  | typeof Commands.MoveQueueEntries
  | typeof Commands.RemoveTasksFromQueue

/**
 * Invoke a queue mutation and normalize every outcome to the shared result
 * union. A host without queue handlers, a dropped connection and a malformed
 * reply all surface as `unavailable` so callers have one failure path.
 */
export async function invokeQueueCommand(
  channel: QueueCommandChannel,
  payload: unknown
): Promise<QueueCommandResult> {
  try {
    const parsed = queueCommandResultSchema.safeParse(
      await transport.invoke(channel, payload)
    )
    if (parsed.success) return parsed.data
  } catch {
    // Reported below like an unusable reply.
  }
  return { ok: false, error: { code: 'unavailable' } }
}

/** Locale key of the message for a queue error code. */
export function queueErrorKey(code: string): string {
  const parsed = queueErrorCodeSchema.safeParse(code)
  const known: QueueErrorCode = parsed.success ? parsed.data : 'unavailable'
  return `queues.errors.${known}`
}
