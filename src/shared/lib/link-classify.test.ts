import { describe, expect, it } from 'vitest'
import {
  categorizeExtension,
  classifyLink,
  findDuplicateLinks,
  linkExtension,
  normalizeLinkForDuplicate,
  sanitizeLinkFilename,
} from './link-classify'

describe('classifyLink', () => {
  it.each([
    ['https://ex.com/files/movie.MKV', 'movie.MKV', 'mkv', 'video'],
    ['https://ex.com/a/song.mp3?token=1#t=3', 'song.mp3', 'mp3', 'music'],
    ['https://ex.com/archive.tar.gz', 'archive.tar.gz', 'gz', 'compressed'],
    ['ftp://ftp.ex.com/pub/setup.exe', 'setup.exe', 'exe', 'programs'],
    ['https://ex.com/doc/report.pdf', 'report.pdf', 'pdf', 'documents'],
    ['https://ex.com/i/photo.jpeg', 'photo.jpeg', 'jpeg', 'images'],
    ['https://ex.com/x/data.torrent', 'data.torrent', 'torrent', 'other'],
  ])('classifies %s', (url, filename, extension, category) => {
    expect(classifyLink(url)).toEqual({
      filename,
      extension,
      category,
      isWebPage: false,
    })
  })

  it('percent-decodes the name and strips path separators', () => {
    expect(
      classifyLink('https://ex.com/dir/My%20File%E2%9C%93.zip')
    ).toMatchObject({
      filename: 'My File✓.zip',
      extension: 'zip',
      category: 'compressed',
    })
    expect(classifyLink('https://ex.com/a%2Fb%5Cc.zip').filename).toBe(
      'a_b_c.zip'
    )
    // A malformed escape keeps the raw segment.
    expect(classifyLink('https://ex.com/100%.zip').filename).toBe('100%.zip')
  })

  it('treats html-like and extensionless http links as web pages', () => {
    for (const url of [
      'https://ex.com/index.html',
      'https://ex.com/page.HTM',
      'https://ex.com/view.php?id=1',
      'https://ex.com/a.asp',
      'https://ex.com/a.aspx',
      'https://ex.com/a.jsp',
      'https://ex.com/download',
      'https://ex.com/',
    ]) {
      expect(classifyLink(url).isWebPage, url).toBe(true)
    }
    expect(classifyLink('ftp://ex.com/README').isWebPage).toBe(false)
    expect(classifyLink('https://ex.com/a.zip').isWebPage).toBe(false)
  })

  it('names a root URL after its host without an extension', () => {
    expect(classifyLink('https://www.example.com/')).toEqual({
      filename: 'www.example.com',
      extension: '',
      category: 'other',
      isWebPage: true,
    })
  })

  it('names a magnet after dn, else its info hash', () => {
    expect(
      classifyLink('magnet:?xt=urn:btih:ABCDEF&dn=Ubuntu+24.04.iso')
    ).toEqual({
      filename: 'Ubuntu 24.04.iso',
      extension: 'iso',
      category: 'programs',
      isWebPage: false,
    })
    expect(classifyLink('magnet:?xt=urn:btih:ABCDEF0123').filename).toBe(
      'abcdef0123'
    )
  })

  it('never throws on garbage', () => {
    expect(classifyLink('not a url')).toEqual({
      filename: '',
      extension: '',
      category: 'other',
      isWebPage: false,
    })
  })
})

describe('extension helpers', () => {
  it('accepts short alphanumeric extensions only', () => {
    expect(linkExtension('a.ZIP')).toBe('zip')
    expect(linkExtension('.bashrc')).toBe('')
    expect(linkExtension('trailing.')).toBe('')
    expect(linkExtension('name.with space')).toBe('')
    expect(linkExtension('a.toolongextension')).toBe('')
  })

  it('maps unknown extensions to other', () => {
    expect(categorizeExtension('xyz')).toBe('other')
    expect(categorizeExtension('MP4')).toBe('video')
  })

  it('sanitizes control characters, dots and length', () => {
    expect(sanitizeLinkFilename(' ..a\u0000b\n.zip.. ')).toBe('a_b_.zip')
    expect(sanitizeLinkFilename('x'.repeat(400))).toHaveLength(255)
  })
})

describe('duplicate normalization', () => {
  it('ignores the fragment and URL-parser-equivalent spellings', () => {
    expect(normalizeLinkForDuplicate('HTTPS://Ex.com:443/a.zip#x')).toBe(
      'https://ex.com/a.zip'
    )
    expect(normalizeLinkForDuplicate('magnet:?xt=urn:btih:abc#f')).toBe(
      'magnet:?xt=urn:btih:abc'
    )
  })

  it('keeps the query significant', () => {
    expect(normalizeLinkForDuplicate('https://ex.com/a?x=1')).not.toBe(
      normalizeLinkForDuplicate('https://ex.com/a?x=2')
    )
  })

  it('points each duplicate at its first occurrence', () => {
    expect(
      findDuplicateLinks([
        'https://ex.com/a.zip',
        'https://ex.com/b.zip',
        'https://ex.com/a.zip#top',
        'https://EX.com/a.zip',
        'https://ex.com/b.zip',
      ])
    ).toEqual([null, null, 0, 0, 1])
  })
})
