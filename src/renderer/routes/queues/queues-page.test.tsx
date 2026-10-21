import '@test-utils/dom-animations'
import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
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
import { TaskStatus } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueuesPage } from './queues-page'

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

vi.mock('@renderer/hooks/use-task-list', () => ({
  useTaskList: () => ({
    tasks: [
      makeDownloadTask({ id: 'a', name: 'alpha.iso' }),
      makeDownloadTask({
        id: 'b',
        name: 'bravo.iso',
        status: TaskStatus.Paused,
      }),
    ],
  }),
}))

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function queue(
  id: string,
  config: Partial<DownloadQueueView['config']> = {},
  running = false
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, ...config },
    runtime: { ...DEFAULT_QUEUE_RUNTIME, running },
    nextStartAt: null,
    nextStopAt: null,
  }
}

function entry(
  taskId: string,
  queueId: string,
  state: QueueEntry['state'] = 'released'
): QueueEntry {
  return { taskId, queueId, position: 0, state, attempts: 0 }
}

const OK = {
  ok: true,
  snapshot: {
    revision: 2,
    queues: [],
    entries: [],
    capabilities: { powerActions: [], openPath: false },
  },
}

const SNAPSHOT: QueuesSnapshot = {
  revision: 1,
  queues: [
    queue(MAIN_QUEUE_ID),
    queue('night', { name: 'Night run', icon: 'night' }, true),
    queue('weekend', { name: 'Weekend', icon: 'scheduled' }),
  ],
  entries: [
    entry('a', 'night'),
    entry('b', 'night', 'waiting'),
    entry('x', 'night', 'waiting'),
  ],
  capabilities: { powerActions: [], openPath: false },
}

function serve(
  reply: unknown = OK,
  snapshot: QueuesSnapshot | Error = SNAPSHOT
) {
  vi.mocked(transport.invoke).mockImplementation(async (channel: string) => {
    if (channel === Queries.ListQueues) {
      if (snapshot instanceof Error) throw snapshot
      return snapshot
    }
    return reply
  })
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

function renderPage(initial = '/queues') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <QueuesPage />
      <LocationProbe />
    </MemoryRouter>
  )
}

function commandCalls(channel: string) {
  return vi
    .mocked(transport.invoke)
    .mock.calls.filter(([name]) => name === channel)
}

const user = () => userEvent.setup({ pointerEventsCheck: 0 })

async function listItem(name: string) {
  const nav = await screen.findByRole('navigation', { name: 'Queues' })
  return await waitFor(() => {
    const match = within(nav)
      .getAllByRole('button')
      .find((button) => button.textContent?.includes(name))
    if (!match) throw new Error(`no list item ${name}`)
    return match
  })
}

