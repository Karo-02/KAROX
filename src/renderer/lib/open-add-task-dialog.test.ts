import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { describe, expect, it, vi } from 'vitest'
import { openAddTaskDialog } from './open-add-task-dialog'

vi.mock('@renderer/lib/transport', () => ({
  transport: { invoke: vi.fn(), on: vi.fn(), off: vi.fn() },
}))

describe('openAddTaskDialog', () => {
  it('forwards a link-style capture prefill to the desktop window as given', async () => {
    const prefill = {
      mode: 'links' as const,
      url: 'https://example.com/a.zip',
      intent: 'capture' as const,
      source: 'clipboard' as const,
    }
    await openAddTaskDialog(prefill)

    expect(transport.invoke).toHaveBeenCalledWith(Commands.ShowAddTaskWindow, {
      prefill,
    })
  })
})
