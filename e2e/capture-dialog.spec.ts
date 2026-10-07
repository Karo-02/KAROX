import type { ElectronApplication, Page } from '@playwright/test'
import { Commands } from '../src/shared/protocol/commands'
import { Queries } from '../src/shared/protocol/queries'
import type { QueuesSnapshot } from '../src/shared/schemas/download-queue'
import type { DownloadTask } from '../src/shared/types/task'
import {
  expect,
  findAddTaskWindow,
  test,
  waitForEngineReady,
} from './fixtures/electron-app'
import { startHttpFixture } from './fixtures/http-server'

/** Delivers `url` the way the OS hands a clicked link to the running app. */
async function openLink(app: ElectronApplication, url: string): Promise<void> {
  await app.evaluate(({ app: electronApp }, link) => {
    electronApp.emit(
      'open-url',
      { preventDefault: () => undefined } as Electron.Event,
      link
    )
  }, url)
}

function invoke<T>(page: Page, channel: string, payload?: unknown): Promise<T> {
  return page.evaluate(
    async ([name, args]) =>
      (
        window as unknown as {
          motrix: { invoke: (c: string, ...a: unknown[]) => Promise<unknown> }
        }
      ).motrix.invoke(name as string, ...(args as unknown[])) as T,
    [channel, payload === undefined ? [] : [payload]] as const
  )
}

async function createQueue(page: Page, name: string): Promise<string> {
  await invoke(page, Commands.CreateQueue, { name, icon: 'night' })
  const snapshot = await invoke<QueuesSnapshot>(page, Queries.ListQueues)
  const queue = snapshot.queues.find(
    (candidate) => candidate.config.name === name
  )
  if (!queue) throw new Error(`queue ${name} was not created`)
  return queue.id
}

test.describe('download file info capture dialog', () => {
  test('a link shows its probed size and Download later holds it in the chosen queue', async ({
    electronApp,
    mainWindow,
    httpFixture,
  }, testInfo) => {
    await waitForEngineReady(mainWindow)
    const nightId = await createQueue(mainWindow, 'Night')

    await openLink(electronApp, httpFixture.fileUrl)
    const capture = await findAddTaskWindow(electronApp)

    await expect(capture.getByText('Download file info')).toBeVisible()
    await expect(capture.getByText('From link')).toBeVisible()
    await expect(capture.getByRole('textbox', { name: 'URLs' })).toHaveValue(
      httpFixture.fileUrl
    )
    // 1 MiB served by the fixture; the size comes from the main-process probe.
    await expect(capture.getByText('1.00 MiB')).toBeVisible()
    await expect(
      capture.getByRole('textbox', { name: 'Filename' })
    ).toHaveValue('test.bin')
    await expect(
      capture.getByRole('button', { name: 'Start download' })
    ).toBeVisible()
    await expect(
      capture.getByRole('button', { name: 'Cancel', exact: true })
    ).toBeVisible()
    await capture.screenshot({
      path: testInfo.outputPath('capture-dialog.png'),
    })

    await capture.getByRole('combobox', { name: 'Queue' }).click()
    await capture.getByRole('option', { name: 'Night' }).click()
    await capture.getByRole('button', { name: 'Download later' }).click()

    await expect
      .poll(
        async () =>
          (await invoke<DownloadTask[]>(mainWindow, Queries.ListTasks)).length
      )
      .toBe(1)
    const [task] = await invoke<DownloadTask[]>(mainWindow, Queries.ListTasks)
    expect(task.status).toBe('paused')
    const snapshot = await invoke<QueuesSnapshot>(
      mainWindow,
      Queries.ListQueues
    )
    expect(snapshot.entries).toEqual([
      expect.objectContaining({
        taskId: task.id,
        queueId: nightId,
        state: 'waiting',
      }),
    ])

    await mainWindow.getByRole('link', { name: 'Downloads' }).click()
    await expect(
      mainWindow.locator('[data-task-id]', { hasText: 'Waiting in Night' })
    ).toHaveCount(1)
    await mainWindow.screenshot({
      path: testInfo.outputPath('downloads-waiting-in-night.png'),
    })
    // Nothing was fetched for the held task beyond the probe and validation.
    expect(
      httpFixture.requests().every((request) => request.status < 300)
    ).toBe(true)
  })

  test('Cancel creates nothing', async ({
    electronApp,
    mainWindow,
    httpFixture,
  }) => {
    await waitForEngineReady(mainWindow)
    await openLink(electronApp, httpFixture.fileUrl)
    const capture = await findAddTaskWindow(electronApp)
    await expect(capture.getByText('Download file info')).toBeVisible()
    await expect(capture.getByText('1.00 MiB')).toBeVisible()

    await capture.getByRole('button', { name: 'Cancel', exact: true }).click()

    // The window hides (or closes) and no task or queue entry appears.
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some(
            (win) =>
              !win.isDestroyed() &&
              win.isVisible() &&
              win.webContents.getURL().includes('w=add-task')
          )
        )
      )
      .toBe(false)
    await mainWindow.waitForTimeout(500)
    expect(await invoke<DownloadTask[]>(mainWindow, Queries.ListTasks)).toEqual(
      []
    )
    const snapshot = await invoke<QueuesSnapshot>(
      mainWindow,
      Queries.ListQueues
    )
    expect(snapshot.entries).toEqual([])
  })

  test('Start download begins the transfer immediately', async ({
    electronApp,
    mainWindow,
  }) => {
    await waitForEngineReady(mainWindow)
    const slow = await startHttpFixture({
      size: 1024 * 1024,
      throttleBytesPerSecond: 128 * 1024,
    })
    try {
      await openLink(electronApp, slow.fileUrl)
      const capture = await findAddTaskWindow(electronApp)
      await expect(capture.getByText('Download file info')).toBeVisible()
      await capture.getByRole('button', { name: 'Start download' }).click()

      await expect
        .poll(
          async () =>
            (await invoke<DownloadTask[]>(mainWindow, Queries.ListTasks))[0]
              ?.status,
          { timeout: 15_000 }
        )
        .toBe('downloading')
      const snapshot = await invoke<QueuesSnapshot>(
        mainWindow,
        Queries.ListQueues
      )
      expect(snapshot.entries).toEqual([
        expect.objectContaining({ queueId: 'main', state: 'manual' }),
      ])
    } finally {
      await slow.close()
    }
  })
})
