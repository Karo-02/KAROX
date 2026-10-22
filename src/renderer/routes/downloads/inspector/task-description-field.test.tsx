import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskDescriptionField } from './task-description-field'

vi.mock('@renderer/lib/transport', () => ({
  transport: { invoke: vi.fn(), on: vi.fn(), off: vi.fn() },
}))

type Store = { description: string; setReply: unknown }

function serve(store: Store) {
  vi.mocked(transport.invoke).mockImplementation(
    async (channel: string, payload?: unknown) => {
      if (channel === Queries.GetTaskDescription)
        return { description: store.description }
      if (channel === Commands.SetTaskDescription) {
        if (store.setReply !== undefined) return store.setReply
        store.description = (payload as { description: string }).description
        return { ok: true }
      }
      return undefined
    }
  )
}

function setCalls() {
  return vi
    .mocked(transport.invoke)
    .mock.calls.filter(([channel]) => channel === Commands.SetTaskDescription)
}

describe('TaskDescriptionField', () => {
  beforeEach(() => {
    vi.mocked(transport.invoke).mockReset()
  })

  it('loads the stored description for the task', async () => {
    serve({ description: 'Quarterly report mirror', setReply: undefined })
    render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toHaveValue('Quarterly report mirror'))
    expect(field).toBeEnabled()
    expect(transport.invoke).toHaveBeenCalledWith(Queries.GetTaskDescription, {
      taskId: 't1',
    })
    // Nothing to save until the text changes.
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('saves an edit with the Save button and round-trips it', async () => {
    const store: Store = { description: 'old', setReply: undefined }
    serve(store)
    const user = userEvent.setup()
    const { unmount } = render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toHaveValue('old'))
    await user.clear(field)
    await user.type(field, 'new text')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(setCalls()).toHaveLength(1))
    expect(setCalls()[0][1]).toEqual({
      taskId: 't1',
      description: 'new text',
    })
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    )

    // A fresh mount reads the stored value back.
    unmount()
    render(<TaskDescriptionField taskId="t1" />)
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue(
        'new text'
      )
    )
  })

  it('saves with Ctrl+Enter and can clear the description', async () => {
    serve({ description: 'something', setReply: undefined })
    const user = userEvent.setup()
    render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toHaveValue('something'))
    await user.clear(field)
    await user.keyboard('{Control>}{Enter}{/Control}')
    await waitFor(() => expect(setCalls()).toHaveLength(1))
    expect(setCalls()[0][1]).toEqual({ taskId: 't1', description: '' })
  })

  it('does not write while typing', async () => {
    serve({ description: '', setReply: undefined })
    const user = userEvent.setup()
    render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toBeEnabled())
    await user.type(field, 'draft')
    expect(setCalls()).toHaveLength(0)
  })

  it('keeps the draft and shows the localized error when saving fails', async () => {
    serve({
      description: '',
      setReply: { ok: false, error: { code: 'notFound' } },
    })
    const user = userEvent.setup()
    render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toBeEnabled())
    await user.type(field, 'keep me')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(
      await screen.findByText('This queue no longer exists.')
    ).toBeVisible()
    expect(field).toHaveValue('keep me')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('treats an unusable save reply as unavailable', async () => {
    serve({ description: '', setReply: 'garbage' })
    const user = userEvent.setup()
    render(<TaskDescriptionField taskId="t1" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toBeEnabled())
    await user.type(field, 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(
      await screen.findByText('Queues are not available right now.')
    ).toBeVisible()
  })

  it('renders nothing when the host cannot serve descriptions', async () => {
    vi.mocked(transport.invoke).mockRejectedValue(new Error('no handler'))
    const { container } = render(<TaskDescriptionField taskId="t1" />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('ignores a read that finishes after the task changed', async () => {
    let finishFirst: (value: unknown) => void = () => {}
    vi.mocked(transport.invoke).mockImplementation(
      async (_channel: string, payload?: unknown) => {
        const { taskId } = payload as { taskId: string }
        if (taskId === 'first')
          return await new Promise((resolve) => {
            finishFirst = resolve
          })
        return { description: 'second text' }
      }
    )
    const { rerender } = render(
      <TaskDescriptionField key="first" taskId="first" />
    )
    rerender(<TaskDescriptionField key="second" taskId="second" />)
    const field = await screen.findByRole('textbox', { name: 'Description' })
    await waitFor(() => expect(field).toHaveValue('second text'))
    finishFirst({ description: 'first text' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue(
      'second text'
    )
  })
})
