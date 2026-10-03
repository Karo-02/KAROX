import '@test-utils/dom-animations'
import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import type { VirtualListProps } from '@renderer/components/desktop-kit/virtual-list/types'
import { __resetQueuesStoreForTests } from '@renderer/hooks/use-queues'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import {
  DEFAULT_QUEUE_CONFIG,
  DEFAULT_QUEUE_RUNTIME,
  type DownloadQueueView,
  MAIN_QUEUE_ID,
  type QueueEntry,
  type QueuesSnapshot,
} from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueueFilesTab } from './queue-files-tab'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

const { toastAdd } = vi.hoisted(() => ({ toastAdd: vi.fn() }))
vi.mock('@renderer/components/ui/toast', () => ({
  toast: { add: toastAdd, close: vi.fn() },
}))

const taskList = vi.hoisted(() => ({ tasks: [] as unknown[] }))
vi.mock('@renderer/hooks/use-task-list', () => ({
  useTaskList: () => ({ tasks: taskList.tasks }),
}))

// jsdom has no viewport measurements; render every row of the virtual list.
vi.mock('@renderer/components/desktop-kit/virtual-list/virtual-list', () => ({
  VirtualList: ({
    items,
    getId,
    renderRow,
    renderHeader,
    renderEmpty,
    scrollRef,
  }: VirtualListProps<unknown>) => (
    <div ref={scrollRef} data-testid="virtual-list-container">
      {renderHeader?.()}
      {items.length === 0
        ? renderEmpty?.()
        : items.map((item, index) => (
            <div key={getId(item)}>{renderRow({ item, index, style: {} })}</div>
          ))}
    </div>
  ),
}))

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function queue(id: string, name: string | null = null): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, name },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
  }
}

function entry(
  taskId: string,
  queueId: string,
  position: number,
  overrides: Partial<QueueEntry> = {}
): QueueEntry {
  return {
    taskId,
    queueId,
    position,
    state: 'released',
    attempts: 0,
    ...overrides,
  }
}

const NIGHT = queue('night', 'Night run')
const MAIN = queue(MAIN_QUEUE_ID)

const OK = {
  ok: true,
  snapshot: {
    revision: 2,
    queues: [],
    entries: [],
    capabilities: { powerActions: [], openPath: false },
  },
}

function setup(
  entries: QueueEntry[],
  tasks: DownloadTask[],
  target: DownloadQueueView = NIGHT,
  reply: unknown = OK
) {
  taskList.tasks = tasks
  const snapshot: QueuesSnapshot = {
    revision: 1,
    queues: [MAIN, NIGHT, queue('weekend', 'Weekend')],
    entries,
    capabilities: { powerActions: [], openPath: false },
  }
  vi.mocked(transport.invoke).mockImplementation(async (channel: string) =>
    channel === Queries.ListQueues ? snapshot : reply
  )
  return render(<QueueFilesTab queue={target} />)
}

function commandCalls(channel: string) {
  return vi
    .mocked(transport.invoke)
    .mock.calls.filter(([name]) => name === channel)
}

function rowNames() {
  return screen
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-task-id'))
    .map((row) => row.getAttribute('aria-label'))
}

const user = () => userEvent.setup({ pointerEventsCheck: 0 })

