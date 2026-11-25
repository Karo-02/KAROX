import '@renderer/lib/i18n'
import { transport } from '@renderer/lib/transport'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueView,
  MAIN_QUEUE_ID,
  type QueueEntry,
  type QueuesSnapshot,
} from '@shared/schemas/download-queue'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetQueuesStoreForTests,
  buildQueueEntryMap,
  EMPTY_QUEUES_SNAPSHOT,
  getQueueDisplayName,
  useQueueCapabilities,
  useQueueDisplayName,
  useQueueEntry,
  useQueueEntryMap,
  useQueues,
  useQueueView,
} from './use-queues'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

function queue(
  id: string,
  overrides: Partial<DownloadQueueView['config']> = {}
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, ...overrides },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
  }
}

function entry(
  taskId: string,
  queueId = MAIN_QUEUE_ID,
  overrides: Partial<QueueEntry> = {}
): QueueEntry {
  return {
    taskId,
    queueId,
    position: 0,
    state: 'manual',
    attempts: 0,
    ...overrides,
  }
}

function snapshot(overrides: Partial<QueuesSnapshot> = {}): QueuesSnapshot {
  return {
    revision: 1,
    queues: [queue(MAIN_QUEUE_ID)],
    entries: [entry('t1')],
    capabilities: { powerActions: ['sleep'], openPath: true },
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function queuesChangedListeners(): Array<() => void> {
  return vi
    .mocked(transport.on)
    .mock.calls.filter(([channel]) => channel === Events.QueuesChanged)
    .map(([, callback]) => callback as () => void)
}

function fireQueuesChanged() {
  act(() => {
    for (const callback of queuesChangedListeners()) callback()
  })
}

/** Let the store's deferred (setTimeout 0) teardown run. */
async function flushTeardown() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
}

beforeEach(() => {
  __resetQueuesStoreForTests()
  vi.mocked(transport.invoke).mockReset()
  vi.mocked(transport.on).mockReset()
  vi.mocked(transport.off).mockReset()
  vi.mocked(transport.onConnectionChange!)
    .mockReset()
    .mockImplementation(() => () => {})
})

afterEach(() => {
  vi.useRealTimers()
  __resetQueuesStoreForTests()
})

describe('useQueues', () => {
  it('subscribes to QueuesChanged before the first ListQueues invoke', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    const { result } = renderHook(() => useQueues())

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(transport.invoke).toHaveBeenCalledWith(Queries.ListQueues)
    expect(transport.on).toHaveBeenCalledWith(
      Events.QueuesChanged,
      expect.any(Function)
    )
    const onOrder = vi.mocked(transport.on).mock
      .invocationCallOrder[0] as number
    const invokeOrder = vi.mocked(transport.invoke).mock
      .invocationCallOrder[0] as number
    expect(onOrder).toBeLessThan(invokeOrder)
    expect(result.current.snapshot).toEqual(snapshot())
    expect(result.current.error).toBe(false)
  })

  it('starts empty and loading', () => {
    vi.mocked(transport.invoke).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useQueues())
    expect(result.current.snapshot).toBe(EMPTY_QUEUES_SNAPSHOT)
    expect(result.current.queues).toEqual([])
    expect(result.current.loading).toBe(true)
    expect(result.current.error).toBe(false)
  })

  it('refetches when QueuesChanged fires', async () => {
    vi.mocked(transport.invoke).mockResolvedValueOnce(snapshot())
    const { result } = renderHook(() => useQueues())
    await waitFor(() => expect(result.current.loading).toBe(false))

    vi.mocked(transport.invoke).mockResolvedValueOnce(
      snapshot({
        revision: 2,
        queues: [queue(MAIN_QUEUE_ID), queue('night', { icon: 'night' })],
      })
    )
    fireQueuesChanged()

    await waitFor(() => expect(result.current.snapshot.revision).toBe(2))
    expect(result.current.queues.map((q) => q.id)).toEqual([
      MAIN_QUEUE_ID,
      'night',
    ])
    expect(transport.invoke).toHaveBeenCalledTimes(2)
  })

  it('refetches when the transport reconnects', async () => {
    let onConnection: ((event: { state: string }) => void) | undefined
    vi.mocked(transport.onConnectionChange!).mockImplementation(((
      callback: (event: { state: string }) => void
    ) => {
      onConnection = callback
      return () => {}
    }) as never)
    vi.mocked(transport.invoke).mockResolvedValueOnce(snapshot())
    const { result } = renderHook(() => useQueues())
    await waitFor(() => expect(result.current.loading).toBe(false))

    vi.mocked(transport.invoke).mockResolvedValueOnce(snapshot({ revision: 5 }))
    act(() => onConnection?.({ state: 'connected' }))

    await waitFor(() => expect(result.current.snapshot.revision).toBe(5))
  })

  it('never has two reads in flight and discards the superseded response', async () => {
    const first = deferred<QueuesSnapshot>()
    const second = deferred<QueuesSnapshot>()
    vi.mocked(transport.invoke)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useQueues())
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(1))

    // A change while the first read is outstanding must not start a second
    // concurrent read.
    fireQueuesChanged()
    fireQueuesChanged()
    expect(transport.invoke).toHaveBeenCalledTimes(1)

    // The first response predates the change: it is dropped, not applied.
    await act(async () => {
      first.resolve(snapshot({ revision: 1 }))
    })
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
    expect(result.current.snapshot).toBe(EMPTY_QUEUES_SNAPSHOT)
    expect(result.current.loading).toBe(true)

    await act(async () => {
      second.resolve(snapshot({ revision: 9 }))
    })
    await waitFor(() => expect(result.current.snapshot.revision).toBe(9))
    expect(transport.invoke).toHaveBeenCalledTimes(2)
  })

  it('degrades to the empty snapshot when the query fails', async () => {
    vi.mocked(transport.invoke).mockRejectedValue(
      new Error('No handler registered for query:listQueues')
    )
    const { result } = renderHook(() => useQueues())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe(true)
    expect(result.current.snapshot).toBe(EMPTY_QUEUES_SNAPSHOT)
    expect(result.current.queues).toEqual([])
  })

  it('retries a failed read exactly once', async () => {
    vi.mocked(transport.invoke).mockRejectedValue(new Error('offline'))
    renderHook(() => useQueues())

    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2), {
      timeout: 2000,
    })
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(transport.invoke).toHaveBeenCalledTimes(2)
  })

  it('treats a malformed payload as a failed read', async () => {
    vi.mocked(transport.invoke).mockResolvedValue({ nope: true })
    const { result } = renderHook(() => useQueues())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe(true)
    expect(result.current.snapshot).toBe(EMPTY_QUEUES_SNAPSHOT)
  })

  it('keeps the last good snapshot and recovers after a failed refetch', async () => {
    vi.mocked(transport.invoke).mockResolvedValueOnce(snapshot())
    const { result } = renderHook(() => useQueues())
    await waitFor(() => expect(result.current.loading).toBe(false))

    vi.mocked(transport.invoke).mockRejectedValueOnce(new Error('offline'))
    vi.mocked(transport.invoke).mockResolvedValue(snapshot({ revision: 3 }))
    fireQueuesChanged()
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.snapshot.revision).toBe(1)

    // The single bounded retry restores the snapshot.
    await waitFor(() => expect(result.current.snapshot.revision).toBe(3), {
      timeout: 2000,
    })
    expect(result.current.error).toBe(false)
  })

  it('keeps the same state object when a refetch returns identical data', async () => {
    vi.mocked(transport.invoke).mockImplementation(async () => snapshot())
    const { result } = renderHook(() => useQueues())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const settled = result.current

    fireQueuesChanged()
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(result.current).toBe(settled)
  })
})

