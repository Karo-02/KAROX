import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Atomic rename within the same filesystem, with safe copy-then-rename
 * fallback when source and destination span different volumes (EXDEV).
 */
export async function renameAtomic(src: string, dst: string): Promise<void> {
  try {
    await fs.rename(src, dst)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EXDEV') throw err
    const dstDir = path.dirname(dst)
    await fs.mkdir(dstDir, { recursive: true })
    const tmpDst = path.join(dstDir, `.karox-move-${randomUUID()}`)
    try {
      await fs.cp(src, tmpDst, { recursive: true, force: true })
      await fs.rename(tmpDst, dst)
      await fs.rm(src, { recursive: true, force: true })
    } catch (copyErr) {
      await fs.rm(tmpDst, { recursive: true, force: true }).catch(() => {})
      throw copyErr
    }
  }
}

/**
 * Remove a file or directory recursively. Idempotent — ignores ENOENT.
 */
export async function removePathRecursive(absPath: string): Promise<void> {
  await fs.rm(absPath, { recursive: true, force: true })
}
