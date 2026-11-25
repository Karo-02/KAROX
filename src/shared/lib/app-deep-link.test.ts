import { BRAND } from '@shared/brand'
import { describe, expect, it } from 'vitest'
import { MAX_APP_DEEP_LINK_BYTES } from '../schemas/app-deep-link'
import { parseAppDeepLink } from './app-deep-link'

describe('parseAppDeepLink', () => {
  it.each([
    ['task-list', '/downloads/active'],
    ['task-list?status=all', '/downloads/all'],
    ['task-list?status=completed', '/downloads/completed'],
    ['task-list?status=error', '/downloads/error'],
    ['downloads', '/downloads/all'],
    ['downloads/', '/downloads/all'],
    ['downloads/active/', '/downloads/active'],
    ['downloads/completed', '/downloads/completed'],
    ['downloads/error', '/downloads/error'],
    ['preferences', '/settings'],
    ['settings', '/settings'],
    ['about', '/settings/about'],
    ['TASK-LIST/', '/downloads/active'],
  ])('maps %s to an allowed destination', (command, route) => {
    expect(parseAppDeepLink(`KAROX://${command}`)).toEqual({
      kind: 'navigate',
      route,
    })
  })

  it.each([
    ['waiting', '/downloads/active', 'waitingMerged'],
    ['stopped', '/downloads/all', 'stoppedSplit'],
    ['unknown', '/downloads/all', 'invalidStatus'],
  ])('explains the legacy %s classification', (status, route, notice) => {
    expect(parseAppDeepLink(`karox://task-list?status=${status}`)).toEqual({
      kind: 'navigate',
      route,
      notice,
    })
  })

  it('supports empty drafts and bare activation', () => {
    expect(parseAppDeepLink('karox://')).toEqual({ kind: 'show' })
    expect(parseAppDeepLink('karox://new-task')).toEqual({
      kind: 'draft',
      mode: 'links',
    })
    expect(parseAppDeepLink('karox://new-bt-task/')).toEqual({
      kind: 'draft',
      mode: 'torrent',
    })
  })

  it.each([
    'https://example.com/file%20name.zip?token=a%2Bb&part=1#fragment',
    'ftp://example.com/file.zip',
    `magnet:?xt=urn:btih:${'a'.repeat(40)}&dn=hello%20world`,
  ])('decodes the wrapper exactly once: %s', (url) => {
    expect(
      parseAppDeepLink(`karox://new-task?uri=${encodeURIComponent(url)}`)
    ).toEqual({ kind: 'draft', mode: 'links', url })
  })

  it.each([
    '',
    'file:///tmp/a',
    'https://user:password@example.com/a',
    'https://a/\nhttps://b/',
    'magnet:?xt=urn:btih:bad',
    'curl https://example.com/a',
  ])('rejects invalid draft sources', (uri) => {
    expect(
      parseAppDeepLink(`karox://new-task?uri=${encodeURIComponent(uri)}`)
    ).toEqual({ kind: 'rejected', notice: 'invalidSource' })
  })

  it.each([
    'silent',
    'dir',
    'out',
    'allProxy',
    'split',
    'cookie',
    'authorization',
    'userAgent',
    'referer',
    'torrent',
    'selectFile',
    'path',
    'gid',
    'type',
    'unknown',
  ])('rejects the whole request with unsupported parameter %s', (key) => {
    expect(
      parseAppDeepLink(
        `karox://new-task?uri=https%3A%2F%2Fexample.com%2Fa&${key}=1`
      )
    ).toEqual({ kind: 'rejected', notice: 'unsupportedParameters' })
  })

  it.each([
    'pause-all-task',
    'resume-all-task',
    'reveal-in-folder?path=%2Ftmp%2Fa',
  ])('retires mutating command %s', (command) => {
    expect(parseAppDeepLink(`karox://${command}`)).toEqual({
      kind: 'rejected',
      notice: 'deprecatedCommand',
    })
  })

  it.each(['mo://task-list', 'MO://new-task?silent=1', 'mo:'])(
    'never executes the retired scheme %s',
    (url) => {
      expect(parseAppDeepLink(url)).toEqual({
        kind: 'rejected',
        notice: 'deprecatedScheme',
      })
    }
  )

  it('preserves encoded task IDs and plugin navigation', () => {
    const id = '任务/一?#&%'
    expect(parseAppDeepLink(`karox://tasks/${encodeURIComponent(id)}`)).toEqual(
      { kind: 'task', id }
    )
    expect(parseAppDeepLink('karox://plugins/example.plugin')).toEqual({
      kind: 'plugin',
      id: 'example.plugin',
    })
    expect(
      parseAppDeepLink('karox://plugins/example.plugin?install=true')
    ).toEqual({ kind: 'rejected', notice: 'unsupportedParameters' })
  })

  it.each([
    'karox://user@task-list',
    'karox://task-list:80',
    'karox://task-list#',
    'karox://task-list?status=all&status=active',
    'karox://task-list?status=%E0%A4%A',
    'karox://task-list?status=%',
    'karox://downloads/../settings',
    'karox://downloads/%2e%2e/settings',
    'karox://downloads//active',
    'karox://downloads!active',
    'karox://downloads:active',
    'karox://new-task/extra',
    'karox://tasks/',
    'karox://tasks/..',
    'karox://tasks/a/b',
    'karox://tasks/%00',
    'karox://plugins/Upper.Case',
    'karox://plugins/../example.plugin',
    'karox://task-list\n',
    'karox:task-list',
    `karox://tasks/${'a'.repeat(1025)}`,
    `karox://new-task?uri=${'a'.repeat(MAX_APP_DEEP_LINK_BYTES)}`,
  ])('rejects malformed links without normalization: %s', (url) => {
    expect(parseAppDeepLink(url)).toEqual({
      kind: 'rejected',
      notice: 'invalidLink',
    })
  })

  it('reports unknown commands', () => {
    expect(parseAppDeepLink('karox://arbitrary')).toEqual({
      kind: 'rejected',
      notice: 'unsupportedCommand',
    })
  })

  it('uses the brand scheme as the primary scheme', () => {
    expect(BRAND.scheme).toBe('karox')
    expect(parseAppDeepLink(`${BRAND.scheme}://`)).toEqual({ kind: 'show' })
  })
})

