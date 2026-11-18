import {
  DEFAULT_CAPTURE_FILE_TYPES,
  MAX_CLIPBOARD_LINES,
  MAX_CLIPBOARD_TEXT,
} from '@shared/constants/capture'
import { describe, expect, it } from 'vitest'
import {
  extractBatchUrlsFromTextOrHtml,
  extractCapturableUrls,
  extractHyperlinksFromHtml,
} from './clipboard-capture'

const MAGNET = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567'
const types = ['zip', 'iso', 'mp4']

describe('extractCapturableUrls', () => {
  it('keeps explicit magnet links regardless of file types', () => {
    expect(extractCapturableUrls(MAGNET, [])).toEqual([MAGNET])
    expect(extractCapturableUrls(`  ${MAGNET}  \r\n`, types)).toEqual([MAGNET])
  })

  it('ignores a bare info hash even though add-task accepts one', () => {
    expect(
      extractCapturableUrls('0123456789abcdef0123456789abcdef01234567', types)
    ).toEqual([])
  })

  it('keeps http(s) and ftp links whose last path segment matches a file type', () => {
    expect(
      extractCapturableUrls(
        [
          'https://example.com/a/file.zip',
          'http://example.com/disk.iso',
          'ftp://mirror.example.com/pub/movie.mp4',
        ].join('\n'),
        types
      )
    ).toEqual([
      'https://example.com/a/file.zip',
      'http://example.com/disk.iso',
      'ftp://mirror.example.com/pub/movie.mp4',
    ])
  })

  it('matches extensions case-insensitively on both sides', () => {
    expect(
      extractCapturableUrls('https://example.com/Setup.ZIP', ['zip'])
    ).toEqual(['https://example.com/Setup.ZIP'])
    expect(
      extractCapturableUrls('https://example.com/setup.zip', ['ZIP'])
    ).toEqual(['https://example.com/setup.zip'])
  })

  it('ignores the query string and fragment when reading the extension', () => {
    expect(
      extractCapturableUrls(
        'https://example.com/file.zip?token=abc.html#part.pdf',
        types
      )
    ).toEqual(['https://example.com/file.zip?token=abc.html#part.pdf'])
    expect(
      extractCapturableUrls('https://example.com/page?file=movie.mp4', types)
    ).toEqual([])
  })

  it('drops links without a wanted extension but keeps the others', () => {
    expect(
      extractCapturableUrls(
        [
          'https://example.com/index.html',
          'https://example.com/dir/',
          'https://example.com/archive.tar.zip',
          'https://example.com/zip',
        ].join('\n'),
        types
      )
    ).toEqual(['https://example.com/archive.tar.zip'])
  })

  it('deduplicates repeated links', () => {
    const url = 'https://example.com/file.zip'
    expect(extractCapturableUrls(`${url}\n${url}`, types)).toEqual([url])
  })

  it('returns nothing for ordinary text or mixed text and links', () => {
    expect(extractCapturableUrls('', types)).toEqual([])
    expect(extractCapturableUrls('   \n  ', types)).toEqual([])
    expect(extractCapturableUrls('hello world', types)).toEqual([])
    expect(
      extractCapturableUrls(
        'Download it here:\nhttps://example.com/file.zip',
        types
      )
    ).toEqual([])
    expect(
      extractCapturableUrls('example.com/file.zip', DEFAULT_CAPTURE_FILE_TYPES)
    ).toEqual([])
  })

  it(`rejects more than ${MAX_CLIPBOARD_LINES} lines`, () => {
    const lines = Array.from(
      { length: MAX_CLIPBOARD_LINES },
      (_, index) => `https://example.com/${index}.zip`
    )
    expect(extractCapturableUrls(lines.join('\n'), types)).toHaveLength(
      MAX_CLIPBOARD_LINES
    )
    expect(
      extractCapturableUrls(
        [...lines, 'https://example.com/extra.zip'].join('\n'),
        types
      )
    ).toEqual([])
  })

  it('rejects text longer than MAX_CLIPBOARD_TEXT', () => {
    const prefix = 'https://example.com/'
    const suffix = '.zip'
    const atLimit = `${prefix}${'a'.repeat(MAX_CLIPBOARD_TEXT - prefix.length - suffix.length)}${suffix}`
    expect(atLimit).toHaveLength(MAX_CLIPBOARD_TEXT)
    expect(extractCapturableUrls(atLimit, types)).toEqual([atLimit])
    const overLimit = `${prefix}a${atLimit.slice(prefix.length)}`
    expect(extractCapturableUrls(overLimit, types)).toEqual([])
  })

  it('ships a default list of lowercase extensions accepted by settings', () => {
    for (const type of DEFAULT_CAPTURE_FILE_TYPES) {
      expect(type).toMatch(/^[a-z0-9]{1,10}$/)
    }
    expect(new Set(DEFAULT_CAPTURE_FILE_TYPES).size).toBe(
      DEFAULT_CAPTURE_FILE_TYPES.length
    )
  })

  it('extracts links and text from HTML DOM selection fragment', () => {
    const html = `
      <div>
        <a href="https://dl.soft98.ir/win/part1.rar">Windows 11 Part 1</a>
        <p>Some middle text</p>
        <a href="https://dl.soft98.ir/win/part2.rar?token=123">Windows 11 Part 2</a>
        <a href="#hash">Hash Link</a>
      </div>
    `
    const extracted = extractHyperlinksFromHtml(html)
    expect(extracted).toHaveLength(2)
    expect(extracted[0]).toEqual({
      url: 'https://dl.soft98.ir/win/part1.rar',
      text: 'Windows 11 Part 1',
    })
    expect(extracted[1]).toEqual({
      url: 'https://dl.soft98.ir/win/part2.rar?token=123',
      text: 'Windows 11 Part 2',
    })
  })

  it('extractBatchUrlsFromTextOrHtml prioritizes HTML hyperlinks and supports multiple text URLs', () => {
    const html = `
      <a href="https://example.com/file1.zip">File 1</a>
      <a href="https://example.com/file2.zip">File 2</a>
    `
    const fromHtml = extractBatchUrlsFromTextOrHtml('File 1 File 2', html, [
      'zip',
    ])
    expect(fromHtml).toHaveLength(2)
    expect(fromHtml[0].url).toBe('https://example.com/file1.zip')
    expect(fromHtml[0].text).toBe('File 1')

    // Multiple URLs in plain text with surrounding words
    const text = `
      Check out these parts:
      https://example.com/part1.rar
      and also:
      https://example.com/part2.rar
      Enjoy!
    `
    const fromText = extractBatchUrlsFromTextOrHtml(text, '', ['rar'])
    expect(fromText).toHaveLength(2)
    expect(fromText[0].url).toBe('https://example.com/part1.rar')
    expect(fromText[1].url).toBe('https://example.com/part2.rar')
  })
})
