import { TaskType } from '@shared/types/task'
import { describe, expect, it, vi } from 'vitest'
import { FileCleanupServiceImpl } from './file-cleanup-service'

function makeFs() {
  return {
    removePathRecursive: vi.fn(async () => {}),
  }
}

describe('FileCleanupService.cleanup', () => {
  it('removes a direct single-file BT output and its adjacent control file', async () => {
    const fs = makeFs()
    await new FileCleanupServiceImpl(fs).cleanup(
      '/d/movie.iso',
      TaskType.Bt,
      true
    )
    expect(fs.removePathRecursive.mock.calls).toEqual([
      ['/d/movie.iso'],
      ['/d/movie.iso.aria2'],
    ])
  })
  it.each([
    [TaskType.Http, '/d/foo.mp4.karox'],
    [TaskType.Ftp, '/d/foo.mp4.karox'],
    // Legacy partial from Motrix (or an earlier build).
    [TaskType.Http, '/d/foo.mp4.motrix'],
    [TaskType.Ftp, '/d/foo.mp4.motrix'],
  ])(
    '%s: removes the partial %s and its .aria2 sidecar',
    async (type, diskPath) => {
      const fs = makeFs()
      const svc = new FileCleanupServiceImpl(fs)
      await svc.cleanup(diskPath, type)

      expect(fs.removePathRecursive.mock.calls).toEqual([
        [diskPath],
        [`${diskPath}.aria2`],
      ])
    }
  )

  it('BT: removes container directory (no sidecar path passed)', async () => {
    const fs = makeFs()
    const svc = new FileCleanupServiceImpl(fs)
    await svc.cleanup('/d/name.motrix', TaskType.Bt)

    expect(fs.removePathRecursive).toHaveBeenCalledWith('/d/name.motrix')
    expect(fs.removePathRecursive).not.toHaveBeenCalledWith(
      '/d/name.motrix.aria2'
    )
  })

  it('completed HTTP task (no incomplete suffix): removes file + no sidecar', async () => {
    const fs = makeFs()
    const svc = new FileCleanupServiceImpl(fs)
    await svc.cleanup('/d/foo.mp4', TaskType.Http)

    expect(fs.removePathRecursive.mock.calls).toEqual([['/d/foo.mp4']])
  })

  it.each(['/d/notes.motrix.karox', '/d/notes.karox.karox'])(
    'removes only the partial %s, never the final file it would become',
    async (diskPath) => {
      const fs = makeFs()
      await new FileCleanupServiceImpl(fs).cleanup(diskPath, TaskType.Http)

      expect(fs.removePathRecursive.mock.calls).toEqual([
        [diskPath],
        [`${diskPath}.aria2`],
      ])
    }
  )
})
