import type { Page } from '@playwright/test'
import { TaskStatus } from '@shared/types/task'
import {
  expect,
  findAddTaskWindow,
  launchMotrix,
  test,
  waitForEngineReady,
} from './fixtures/electron-app'
import { startHttpFixture } from './fixtures/http-server'
import { createQueue, holdTask, listQueues, listTasks } from './helpers/queues'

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

  test('creates, renames and re-icons a queue; deleting it moves its tasks to Main; Main stays protected', async ({
    mainWindow,
    userDataDir,
  }, testInfo) => {
    await waitForEngineReady(mainWindow)
    const fixture = await startHttpFixture({ pathname: '/moved.bin' })
    try {
      await mainWindow.getByRole('link', { name: 'Queues' }).click()
      const queueList = mainWindow.getByRole('navigation', { name: 'Queues' })
      await expect(queueList.getByText('Main queue')).toBeVisible()

      // Create "Evening" with the Night icon.
      await mainWindow
        .getByRole('button', { name: 'New queue' })
        .first()
        .click()
      const newQueue = mainWindow.getByRole('dialog', { name: 'New queue' })
      await newQueue.getByLabel('Name').fill('Evening')
      await newQueue
        .getByRole('radio', { name: 'Night' })
        .check({ force: true })
      await newQueue.getByRole('button', { name: 'New queue' }).click()
      await expect(
        queueList.getByText('Evening', { exact: true })
      ).toBeVisible()
      const evening = (await listQueues(mainWindow)).queues.find(
        (queue) => queue.config.name === 'Evening'
      )
      expect(evening?.config.icon).toBe('night')
      const queueId = evening?.id as string
      const taskId = await holdTask(mainWindow, {
        url: fixture.fileUrl,
        userDataDir,
        queueId,
      })

      // Rename from the context menu.
      await queueList
        .getByText('Evening', { exact: true })
        .click({ button: 'right' })
      await mainWindow.getByRole('menuitem', { name: 'Rename' }).click()
      const rename = mainWindow.getByRole('dialog', { name: 'Rename' })
      await rename.getByLabel('Name').fill('Late evening')
      await rename.getByRole('button', { name: 'Apply' }).click()
      await expect(
        queueList.getByText('Late evening', { exact: true })
      ).toBeVisible()
      await mainWindow.screenshot({
        path: testInfo.outputPath('01-renamed.png'),
      })

      // Change the icon from the context menu.
      await queueList
        .getByText('Late evening', { exact: true })
        .click({ button: 'right' })
      await mainWindow.getByRole('menuitem', { name: 'Change icon' }).click()
      const changeIcon = mainWindow.getByRole('dialog', {
        name: 'Change icon',
      })
      await changeIcon
        .getByRole('radio', { name: 'Priority' })
        .check({ force: true })
      await changeIcon.getByRole('button', { name: 'Apply' }).click()
      await expect
        .poll(async () => {
          const queue = (await listQueues(mainWindow)).queues.find(
            (candidate) => candidate.id === queueId
          )
          return [queue?.config.name, queue?.config.icon]
        })
        .toEqual(['Late evening', 'priority'])

      // The Main queue can be neither renamed nor deleted.
      await queueList
        .getByText('Main queue', { exact: true })
        .click({ button: 'right' })
      await expect(
        mainWindow.getByRole('menuitem', { name: 'Rename' })
      ).toBeDisabled()
      await expect(
        mainWindow.getByRole('menuitem', { name: 'Delete' })
      ).toBeDisabled()
      await mainWindow.keyboard.press('Escape')
      await queueList.getByText('Main queue', { exact: true }).click()
      await expect(
        mainWindow.getByRole('button', { name: 'Delete', exact: true })
      ).toBeDisabled()
      await expect(
        mainWindow
          .getByRole('tabpanel', { name: 'Schedule' })
          .getByLabel('Name')
      ).toBeDisabled()

      // Delete "Late evening": its task falls back to the Main queue.
      await queueList.getByText('Late evening', { exact: true }).click()
      await mainWindow
        .getByRole('button', { name: 'Delete', exact: true })
        .click()
      const confirm = mainWindow.getByRole('alertdialog')
      await expect(confirm).toContainText(
        'Its downloads move to the Main queue'
      )
      await confirm.getByRole('button', { name: 'Delete' }).click()
      await expect(
        queueList.getByText('Late evening', { exact: true })
      ).toHaveCount(0)
      await expect
        .poll(async () => {
          const snapshot = await listQueues(mainWindow)
          return {
            queueGone: !snapshot.queues.some((queue) => queue.id === queueId),
            entry: snapshot.entries.find((entry) => entry.taskId === taskId)
              ?.queueId,
          }
        })
        .toEqual({ queueGone: true, entry: 'main' })
      await mainWindow.screenshot({
        path: testInfo.outputPath('02-deleted.png'),
      })
    } finally {
      await fixture.close().catch(() => {})
    }
  })

  test('a daily schedule is saved and restored after a restart', async ({
    electronApp,
    mainWindow,
    userDataDir,
    rpcPort,
  }, testInfo) => {
    await waitForEngineReady(mainWindow)
    const queueId = await createQueue(mainWindow, { name: 'Weekdays' })
    let relaunched: Awaited<ReturnType<typeof launchMotrix>> | null = null
    try {
      await mainWindow.getByRole('link', { name: 'Queues' }).click()
      await mainWindow
        .getByRole('navigation', { name: 'Queues' })
        .getByText('Weekdays', { exact: true })
        .click()
      const schedule = mainWindow.getByRole('tabpanel', { name: 'Schedule' })
      await schedule.getByRole('radio', { name: 'Daily' }).check()
      // Every day is selected initially; keep Monday to Friday.
      for (const day of ['Sunday', 'Saturday']) {
        await schedule.getByRole('button', { name: day }).click()
      }
      await schedule.getByLabel('Start download at').fill('02:30')
      await schedule.getByRole('switch', { name: 'Stop download at' }).click()
      await schedule.getByLabel('Stop download at').last().fill('05:45')
      await mainWindow.screenshot({
        path: testInfo.outputPath('01-before-apply.png'),
      })
      await schedule.getByRole('button', { name: 'Apply' }).click()
      const expected = {
        mode: 'daily',
        days: [1, 2, 3, 4, 5],
        startTime: '02:30',
        stopTime: '05:45',
      }
      const savedSchedule = async (page: Page) =>
        (await listQueues(page)).queues.find((queue) => queue.id === queueId)
          ?.config.schedule
      await expect.poll(() => savedSchedule(mainWindow)).toEqual(expected)

      await electronApp.close()
      relaunched = await launchMotrix({ userDataDir, rpcPort })
      const page = await relaunched.firstWindow()
      await page.waitForLoadState('domcontentloaded')
      await waitForEngineReady(page)
      await expect.poll(() => savedSchedule(page)).toEqual(expected)

      await page.getByRole('link', { name: 'Queues' }).click()
      await page
        .getByRole('navigation', { name: 'Queues' })
        .getByText('Weekdays', { exact: true })
        .click()
      const restored = page.getByRole('tabpanel', { name: 'Schedule' })
      await expect(restored.getByRole('radio', { name: 'Daily' })).toBeChecked()
      await expect(restored.getByLabel('Start download at')).toHaveValue(
        '02:30'
      )
      await expect(restored.getByLabel('Stop download at').last()).toHaveValue(
        '05:45'
      )
      for (const [day, pressed] of [
        ['Monday', 'true'],
        ['Friday', 'true'],
        ['Saturday', 'false'],
        ['Sunday', 'false'],
      ]) {
        await expect(
          restored.getByRole('button', { name: day })
        ).toHaveAttribute('aria-pressed', pressed)
      }
      await expect(restored.getByText(/^Next start:/)).toBeVisible()
      await page.screenshot({
        path: testInfo.outputPath('02-after-restart.png'),
      })
    } finally {
      await relaunched?.close().catch(() => {})
    }
  })

  test('Start now runs a queue one task at a time to completion and announces it', async ({
    mainWindow,
    userDataDir,
  }, testInfo) => {
    test.setTimeout(120_000)
    await waitForEngineReady(mainWindow)
    // 768 KiB at 384 KiB/s keeps each transfer active for ~2 s.
    const fixtures = await Promise.all(
      ['one', 'two', 'three'].map((name) =>
        startHttpFixture({
          size: 768 * 1024,
          pathname: `/${name}.bin`,
          throttleBytesPerSecond: 384 * 1024,
        })
      )
    )
    try {
      const queueId = await createQueue(mainWindow, {
        name: 'Serial',
        maxConcurrent: 1,
      })
      for (const fixture of fixtures) {
        await holdTask(mainWindow, {
          url: fixture.fileUrl,
          userDataDir,
          queueId,
        })
      }
      await mainWindow.getByRole('link', { name: 'Queues' }).click()
      await mainWindow
        .getByRole('navigation', { name: 'Queues' })
        .getByText('Serial', { exact: true })
        .click()
      await mainWindow.getByRole('button', { name: 'Start now' }).click()

      // Sample the task list for the whole run: never more than one active.
      const active: ReadonlySet<string> = new Set([
        TaskStatus.Downloading,
        TaskStatus.Queued,
        TaskStatus.Finalizing,
        TaskStatus.FetchingMetadata,
        TaskStatus.MetadataReady,
      ])
      const order: string[] = []
      let maxActive = 0
      const deadline = Date.now() + 90_000
      let allCompleted = false
      while (Date.now() < deadline && !allCompleted) {
        const tasks = await listTasks(mainWindow)
        const running = tasks.filter((task) => active.has(task.status))
        maxActive = Math.max(maxActive, running.length)
        for (const task of tasks) {
          if (
            task.status === TaskStatus.Downloading &&
            !order.includes(task.name)
          )
            order.push(task.name)
        }
        allCompleted =
          tasks.length === 3 &&
          tasks.every((task) => task.status === TaskStatus.Completed)
        await mainWindow.waitForTimeout(250)
      }
      expect(allCompleted).toBe(true)
      expect(maxActive).toBe(1)
      expect(order).toEqual(['one.bin', 'two.bin', 'three.bin'])

      await expect(mainWindow.getByText('Queue “Serial” finished')).toBeVisible(
        { timeout: 10_000 }
      )
      await mainWindow.screenshot({
        path: testInfo.outputPath('queue-finished.png'),
      })
      const finished = (await listQueues(mainWindow)).queues.find(
        (queue) => queue.id === queueId
      )
      expect(finished?.runtime.running).toBe(false)
    } finally {
      await Promise.all(
        fixtures.map((fixture) => fixture.close().catch(() => {}))
      )
    }
  })
})
