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
  type QueueHostCapabilities,
} from '@shared/schemas/download-queue'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueueScheduleTab } from './queue-schedule-tab'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

const DESKTOP: QueueHostCapabilities = {
  powerActions: ['quit', 'sleep', 'shutdown'],
  openPath: true,
}
const WEB: QueueHostCapabilities = { powerActions: [], openPath: false }

function queue(
  id: string,
  config: Partial<DownloadQueueView['config']> = {},
  extra: Partial<DownloadQueueView> = {}
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, ...config },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
    ...extra,
  }
}

const OK = {
  ok: true,
  snapshot: { revision: 2, queues: [], entries: [], capabilities: DESKTOP },
}

type Handler = (channel: string, payload?: unknown) => unknown

function serve(capabilities: QueueHostCapabilities, onCommand?: Handler) {
  vi.mocked(transport.invoke).mockImplementation(
    async (channel: string, payload?: unknown) => {
      if (channel === Queries.ListQueues) {
        return { revision: 1, queues: [], entries: [], capabilities }
      }
      return onCommand ? onCommand(channel, payload) : OK
    }
  )
}

function updateCalls() {
  return vi
    .mocked(transport.invoke)
    .mock.calls.filter(([channel]) => channel === Commands.UpdateQueue)
}

async function renderTab(
  view: DownloadQueueView,
  capabilities: QueueHostCapabilities = DESKTOP,
  onCommand?: Handler
) {
  serve(capabilities, onCommand)
  const utils = render(<QueueScheduleTab queue={view} />)
  // Let the shared store deliver the host capabilities.
  await waitFor(() =>
    expect(transport.invoke).toHaveBeenCalledWith(Queries.ListQueues)
  )
  await act(async () => {})
  return utils
}

const NIGHT = queue('night', { name: 'Night run', icon: 'night' })

