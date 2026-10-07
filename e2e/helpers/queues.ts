import path from 'node:path'
import type { Page } from '@playwright/test'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import type { QueuesSnapshot } from '@shared/schemas/download-queue'
import type { DownloadTask } from '@shared/types/task'

type Channel =
  | (typeof Commands)[keyof typeof Commands]
  | (typeof Queries)[keyof typeof Queries]

/** Calls the renderer-facing command/query bridge from the page. */
export function invoke<T = unknown>(
  page: Page,
  channel: Channel,
  value?: unknown
): Promise<T> {
  return page.evaluate(
    ({ channel, value }) =>
      (value === undefined
        ? window.motrix.invoke(channel)
        : window.motrix.invoke(channel, value)) as Promise<T>,
    { channel, value }
  )
}

export const listTasks = (page: Page) =>
  invoke<DownloadTask[]>(page, Queries.ListTasks)

export const listQueues = (page: Page) =>
  invoke<QueuesSnapshot>(page, Queries.ListQueues)

/** Creates a queue and returns its id. */
export async function createQueue(
  page: Page,
  config: { name: string } & Record<string, unknown>
): Promise<string> {
  await invoke(page, Commands.CreateQueue, config)
  const queue = (await listQueues(page)).queues.find(
    (candidate) => candidate.config.name === config.name
  )
  if (!queue) throw new Error(`queue ${config.name} was not created`)
  return queue.id
}

/**
 * Adds an HTTP task that the queue holds ("Download later"): the engine
 * receives it paused and the queue releases it when a slot is free.
 */
export async function holdTask(
  page: Page,
  options: { url: string; userDataDir: string; queueId: string }
): Promise<string> {
  const result = await invoke<{ outcome: string; taskId: string }>(
    page,
    Commands.CreateTask,
    {
      type: 'http',
      uris: [options.url],
      // The e2e launcher points the default save folder here.
      saveDir: path.join(options.userDataDir, 'downloads'),
      queueId: options.queueId,
      start: false,
    }
  )
  if (result.outcome !== 'created') {
    throw new Error(`task was not created: ${JSON.stringify(result)}`)
  }
  return result.taskId
}
