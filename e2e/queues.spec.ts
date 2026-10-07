import type { Page } from '@playwright/test'
import { Queries } from '../src/shared/protocol/queries'
import type { QueuesSnapshot } from '../src/shared/schemas/download-queue'
import type { DownloadTask } from '../src/shared/types/task'
import {
  expect,
  findAddTaskWindow,
  launchMotrix,
  test,
  waitForEngineReady,
} from './fixtures/electron-app'
import { startHttpFixture } from './fixtures/http-server'

function invoke<T>(page: Page, channel: string): Promise<T> {
  return page.evaluate(
    async (name) =>
      (
        window as unknown as {
          motrix: { invoke: (c: string) => Promise<unknown> }
        }
      ).motrix.invoke(name) as T,
    channel
  )
}

const listTasks = (page: Page) =>
  invoke<DownloadTask[]>(page, Queries.ListTasks)
const listQueues = (page: Page) =>
  invoke<QueuesSnapshot>(page, Queries.ListQueues)

/** Task names in queue position order, with their entry state and status. */
async function membership(page: Page, queueId: string): Promise<string[]> {
  const [snapshot, tasks] = await Promise.all([
    listQueues(page),
    listTasks(page),
  ])
  const byId = new Map(tasks.map((task) => [task.id, task]))
  return snapshot.entries
    .filter((entry) => entry.queueId === queueId)
    .sort((a, b) => a.position - b.position)
    .map((entry) => {
      const task = byId.get(entry.taskId)
      return `${task?.name}:${entry.state}:${task?.status}`
    })
}

