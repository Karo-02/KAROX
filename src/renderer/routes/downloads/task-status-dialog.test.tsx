import '@testing-library/jest-dom/vitest'
import '@renderer/lib/i18n'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { TaskStatus, TaskType } from '@shared/types/task'
import { makeDownloadTask } from '@test-utils/task'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TaskStatusDialog } from './task-status-dialog'

vi.mock('@renderer/lib/transport', () => ({
  transport: {
    invoke: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
  },
}))

describe('TaskStatusDialog (IDM-style)', () => {
  const task = makeDownloadTask({
    id: 'task-1',
    name: 'ubuntu-24.04-desktop.iso',
    type: TaskType.Http,
    status: TaskStatus.Downloading,
    totalBytes: 5 * 1024 * 1024 * 1024, // 5 GB
    downloadedBytes: 2.5 * 1024 * 1024 * 1024, // 2.5 GB (50%)
    downloadSpeed: 10 * 1024 * 1024, // 10 MB/s
    uploadSpeed: 0,
    connections: 8,
    saveDir: 'C:\\Downloads',
  })

  it('renders file name, progress and action buttons when open', () => {
    render(<TaskStatusDialog task={task} open={true} onOpenChange={vi.fn()} />)

    expect(
      screen.getByRole('heading', { name: 'ubuntu-24.04-desktop.iso' })
    ).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /pause|resume/i })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument()
  })

  it('invokes PauseTask with taskId string when pause is clicked', () => {
    render(<TaskStatusDialog task={task} open={true} onOpenChange={vi.fn()} />)

    const pauseBtn = screen.getByRole('button', { name: /pause/i })
    fireEvent.click(pauseBtn)

    expect(transport.invoke).toHaveBeenCalledWith(Commands.PauseTask, 'task-1')
  })

  it('invokes ResumeTask with taskId string when resume is clicked on paused task', () => {
    const pausedTask = { ...task, status: TaskStatus.Paused }
    render(
      <TaskStatusDialog task={pausedTask} open={true} onOpenChange={vi.fn()} />
    )

    const resumeBtn = screen.getByRole('button', { name: /resume/i })
    fireEvent.click(resumeBtn)

    expect(transport.invoke).toHaveBeenCalledWith(Commands.ResumeTask, 'task-1')
  })

  it('renders segment blocks and connection count for active download', () => {
    render(<TaskStatusDialog task={task} open={true} onOpenChange={vi.fn()} />)

    expect(screen.getByTestId('task-segments-bar')).toBeInTheDocument()
    expect(screen.getByText(/Connection Threads/i)).toBeInTheDocument()
    expect(screen.getByText(/50\.0%/i)).toBeInTheDocument()
  })

  it('does not render dialog content when closed', () => {
    render(<TaskStatusDialog task={task} open={false} onOpenChange={vi.fn()} />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
