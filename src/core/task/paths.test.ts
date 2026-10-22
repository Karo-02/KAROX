import { describe, expect, it } from 'vitest'
import { isTempPath, toFinalPath, toIncompletePath, toTempPath } from './paths'

describe('toIncompletePath', () => {
  it('appends .karox to a file path', () => {
    expect(toIncompletePath('/downloads/foo.mp4')).toBe(
      '/downloads/foo.mp4.karox'
    )
  })

  it('appends .karox to a directory path', () => {
    expect(toIncompletePath('/downloads/ubuntu')).toBe(
      '/downloads/ubuntu.karox'
    )
  })

  it.each([
    ['/downloads/notes.karox', '/downloads/notes.karox.karox'],
    ['/downloads/notes.motrix', '/downloads/notes.motrix.karox'],
  ])(
    'treats a final name ending in a recognized suffix as a final name: %s',
    (finalPath, expected) => {
      expect(toIncompletePath(finalPath)).toBe(expected)
      // Round-trips to the user's real name: exactly one suffix is stripped.
      expect(toFinalPath(toIncompletePath(finalPath))).toBe(finalPath)
    }
  )
})

describe('toTempPath', () => {
  it('appends .karox to a file path', () => {
    expect(toTempPath('/downloads/foo.mp4')).toBe('/downloads/foo.mp4.karox')
  })

  it('appends .karox to a directory path', () => {
    expect(toTempPath('/downloads/ubuntu')).toBe('/downloads/ubuntu.karox')
  })

  it('no-op when path already has the .karox suffix', () => {
    expect(toTempPath('/downloads/foo.mp4.karox')).toBe(
      '/downloads/foo.mp4.karox'
    )
  })

  it('no-op when path already has the legacy .motrix suffix', () => {
    expect(toTempPath('/downloads/foo.mp4.motrix')).toBe(
      '/downloads/foo.mp4.motrix'
    )
  })

  it('appends to a suffix that only differs in case', () => {
    expect(toTempPath('/downloads/foo.MOTRIX')).toBe(
      '/downloads/foo.MOTRIX.karox'
    )
  })
})

describe('toFinalPath', () => {
  it.each([
    ['/downloads/foo.mp4.karox', '/downloads/foo.mp4'],
    ['/downloads/foo.mp4.motrix', '/downloads/foo.mp4'],
    ['C:\\Downloads\\foo.mp4.motrix', 'C:\\Downloads\\foo.mp4'],
  ])('strips the incomplete suffix of %s', (input, expected) => {
    expect(toFinalPath(input)).toBe(expected)
  })

  it('no-op when no suffix', () => {
    expect(toFinalPath('/downloads/foo.mp4')).toBe('/downloads/foo.mp4')
  })

  it.each([
    ['/downloads/ubuntu.karox', '/downloads/ubuntu'],
    ['/downloads/ubuntu.motrix', '/downloads/ubuntu'],
  ])('handles directory %s', (input, expected) => {
    expect(toFinalPath(input)).toBe(expected)
  })

  it.each([
    ['/downloads/notes.motrix.karox', '/downloads/notes.motrix'],
    ['/downloads/notes.karox.karox', '/downloads/notes.karox'],
    ['/downloads/notes.karox.motrix', '/downloads/notes.karox'],
    ['/downloads/notes.motrix.motrix', '/downloads/notes.motrix'],
  ])('strips only the outermost suffix of %s', (input, expected) => {
    expect(toFinalPath(input)).toBe(expected)
  })

  it('leaves control files alone', () => {
    expect(toFinalPath('/downloads/foo.karox.aria2')).toBe(
      '/downloads/foo.karox.aria2'
    )
  })
})

describe('isTempPath', () => {
  it.each(['/downloads/foo.mp4.karox', '/downloads/foo.mp4.motrix'])(
    'true when %s ends with a recognized suffix',
    (input) => {
      expect(isTempPath(input)).toBe(true)
    }
  )

  it('false when does not end with a recognized suffix', () => {
    expect(isTempPath('/downloads/foo.mp4')).toBe(false)
  })

  it.each(['/downloads/foo.karox/bar', '/downloads/foo.motrix/bar'])(
    'false when the suffix is in the middle: %s',
    (input) => {
      expect(isTempPath(input)).toBe(false)
    }
  )

  it.each(['/downloads/foo.karox.aria2', '/downloads/foo.motrix.aria2'])(
    'false for the aria2 control file %s',
    (input) => {
      expect(isTempPath(input)).toBe(false)
    }
  )
})
