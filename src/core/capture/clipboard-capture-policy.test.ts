import { describe, expect, it, vi } from 'vitest'
import { ClipboardCapturePolicy } from './clipboard-capture-policy'

const TYPES = ['zip', 'iso']
const ZIP = 'https://example.com/archive.zip'
const ISO = 'https://example.com/disk.iso'

function makePolicy(tasks: { uris: string[] }[] = [], capacity?: number) {
  const log = { debug: vi.fn() }
  const policy = new ClipboardCapturePolicy({
    listTasks: () => tasks,
    log,
    ...(capacity === undefined ? {} : { capacity }),
  })
  return { policy, log }
}

describe('ClipboardCapturePolicy', () => {
  it('offers a newly copied link with a matching extension', () => {
    const { policy } = makePolicy()
    policy.seed('')
    expect(policy.evaluate(ZIP, TYPES)).toEqual([ZIP])
  })

  it('ignores the clipboard content present when monitoring started', () => {
    const { policy } = makePolicy()
    policy.seed(ZIP)
    expect(policy.evaluate(ZIP, TYPES)).toEqual([])
  })

  it('offers an unchanged clipboard only once', () => {
    const { policy } = makePolicy()
    policy.seed('')
    expect(policy.evaluate(ZIP, TYPES)).toEqual([ZIP])
    expect(policy.evaluate(ZIP, TYPES)).toEqual([])
  })

  it('ignores a link copied again inside different text', () => {
    const { policy } = makePolicy()
    policy.seed('')
    expect(policy.evaluate(ZIP, TYPES)).toEqual([ZIP])
    expect(policy.evaluate(`${ZIP}\n${ISO}`, TYPES)).toEqual([ISO])
    expect(policy.evaluate(`  ${ZIP}  `, TYPES)).toEqual([])
  })

  it('ignores links whose extension is not configured', () => {
    const { policy } = makePolicy()
    policy.seed('')
    expect(policy.evaluate('https://example.com/page.html', TYPES)).toEqual([])
    expect(policy.evaluate('https://example.com/movie.mkv', TYPES)).toEqual([])
    expect(policy.evaluate('just some copied prose', TYPES)).toEqual([])
  })

  it('skips links that already belong to a task', () => {
    const { policy } = makePolicy([{ uris: [ZIP] }])
    policy.seed('')
    expect(policy.evaluate(`${ZIP}\n${ISO}`, TYPES)).toEqual([ISO])
  })

  it('remembers observed text without offering it', () => {
    const { policy } = makePolicy()
    policy.seed('')
    policy.observe(ZIP)
    expect(policy.evaluate(ZIP, TYPES)).toEqual([])
  })

  it('forgets the oldest values beyond its capacity', () => {
    const { policy } = makePolicy([], 2)
    policy.seed('')
    expect(policy.evaluate(ZIP, TYPES)).toEqual([ZIP])
    // Two newer entries (text + link) evict both of the zip's entries.
    expect(policy.evaluate(ISO, TYPES)).toEqual([ISO])
    expect(policy.evaluate(ZIP, TYPES)).toEqual([ZIP])
  })

  it('never logs clipboard text or links', () => {
    const { policy, log } = makePolicy([{ uris: [ISO] }])
    const secret = 'https://private.example/secret-build.zip?token=abc'
    policy.seed('initial clipboard text')
    expect(policy.evaluate(secret, TYPES)).toEqual([secret])
    policy.evaluate(`${ISO}\n${ZIP}`, TYPES)
    policy.evaluate('ordinary text', TYPES)
    expect(log.debug).toHaveBeenCalled()
    const logged = JSON.stringify(log.debug.mock.calls)
    for (const fragment of [
      'private.example',
      'token',
      'secret-build',
      'example.com',
      'initial clipboard',
      'ordinary text',
    ]) {
      expect(logged).not.toContain(fragment)
    }
  })
})
