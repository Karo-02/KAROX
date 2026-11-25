import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockSetAsDefault,
  mockRemoveDefault,
  mockIsDefault,
  mockIsPackaged,
  mockSend,
  mockReadFile,
  mockParse,
  mockLogInfo,
  mockLogWarn,
} = vi.hoisted(() => ({
  mockSetAsDefault: vi.fn(),
  mockRemoveDefault: vi.fn(),
  mockIsDefault: vi.fn(),
  mockIsPackaged: { value: true },
  mockSend: vi.fn(),
  mockReadFile: vi.fn(),
  mockParse: vi.fn(),
  mockLogInfo: vi.fn(),
  mockLogWarn: vi.fn(),
}))

vi.mock('electron', () => ({
  app: {
    setAsDefaultProtocolClient: mockSetAsDefault,
    removeAsDefaultProtocolClient: mockRemoveDefault,
    isDefaultProtocolClient: mockIsDefault,
    get isPackaged() {
      return mockIsPackaged.value
    },
  },
}))

vi.mock('node:fs/promises', () => ({
  default: { readFile: mockReadFile },
  readFile: mockReadFile,
}))

vi.mock('@core/logger', () => ({
  getLogger: () => ({
    info: mockLogInfo,
    warn: mockLogWarn,
    error: vi.fn(),
  }),
}))

import type { SettingsManager } from '@core/settings/settings-manager'
import type { TorrentParser } from '@core/torrent/torrent-parser'
import { Events } from '@shared/protocol/events'
import { createProtocolManager } from './protocol-manager'

const defaultMeta = {
  name: 'Test',
  infoHash: 'abc',
  totalSize: 100,
  files: [{ index: 1, path: 'test.txt', size: 100, extension: '.txt' }],
  comment: null,
  isPrivate: false,
}

function makeDeps(magnetEnabled = true) {
  const mockWindow = {
    isDestroyed: () => false,
    webContents: { send: mockSend },
    show: vi.fn(),
    focus: vi.fn(),
  }
  const onOpenAddTask = vi.fn()
  const deliverToAddTask = vi.fn()
  const onOpenPluginDetail = vi.fn()
  const onOpenTaskDetail = vi.fn()
  const onShowMain = vi.fn(() => {
    mockWindow.show()
    mockWindow.focus()
  })
  const onNavigate = vi.fn()
  const onNotice = vi.fn()
  mockParse.mockResolvedValue(defaultMeta)
  return {
    settingsManager: {
      getApp: () => ({ protocols: { magnet: magnetEnabled } }),
    } as unknown as SettingsManager,
    torrentParser: { parse: mockParse } as unknown as TorrentParser,
    onOpenAddTask,
    deliverToAddTask,
    onOpenPluginDetail,
    onOpenTaskDetail,
    onShowMain,
    onNavigate,
    onNotice,
    mockWindow,
    platform: 'darwin' as NodeJS.Platform,
  }
}

