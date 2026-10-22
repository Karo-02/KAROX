import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { createSelectionStore } from '@renderer/components/desktop-kit/selection/create-selection-store'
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
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskActionsMenu } from './task-actions-menu'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
    platform: 'darwin',
  },
}))

const { toastAdd } = vi.hoisted(() => ({ toastAdd: vi.fn() }))
vi.mock('@renderer/components/ui/toast', () => ({
  toast: { add: toastAdd, close: vi.fn() },
}))
vi.mock('@renderer/lib/open-add-task-dialog', () => ({
  openAddTaskDialog: vi.fn().mockResolvedValue(undefined),
}))

function queue(
  id: string,
  name: string | null,
  running = false
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, name },
    runtime: { ...DEFAULT_QUEUE_RUNTIME, running },
    nextStartAt: null,
    nextStopAt: null,
  }
}

function serve(
  entries: QueueEntry[],
  queues: DownloadQueueView[],
  reply: unknown = { ok: true, snapshot: null }
) {
  const snapshot: QueuesSnapshot = {
    revision: 1,
    queues,
    entries,
    capabilities: { powerActions: [], openPath: false },
  }
  vi.mocked(transport.invoke).mockImplementation(async (channel: string) => {
    if (channel === Queries.ListQueues) return snapshot
    if (
      channel === Commands.AssignTasksToQueue ||
      channel === Commands.StartQueue
    )
      return (reply as { ok: boolean }).ok ? { ok: true, snapshot } : reply
    return { failed: [] }
  })
}

const QUEUES = [
  queue(MAIN_QUEUE_ID, null),
  queue('night', 'Night run'),
  queue('weekend', 'Weekend', true),
]

function entry(
  taskId: string,
  queueId: string,
  state: QueueEntry['state'] = 'released'
): QueueEntry {
  return { taskId, queueId, position: 1, state, attempts: 0 }
}

function setup(items: DownloadTask[], showQueueActions = true) {
  const selection = createSelectionStore<DownloadTask>((task) => task.id)
  selection.getState().setItems(items)
  selection.getState().select(items[0].id)
  for (const task of items.slice(1)) selection.getState().toggle(task.id)
  render(
    <TaskActionsMenu
      tasks={items}
      selection={selection}
      showQueueActions={showQueueActions}
    >
      <div data-testid="list">
        {items.map((task) => (
          <div data-task-id={task.id} key={task.id}>
            {task.name}
          </div>
        ))}
      </div>
    </TaskActionsMenu>
  )
  return selection
}

const paused = (id: string) =>
  makeDownloadTask({ id, name: id, status: TaskStatus.Paused })

function commandCalls(channel: string) {
  return vi.mocked(transport.invoke).mock.calls.filter(([c]) => c === channel)
}

async function openMoveSubmenu() {
  fireEvent.contextMenu(screen.getByText('a'))
  const trigger = await screen.findByRole('menuitem', { name: 'Move to queue' })
  await userEvent.setup({ pointerEventsCheck: 0 }).click(trigger)
}

describe('TaskActionsMenu queue actions', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.mocked(transport.invoke).mockReset()
    toastAdd.mockReset()
  })

  it('moves the selected tasks to the chosen queue', async () => {
    serve([entry('a', 'night')], QUEUES)
    setup([paused('a'), paused('b')])
    await openMoveSubmenu()
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const items = await screen.findAllByRole('menuitem', {
      name: /Main queue|Night run|Weekend/,
    })
    expect(items.map((item) => item.textContent)).toEqual([
      'Main queue',
      'Night run',
      'Weekend',
    ])
    await user.click(screen.getByRole('menuitem', { name: 'Weekend' }))
    await waitFor(() =>
      expect(commandCalls(Commands.AssignTasksToQueue)).toEqual([
        [
          Commands.AssignTasksToQueue,
          { taskIds: ['a', 'b'], queueId: 'weekend' },
        ],
      ])
    )
  })

  it('treats unassigned tasks as Main and disables a queue everything is already in', async () => {
    serve([entry('a', 'night'), entry('b', 'night')], QUEUES)
    setup([paused('a'), paused('b')])
    await openMoveSubmenu()
    expect(
      await screen.findByRole('menuitem', { name: 'Night run' })
    ).toHaveAttribute('aria-disabled', 'true')
    expect(
      screen.getByRole('menuitem', { name: 'Main queue' })
    ).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('reports a failed move with the localized error', async () => {
    serve([], QUEUES, { ok: false, error: { code: 'notFound' } })
    setup([paused('a'), paused('b')])
    await openMoveSubmenu()
    await userEvent
      .setup({ pointerEventsCheck: 0 })
      .click(await screen.findByRole('menuitem', { name: 'Night run' }))
    await waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith({
        type: 'error',
        title: 'This queue no longer exists.',
      })
    )
  })

  it('offers Start now for a single task held by a stopped queue', async () => {
    serve([entry('a', 'night', 'waiting')], QUEUES)
    setup([paused('a')])
    fireEvent.contextMenu(screen.getByText('a'))
    const start = await screen.findByRole('menuitem', { name: 'Start now' })
    await userEvent.setup({ pointerEventsCheck: 0 }).click(start)
    await waitFor(() =>
      expect(commandCalls(Commands.StartQueue)).toEqual([
        [Commands.StartQueue, { queueId: 'night' }],
      ])
    )
  })

  it('does not offer Start now when the queue already runs or the task is not held', async () => {
    serve([entry('a', 'weekend', 'waiting')], QUEUES)
    setup([paused('a')])
    fireEvent.contextMenu(screen.getByText('a'))
    await screen.findByRole('menuitem', { name: 'Move to queue' })
    expect(screen.queryByRole('menuitem', { name: 'Start now' })).toBeNull()
  })

  it('leaves out completed tasks and the whole group when nothing can move', async () => {
    serve([], QUEUES)
    setup([
      makeDownloadTask({ id: 'a', name: 'a', status: TaskStatus.Completed }),
    ])
    fireEvent.contextMenu(screen.getByText('a'))
    await screen.findAllByRole('menuitem')
    expect(screen.queryByRole('menuitem', { name: 'Move to queue' })).toBeNull()
  })

  it('shows nothing, without a stray separator, while the host reports no queues', async () => {
    serve([], [])
    setup([paused('a'), paused('b')])
    fireEvent.contextMenu(screen.getByText('a'))
    await screen.findAllByRole('menuitem')
    await waitFor(() => expect(transport.invoke).toHaveBeenCalled())
    expect(screen.queryByRole('menuitem', { name: 'Move to queue' })).toBeNull()
    const separators = screen.getAllByRole('separator')
    for (const separator of separators) {
      expect(separator.nextElementSibling).not.toBeNull()
    }
  })

  it('stays out of the queue mirror unless queue actions are enabled', async () => {
    serve([], QUEUES)
    setup([paused('a'), paused('b')], false)
    fireEvent.contextMenu(screen.getByText('a'))
    await screen.findAllByRole('menuitem')
    expect(screen.queryByRole('menuitem', { name: 'Move to queue' })).toBeNull()
    expect(transport.invoke).not.toHaveBeenCalledWith(Queries.ListQueues)
  })
})
