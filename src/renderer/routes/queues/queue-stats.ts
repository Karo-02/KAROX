import type { QueueEntry } from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus } from '@shared/types/task'

export interface QueueCounts {
  /** Members held back by the queue until it releases them. */
  waiting: number
  /** Released members whose transfer is in progress or about to start. */
  active: number
}

const TRANSFERRING: readonly TaskStatus[] = [
  TaskStatus.Queued,
  TaskStatus.FetchingMetadata,
  TaskStatus.Downloading,
  TaskStatus.Finalizing,
]

/** Waiting and active member counts for every queue that has members. */
export function countQueueMembers(
  entries: readonly QueueEntry[],
  tasks: ReadonlyMap<string, DownloadTask>
): Map<string, QueueCounts> {
  const counts = new Map<string, QueueCounts>()
  for (const entry of entries) {
    let current = counts.get(entry.queueId)
    if (!current) {
      current = { waiting: 0, active: 0 }
      counts.set(entry.queueId, current)
    }
    if (entry.state === 'waiting') {
      current.waiting++
      continue
    }
    const task = tasks.get(entry.taskId)
    if (task && TRANSFERRING.includes(task.status)) current.active++
  }
  return counts
}

/** Members of one queue in position order (ties keep snapshot order). */
export function queueMembers(
  entries: readonly QueueEntry[],
  queueId: string
): QueueEntry[] {
  return entries
    .filter((entry) => entry.queueId === queueId)
    .sort((a, b) => a.position - b.position)
}