describe('QueueFilesTab', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    vi.mocked(transport.invoke).mockReset()
    toastAdd.mockReset()
  })

  const TASKS = [
    makeDownloadTask({ id: 'a', name: 'alpha.iso', sizeWhenDone: 2048 }),
    makeDownloadTask({ id: 'b', name: 'bravo.iso' }),
    makeDownloadTask({ id: 'c', name: 'charlie.iso' }),
    makeDownloadTask({
      id: 'done',
      name: 'finished.iso',
      status: TaskStatus.Completed,
    }),
    makeDownloadTask({ id: 'other', name: 'elsewhere.iso' }),
  ]
  const ENTRIES = [
    entry('c', 'night', 3),
    entry('a', 'night', 1),
    entry('b', 'night', 2, { attempts: 2 }),
    entry('done', 'night', 4),
    entry('other', 'weekend', 1),
  ]

  it('lists only this queue in position order with a sticky header', async () => {
    setup(ENTRIES, TASKS)
    await waitFor(() =>
      expect(rowNames()).toEqual(['alpha.iso', 'bravo.iso', 'charlie.iso'])
    )
    const headers = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent)
    expect(headers).toEqual(['Name', 'Size', 'Status', 'Attempts'])
    const headerRow = screen.getAllByRole('row')[0]
    expect(headerRow).toHaveClass(
      'sticky',
      'top-0',
      'z-10',
      'border-b',
      'bg-background'
    )
    // The header is the first child of the only scroll region.
    expect(screen.getByTestId('virtual-list-container').firstElementChild).toBe(
      headerRow
    )
    const bravo = screen.getByRole('row', { name: 'bravo.iso' })
    expect(within(bravo).getAllByRole('gridcell')[3]).toHaveTextContent('2')
  })

  it('hides completed tasks until Show completed is switched on', async () => {
    setup(ENTRIES, TASKS)
    await waitFor(() => expect(rowNames()).toHaveLength(3))
    expect(screen.queryByRole('row', { name: 'finished.iso' })).toBeNull()
    await user().click(screen.getByRole('switch', { name: 'Show completed' }))
    expect(rowNames()).toEqual([
      'alpha.iso',
      'bravo.iso',
      'charlie.iso',
      'finished.iso',
    ])
  })

  it('shows Waiting for tasks the queue is holding', async () => {
    setup(
      [entry('a', 'night', 1, { state: 'waiting' })],
      [
        makeDownloadTask({
          id: 'a',
          name: 'alpha.iso',
          status: TaskStatus.Paused,
        }),
      ]
    )
    const row = await screen.findByRole('row', { name: 'alpha.iso' })
    await waitFor(() => expect(within(row).getByText('Waiting')).toBeVisible())
  })

  it('shows the empty state', async () => {
    setup([], TASKS)
    expect(await screen.findByText('No downloads in this queue')).toBeVisible()
  })

  it('keeps the toolbar disabled until a row is selected', async () => {
    setup(ENTRIES, TASKS)
    await screen.findByRole('row', { name: 'alpha.iso' })
    for (const name of [
      'Move up',
      'Move down',
      'Move to top',
      'Move to bottom',
      'Move to queue…',
      'Remove from queue',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
  })

  it('sends the selected task for move up and move down', async () => {
    setup(ENTRIES, TASKS)
    const u = user()
    await u.click(await screen.findByRole('row', { name: 'bravo.iso' }))
    await u.click(screen.getByRole('button', { name: 'Move up' }))
    await waitFor(() =>
      expect(commandCalls(Commands.MoveQueueEntries)).toHaveLength(1)
    )
    expect(commandCalls(Commands.MoveQueueEntries)[0][1]).toEqual({
      taskIds: ['b'],
      direction: 'up',
    })
    await u.click(screen.getByRole('button', { name: 'Move down' }))
    await waitFor(() =>
      expect(commandCalls(Commands.MoveQueueEntries)).toHaveLength(2)
    )
    expect(commandCalls(Commands.MoveQueueEntries)[1][1]).toEqual({
      taskIds: ['b'],
      direction: 'down',
    })
  })

  it('sends a multi-selection in position order for top and bottom', async () => {
    setup(ENTRIES, TASKS)
    const u = user()
    await u.click(await screen.findByRole('row', { name: 'charlie.iso' }))
    await u.keyboard('{Control>}')
    await u.click(screen.getByRole('row', { name: 'alpha.iso' }))
    await u.keyboard('{/Control}')
    await u.click(screen.getByRole('button', { name: 'Move to bottom' }))
    await waitFor(() =>
      expect(commandCalls(Commands.MoveQueueEntries)).toHaveLength(1)
    )
    expect(commandCalls(Commands.MoveQueueEntries)[0][1]).toEqual({
      taskIds: ['a', 'c'],
      direction: 'bottom',
    })
    await u.click(screen.getByRole('button', { name: 'Move to top' }))
    await waitFor(() =>
      expect(commandCalls(Commands.MoveQueueEntries)).toHaveLength(2)
    )
    expect(commandCalls(Commands.MoveQueueEntries)[1][1]).toMatchObject({
      direction: 'top',
    })
  })

  it('removes the selection from a custom queue but not from Main', async () => {
    const { unmount } = setup(ENTRIES, TASKS)
    const u = user()
    await u.click(await screen.findByRole('row', { name: 'alpha.iso' }))
    await u.click(screen.getByRole('button', { name: 'Remove from queue' }))
    await waitFor(() =>
      expect(commandCalls(Commands.RemoveTasksFromQueue)).toHaveLength(1)
    )
    expect(commandCalls(Commands.RemoveTasksFromQueue)[0][1]).toEqual({
      taskIds: ['a'],
    })
    unmount()

    __resetQueuesStoreForTests()
    setup([entry('a', MAIN_QUEUE_ID, 1)], TASKS, MAIN)
    await u.click(await screen.findByRole('row', { name: 'alpha.iso' }))
    expect(
      screen.getByRole('button', { name: 'Remove from queue' })
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move up' })).toBeEnabled()
  })

  it('moves the selection to another queue from a dialog', async () => {
    setup(ENTRIES, TASKS)
    const u = user()
    await u.click(await screen.findByRole('row', { name: 'alpha.iso' }))
    await u.click(screen.getByRole('button', { name: 'Move to queue…' }))
    const dialog = await screen.findByRole('dialog')
    // The first queue other than this one is preselected.
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox')).toHaveTextContent(
        'Main queue'
      )
    )
    await u.click(within(dialog).getByRole('combobox'))
    await u.click(await screen.findByRole('option', { name: 'Weekend' }))
    await u.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    await waitFor(() =>
      expect(commandCalls(Commands.AssignTasksToQueue)).toHaveLength(1)
    )
    expect(commandCalls(Commands.AssignTasksToQueue)[0][1]).toEqual({
      taskIds: ['a'],
      queueId: 'weekend',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('reports a failed move with the localized error and re-enables the toolbar', async () => {
    setup(ENTRIES, TASKS, NIGHT, { ok: false, error: { code: 'notFound' } })
    const u = user()
    await u.click(await screen.findByRole('row', { name: 'alpha.iso' }))
    await u.click(screen.getByRole('button', { name: 'Move up' }))
    await waitFor(() =>
      expect(commandCalls(Commands.MoveQueueEntries)).toHaveLength(1)
    )
    await waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith({
        type: 'error',
        title: 'This queue no longer exists.',
      })
    )
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Move up' })).toBeEnabled()
  })
})