describe('parseAppDeepLink legacy motrix scheme', () => {
  const links = [
    'task-list',
    'task-list?status=all',
    'task-list?status=waiting',
    'task-list?status=bogus',
    'downloads/completed',
    'settings',
    'about',
    'new-bt-task/',
    'new-task',
    `new-task?uri=${encodeURIComponent('https://example.com/a%20b?x=1#f')}`,
    'new-task?uri=javascript%3Aalert(1)',
    `new-task?uri=https%3A%2F%2Fexample.com&silent=1`,
    `tasks/${encodeURIComponent('任务/一?#&%')}`,
    'plugins/example.plugin',
    'plugins/example.plugin?install=true',
    'pause-all-task',
    'user@task-list',
    'task-list:80',
    'task-list#',
    'downloads/../settings',
    'tasks/..',
    'tasks/%00',
    'plugins/Upper.Case',
    'arbitrary',
    'task-list\n',
    `tasks/${'a'.repeat(1025)}`,
    '',
  ]

  it.each(links)('parses motrix://%s exactly like karox://', (rest) => {
    const primary = parseAppDeepLink(`karox://${rest}`)
    expect(parseAppDeepLink(`motrix://${rest}`)).toEqual(primary)
    expect(parseAppDeepLink(`MoTrIx://${rest}`)).toEqual(primary)
  })

  it('rejects the scheme-without-slashes form for both schemes', () => {
    for (const scheme of ['karox', 'motrix']) {
      expect(parseAppDeepLink(`${scheme}:task-list`)).toEqual({
        kind: 'rejected',
        notice: 'invalidLink',
      })
    }
  })

  it('does not accept look-alike schemes', () => {
    for (const url of [
      'karoxx://task-list',
      'xkarox://task-list',
      'motrixx://task-list',
      'mot://task-list',
      'http://task-list',
    ]) {
      expect(parseAppDeepLink(url)).toEqual({
        kind: 'rejected',
        notice: 'invalidLink',
      })
    }
  })

  it('keeps the mo: retirement notice distinct from motrix://', () => {
    expect(parseAppDeepLink('mo://settings')).toEqual({
      kind: 'rejected',
      notice: 'deprecatedScheme',
    })
    expect(parseAppDeepLink('motrix://settings')).toEqual({
      kind: 'navigate',
      route: '/settings',
    })
  })
})