describe('shared store', () => {
  function Consumer({ taskId }: { taskId: string }) {
    useQueueEntry(taskId)
    return null
  }

  function Many({ count }: { count: number }) {
    return (
      <>
        {Array.from({ length: count }, (_, index) => `t${index}`).map((id) => (
          <Consumer key={id} taskId={id} />
        ))}
        <MapConsumer />
        <StateConsumer />
      </>
    )
  }
  function MapConsumer() {
    useQueueEntryMap()
    useQueueCapabilities()
    return null
  }
  function StateConsumer() {
    useQueues()
    useQueueView(MAIN_QUEUE_ID)
    return null
  }

  it('uses one subscription and one read for any number of consumers', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    render(<Many count={50} />)
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(1))
    await act(async () => {})

    expect(queuesChangedListeners()).toHaveLength(1)
    expect(transport.onConnectionChange).toHaveBeenCalledTimes(1)
    expect(transport.invoke).toHaveBeenCalledTimes(1)
  })

  it('refetches once per QueuesChanged regardless of consumer count', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    render(<Many count={50} />)
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(1))
    await act(async () => {})

    fireQueuesChanged()
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(transport.invoke).toHaveBeenCalledTimes(2)
  })

  it('detaches after the last consumer unmounts and keeps the cache', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    const first = renderHook(() => useQueues())
    const second = renderHook(() => useQueues())
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    const [listener] = queuesChangedListeners()

    first.unmount()
    await flushTeardown()
    expect(transport.off).not.toHaveBeenCalled()

    second.unmount()
    await flushTeardown()
    expect(transport.off).toHaveBeenCalledTimes(1)
    expect(transport.off).toHaveBeenCalledWith(Events.QueuesChanged, listener)

    // Remounting reuses the cached snapshot immediately and refetches.
    const third = renderHook(() => useQueues())
    expect(third.result.current.snapshot.revision).toBe(1)
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
  })

  it('keeps the subscription across an unmount and remount in one commit', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    const first = renderHook(() => useQueues())
    await waitFor(() => expect(first.result.current.loading).toBe(false))

    first.unmount()
    const second = renderHook(() => useQueues())
    await flushTeardown()

    expect(transport.off).not.toHaveBeenCalled()
    expect(transport.on).toHaveBeenCalledTimes(1)
    expect(second.result.current.loading).toBe(false)
  })

  it('builds the entry map once per snapshot and shares it', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(
      snapshot({ entries: [entry('a'), entry('b', 'night')] })
    )
    const one = renderHook(() => useQueueEntryMap())
    const two = renderHook(() => useQueueEntryMap())
    await waitFor(() => expect(one.result.current.size).toBe(2))

    expect(two.result.current).toBe(one.result.current)
    expect(one.result.current.get('b')?.queueId).toBe('night')
    const map = one.result.current

    // An identical refetch must not rebuild the map.
    fireQueuesChanged()
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(one.result.current).toBe(map)
  })

  it('useQueueEntry does not rerender when an unrelated entry changes', async () => {
    vi.mocked(transport.invoke).mockResolvedValueOnce(
      snapshot({
        entries: [entry('a'), entry('b'), entry('c')],
      })
    )
    let rendersA = 0
    let rendersB = 0
    const seen: Record<string, QueueEntry | undefined> = {}
    function RowA() {
      rendersA += 1
      seen.a = useQueueEntry('a')
      return null
    }
    function RowB() {
      rendersB += 1
      seen.b = useQueueEntry('b')
      return null
    }
    render(
      <>
        <RowA />
        <RowB />
      </>
    )
    await waitFor(() => expect(seen.a?.queueId).toBe(MAIN_QUEUE_ID))
    const entryA = seen.a
    const afterLoadA = rendersA
    const afterLoadB = rendersB

    // Only "b" and the unobserved "c" change.
    vi.mocked(transport.invoke).mockResolvedValueOnce(
      snapshot({
        revision: 2,
        entries: [
          entry('a'),
          entry('b', 'night', { state: 'waiting' }),
          entry('c', 'night'),
        ],
      })
    )
    fireQueuesChanged()
    await waitFor(() => expect(seen.b?.queueId).toBe('night'))

    expect(rendersA).toBe(afterLoadA)
    expect(seen.a).toBe(entryA)
    expect(rendersB).toBeGreaterThan(afterLoadB)
  })

  it('useQueueEntry is undefined for a missing task or id', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    const missing = renderHook(() => useQueueEntry('nope'))
    const none = renderHook(() => useQueueEntry(undefined))
    await act(async () => {})
    expect(missing.result.current).toBeUndefined()
    expect(none.result.current).toBeUndefined()
  })

  it('useQueueView returns the queue with stable identity', async () => {
    vi.mocked(transport.invoke).mockImplementation(async () =>
      snapshot({ queues: [queue(MAIN_QUEUE_ID), queue('night')] })
    )
    const { result } = renderHook(() => useQueueView('night'))
    await waitFor(() => expect(result.current?.id).toBe('night'))
    const view = result.current

    fireQueuesChanged()
    await waitFor(() => expect(transport.invoke).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(result.current).toBe(view)
  })

  it('useQueueCapabilities exposes host capabilities', async () => {
    vi.mocked(transport.invoke).mockResolvedValue(snapshot())
    const { result } = renderHook(() => useQueueCapabilities())
    expect(result.current).toEqual({ powerActions: [], openPath: false })

    await waitFor(() => expect(result.current.openPath).toBe(true))
    expect(result.current.powerActions).toEqual(['sleep'])
  })

  it('buildQueueEntryMap keeps the last entry for a duplicated task id', () => {
    const map = buildQueueEntryMap([entry('a', 'x'), entry('a', 'y')])
    expect(map.get('a')?.queueId).toBe('y')
  })
})

describe('queue display name', () => {
  it('localizes the builtin queue and keeps user names verbatim', () => {
    const t = (key: 'queues.main') => `[${key}]`
    expect(getQueueDisplayName(queue(MAIN_QUEUE_ID), t)).toBe('[queues.main]')
    expect(getQueueDisplayName(queue('q', { name: 'Night run' }), t)).toBe(
      'Night run'
    )
  })

  it('useQueueDisplayName resolves queues.main through i18next', () => {
    const { result } = renderHook(() => useQueueDisplayName())
    expect(result.current(queue(MAIN_QUEUE_ID))).toBe('Main queue')
    expect(result.current(queue('q', { name: 'Weekend' }))).toBe('Weekend')
  })
})
