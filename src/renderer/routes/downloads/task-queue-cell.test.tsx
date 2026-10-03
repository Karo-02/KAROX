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
  type QueuesSnapshot,
} from '@shared/schemas/download-queue'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskQueueCell } from './task-queue-cell'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

function queue(id: string, name: string | null, icon = 'default') {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, name, icon },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
  } as DownloadQueueView
}

function serve(snapshot: QueuesSnapshot | null) {
  vi.mocked(transport.invoke).mockImplementation(async (channel: string) => {
    if (channel !== Queries.ListQueues || !snapshot)
      throw new Error('no queues')
    return snapshot
  })
}

const SNAPSHOT: QueuesSnapshot = {
  revision: 1,
  queues: [queue(MAIN_QUEUE_ID, null), queue('night', 'Night run', 'night')],
  entries: [
    {
      taskId: 'a',
      queueId: 'night',
      position: 1,
      state: 'released',
      attempts: 0,
    },
  ],
  capabilities: { powerActions: [], openPath: false },
}

describe('TaskQueueCell', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.mocked(transport.invoke).mockReset()
  })

  it('shows the icon and name of the task’s queue', async () => {
    serve(SNAPSHOT)
    const { container } = render(<TaskQueueCell taskId="a" />)
    expect(await screen.findByText('Night run')).toBeVisible()
    expect(container.querySelector('[data-icon="queue-night"]')).not.toBeNull()
  })

  it('puts a task without a membership in the localized Main queue', async () => {
    serve(SNAPSHOT)
    render(<TaskQueueCell taskId="unassigned" />)
    expect(await screen.findByText('Main queue')).toBeVisible()
  })

  it('shows a dash while the host reports no queues', async () => {
    serve(null)
    render(<TaskQueueCell taskId="a" />)
    await waitFor(() => expect(transport.invoke).toHaveBeenCalled())
    expect(screen.getByText('–')).toBeVisible()
  })
})