describe('QueuesPage', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    vi.mocked(transport.invoke).mockReset()
    toastAdd.mockReset()
  })

  it('lists queues with localized names, running state and counts', async () => {
    serve()
    renderPage()
    const night = await listItem('Night run')
    expect(within(night).getByRole('img', { name: 'Running' })).toBeVisible()
    expect(night).toHaveTextContent('1 active · 2 waiting')
    const main = await listItem('Main queue')
    expect(within(main).queryByRole('img', { name: 'Running' })).toBeNull()
    expect(main).toHaveAttribute('aria-current', 'true')
    expect(await listItem('Weekend')).toBeVisible()
  })

  it('selects the queue named by ?queue= and writes the selection back', async () => {
    serve()
    renderPage('/queues?queue=night')
    const night = await listItem('Night run')
    await waitFor(() => expect(night).toHaveAttribute('aria-current', 'true'))
    expect(screen.getByLabelText('Name')).toHaveValue('Night run')

    await user().click(await listItem('Weekend'))
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('?queue=weekend')
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Weekend')
  })

  it('falls back to Main for an unknown ?queue=', async () => {
    serve()
    renderPage('/queues?queue=gone')
    const main = await listItem('Main queue')
    await waitFor(() => expect(main).toHaveAttribute('aria-current', 'true'))
  })

  // jsdom evaluates no container queries, so this pins the class contract
  // that keeps the page usable on a phone: while the panel is narrower than
  // the `xl` container width the queue list stacks above the tabs instead of
  // squeezing them beside a fixed 14rem list (the Schedule form and the Files
  // tab were clipped at 390px). The panel is the container, so the layout
  // follows the space left beside the sidebar rather than the viewport.
  it('stacks the queue list above the tabs while the panel is narrow', async () => {
    serve()
    const { container } = renderPage()
    const nav = await screen.findByRole('navigation', { name: 'Queues' })
    expect(container.querySelector('.\\@container\\/queues')).toContainElement(
      nav
    )
    expect(nav.parentElement).toHaveClass('flex-col', '@xl/queues:flex-row')
    expect(nav).toHaveClass('w-full', '@xl/queues:w-56')
    expect(nav).toHaveClass('max-h-40', '@xl/queues:max-h-none')
  })

  it('shows the Schedule and Files tabs', async () => {
    serve()
    renderPage('/queues?queue=night')
    expect(await screen.findByRole('tab', { name: 'Schedule' })).toBeVisible()
    await user().click(screen.getByRole('tab', { name: 'Files' }))
    expect(await screen.findByRole('toolbar')).toBeVisible()
  })

  it('keeps the page inside the viewport with a single scrolling leaf per pane', async () => {
    serve()
    const { container } = renderPage('/queues?queue=night')
    await listItem('Night run')
    const scrollers = [...container.querySelectorAll('.overflow-auto')]
    // The queue list and the schedule form body; no ancestor scrolls.
    expect(scrollers).toHaveLength(2)
    for (const scroller of scrollers) {
      expect(scroller.querySelector('.overflow-auto')).toBeNull()
    }
    const tabs = container.querySelector('[data-slot="tabs"]')
    expect(tabs).toHaveClass('min-h-0', 'flex-1')
    expect(tabs).not.toHaveClass('overflow-auto')
    expect(screen.getByRole('tablist')).toHaveClass('shrink-0')
    const body = screen.getByRole('navigation').parentElement
    expect(body).toHaveClass('flex', 'min-h-0', 'flex-1')
  })

  it('starts and stops the selected queue', async () => {
    serve()
    renderPage('/queues?queue=weekend')
    await listItem('Weekend')
    const u = user()
    const start = screen.getByRole('button', { name: 'Start now' })
    await waitFor(() => expect(start).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
    await u.click(start)
    await waitFor(() =>
      expect(commandCalls(Commands.StartQueue)).toEqual([
        [Commands.StartQueue, { queueId: 'weekend' }],
      ])
    )

    await u.click(await listItem('Night run'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Start now' })).toBeDisabled()
    )
    await u.click(screen.getByRole('button', { name: 'Stop' }))
    await waitFor(() =>
      expect(commandCalls(Commands.StopQueue)).toEqual([
        [Commands.StopQueue, { queueId: 'night' }],
      ])
    )
  })

  it('reports a failed start with the localized error', async () => {
    serve({ ok: false, error: { code: 'unavailable' } })
    renderPage('/queues?queue=weekend')
    await listItem('Weekend')
    const start = screen.getByRole('button', { name: 'Start now' })
    await waitFor(() => expect(start).toBeEnabled())
    await user().click(start)
    await waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith({
        type: 'error',
        title: 'Queues are not available right now.',
      })
    )
  })

  it('creates a queue with a name and icon and selects it', async () => {
    const created = {
      ...OK,
      snapshot: {
        ...OK.snapshot,
        queues: [queue('fresh', { name: 'Fresh', icon: 'priority' })],
      },
    }
    serve(created)
    renderPage()
    await listItem('Main queue')
    const u = user()
    await u.click(screen.getByRole('button', { name: 'New queue' }))
    const dialog = await screen.findByRole('dialog')
    const create = within(dialog).getByRole('button', { name: 'New queue' })
    expect(create).toBeDisabled()
    await u.type(within(dialog).getByLabelText('Name'), ' Fresh ')
    await u.click(within(dialog).getByRole('radio', { name: 'Priority' }))
    await u.click(create)

    await waitFor(() =>
      expect(commandCalls(Commands.CreateQueue)).toEqual([
        [Commands.CreateQueue, { name: 'Fresh', icon: 'priority' }],
      ])
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('?queue=fresh')
    )
  })

  it('shows the localized error when creating fails and keeps the dialog', async () => {
    serve({ ok: false, error: { code: 'limitReached' } })
    renderPage()
    await listItem('Main queue')
    const u = user()
    await u.click(screen.getByRole('button', { name: 'New queue' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByLabelText('Name'), 'Extra')
    await u.click(within(dialog).getByRole('button', { name: 'New queue' }))
    expect(
      await within(dialog).findByText(
        'You’ve reached the maximum number of queues.'
      )
    ).toBeVisible()
  })

  it('shows the localized error for the Main queue’s reserved name', async () => {
    serve({ ok: false, error: { code: 'nameReserved' } })
    renderPage()
    await listItem('Main queue')
    const u = user()
    await u.click(screen.getByRole('button', { name: 'New queue' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByLabelText('Name')
    await u.type(name, 'Main queue')
    await u.click(within(dialog).getByRole('button', { name: 'New queue' }))
    expect(
      await within(dialog).findByText(
        'This name is reserved for the Main queue.'
      )
    ).toBeVisible()
    expect(name).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows the reserved-name error when renaming to the Main queue’s label', async () => {
    serve({ ok: false, error: { code: 'nameReserved' } })
    renderPage()
    const u = user()
    fireEvent.contextMenu(await listItem('Weekend'))
    await u.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByLabelText('Name')
    await u.clear(name)
    await u.type(name, 'main queue')
    await u.click(within(dialog).getByRole('button', { name: 'Apply' }))
    expect(
      await within(dialog).findByText(
        'This name is reserved for the Main queue.'
      )
    ).toBeVisible()
  })

  it('renames a queue from its context menu', async () => {
    serve()
    renderPage()
    const u = user()
    fireEvent.contextMenu(await listItem('Weekend'))
    await u.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByLabelText('Name')
    expect(name).toHaveValue('Weekend')
    await u.clear(name)
    await u.type(name, 'Holidays')
    await u.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() =>
      expect(commandCalls(Commands.UpdateQueue)).toEqual([
        [
          Commands.UpdateQueue,
          { queueId: 'weekend', patch: { name: 'Holidays' } },
        ],
      ])
    )
  })

  it('changes a queue icon from its context menu', async () => {
    serve()
    renderPage()
    const u = user()
    fireEvent.contextMenu(await listItem('Weekend'))
    await u.click(await screen.findByRole('menuitem', { name: 'Change icon' }))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('radio', { name: 'Archive' }))
    await u.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() =>
      expect(commandCalls(Commands.UpdateQueue)).toEqual([
        [
          Commands.UpdateQueue,
          { queueId: 'weekend', patch: { icon: 'archive' } },
        ],
      ])
    )
  })

  it('cannot rename or delete the Main queue', async () => {
    serve()
    renderPage()
    const u = user()
    fireEvent.contextMenu(await listItem('Main queue'))
    expect(
      await screen.findByRole('menuitem', { name: 'Rename' })
    ).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(
      screen.getByRole('menuitem', { name: 'Change icon' })
    ).not.toHaveAttribute('aria-disabled', 'true')
    await u.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
  })

  it('asks for confirmation before deleting and then selects Main', async () => {
    serve()
    renderPage('/queues?queue=weekend')
    const u = user()
    await listItem('Weekend')
    fireEvent.contextMenu(await listItem('Weekend'))
    await u.click(await screen.findByRole('menuitem', { name: 'Delete' }))

    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('Delete queue “Weekend”?')).toBeVisible()
    expect(
      within(confirm).getByText(
        'Its downloads move to the Main queue. Files are not deleted.'
      )
    ).toBeVisible()
    expect(commandCalls(Commands.DeleteQueue)).toHaveLength(0)

    // Cancelling sends nothing.
    await u.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(commandCalls(Commands.DeleteQueue)).toHaveLength(0)

    await u.click(screen.getByRole('button', { name: 'Delete' }))
    const again = await screen.findByRole('alertdialog')
    await u.click(within(again).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(commandCalls(Commands.DeleteQueue)).toEqual([
        [Commands.DeleteQueue, { queueId: 'weekend' }],
      ])
    )
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('?queue=main')
    )
  })

  it('shows an unavailable state with Retry when the host has no queues', async () => {
    serve(OK, new Error('No handler registered'))
    renderPage()
    expect(
      await screen.findByText('Queues are not available right now.')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})
