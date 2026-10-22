import '@test-utils/dom-animations'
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
import userEvent from '@testing-library/user-event'
import { Controller, useForm } from 'react-hook-form'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueueSelect } from './queue-select'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function queue(
  id: string,
  overrides: Partial<DownloadQueueView['config']> = {}
): DownloadQueueView {
  return {
    id,
    builtin: id === MAIN_QUEUE_ID,
    order: 0,
    config: { ...DEFAULT_QUEUE_CONFIG, ...overrides },
    runtime: DEFAULT_QUEUE_RUNTIME,
    nextStartAt: null,
    nextStopAt: null,
  }
}

const SNAPSHOT: QueuesSnapshot = {
  revision: 1,
  queues: [
    queue(MAIN_QUEUE_ID),
    queue('night', { name: 'Night run', icon: 'night' }),
    queue('weekend', { name: 'Weekend', icon: 'scheduled' }),
  ],
  entries: [],
  capabilities: { powerActions: [], openPath: false },
}

function serveSnapshot(snapshot: QueuesSnapshot | Error) {
  vi.mocked(transport.invoke).mockImplementation(async (channel) => {
    if (channel !== Queries.ListQueues) return undefined
    if (snapshot instanceof Error) throw snapshot
    return snapshot
  })
}

describe('QueueSelect', () => {
  beforeEach(() => {
    __resetQueuesStoreForTests()
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    vi.mocked(transport.invoke).mockReset()
    vi.mocked(transport.on).mockReset()
    vi.mocked(transport.off).mockReset()
  })

  it('shows the selected queue with its icon and name', async () => {
    serveSnapshot(SNAPSHOT)
    render(
      <QueueSelect value="night" onValueChange={vi.fn()} aria-label="Queue" />
    )
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    await waitFor(() => expect(trigger).toHaveTextContent('Night run'))
    expect(trigger.querySelector('[data-icon="queue-night"]')).not.toBeNull()
  })

  it('lists every queue with icons and the localized Main name', async () => {
    serveSnapshot(SNAPSHOT)
    render(
      <QueueSelect
        value={MAIN_QUEUE_ID}
        onValueChange={vi.fn()}
        aria-label="Queue"
      />
    )
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    await waitFor(() => expect(trigger).toHaveTextContent('Main queue'))

    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await user.click(trigger)
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Main queue',
      'Night run',
      'Weekend',
    ])
    expect(
      options.map((option) =>
        option.querySelector('svg')?.getAttribute('data-icon')
      )
    ).toEqual(['queue-default', 'queue-night', 'queue-scheduled'])
  })

  it('calls onValueChange with the chosen queue id', async () => {
    serveSnapshot(SNAPSHOT)
    const onValueChange = vi.fn()
    render(
      <QueueSelect
        value={MAIN_QUEUE_ID}
        onValueChange={onValueChange}
        aria-label="Queue"
      />
    )
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    await waitFor(() => expect(trigger).toHaveTextContent('Main queue'))
    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'Weekend' }))

    expect(onValueChange).toHaveBeenCalledTimes(1)
    expect(onValueChange).toHaveBeenCalledWith('weekend')
  })

  it('falls back to Main while the snapshot is empty or unavailable', async () => {
    serveSnapshot(new Error('No handler registered'))
    const onValueChange = vi.fn()
    render(
      <QueueSelect
        value={undefined}
        onValueChange={onValueChange}
        aria-label="Queue"
      />
    )
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    expect(trigger).toHaveTextContent('Main queue')
    await waitFor(() => expect(transport.invoke).toHaveBeenCalled())

    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await user.click(trigger)
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['Main queue'])
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('shows Main for a queue id that no longer exists', async () => {
    serveSnapshot(SNAPSHOT)
    render(
      <QueueSelect value="deleted" onValueChange={vi.fn()} aria-label="Queue" />
    )
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    await waitFor(() => expect(transport.invoke).toHaveBeenCalled())
    expect(trigger).toHaveTextContent('Main queue')
  })

  it('does not open when disabled', async () => {
    serveSnapshot(SNAPSHOT)
    render(
      <QueueSelect
        value={MAIN_QUEUE_ID}
        onValueChange={vi.fn()}
        disabled
        aria-label="Queue"
      />
    )
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await user.click(screen.getByRole('combobox', { name: 'Queue' }))
    expect(screen.queryAllByRole('option')).toHaveLength(0)
  })

  it('binds a react-hook-form Controller field', async () => {
    serveSnapshot(SNAPSHOT)
    let latest: string | undefined
    function Harness() {
      const { control, watch } = useForm({
        defaultValues: { queueId: MAIN_QUEUE_ID },
      })
      latest = watch('queueId')
      return (
        <Controller
          control={control}
          name="queueId"
          render={({ field }) => (
            <QueueSelect
              id="queue-field"
              name={field.name}
              value={field.value}
              onValueChange={field.onChange}
              onBlur={field.onBlur}
              aria-label="Queue"
            />
          )}
        />
      )
    }
    render(<Harness />)
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const trigger = screen.getByRole('combobox', { name: 'Queue' })
    expect(trigger).toHaveAttribute('id', 'queue-field')
    await waitFor(() => expect(trigger).toHaveTextContent('Main queue'))
    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'Night run' }))

    await waitFor(() => expect(latest).toBe('night'))
    expect(trigger).toHaveTextContent('Night run')
  })
})
