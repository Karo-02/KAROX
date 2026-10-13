import { AppError } from '@shared/errors'
import { describe, expect, it, vi } from 'vitest'
import { FinalNamePickerImpl } from './final-name-picker'

function makeFs(existing: Set<string>) {
  return {
    exists: vi.fn(async (p: string) => existing.has(p)),
  }
}

describe('FinalNamePicker.pick', () => {
  it('returns original name when no collision', async () => {
    const picker = new FinalNamePickerImpl(makeFs(new Set()))
    expect(await picker.pick('/d', 'foo.mp4')).toBe('foo.mp4')
  })

  it('appends " (1)" on single collision', async () => {
    const picker = new FinalNamePickerImpl(makeFs(new Set(['/d/foo.mp4'])))
    expect(await picker.pick('/d', 'foo.mp4')).toBe('foo (1).mp4')
  })

  it.each([
    '/d/foo.mp4.karox',
    '/d/foo.mp4.karox.aria2',
    // A side-by-side Motrix install downloading into the same directory.
    '/d/foo.mp4.motrix',
    '/d/foo.mp4.motrix.aria2',
  ])('considers the partial %s as a collision', async (existing) => {
    const picker = new FinalNamePickerImpl(makeFs(new Set([existing])))
    expect(await picker.pick('/d', 'foo.mp4')).toBe('foo (1).mp4')
  })

  it('skips candidates whose partial under either suffix is on disk', async () => {
    const picker = new FinalNamePickerImpl(
      makeFs(
        new Set([
          '/d/foo.mp4.motrix',
          '/d/foo (1).mp4.karox',
          '/d/foo (2).mp4.motrix.aria2',
        ])
      )
    )
    expect(await picker.pick('/d', 'foo.mp4')).toBe('foo (3).mp4')
  })

  it.each([
    'foo.mp4.karox',
    'foo.mp4.karox.aria2',
    'foo.mp4.motrix',
    'foo.mp4.motrix.aria2',
  ])(
    'reserves a name whose partial %s is a registered reservation',
    async (reservedName) => {
      const picker = new FinalNamePickerImpl(makeFs(new Set()))
      expect(await picker.pick('/d', 'foo.mp4', [reservedName])).toBe(
        'foo (1).mp4'
      )
    }
  )

  it('isTaken reports a legacy .motrix partial', async () => {
    const picker = new FinalNamePickerImpl(
      makeFs(new Set(['/d/foo.mp4.motrix']))
    )
    await expect(picker.isTaken('/d', 'foo.mp4')).resolves.toBe(true)
    await expect(picker.isTaken('/d', 'bar.mp4')).resolves.toBe(false)
  })

  it('keeps a final name that itself ends in a recognized suffix', async () => {
    // `notes.motrix` / `notes.karox` are real final names; their partials
    // are `notes.motrix.karox` / `notes.karox.karox`.
    const picker = new FinalNamePickerImpl(makeFs(new Set()))
    expect(await picker.pick('/d', 'notes.motrix')).toBe('notes.motrix')
    expect(await picker.pick('/d', 'notes.karox')).toBe('notes.karox')
  })

  it('treats a suffix-named final file as taken only by its own name', async () => {
    const fs = makeFs(new Set(['/d/notes.karox.karox']))
    const picker = new FinalNamePickerImpl(fs)
    // Another download of `notes.karox` is in flight.
    expect(await picker.pick('/d', 'notes.karox')).toBe('notes (1).karox')
    // `notes` itself is free: `notes.karox.karox` is not one of its partials.
    expect(await picker.pick('/d', 'notes')).toBe('notes')
  })

  it("does not hand out a name whose final file is another download's partial", async () => {
    // A download of `notes` is in flight as `notes.karox`; a second download
    // literally named `notes.karox` must not publish onto that partial.
    const picker = new FinalNamePickerImpl(makeFs(new Set(['/d/notes.karox'])))
    expect(await picker.pick('/d', 'notes.karox')).toBe('notes (1).karox')
  })

  it('reserves names owned by tasks whose payload is still staged elsewhere', async () => {
    const picker = new FinalNamePickerImpl(makeFs(new Set()))
    expect(await picker.pick('/d', 'foo.mp4', ['foo.mp4'])).toBe('foo (1).mp4')
  })

  it('increments through (1), (2), (3)', async () => {
    const picker = new FinalNamePickerImpl(
      makeFs(new Set(['/d/foo.mp4', '/d/foo (1).mp4', '/d/foo (2).mp4']))
    )
    expect(await picker.pick('/d', 'foo.mp4')).toBe('foo (3).mp4')
  })

  it('handles file without extension', async () => {
    const picker = new FinalNamePickerImpl(makeFs(new Set(['/d/README'])))
    expect(await picker.pick('/d', 'README')).toBe('README (1)')
  })

  it('handles dotfiles (.hidden)', async () => {
    const picker = new FinalNamePickerImpl(makeFs(new Set(['/d/.env'])))
    expect(await picker.pick('/d', '.env')).toBe('.env (1)')
  })

  it('handles multi-dot names (archive.tar.gz)', async () => {
    const picker = new FinalNamePickerImpl(
      makeFs(new Set(['/d/archive.tar.gz']))
    )
    expect(await picker.pick('/d', 'archive.tar.gz')).toBe('archive.tar (1).gz')
  })

  it('appends suffix at end when trailing dot-token has spaces/parens (BT folder)', async () => {
    // Real-world BT folder name reported by user. path.extname() would
    // return ".1 Tigole)" — spaces and parens are not a real extension,
    // so the suffix must go at the end of the whole name.
    const name =
      'The Godfather (1972) RM4K REPACK ' +
      '(1080p BluRay x265 HEVC 10bit AAC 5.1 Tigole)'
    const picker = new FinalNamePickerImpl(makeFs(new Set([`/d/${name}`])))
    expect(await picker.pick('/d', name)).toBe(`${name} (1)`)
  })

  it('appends suffix at end for version-like names (no real extension)', async () => {
    const picker = new FinalNamePickerImpl(
      makeFs(new Set(['/d/Project v1.2.3']))
    )
    expect(await picker.pick('/d', 'Project v1.2.3')).toBe('Project v1.2.3 (1)')
  })

  it('throws AppError when dedup exhausted at 9999', async () => {
    // Seed with 10000 collisions
    const collisions = new Set<string>(['/d/x.txt'])
    for (let i = 1; i <= 9999; i++) {
      collisions.add(`/d/x (${i}).txt`)
    }
    const picker = new FinalNamePickerImpl(makeFs(collisions))
    await expect(picker.pick('/d', 'x.txt')).rejects.toThrow(AppError)
  })
})

it.each(['darwin', 'win32'])(
  'reserves equivalent names on %s',
  async (platform) => {
    vi.stubGlobal('process', { ...process, platform })
    try {
      const picker = new FinalNamePickerImpl(makeFs(new Set()))
      expect(await picker.pick('/d', 'bundle', ['Bundle'])).toBe('bundle (1)')
      expect(await picker.pick('/d', 'Café', ['Cafe\u0301'])).toBe('Café (1)')
      expect(await picker.pick('/d', 'foo', ['FOO.ARIA2'], true)).toBe(
        'foo (1)'
      )
    } finally {
      vi.unstubAllGlobals()
    }
  }
)

it('avoids an adjacent control path even when it is not a registered task', async () => {
  const picker = new FinalNamePickerImpl(makeFs(new Set(['/d/foo.aria2'])))
  expect(await picker.pick('/d', 'foo', [], true)).toBe('foo (1)')
})
