import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueConfig,
  type QueueEntry,
  type QueueEntryState,
  type QueueRuntime,
} from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'
import {
  TaskInstancePhase,
  TaskKind,
  TaskStatus,
  TaskType,
} from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type AppliedSpeedLimit,
  canBeQueueHeld,
  MIN_QUEUE_TASK_SPEED_LIMIT,
  type PlannerQueue,
  planQueueTick,
  type QueueAction,
  type QueuePlanInput,
} from './queue-planner'

const originalTimezone = process.env.TZ
beforeEach(() => {
  process.env.TZ = 'UTC'
})
afterEach(() => {
  if (originalTimezone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimezone
})

const NOW = Date.UTC(2026, 9, 5, 12, 0)

function queue(
  config: Partial<DownloadQueueConfig> = {},
  runtime: Partial<QueueRuntime> = {},
  id = 'q'
): PlannerQueue {
  return {
    id,
    config: { ...DEFAULT_QUEUE_CONFIG, name: 'Q', ...config },
    runtime: {
      ...DEFAULT_QUEUE_RUNTIME,
      running: true,
      startedBy: 'user',
      ...runtime,
    },
  }
}

function task(
  id: string,
  status: TaskStatus,
  patch: Partial<DownloadTask> = {}
): DownloadTask {
  return makeDownloadTask({ id, engineTaskId: `gid-${id}`, status, ...patch })
}

function entry(
  taskId: string,
  position: number,
  state: QueueEntryState,
  patch: Partial<QueueEntry> = {}
): QueueEntry {
  return { taskId, queueId: 'q', position, state, attempts: 0, ...patch }
}

function plan(
  queues: PlannerQueue[],
  entries: QueueEntry[],
  tasks: DownloadTask[],
  extra: Partial<QueuePlanInput> = {}
): QueueAction[] {
  return planQueueTick({
    queues,
    entries,
    tasks: new Map(tasks.map((t) => [t.id, t])),
    pendingStarts: new Set(),
    participants: new Map(),
    appliedLimits: new Map(),
    now: NOW,
    ...extra,
  })
}

function started(actions: QueueAction[]): string[] {
  return actions.flatMap((a) =>
    a.type === 'start' || a.type === 'retry' ? [a.taskId] : []
  )
}

describe('planQueueTick releases', () => {
  it('releases waiting tasks in position order up to maxConcurrent', () => {
    const actions = plan(
      [queue({ maxConcurrent: 2 })],
      [
        entry('c', 3, 'waiting'),
        entry('a', 1, 'waiting'),
        entry('b', 2, 'waiting'),
      ],
      [
        task('a', TaskStatus.Paused),
        task('b', TaskStatus.Paused),
        task('c', TaskStatus.Paused),
      ]
    )
    expect(started(actions)).toEqual(['a', 'b'])
  })

  it('never exceeds maxConcurrent counting active and pending members', () => {
    const actions = plan(
      [queue({ maxConcurrent: 3 })],
      [
        entry('active', 1, 'released'),
        entry('pending', 2, 'released'),
        entry('w1', 3, 'waiting'),
        entry('w2', 4, 'waiting'),
      ],
      [
        task('active', TaskStatus.Downloading),
        task('pending', TaskStatus.Paused),
        task('w1', TaskStatus.Paused),
        task('w2', TaskStatus.Paused),
      ],
      { pendingStarts: new Set(['pending']) }
    )
    expect(started(actions)).toEqual(['w1'])
  })

  it('counts active manual members toward slots without holding them', () => {
    const actions = plan(
      [queue({ maxConcurrent: 2 })],
      [
        entry('m1', 1, 'manual'),
        entry('m2', 2, 'manual'),
        entry('w', 3, 'waiting'),
      ],
      [
        task('m1', TaskStatus.Downloading),
        task('m2', TaskStatus.Queued),
        task('w', TaskStatus.Paused),
      ]
    )
    expect(actions).toEqual([])
  })

  it('does not release a stopped queue or a deferred start', () => {
    const tasks = [task('a', TaskStatus.Paused), task('b', TaskStatus.Paused)]
    const entries = [entry('a', 1, 'waiting'), entry('b', 2, 'waiting')]
    expect(
      plan([queue({}, { running: false, startedBy: null })], entries, tasks)
    ).toEqual([])
    expect(
      started(
        plan([queue({ maxConcurrent: 1 })], entries, tasks, {
          deferredStarts: new Set(['a']),
        })
      )
    ).toEqual(['b'])
  })

  it('never holds or releases media tasks or metadata-phase magnets', () => {
    const media = task('media', TaskStatus.Paused, {
      kind: TaskKind.Hls,
      engineTaskId: '',
    })
    const magnet = task('magnet', TaskStatus.Paused, {
      kind: TaskKind.Bt,
      type: TaskType.Magnet,
      instances: [
        {
          instanceId: 'i',
          motrixId: 'magnet',
          gid: 'gid-magnet',
          phase: TaskInstancePhase.MagnetMetadataResolution,
          status: TaskStatus.Paused,
          progress: 0,
          totalBytes: 0,
          downloadedBytes: 0,
          uploadedBytes: 0,
          diskPath: '',
          transitionPhase: 'idle' as never,
          uris: [],
          uriHash: null,
          payload: {},
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    })
    const fetching = task('fetching', TaskStatus.FetchingMetadata, {
      kind: TaskKind.Bt,
      type: TaskType.Magnet,
    })
    expect(canBeQueueHeld(media)).toBe(false)
    expect(canBeQueueHeld(magnet)).toBe(false)
    expect(canBeQueueHeld(fetching)).toBe(false)
    expect(
      canBeQueueHeld(task('bt', TaskStatus.Paused, { kind: TaskKind.Bt }))
    ).toBe(true)

    const entries = [
      entry('media', 1, 'waiting'),
      entry('magnet', 2, 'waiting'),
      entry('fetching', 3, 'released'),
    ]
    expect(
      plan([queue({ maxConcurrent: 5 })], entries, [media, magnet, fetching])
    ).toEqual([])
    expect(
      plan([queue({}, { running: false })], entries, [media, magnet, fetching])
    ).toEqual([])
  })
})

describe('planQueueTick retries', () => {
  it('retries a failed member up to the retry count, then gives up', () => {
    const failed = task('a', TaskStatus.Error)
    const q = queue({ retries: 2 })
    expect(
      plan([q], [entry('a', 1, 'released', { attempts: 0 })], [failed])
    ).toEqual([{ type: 'retry', queueId: 'q', taskId: 'a' }])
    expect(
      started(plan([q], [entry('a', 1, 'released', { attempts: 1 })], [failed]))
    ).toEqual(['a'])
    expect(
      started(plan([q], [entry('a', 1, 'released', { attempts: 2 })], [failed]))
    ).toEqual([])
  })

  it('never retries user-controlled members', () => {
    expect(
      plan(
        [queue({ retries: 3 })],
        [entry('a', 1, 'manual')],
        [task('a', TaskStatus.Error)]
      )
    ).toEqual([])
  })

  it('spends a slot on each retry', () => {
    const actions = plan(
      [queue({ maxConcurrent: 1, retries: 1 })],
      [entry('a', 1, 'released'), entry('b', 2, 'waiting')],
      [task('a', TaskStatus.Error), task('b', TaskStatus.Paused)]
    )
    expect(started(actions)).toEqual(['a'])
  })
})

describe('planQueueTick completion', () => {
  const participants = new Map([['q', new Set(['a', 'b'])]])

  it('completes when nothing is waiting or running for the queue', () => {
    const actions = plan(
      [queue()],
      [
        entry('a', 1, 'released'),
        entry('b', 2, 'released'),
        entry('m', 3, 'manual'),
      ],
      [
        task('a', TaskStatus.Completed),
        task('b', TaskStatus.Error),
        // Active manual members do not keep the queue running.
        task('m', TaskStatus.Downloading),
      ],
      { participants }
    )
    expect(actions).toEqual([
      { type: 'queueCompleted', queueId: 'q', taskIds: ['a', 'b'] },
    ])
  })

  it('waits for active released members, waiting members and retries', () => {
    const tasks = [task('a', TaskStatus.Completed), task('b', TaskStatus.Error)]
    const q = queue({ maxConcurrent: 1, retries: 1 })
    expect(
      plan(
        [queue()],
        [entry('a', 1, 'released'), entry('b', 2, 'released')],
        [tasks[0] as DownloadTask, task('b', TaskStatus.Downloading)],
        { participants }
      ).some((a) => a.type === 'queueCompleted')
    ).toBe(false)
    expect(
      plan([q], [entry('a', 1, 'released'), entry('b', 2, 'released')], tasks, {
        participants,
      }).some((a) => a.type === 'queueCompleted')
    ).toBe(false)
    expect(
      plan(
        [queue({ maxConcurrent: 1 })],
        [entry('x', 1, 'manual'), entry('w', 2, 'waiting')],
        [task('x', TaskStatus.Downloading), task('w', TaskStatus.Paused)],
        { participants }
      ).some((a) => a.type === 'queueCompleted')
    ).toBe(false)
  })

  it('stays open while the user holds a participant paused', () => {
    expect(
      plan(
        [queue()],
        [entry('a', 1, 'released'), entry('b', 2, 'manual')],
        [task('a', TaskStatus.Completed), task('b', TaskStatus.Paused)],
        { participants }
      )
    ).toEqual([])
  })

  it('does not complete a run in which nothing participated', () => {
    expect(
      plan(
        [queue()],
        [entry('a', 1, 'released')],
        [task('a', TaskStatus.Completed)]
      )
    ).toEqual([])
  })
})

describe('planQueueTick stopped queues', () => {
  it('holds only released members', () => {
    const actions = plan(
      [queue({}, { running: false, startedBy: null })],
      [
        entry('released', 1, 'released'),
        entry('released-paused', 2, 'released'),
        entry('manual', 3, 'manual'),
        entry('waiting', 4, 'waiting'),
        entry('done', 5, 'released'),
      ],
      [
        task('released', TaskStatus.Downloading),
        task('released-paused', TaskStatus.Paused),
        task('manual', TaskStatus.Downloading),
        task('waiting', TaskStatus.Queued),
        task('done', TaskStatus.Completed),
      ]
    )
    expect(actions).toEqual([
      { type: 'hold', queueId: 'q', taskId: 'released', pauseEngine: true },
      {
        type: 'hold',
        queueId: 'q',
        taskId: 'released-paused',
        pauseEngine: false,
      },
    ])
  })
})

describe('planQueueTick schedules', () => {
  it('starts a queue whose schedule is due and stops one past its stop', () => {
    const scheduled = queue(
      {
        schedule: {
          mode: 'daily',
          days: [0, 1, 2, 3, 4, 5, 6],
          startTime: '11:00',
          stopTime: '13:00',
        },
      },
      { running: false, startedBy: null }
    )
    expect(plan([scheduled], [], [])).toEqual([
      {
        type: 'queueStarted',
        queueId: 'q',
        by: 'schedule',
        key: 'daily:2026-10-05T11:00',
      },
    ])
    expect(
      plan(
        [
          queue(
            {},
            { running: true, startedBy: 'schedule', scheduledStopAt: NOW }
          ),
        ],
        [entry('a', 1, 'waiting')],
        [task('a', TaskStatus.Paused)]
      )
    ).toEqual([{ type: 'queueStopped', queueId: 'q' }])
  })
})

describe('planQueueTick speed limits', () => {
  it('splits the queue limit across active engine members', () => {
    const actions = plan(
      [queue({ speedLimit: 100_000 })],
      [
        entry('a', 1, 'released'),
        entry('b', 2, 'manual'),
        entry('c', 3, 'released'),
        entry('media', 4, 'manual'),
      ],
      [
        task('a', TaskStatus.Downloading),
        task('b', TaskStatus.Downloading, { dlLimit: 10_000 }),
        task('c', TaskStatus.Paused),
        task('media', TaskStatus.Downloading, {
          kind: TaskKind.Hls,
          engineTaskId: '',
        }),
      ]
    )
    expect(actions.filter((a) => a.type === 'setLimit')).toEqual([
      { type: 'setLimit', taskId: 'a', gid: 'gid-a', bytes: 50_000 },
      // The task's own cap wins when it is tighter.
      { type: 'setLimit', taskId: 'b', gid: 'gid-b', bytes: 10_000 },
    ])
  })

  it('keeps a floor per task and re-applies when the gid changes', () => {
    const applied = new Map<string, AppliedSpeedLimit>([
      ['a', { gid: 'old-gid', bytes: MIN_QUEUE_TASK_SPEED_LIMIT }],
      ['b', { gid: 'gid-b', bytes: MIN_QUEUE_TASK_SPEED_LIMIT }],
    ])
    const actions = plan(
      [queue({ speedLimit: 100 })],
      [entry('a', 1, 'released'), entry('b', 2, 'released')],
      [task('a', TaskStatus.Downloading), task('b', TaskStatus.Downloading)],
      { appliedLimits: applied }
    )
    expect(actions).toEqual([
      {
        type: 'setLimit',
        taskId: 'a',
        gid: 'gid-a',
        bytes: MIN_QUEUE_TASK_SPEED_LIMIT,
      },
    ])
  })

  it('clears limits when the queue stops, the limit is 0, or a task leaves', () => {
    const applied = new Map<string, AppliedSpeedLimit>([
      ['a', { gid: 'gid-a', bytes: 5000 }],
    ])
    const tasks = [task('a', TaskStatus.Downloading, { dlLimit: 777 })]
    const clear = {
      type: 'clearLimit',
      taskId: 'a',
      gid: 'gid-a',
      bytes: 777,
    }
    expect(
      plan(
        [queue({ speedLimit: 5000 }, { running: false })],
        [entry('a', 1, 'manual')],
        tasks,
        { appliedLimits: applied }
      )
    ).toEqual([clear])
    expect(
      plan([queue({ speedLimit: 0 })], [entry('a', 1, 'manual')], tasks, {
        appliedLimits: applied,
      })
    ).toEqual([clear])
    expect(
      plan(
        [queue({ speedLimit: 5000 })],
        [{ ...entry('a', 1, 'manual'), queueId: 'other' }],
        tasks,
        { appliedLimits: applied }
      )
    ).toEqual([clear])
  })
})
