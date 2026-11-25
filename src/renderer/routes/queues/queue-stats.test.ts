import type { QueueEntry } from '@shared/schemas/download-queue'
import { TaskStatus } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import { describe, expect, it } from 'vitest'
import { countQueueMembers, queueMembers } from './queue-stats'

function entry(
  taskId: string,
  queueId: string,
  position: number,
  state: QueueEntry['state'] = 'released'
): QueueEntry {
  return { taskId, queueId, position, state, attempts: 0 }
}

describe('countQueueMembers', () => {
  it('counts held members as waiting and transferring released members as active', () => {
    const tasks = new Map(
      [
        makeDownloadTask({ id: 'a', status: TaskStatus.Downloading }),
        makeDownloadTask({ id: 'b', status: TaskStatus.Paused }),
        makeDownloadTask({ id: 'c', status: TaskStatus.Completed }),
        makeDownloadTask({ id: 'd', status: TaskStatus.Queued }),
      ].map((task) => [task.id, task])
    )
    const counts = countQueueMembers(
      [
        entry('a', 'night', 1),
        entry('b', 'night', 2, 'waiting'),
        entry('c', 'night', 3),
        entry('d', 'night', 4, 'manual'),
        entry('gone', 'night', 5),
        entry('a2', 'other', 1, 'waiting'),
      ],
      tasks
    )
    expect(counts.get('night')).toEqual({ waiting: 1, active: 2 })
    expect(counts.get('other')).toEqual({ waiting: 1, active: 0 })
    expect(counts.get('empty')).toBeUndefined()
  })
})

describe('queueMembers', () => {
  it('returns one queue in position order without mutating the input', () => {
    const entries = [
      entry('c', 'night', 3),
      entry('x', 'other', 1),
      entry('a', 'night', 1),
      entry('b', 'night', 2),
    ]
    expect(queueMembers(entries, 'night').map((e) => e.taskId)).toEqual([
      'a',
      'b',
      'c',
    ])
    expect(entries.map((e) => e.taskId)).toEqual(['c', 'x', 'a', 'b'])
  })
})
