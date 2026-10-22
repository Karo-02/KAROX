/** UI-only preference: the queue the user last added a task to. */
export const LAST_QUEUE_STORAGE_KEY = 'motrix.addTask.lastQueue'

export function readLastQueueId(): string | undefined {
  try {
    const value = globalThis.localStorage?.getItem(LAST_QUEUE_STORAGE_KEY)
    return value ? value : undefined
  } catch {
    return undefined
  }
}

export function writeLastQueueId(queueId: string | undefined): void {
  try {
    if (queueId)
      globalThis.localStorage?.setItem(LAST_QUEUE_STORAGE_KEY, queueId)
    else globalThis.localStorage?.removeItem(LAST_QUEUE_STORAGE_KEY)
  } catch {
    // Storage can be blocked or full; the preference is a convenience.
  }
}