describe('QueueScheduleTab', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.mocked(transport.invoke).mockReset()
  })

  it('keeps Apply disabled until something changes and sends only dirty fields', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT)
    const apply = screen.getByRole('button', { name: 'Apply' })
    expect(apply).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Retries per file on failure'), {
      target: { value: '2' },
    })
    await waitFor(() => expect(apply).toBeEnabled())
    await user.click(apply)

    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toEqual({
      queueId: 'night',
      patch: { retries: 2 },
    })
  })

  it('sends the name and icon together with other edits, and nothing unchanged', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT)
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, '  Weekend  ')
    await user.click(screen.getByRole('radio', { name: 'Archive' }))
    await user.click(
      screen.getByRole('switch', { name: 'Start when the app launches' })
    )
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toEqual({
      queueId: 'night',
      patch: { name: 'Weekend', icon: 'archive', startOnAppStartup: true },
    })
  })

  it('sends the whole schedule when one schedule field changes', async () => {
    const user = userEvent.setup()
    await renderTab(
      queue('night', {
        name: 'Night run',
        schedule: {
          mode: 'daily',
          days: [1, 3],
          startTime: '22:00',
          stopTime: null,
        },
      })
    )
    fireEvent.change(screen.getByLabelText('Start download at'), {
      target: { value: '23:15' },
    })
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toEqual({
      queueId: 'night',
      patch: {
        schedule: {
          mode: 'daily',
          days: [1, 3],
          startTime: '23:15',
          stopTime: null,
        },
      },
    })
  })

  it('builds a once schedule with a stop time from the mode, date and time fields', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT)
    await user.click(screen.getByRole('radio', { name: 'Once' }))
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '2030-01-02' },
    })
    fireEvent.change(screen.getByLabelText('Start download at'), {
      target: { value: '01:30' },
    })
    await user.click(screen.getByRole('switch', { name: 'Stop download at' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toEqual({
      queueId: 'night',
      patch: {
        schedule: {
          mode: 'once',
          date: '2030-01-02',
          startTime: '01:30',
          stopTime: '06:00',
        },
      },
    })
  })

  it('toggles weekdays with Sunday as day 0 and rejects an empty selection', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT)
    await user.click(screen.getByRole('radio', { name: 'Daily' }))
    const sunday = screen.getByRole('button', { name: 'Sunday' })
    expect(sunday).toHaveAttribute('aria-pressed', 'true')
    for (const day of [
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ]) {
      await user.click(screen.getByRole('button', { name: day }))
    }
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(
      await screen.findByText('Some queue settings are not valid.')
    ).toBeVisible()
    expect(updateCalls()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Sunday' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toMatchObject({
      patch: { schedule: { mode: 'daily', days: [0] } },
    })
  })

  it('does not let the Main queue be renamed', async () => {
    await renderTab(queue(MAIN_QUEUE_ID))
    const name = screen.getByLabelText('Name')
    expect(name).toBeDisabled()
    expect(name).toHaveValue('Main queue')
  })

  it('disables unavailable power actions and explains why on the web', async () => {
    await renderTab(NIGHT, WEB)
    const select = screen.getByLabelText('Power action')
    expect(screen.getByRole('option', { name: 'Do nothing' })).toBeEnabled()
    for (const name of ['Exit the app', 'Sleep', 'Shut down']) {
      expect(screen.getByRole('option', { name })).toBeDisabled()
    }
    expect(select).toHaveValue('none')
    expect(
      screen.getByText('Not available on the server edition')
    ).toBeVisible()
  })

  it('enables only the power actions the host reports', async () => {
    await renderTab(NIGHT, { powerActions: ['quit'], openPath: false })
    expect(screen.getByRole('option', { name: 'Exit the app' })).toBeEnabled()
    expect(screen.getByRole('option', { name: 'Sleep' })).toBeDisabled()
  })

  it('hides the open-file row unless the host can open paths', async () => {
    const { unmount } = await renderTab(NIGHT, WEB)
    expect(screen.queryByLabelText('Open this file')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Browse' })
    ).not.toBeInTheDocument()
    unmount()
    __resetQueuesStoreForTests()

    const user = userEvent.setup()
    await renderTab(NIGHT, DESKTOP, (channel) =>
      channel === Commands.PickOpenPath ? '/tmp/report.txt' : OK
    )
    await user.click(screen.getByRole('button', { name: 'Browse' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Open this file')).toHaveValue(
        '/tmp/report.txt'
      )
    )
    expect(transport.invoke).toHaveBeenCalledWith(Commands.PickOpenPath, {
      kind: 'file',
    })
    await user.selectOptions(screen.getByLabelText('Power action'), 'sleep')
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(updateCalls()).toHaveLength(1))
    expect(updateCalls()[0][1]).toEqual({
      queueId: 'night',
      patch: { postActions: { openPath: '/tmp/report.txt', power: 'sleep' } },
    })
  })

  it('shows the localized message for a host error code', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT, DESKTOP, () => ({
      ok: false,
      error: { code: 'nameTaken' },
    }))
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Weekend')
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(
      await screen.findByText('Another queue already uses this name.')
    ).toBeVisible()
    // The edit survives the failure so it can be corrected.
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    expect(name).toHaveValue('Weekend')
  })

  it('treats an unusable reply as unavailable', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT, DESKTOP, () => undefined)
    fireEvent.change(screen.getByLabelText('Retries per file on failure'), {
      target: { value: '1' },
    })
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(
      await screen.findByText('Queues are not available right now.')
    ).toBeVisible()
  })

  it('disables Apply while the command is in flight', async () => {
    const user = userEvent.setup()
    let release: (value: unknown) => void = () => {}
    await renderTab(
      NIGHT,
      DESKTOP,
      () => new Promise((resolve) => (release = resolve))
    )
    fireEvent.change(screen.getByLabelText('Retries per file on failure'), {
      target: { value: '4' },
    })
    const apply = screen.getByRole('button', { name: 'Apply' })
    await user.click(apply)
    await waitFor(() => expect(apply).toBeDisabled())
    await user.click(apply)
    expect(updateCalls()).toHaveLength(1)
    await act(async () =>
      release({ ok: false, error: { code: 'unavailable' } })
    )
    await waitFor(() => expect(apply).toBeEnabled())
  })

  it('discards pending edits on Cancel', async () => {
    const user = userEvent.setup()
    await renderTab(NIGHT)
    const retries = screen.getByLabelText('Retries per file on failure')
    fireEvent.change(retries, { target: { value: '5' } })
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(retries).toHaveValue(0))
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(updateCalls()).toHaveLength(0)
  })

  it('shows the next start and stop in the local time zone', async () => {
    const start = new Date(2030, 5, 3, 22, 0).getTime()
    const stop = new Date(2030, 5, 4, 6, 30).getTime()
    await renderTab(
      queue(
        'night',
        {
          name: 'Night run',
          schedule: {
            mode: 'daily',
            days: [1],
            startTime: '22:00',
            stopTime: '06:30',
          },
        },
        { nextStartAt: start, nextStopAt: stop }
      )
    )
    const format = (value: number) =>
      new Date(value).toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    expect(screen.getByText(`Next start: ${format(start)}`)).toBeVisible()
    expect(screen.getByText(`Next stop: ${format(stop)}`)).toBeVisible()
  })

  it('adopts a persisted change while the form is untouched', async () => {
    const { rerender } = await renderTab(NIGHT)
    rerender(
      <QueueScheduleTab
        queue={queue('night', { name: 'Night run', retries: 6 })}
      />
    )
    await waitFor(() =>
      expect(screen.getByLabelText('Retries per file on failure')).toHaveValue(
        6
      )
    )
  })
})