describe('createProtocolManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsPackaged.value = true
    mockSetAsDefault.mockReturnValue(true)
    mockRemoveDefault.mockReturnValue(true)
    mockIsDefault.mockImplementation((protocol: string) => {
      if (protocol !== 'magnet') return false
      return mockSetAsDefault.mock.calls.some(([value]) => value === 'magnet')
    })
  })

  describe('register', () => {
    it.each([true, false])(
      'never registers or unregisters the legacy motrix and mo schemes (defaults owned: %s)',
      (owned) => {
        mockIsDefault.mockImplementation((scheme: string) =>
          scheme === 'magnet' ? true : owned
        )
        createProtocolManager({ ...makeDeps(), platform: 'darwin' }).register()
        const touched = [
          ...mockSetAsDefault.mock.calls,
          ...mockRemoveDefault.mock.calls,
          ...mockIsDefault.mock.calls,
        ].map(([scheme]) => scheme)
        expect(touched).not.toContain('motrix')
        expect(touched).not.toContain('mo')
        expect(mockRemoveDefault).not.toHaveBeenCalledWith('karox')
      }
    )

    it('registers only karox and magnet when magnet is enabled and none else', () => {
      createProtocolManager({
        ...makeDeps(true),
        platform: 'darwin',
      }).register()
      expect(mockSetAsDefault.mock.calls.map(([scheme]) => scheme)).toEqual([
        'karox',
        'magnet',
      ])
      expect(mockRemoveDefault).not.toHaveBeenCalled()
    })

    it('registers karox and magnet when magnet is enabled', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(true)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      expect(pm.register()).toEqual({ magnetMatchesSetting: true })

      expect(mockSetAsDefault).toHaveBeenCalledWith('karox')
      expect(mockSetAsDefault).toHaveBeenCalledWith('magnet')
    })

    it('removes magnet when disabled', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(false)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      expect(pm.register()).toEqual({ magnetMatchesSetting: true })

      expect(mockSetAsDefault).toHaveBeenCalledWith('karox')
      expect(mockRemoveDefault).toHaveBeenCalledWith('magnet')
    })

    it('skips registration in dev mode', () => {
      mockIsPackaged.value = false
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(true)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      expect(pm.register()).toEqual({ magnetMatchesSetting: null })

      expect(mockSetAsDefault).not.toHaveBeenCalled()
    })

    it('leaves Windows scheme registration to the installer', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(true)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'win32',
      })
      expect(pm.register()).toEqual({ magnetMatchesSetting: null })

      expect(mockSetAsDefault).not.toHaveBeenCalled()
      expect(mockRemoveDefault).not.toHaveBeenCalled()
    })

    it('skips Electron scheme registration in an AppImage (integration owns it)', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(true)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        isAppImage: true,
      })
      expect(pm.register()).toEqual({ magnetMatchesSetting: null })

      expect(mockSetAsDefault).not.toHaveBeenCalled()
      expect(mockRemoveDefault).not.toHaveBeenCalled()
    })

    it('reports when the effective magnet default does not match the setting', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps(true)
      mockSetAsDefault.mockReturnValue(false)
      mockIsDefault.mockReturnValue(false)
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })

      expect(pm.register()).toEqual({ magnetMatchesSetting: false })
    })
  })

  describe('handle', () => {
    it('keeps source URLs and rejected credential parameters out of protocol logs', () => {
      const deps = makeDeps()
      const manager = createProtocolManager(deps)
      manager.handle(
        'karox://new-task?uri=https%3A%2F%2Fexample.com%2Fa%3Ftoken%3Dsecret-token'
      )
      manager.handle(
        'karox://new-task?cookie=secret-cookie&authorization=secret-auth'
      )
      const logs = JSON.stringify([
        mockLogInfo.mock.calls,
        mockLogWarn.mock.calls,
      ])
      expect(logs).not.toContain('secret-')
      expect(logs).not.toContain('example.com')
      expect(deps.onOpenAddTask).toHaveBeenCalledOnce()
      expect(deps.onNotice).toHaveBeenCalledWith('unsupportedParameters')
    })

    it.each([
      ['karox://task-list', '/downloads/active'],
      ['karox://downloads/completed', '/downloads/completed'],
      ['karox://preferences', '/settings'],
      ['karox://about', '/settings/about'],
    ])('dispatches safe navigation for %s', (url, route) => {
      const deps = makeDeps()
      createProtocolManager(deps).handle(url)
      expect(deps.onNavigate).toHaveBeenCalledExactlyOnceWith(route)
      expect(deps.onOpenAddTask).not.toHaveBeenCalled()
      expect(deps.onNotice).not.toHaveBeenCalled()
    })

    it.each([
      ['karox://task-list', '/downloads/active'],
      ['motrix://task-list', '/downloads/active'],
      ['MOTRIX://downloads/completed', '/downloads/completed'],
    ])('treats %s identically to the primary scheme', (url, route) => {
      const deps = makeDeps()
      createProtocolManager(deps).handle(url)
      expect(deps.onNavigate).toHaveBeenCalledExactlyOnceWith(route)
      expect(deps.onNotice).not.toHaveBeenCalled()
    })

    it.each([
      ['mo://task-list', 'deprecatedScheme'],
      ['karox://pause-all-task', 'deprecatedCommand'],
      ['karox://resume-all-task', 'deprecatedCommand'],
      ['karox://reveal-in-folder?path=%2Ftmp%2Fa', 'deprecatedCommand'],
      [
        'karox://new-task?uri=https%3A%2F%2Fexample.com&silent=1',
        'unsupportedParameters',
      ],
      ['karox://other', 'unsupportedCommand'],
    ])('reports %s without dispatching any action', (url, notice) => {
      const deps = makeDeps()
      createProtocolManager(deps).handle(url)
      expect(deps.onShowMain).toHaveBeenCalledOnce()
      expect(deps.onNotice).toHaveBeenCalledExactlyOnceWith(notice)
      expect(deps.onNavigate).not.toHaveBeenCalled()
      expect(deps.onOpenAddTask).not.toHaveBeenCalled()
      expect(deps.onOpenPluginDetail).not.toHaveBeenCalled()
      expect(deps.onOpenTaskDetail).not.toHaveBeenCalled()
      expect(deps.deliverToAddTask).not.toHaveBeenCalled()
      expect(mockReadFile).not.toHaveBeenCalled()
    })

    it('explains a legacy status fallback after navigation', () => {
      const deps = makeDeps()
      createProtocolManager(deps).handle('karox://task-list?status=waiting')
      expect(deps.onNavigate).toHaveBeenCalledWith('/downloads/active')
      expect(deps.onNotice).toHaveBeenCalledWith('waitingMerged')
    })

    it.each([
      ['new-task', 'links'],
      ['new-bt-task', 'torrent'],
    ])('opens an empty %s draft', (command, mode) => {
      const deps = makeDeps()
      createProtocolManager(deps).handle(`karox://${command}`)
      expect(deps.onOpenAddTask).toHaveBeenCalledExactlyOnceWith({ mode })
    })

    it.each(['task-123', '任务/一?#&%'])(
      'opens task details for encoded id %s',
      (id) => {
        const deps = makeDeps()
        createProtocolManager(deps).handle(
          `karox://tasks/${encodeURIComponent(id)}`
        )
        expect(deps.onOpenTaskDetail).toHaveBeenCalledExactlyOnceWith(id)
        expect(deps.onOpenAddTask).not.toHaveBeenCalled()
        expect(deps.onOpenPluginDetail).not.toHaveBeenCalled()
      }
    )

    it.each([
      'karox://tasks/',
      'karox://tasks/%20',
      'karox://tasks/%E0%A4%A',
      'karox://tasks/task-1?other=task-2',
      'karox://tasks/task-1#other',
      'karox://user@tasks/task-1',
      `karox://tasks/${'a'.repeat(1025)}`,
    ])('does not navigate to a task for malformed deeplink %s', (url) => {
      const deps = makeDeps()
      createProtocolManager(deps).handle(url)
      expect(deps.onOpenTaskDetail).not.toHaveBeenCalled()
      expect(deps.onOpenAddTask).not.toHaveBeenCalled()
    })

    it('opens add-task window with magnet in links prefill', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      pm.handle('magnet:?xt=urn:btih:abc123')

      expect(onOpenAddTask).toHaveBeenCalledExactlyOnceWith({
        mode: 'links',
        url: 'magnet:?xt=urn:btih:abc123',
      })
    })

    it('opens the capture presentation for a single http(s)/ftp link', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      pm.handle('https://example.com/file.zip')
      pm.handle('ftp://example.com/file.iso')

      expect(onOpenAddTask).toHaveBeenNthCalledWith(1, {
        mode: 'links',
        url: 'https://example.com/file.zip',
        intent: 'capture',
        source: 'protocol',
      })
      expect(onOpenAddTask).toHaveBeenNthCalledWith(2, {
        mode: 'links',
        url: 'ftp://example.com/file.iso',
        intent: 'capture',
        source: 'protocol',
      })
    })

    it('decodes karox://new-task?uri=<http-url> and opens add-task', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      const encoded = encodeURIComponent('https://example.com/file.zip')
      pm.handle(`karox://new-task?uri=${encoded}`)

      expect(onOpenAddTask).toHaveBeenCalledWith({
        mode: 'links',
        url: 'https://example.com/file.zip',
      })
    })

    it('decodes karox://new-task?uri=<magnet> into links prefill', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      const encoded = encodeURIComponent(
        `magnet:?xt=urn:btih:${'a'.repeat(40)}`
      )
      pm.handle(`karox://new-task?uri=${encoded}`)

      expect(onOpenAddTask).toHaveBeenCalledWith({
        mode: 'links',
        url: `magnet:?xt=urn:btih:${'a'.repeat(40)}`,
      })
    })

    it('shows window for bare karox:// URL', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        mockWindow,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      pm.handle('karox://')

      expect(mockWindow.show).toHaveBeenCalled()
      expect(onOpenAddTask).not.toHaveBeenCalled()
    })

    it('routes karox://plugins/<id> to the plugin detail navigation', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        mockWindow,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      pm.handle('karox://plugins/example.archive-unpacker')

      expect(onOpenPluginDetail).toHaveBeenCalledWith(
        'example.archive-unpacker'
      )
      expect(onOpenAddTask).not.toHaveBeenCalled()
      expect(mockWindow.show).not.toHaveBeenCalled()
    })

    it('rejects malformed plugin deeplink ids and shows the window', () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        mockWindow,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      // No dot namespace / uppercase / traversal-looking ids are all refused.
      pm.handle('karox://plugins/no-namespace')
      pm.handle('karox://plugins/Upper.Case')
      pm.handle('karox://plugins/../etc')

      expect(onOpenPluginDetail).not.toHaveBeenCalled()
      expect(mockWindow.show).toHaveBeenCalled()
    })
  })

  describe('handleTorrentFile', () => {
    it('delivers parsed torrent + meta to add-task window', async () => {
      mockReadFile.mockResolvedValue(Buffer.from('fake-torrent-data'))

      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      await pm.handleTorrentFile('/path/to/test.torrent')

      expect(deliverToAddTask).toHaveBeenCalledWith(
        Events.ProtocolTorrentFile,
        expect.objectContaining({
          payload: {
            name: 'test.torrent',
            dataBase64: Buffer.from('fake-torrent-data').toString('base64'),
          },
          meta: defaultMeta,
          queuePosition: 1,
          queueTotal: 1,
        })
      )
    })

    it('ignores non-torrent files', async () => {
      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      await pm.handleTorrentFile('/path/to/file.txt')

      expect(mockReadFile).not.toHaveBeenCalled()
    })
  })

  describe('torrent queue', () => {
    it('queues multiple torrents and serves one at a time', async () => {
      mockReadFile
        .mockResolvedValueOnce(Buffer.from('torrent-1'))
        .mockResolvedValueOnce(Buffer.from('torrent-2'))

      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      await pm.handleTorrentFile('/path/to/a.torrent')
      await pm.handleTorrentFile('/path/to/b.torrent')

      expect(deliverToAddTask).toHaveBeenCalledWith(
        Events.ProtocolTorrentFile,
        expect.objectContaining({ queuePosition: 1, queueTotal: 1 })
      )

      expect(deliverToAddTask).toHaveBeenCalledWith(
        Events.TorrentQueueSizeChanged,
        expect.objectContaining({ queueTotal: 2 })
      )
    })

    it('nextTorrent advances the queue', async () => {
      mockReadFile
        .mockResolvedValueOnce(Buffer.from('torrent-1'))
        .mockResolvedValueOnce(Buffer.from('torrent-2'))

      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      await pm.handleTorrentFile('/path/to/a.torrent')
      await pm.handleTorrentFile('/path/to/b.torrent')
      deliverToAddTask.mockClear()

      expect(pm.nextTorrent()).toBe(true)

      expect(deliverToAddTask).toHaveBeenCalledWith(
        Events.ProtocolTorrentFile,
        expect.objectContaining({
          payload: expect.objectContaining({ name: 'b.torrent' }),
        })
      )
    })

    it('reports exhaustion when a pending next torrent fails to parse', async () => {
      mockReadFile
        .mockResolvedValueOnce(Buffer.from('torrent-1'))
        .mockResolvedValueOnce(Buffer.from('broken-torrent'))
      let rejectBroken!: (error: Error) => void
      mockParse.mockResolvedValueOnce(defaultMeta).mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectBroken = reject
          })
      )

      const deps = makeDeps()
      const pm = createProtocolManager(deps)
      await pm.handleTorrentFile('/path/to/a.torrent')
      const pendingBroken = pm.handleTorrentFile('/path/to/broken.torrent')
      const advancing = pm.nextTorrent()
      await vi.waitFor(() => expect(rejectBroken).toBeTypeOf('function'))
      rejectBroken(new Error('invalid torrent'))

      await expect(advancing).resolves.toBe(false)
      await pendingBroken
      expect(pm.getTorrentQueueSize()).toBe(0)
    })

    it('downloadAllTorrents drains queue', async () => {
      mockReadFile
        .mockResolvedValueOnce(Buffer.from('torrent-1'))
        .mockResolvedValueOnce(Buffer.from('torrent-2'))

      const {
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
      } = makeDeps()
      const pm = createProtocolManager({
        settingsManager,
        torrentParser,
        onOpenAddTask,
        deliverToAddTask,
        onOpenPluginDetail,
        onOpenTaskDetail,
        onShowMain,
        onNavigate,
        onNotice,
        platform: 'darwin',
      })
      await pm.handleTorrentFile('/path/to/a.torrent')
      await pm.handleTorrentFile('/path/to/b.torrent')

      pm.downloadAllTorrents()

      expect(pm.getTorrentQueueSize()).toBe(0)
    })
  })
})
