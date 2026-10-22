import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { __resetQueuesStoreForTests } from '@renderer/hooks/use-queues'
import { transport } from '@renderer/lib/transport'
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
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StatusPill } from './status-pill'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

function queue(id: string, name: string | null): DownloadQueueView {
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

function serve(entries: QueueEntry[]) {
  const snapshot: QueuesSnapshot = {
    revision: 1,
    queues: [queue(MAIN_QUEUE_ID, null), queue('night', 'Night run')],
    entries,
    capabilities: { powerActions: [], openPath: false },
  }
  vi.mocked(transport.invoke).mockImplementation(async (channel: string) =>
    channel === Queries.ListQueues ? snapshot : undefined
  )
}

const entry = (
  state: QueueEntry['state'],
  queueId = 'night',
  taskId = 'task-1'
): QueueEntry => ({ taskId, queueId, position: 1, state, attempts: 0 })

beforeEach(() => {
  __resetQueuesStoreForTests()
  vi.mocked(transport.invoke).mockReset()
})

describe('StatusPill', () => {
  it('renders localized label for each status', () => {
    render(<StatusPill status={TaskStatus.Downloading} />)
    expect(screen.getByText(/downloading/i)).toBeInTheDocument()
  })

  it('renders FetchingMetadata as Fetching', () => {
    render(<StatusPill status={TaskStatus.FetchingMetadata} />)
    expect(screen.getByText('Fetching')).toBeInTheDocument()
    expect(screen.queryByText('Fetching metadata')).not.toBeInTheDocument()
  })

  describe('queue waiting state', () => {
    const paused = makeDownloadTask({ id: 'task-1', status: TaskStatus.Paused })

    it('names the queue for a paused task the queue is holding', async () => {
      serve([entry('waiting')])
      render(<StatusPill status={TaskStatus.Paused} task={paused} />)
      expect(await screen.findByText('Waiting in Night run')).toBeVisible()
      expect(screen.queryByText('Paused')).not.toBeInTheDocument()
      expect(screen.getByTestId('task-status-pill')).toHaveAttribute(
        'data-queue-waiting',
        'true'
      )
    })

    it('uses the localized Main name', async () => {
      serve([entry('waiting', MAIN_QUEUE_ID)])
      render(<StatusPill status={TaskStatus.Paused} task={paused} />)
      expect(await screen.findByText('Waiting in Main queue')).toBeVisible()
    })

    it('shows a plain Waiting label inside a queue view', async () => {
      serve([entry('waiting')])
      render(
        <StatusPill
          status={TaskStatus.Paused}
          task={paused}
          waitingLabel="generic"
        />
      )
      expect(await screen.findByText('Waiting')).toBeVisible()
    })

    it('keeps Paused for a user-held or released task', async () => {
      serve([entry('manual'), entry('released', 'night', 'other')])
      render(
        <>
          <StatusPill status={TaskStatus.Paused} task={paused} />
          <StatusPill
            status={TaskStatus.Paused}
            task={makeDownloadTask({ id: 'other', status: TaskStatus.Paused })}
          />
        </>
      )
      await waitFor(() => expect(transport.invoke).toHaveBeenCalled())
      await waitFor(() => expect(screen.getAllByText('Paused')).toHaveLength(2))
      expect(screen.queryByText(/Waiting/)).not.toBeInTheDocument()
    })

    it('only reinterprets Paused, never an active status', async () => {
      serve([entry('waiting')])
      render(
        <StatusPill
          status={TaskStatus.Downloading}
          task={makeDownloadTask({ id: 'task-1' })}
        />
      )
      await waitFor(() => expect(transport.invoke).toHaveBeenCalled())
      expect(screen.getByText(/downloading/i)).toBeVisible()
    })

    it('does not touch the queue store without a task', () => {
      serve([entry('waiting')])
      render(<StatusPill status={TaskStatus.Paused} />)
      expect(screen.getByText('Paused')).toBeVisible()
      expect(transport.invoke).not.toHaveBeenCalled()
    })
  })
})