test.describe('download queues', () => {
  test('a queue holds Download later items, runs one at a time, reorders and persists across restart', async ({
    electronApp,
    mainWindow,
    userDataDir,
    rpcPort,
  }, testInfo) => {
    test.setTimeout(150_000)
    await waitForEngineReady(mainWindow)
    // 1 MiB at 128 KiB/s keeps a transfer active for ~8 s, long enough to
    // observe which task the queue released.
    const first = await startHttpFixture({
      size: 1024 * 1024,
      pathname: '/first.bin',
      throttleBytesPerSecond: 128 * 1024,
    })
    const second = await startHttpFixture({
      size: 1024 * 1024,
      pathname: '/second.bin',
      throttleBytesPerSecond: 128 * 1024,
    })
    let relaunched: Awaited<ReturnType<typeof launchMotrix>> | null = null
    try {
      // --- Create the queue "Night" with one simultaneous download -------
      await mainWindow.getByRole('link', { name: 'Queues' }).click()
      await expect.poll(() => mainWindow.url()).toContain('#/queues')
      await expect(
        mainWindow
          .getByRole('navigation', { name: 'Queues' })
          .getByText('Main queue')
      ).toBeVisible()
      await mainWindow
        .getByRole('button', { name: 'New queue' })
        .first()
        .click()
      await mainWindow.getByRole('dialog').getByLabel('Name').fill('Night')
      await mainWindow
        .getByRole('dialog')
        .getByRole('button', { name: 'New queue' })
        .click()
      const queueList = mainWindow.getByRole('navigation', { name: 'Queues' })
      await expect(queueList.getByText('Night', { exact: true })).toBeVisible()

      const schedule = mainWindow.getByRole('tabpanel', { name: 'Schedule' })
      await schedule.getByLabel('Simultaneous downloads').fill('1')
      await schedule.getByRole('button', { name: 'Apply' }).click()
      await expect
        .poll(async () => {
          const night = (await listQueues(mainWindow)).queues.find(
            (queue) => queue.config.name === 'Night'
          )
          return night?.config.maxConcurrent
        })
        .toBe(1)
      const nightId = (await listQueues(mainWindow)).queues.find(
        (queue) => queue.config.name === 'Night'
      )?.id as string

      // --- Add two links with Download later into Night ------------------
      await mainWindow.getByRole('button', { name: 'New task' }).click()
      const addTask = await findAddTaskWindow(electronApp)
      await addTask
        .getByRole('textbox', { name: 'URLs' })
        .fill(`${first.fileUrl}\n${second.fileUrl}`)
      await addTask.getByRole('combobox', { name: 'Queue' }).click()
      await addTask.getByRole('option', { name: 'Night' }).click()
      await addTask.getByRole('button', { name: 'Download later' }).click()

      await expect
        .poll(async () => (await listTasks(mainWindow)).length)
        .toBe(2)
      await expect
        .poll(() => membership(mainWindow, nightId))
        .toEqual(['first.bin:waiting:paused', 'second.bin:waiting:paused'])

      await mainWindow.getByRole('link', { name: 'Downloads' }).click()
      await expect(
        mainWindow.locator('[data-task-id]', { hasText: 'Waiting in Night' })
      ).toHaveCount(2)
      await mainWindow.screenshot({
        path: testInfo.outputPath('01-waiting-in-night.png'),
      })

      // --- Reorder in the Files tab: second.bin moves above first.bin ----
      await mainWindow.getByRole('link', { name: 'Queues' }).click()
      await queueList.getByText('Night', { exact: true }).click()
      await mainWindow.getByRole('tab', { name: 'Files' }).click()
      await mainWindow
        .locator('[data-task-id]', { hasText: 'second.bin' })
        .click()
      await mainWindow.getByRole('button', { name: 'Move up' }).click()
      await expect
        .poll(() => membership(mainWindow, nightId))
        .toEqual(['second.bin:waiting:paused', 'first.bin:waiting:paused'])
      await mainWindow.screenshot({
        path: testInfo.outputPath('02-reordered.png'),
      })

      // --- Start now: exactly one active, the other waits -----------------
      await mainWindow.getByRole('button', { name: 'Start now' }).click()
      await expect
        .poll(() => membership(mainWindow, nightId), { timeout: 20_000 })
        .toEqual([
          'second.bin:released:downloading',
          'first.bin:waiting:paused',
        ])
      // The queue must keep holding the other task while the first transfers.
      for (let sample = 0; sample < 6; sample++) {
        const active = (await listTasks(mainWindow)).filter((task) =>
          ['downloading', 'queued', 'finalizing'].includes(task.status)
        )
        expect(active).toHaveLength(1)
        await mainWindow.waitForTimeout(250)
      }
      await expect(queueList.getByText('1 active · 1 waiting')).toBeVisible()
      await mainWindow.screenshot({
        path: testInfo.outputPath('03-one-active-one-waiting.png'),
      })

      // --- Stop: the running task is held again --------------------------
      await mainWindow.getByRole('button', { name: 'Stop' }).first().click()
      await expect
        .poll(() => membership(mainWindow, nightId), { timeout: 20_000 })
        .toEqual(['second.bin:waiting:paused', 'first.bin:waiting:paused'])
      const stopped = (await listQueues(mainWindow)).queues.find(
        (queue) => queue.id === nightId
      )
      expect(stopped?.runtime.running).toBe(false)

      // --- Relaunch: queue, settings, order and memberships persist ------
      await electronApp.close()
      relaunched = await launchMotrix({ userDataDir, rpcPort })
      const page = await relaunched.firstWindow()
      await page.waitForLoadState('domcontentloaded')
      await waitForEngineReady(page)

      const restored = await listQueues(page)
      const night = restored.queues.find((queue) => queue.id === nightId)
      expect(night?.config).toMatchObject({
        name: 'Night',
        maxConcurrent: 1,
      })
      expect(night?.runtime.running).toBe(false)
      await expect
        .poll(() => membership(page, nightId))
        .toEqual(['second.bin:waiting:paused', 'first.bin:waiting:paused'])

      await page.getByRole('link', { name: 'Downloads' }).click()
      await expect(
        page.locator('[data-task-id]', { hasText: 'Waiting in Night' })
      ).toHaveCount(2)
      await page.screenshot({
        path: testInfo.outputPath('04-after-restart.png'),
      })
    } finally {
      await relaunched?.close().catch(() => {})
      await first.close().catch(() => {})
      await second.close().catch(() => {})
    }
  })
})
