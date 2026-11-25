import { BRAND } from '@shared/brand'
import { describe, expect, it } from 'vitest'
import {
  INCOMPLETE_SUFFIX,
  incompleteSuffixOf,
  MAX_DEDUP_ATTEMPTS,
  MAX_INCOMPLETE_SUFFIX_BYTES,
  RECOGNIZED_INCOMPLETE_SUFFIXES,
} from './incomplete'

describe('incomplete constants', () => {
  it('writes new partial downloads with the KAROX suffix', () => {
    expect(INCOMPLETE_SUFFIX).toBe('.karox')
    expect(INCOMPLETE_SUFFIX).toBe(BRAND.partialSuffix)
  })

  it('recognizes the current suffix first, then the Motrix suffix', () => {
    expect(RECOGNIZED_INCOMPLETE_SUFFIXES).toEqual(['.karox', '.motrix'])
    expect(RECOGNIZED_INCOMPLETE_SUFFIXES[0]).toBe(INCOMPLETE_SUFFIX)
    expect(RECOGNIZED_INCOMPLETE_SUFFIXES).toContain(BRAND.legacyPartialSuffix)
  })

  it('budgets the longest recognized suffix in UTF-8 bytes', () => {
    // `.motrix` (7 bytes) is longer than `.karox` (6 bytes); keeping the
    // larger budget leaves the final-name limit exactly where it was.
    expect(MAX_INCOMPLETE_SUFFIX_BYTES).toBe(7)
    for (const suffix of RECOGNIZED_INCOMPLETE_SUFFIXES) {
      expect(Buffer.byteLength(suffix, 'utf8')).toBeLessThanOrEqual(
        MAX_INCOMPLETE_SUFFIX_BYTES
      )
    }
  })

  it('exports MAX_DEDUP_ATTEMPTS = 9999', () => {
    expect(MAX_DEDUP_ATTEMPTS).toBe(9999)
  })
})

describe('incompleteSuffixOf', () => {
  it.each([
    ['/d/foo.mp4.karox', '.karox'],
    ['/d/foo.mp4.motrix', '.motrix'],
    ['C:\\Downloads\\foo.mp4.motrix', '.motrix'],
    ['foo.karox', '.karox'],
  ])('returns the suffix %s ends with', (input, expected) => {
    expect(incompleteSuffixOf(input)).toBe(expected)
  })

  it.each([
    '/d/foo.mp4',
    '/d/foo.karox/bar',
    '/d/foo.motrix/bar',
    '/d/foo.karox.aria2',
    '/d/foo.motrix.aria2',
    '/d/foo.KAROX',
    '/d/foo.Motrix',
    '/d/fookarox',
    '',
  ])('returns null for %j', (input) => {
    expect(incompleteSuffixOf(input)).toBeNull()
  })
})
