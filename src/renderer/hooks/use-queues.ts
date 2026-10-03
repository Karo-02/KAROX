import { transport } from '@renderer/lib/transport'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import {
  type DownloadQueueView,
  type QueueEntry,
  type QueueHostCapabilities,
  type QueuesSnapshot,
  queuesSnapshotSchema,
} from '@shared/schemas/download-queue'
import { useCallback, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

/** Delay of the single retry that follows a failed read. */
const RETRY_DELAY_MS = 500

/** Capabilities of a host that has not (yet) reported any. */
export const NO_QUEUE_CAPABILITIES: QueueHostCapabilities = Object.freeze({
  powerActions: [],
  openPath: false,
})

/**
 * Snapshot used before the first successful read and whenever the host
 * cannot answer `Queries.ListQueues`. It has no queues, so consumers fall
 * back to the Main queue (see `QueueSelect`).
 */
export const EMPTY_QUEUES_SNAPSHOT: QueuesSnapshot = Object.freeze({
  revision: 0,
  queues: [],
  entries: [],
  capabilities: NO_QUEUE_CAPABILITIES,
})

export interface QueuesState {
  /** Last good snapshot, or the empty snapshot before one has been read. */
  snapshot: QueuesSnapshot
  queues: readonly DownloadQueueView[]
  /** `taskId -> entry`, built once per snapshot and shared by all consumers. */
  entryMap: ReadonlyMap<string, QueueEntry>
  /** True until the first read settles, successfully or not. */
  loading: boolean
  /** True when the latest read failed; `snapshot` then holds stale data. */
  error: boolean
  refresh: () => Promise<void>
}

// ── Shared store ────────────────────────────────────────────────────────
//
// One module-level mirror of `Queries.ListQueues` serves every consumer, so
// per-row components cost a selector each rather than a subscription and a
// full-snapshot fetch each. The transport subscription is attached by the
// first mounted consumer and detached after the last one unmounts (deferred
// one task, so a remount in the same commit keeps it).
//
// Reads are single-flight: a trigger that arrives while a read is in flight
// marks the store dirty, the in-flight result is discarded as superseded, and
// exactly one fresh read follows.

type StoreListener = () => void

const subscribers = new Set<StoreListener>()

let state: QueuesState = buildState(EMPTY_QUEUES_SNAPSHOT, true, false)
let attached = false
let inFlight: Promise<void> | null = null
let dirty = false
let retryUsed = false
let retryTimer: ReturnType<typeof setTimeout> | null = null
let teardownTimer: ReturnType<typeof setTimeout> | null = null
let removeConnectionListener: (() => void) | null = null

function buildState(
  snapshot: QueuesSnapshot,
  loading: boolean,
  error: boolean,
  entryMap?: ReadonlyMap<string, QueueEntry>
): QueuesState {
  return {
    snapshot,
    queues: snapshot.queues,
    entryMap: entryMap ?? buildQueueEntryMap(snapshot.entries),
    loading,
    error,
    refresh,
  }
}

function notify(): void {
  for (const listener of subscribers) listener()
}

function entryEqual(a: QueueEntry, b: QueueEntry): boolean {
  return (
    a.taskId === b.taskId &&
    a.queueId === b.queueId &&
    a.position === b.position &&
    a.state === b.state &&
    a.attempts === b.attempts
  )
}

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Keep the previous object for every element that did not change, and the
 * previous array when nothing did, so selectors see stable identities.
 */
function reuseList<T>(
  previous: readonly T[],
  next: readonly T[],
  keyOf: (item: T) => string,
  equal: (a: T, b: T) => boolean
): readonly T[] {
  const byKey = new Map(previous.map((item) => [keyOf(item), item]))
  let identical = previous.length === next.length
  const merged = next.map((item, index) => {
    const old = byKey.get(keyOf(item))
    if (old !== undefined && equal(old, item)) {
      if (previous[index] !== old) identical = false
      return old
    }
    identical = false
    return item
  })
  return identical ? previous : merged
}

function reconcile(next: QueuesSnapshot): QueuesSnapshot {
  const previous = state.snapshot
  const entries = reuseList(
    previous.entries,
    next.entries,
    (entry) => entry.taskId,
    entryEqual
  ) as QueueEntry[]
  const queues = reuseList(
    previous.queues,
    next.queues,
    (queue) => queue.id,
    jsonEqual
  ) as DownloadQueueView[]
  const capabilities = jsonEqual(previous.capabilities, next.capabilities)
    ? previous.capabilities
    : next.capabilities
  if (
    entries === previous.entries &&
    queues === previous.queues &&
    capabilities === previous.capabilities &&
    next.revision === previous.revision
  ) {
    return previous
  }
  return { revision: next.revision, queues, entries, capabilities }
}

function publishSuccess(next: QueuesSnapshot): void {
  const snapshot = reconcile(next)
  if (snapshot === state.snapshot && !state.loading && !state.error) return
  state = buildState(
    snapshot,
    false,
    false,
    snapshot === state.snapshot ? state.entryMap : undefined
  )
  notify()
}

function publishFailure(): void {
  if (!state.loading && state.error) return
  state = buildState(state.snapshot, false, true, state.entryMap)
  notify()
}

function clearRetryTimer(): void {
  if (retryTimer === null) return
  clearTimeout(retryTimer)
  retryTimer = null
}

function scheduleRetry(): void {
  if (!attached || retryUsed || retryTimer !== null) return
  retryUsed = true
  retryTimer = setTimeout(() => {
    retryTimer = null
    if (attached) void request()
  }, RETRY_DELAY_MS)
}

async function drain(): Promise<void> {
  do {
    dirty = false
    let next: QueuesSnapshot | null = null
    try {
      next = queuesSnapshotSchema.parse(
        await transport.invoke(Queries.ListQueues)
      )
    } catch {
      // An unreachable or unregistered query is an expected state while a
      // host lacks queue support; callers see `error` and the last snapshot.
    }
    if (dirty) continue // Superseded by a newer trigger: refetch, don't apply.
    if (next) {
      publishSuccess(next)
    } else {
      publishFailure()
      scheduleRetry()
    }
  } while (dirty)
}

function request(): Promise<void> {
  if (inFlight) {
    dirty = true
    return inFlight
  }
  inFlight = drain().finally(() => {
    inFlight = null
  })
  return inFlight
}

/** Re-read the snapshot. Joins the in-flight read instead of starting one. */
function refresh(): Promise<void> {
  clearRetryTimer()
  retryUsed = false
  return request()
}

function onQueuesChanged(): void {
  void refresh()
}

function attach(): void {
  if (attached) return
  attached = true
  // Subscribe before the first read so a change during the read is not lost.
  transport.on(Events.QueuesChanged, onQueuesChanged)
  removeConnectionListener =
    transport.onConnectionChange?.((event) => {
      if (event.state === 'connected') void refresh()
    }) ?? null
  void refresh()
}

function detach(): void {
  if (!attached) return
  attached = false
  transport.off(Events.QueuesChanged, onQueuesChanged)
  removeConnectionListener?.()
  removeConnectionListener = null
  clearRetryTimer()
}

function cancelDeferredTeardown(): void {
  if (teardownTimer === null) return
  clearTimeout(teardownTimer)
  teardownTimer = null
}

function scheduleDeferredTeardown(): void {
  if (teardownTimer !== null) return
  teardownTimer = setTimeout(() => {
    teardownTimer = null
    if (subscribers.size === 0) detach()
  }, 0)
}

function subscribe(listener: StoreListener): () => void {
  cancelDeferredTeardown()
  subscribers.add(listener)
  attach()
  return () => {
    subscribers.delete(listener)
    if (subscribers.size === 0) scheduleDeferredTeardown()
  }
}

function getState(): QueuesState {
  return state
}

/** Internal test seam: detach and return the store to its initial state. */
export function __resetQueuesStoreForTests(): void {
  cancelDeferredTeardown()
  detach()
  subscribers.clear()
  inFlight = null
  dirty = false
  retryUsed = false
  state = buildState(EMPTY_QUEUES_SNAPSHOT, true, false)
}

// ── Consumers ───────────────────────────────────────────────────────────

/**
 * Shared mirror of `Queries.ListQueues`, invalidated by
 * `Events.QueuesChanged` (no payload) and by transport reconnects. Any
 * number of consumers share one subscription and one in-flight read. A host
 * that does not answer the query leaves the empty snapshot in place instead
 * of throwing. Prefer the narrower selectors below in list rows.
 */
export function useQueues(): QueuesState {
  return useSyncExternalStore(subscribe, getState, getState)
}

/** Index queue memberships by task id. */
export function buildQueueEntryMap(
  entries: readonly QueueEntry[]
): Map<string, QueueEntry> {
  const map = new Map<string, QueueEntry>()
  for (const entry of entries) map.set(entry.taskId, entry)
  return map
}

/**
 * `taskId -> entry` index, built once per snapshot. Rerenders on every
 * membership change; per-row consumers should use `useQueueEntry`.
 */
export function useQueueEntryMap(): ReadonlyMap<string, QueueEntry> {
  return useSyncExternalStore(
    subscribe,
    () => state.entryMap,
    () => state.entryMap
  )
}

/**
 * One task's queue entry. The identity is stable while that entry is
 * unchanged, so a row does not rerender when other entries change.
 */
export function useQueueEntry(
  taskId: string | null | undefined
): QueueEntry | undefined {
  const read = () => (taskId ? state.entryMap.get(taskId) : undefined)
  return useSyncExternalStore(subscribe, read, read)
}

/** One queue by id; stable identity while that queue is unchanged. */
export function useQueueView(
  queueId: string | null | undefined
): DownloadQueueView | undefined {
  const read = () =>
    queueId ? state.queues.find((queue) => queue.id === queueId) : undefined
  return useSyncExternalStore(subscribe, read, read)
}

export function useQueueCapabilities(): QueueHostCapabilities {
  return useSyncExternalStore(
    subscribe,
    () => state.snapshot.capabilities,
    () => state.snapshot.capabilities
  )
}

type QueueNameSource = Pick<DownloadQueueView, 'config'>

/** Builtin queues carry no name and render as the localized `queues.main`. */
export function getQueueDisplayName(
  queue: QueueNameSource,
  t: (key: 'queues.main') => string
): string {
  return queue.config.name ?? t('queues.main')
}

/** Localized display-name resolver; its identity changes with the language. */
export function useQueueDisplayName(): (queue: QueueNameSource) => string {
  const { t } = useTranslation()
  return useCallback((queue) => getQueueDisplayName(queue, t), [t])
}
