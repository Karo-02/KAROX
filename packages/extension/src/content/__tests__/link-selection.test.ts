import { describe, expect, it } from 'vitest'
import {
  extractLinksFromHtmlOrText,
  extractLinksFromRange,
} from '../link-selection-button'

describe('Link selection extraction', () => {
  it('extracts links from raw text with http/https/magnet URLs', () => {
    const text = `
      Check this out:
      https://example.com/file1.zip
      and also http://files.org/image.png
      and magnet:?xt=urn:btih:1234567890abcdef1234567890abcdef12345678
      not a url: ftp://whatever
    `
    const links = extractLinksFromHtmlOrText(text)
    expect(links).toHaveLength(3)
    expect(links[0]?.url).toBe('https://example.com/file1.zip')
    expect(links[1]?.url).toBe('http://files.org/image.png')
    expect(links[2]?.url).toBe(
      'magnet:?xt=urn:btih:1234567890abcdef1234567890abcdef12345678'
    )
  })

  it('deduplicates identical URLs', () => {
    const text = 'https://test.com/file.zip and https://test.com/file.zip'
    const links = extractLinksFromHtmlOrText(text)
    expect(links).toHaveLength(1)
    expect(links[0]?.url).toBe('https://test.com/file.zip')
  })

  it('extracts anchor elements from a DOM Range', () => {
    const container = document.createElement('div')
    container.innerHTML = `
      <p>Hello <a href="https://example.com/download.iso">Ubuntu ISO</a></p>
      <p>Another <a href="https://example.com/video.mp4">Demo Video</a></p>
    `
    document.body.appendChild(container)

    const range = document.createRange()
    range.selectNodeContents(container)

    const links = extractLinksFromRange(range)
    expect(links).toHaveLength(2)
    expect(links[0]?.url).toBe('https://example.com/download.iso')
    expect(links[0]?.text).toBe('Ubuntu ISO')
    expect(links[1]?.url).toBe('https://example.com/video.mp4')
    expect(links[1]?.text).toBe('Demo Video')

    document.body.removeChild(container)
  })

  it('returns empty array when no links found', () => {
    const text = 'Just some plain text without any links'
    expect(extractLinksFromHtmlOrText(text)).toEqual([])
  })
})
