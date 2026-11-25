import {
  KaroxIcon,
  type KaroxIconName,
} from '@renderer/components/karox/karox-icon'
import { KaroxLogo } from '@renderer/components/karox/karox-logo'
import { toast } from '@renderer/components/ui/toast'
import { useKaroxStartTab } from '@renderer/lib/karox-start-tab'
import { saveSettings } from '@renderer/lib/settings-save'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { electronServices } from '@renderer/platform/electron-services'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'

type SettingsTab =
  | 'gen'
  | 'look'
  | 'dls'
  | 'types'
  | 'cap'
  | 'bt'
  | 'net'
  | 'adv'
  | 'about'

const NAV_ITEMS: ReadonlyArray<{
  id: SettingsTab
  label: string
  icon: KaroxIconName
}> = [
  { id: 'gen', label: 'General', icon: 'gear' },
  { id: 'look', label: 'Appearance', icon: 'image' },
  { id: 'dls', label: 'Downloads', icon: 'dl' },
  { id: 'types', label: 'File types', icon: 'file' },
  { id: 'cap', label: 'Browser capture', icon: 'globe' },
  { id: 'bt', label: 'BitTorrent', icon: 'magnet' },
  { id: 'net', label: 'Network', icon: 'server' },
  { id: 'adv', label: 'Advanced', icon: 'sliders' },
]

const FILE_TYPE_ROWS: ReadonlyArray<[string, string, string]> = [
  ['Compressed', 'zip rar 7z gz tar', 'D:\\Downloads\\Compressed'],
  ['Documents', 'pdf docx xlsx pptx epub', 'D:\\Downloads\\Documents'],
  ['Music', 'mp3 flac m4a wav ogg', 'D:\\Downloads\\Music'],
  ['Programs', 'exe msi iso dmg apk', 'D:\\Downloads\\Programs'],
  ['Video', 'mp4 mkv webm mov avi', 'D:\\Downloads\\Video'],
  ['Torrents', 'torrent, magnet links', 'D:\\Downloads\\Torrents'],
]

function mapCardParamToTab(cardId?: string): SettingsTab {
  switch (cardId) {
    case 'appearance':
    case 'look':
      return 'look'
    case 'downloads':
    case 'dls':
      return 'dls'
    case 'types':
      return 'types'
    case 'integration':
    case 'cap':
      return 'cap'
    case 'bittorrent':
    case 'bt':
      return 'bt'
    case 'network':
    case 'net':
      return 'net'
    case 'advanced':
    case 'adv':
      return 'adv'
    case 'about':
      return 'about'
    default:
      return 'gen'
  }
}

export function SettingsPage() {
  const navigate = useNavigate()
  const { cardId } = useParams<{ cardId: string }>()
  const { theme, setTheme } = useTheme()
  const [startTab, setStartTab] = useKaroxStartTab()

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    mapCardParamToTab(cardId)
  )

  useEffect(() => {
    if (cardId) setActiveTab(mapCardParamToTab(cardId))
  }, [cardId])

  // Real settings state loaded from Queries.GetSettings
  const [defaultSaveDir, setDefaultSaveDir] = useState('D:\\Downloads')
  const [downloadStagingMode, setDownloadStagingMode] = useState<
    'direct' | 'temp-folder'
  >('direct')
  const [tempDownloadDir, setTempDownloadDir] = useState('')
  const [askSaveEach, setAskSaveEach] = useState(false)
  const [showStatusOnStart, setShowStatusOnStart] = useState(true)
  const [watchClipboard, setWatchClipboard] = useState(true)
  const [openAtLogin, setOpenAtLogin] = useState(true)
  const [minimizeToTray, setMinimizeToTray] = useState(true)
  const [taskNotification, setTaskNotification] = useState(true)
  const [locale, setLocale] = useState('en-US')
  const [density, setDensity] = useState<'c' | 'k'>('c')
  const [traySpeedometer, setTraySpeedometer] = useState(true)

  const [maxConcurrent, setMaxConcurrent] = useState(5)
  const [maxConnPerServer, setMaxConnPerServer] = useState(8)
  const [limitedDown, setLimitedDown] = useState('2 MB/s down')
  const [limitedUp, setLimitedUp] = useState('256 KB/s up')
  const [retryCount, setRetryCount] = useState(5)
  const [retryWait, setRetryWait] = useState('10 s')
  const [resumeOnStart, setResumeOnStart] = useState(true)
  const [reserveDisk, setReserveDisk] = useState(true)

  const [captureBrowser, setCaptureBrowser] = useState(true)
  const [captureExts, setCaptureExts] = useState(
    'zip rar 7z exe msi iso mp4 mkv mp3 pdf'
  )
  const [captureMinSize, setCaptureMinSize] = useState('1 MB')

  const [listenPort, setListenPort] = useState(51413)
  const [enableDht, setEnableDht] = useState(true)
  const [seedRatio, setSeedRatio] = useState('1.0')
  const [autoSyncTracker, setAutoSyncTracker] = useState(true)
  const [showPeerCountry, setShowPeerCountry] = useState(false)

  const [proxyMode, setProxyMode] = useState<'n' | 's' | 'm'>('s')
  const [enableUpnp, setEnableUpnp] = useState(true)
  const [userAgent, setUserAgent] = useState('Karox default')

  const [rpcPort, setRpcPort] = useState(16800)
  const [logLevel, setLogLevel] = useState('Warnings')

  useEffect(() => {
    void transport
      .invoke(Queries.GetSettings)
      .then((raw: unknown) => {
        const s = raw as {
          app?: {
            defaultSaveDir?: string
            downloadStagingMode?: 'direct' | 'temp-folder'
            tempDownloadDir?: string
            openAtLogin?: boolean
            minimizeToTray?: boolean
            taskNotification?: boolean
            locale?: string
            traySpeedometer?: boolean
            resumeAllWhenAppLaunched?: boolean
            autoSyncTracker?: boolean
          }
          engine?: {
            maxConcurrentDownloads?: number
            maxConnectionPerServer?: number
            listenPort?: number
            enableDht?: boolean
            seedRatio?: number
            enableUpnp?: boolean
            rpcListenPort?: number
          }
        } | null
        if (!s) return
        if (s.app?.defaultSaveDir) setDefaultSaveDir(s.app.defaultSaveDir)
        if (
          s.app?.downloadStagingMode === 'direct' ||
          s.app?.downloadStagingMode === 'temp-folder'
        ) {
          setDownloadStagingMode(s.app.downloadStagingMode)
        }
        if (typeof s.app?.tempDownloadDir === 'string') {
          setTempDownloadDir(s.app.tempDownloadDir)
        }
        if (typeof s.app?.openAtLogin === 'boolean')
          setOpenAtLogin(s.app.openAtLogin)
        if (typeof s.app?.minimizeToTray === 'boolean')
          setMinimizeToTray(s.app.minimizeToTray)
        if (typeof s.app?.taskNotification === 'boolean')
          setTaskNotification(s.app.taskNotification)
        if (s.app?.locale) setLocale(s.app.locale)
        if (typeof s.app?.traySpeedometer === 'boolean')
          setTraySpeedometer(s.app.traySpeedometer)
        if (typeof s.app?.resumeAllWhenAppLaunched === 'boolean')
          setResumeOnStart(s.app.resumeAllWhenAppLaunched)
        if (typeof s.app?.autoSyncTracker === 'boolean')
          setAutoSyncTracker(s.app.autoSyncTracker)

        if (typeof s.engine?.maxConcurrentDownloads === 'number')
          setMaxConcurrent(s.engine.maxConcurrentDownloads)
        if (typeof s.engine?.maxConnectionPerServer === 'number')
          setMaxConnPerServer(s.engine.maxConnectionPerServer)
        if (typeof s.engine?.listenPort === 'number')
          setListenPort(s.engine.listenPort)
        if (typeof s.engine?.enableDht === 'boolean')
          setEnableDht(s.engine.enableDht)
        if (typeof s.engine?.seedRatio === 'number')
          setSeedRatio(String(s.engine.seedRatio))
        if (typeof s.engine?.enableUpnp === 'boolean')
          setEnableUpnp(s.engine.enableUpnp)
        if (typeof s.engine?.rpcListenPort === 'number')
          setRpcPort(s.engine.rpcListenPort)
      })
      .catch(() => {})
  }, [])

  const handleChangeSaveDir = async () => {
    try {
      const picked = await electronServices.pickSaveDir?.(defaultSaveDir)
      if (picked) {
        setDefaultSaveDir(picked)
        await saveSettings({ app: { defaultSaveDir: picked } })
      }
    } catch {
      // ignore cancel
    }
  }

  const handleChangeTempDir = async () => {
    try {
      const initial = tempDownloadDir || defaultSaveDir
      const picked = await electronServices.pickSaveDir?.(initial)
      if (picked) {
        setTempDownloadDir(picked)
        await saveSettings({ app: { tempDownloadDir: picked } })
      }
    } catch {
      // ignore cancel
    }
  }

  const handleStagingModeChange = (mode: 'direct' | 'temp-folder') => {
    setDownloadStagingMode(mode)
    void saveSettings({ app: { downloadStagingMode: mode } })
  }

  const handleResetTempDir = () => {
    setTempDownloadDir('')
    void saveSettings({ app: { tempDownloadDir: '' } })
  }

  const handleThemeSelect = (next: 'light' | 'dark' | 'system') => {
    setTheme(next)
    const mapped = next === 'system' ? 'auto' : next
    void saveSettings({ app: { theme: mapped } })
  }

  const activeTheme = theme === 'light' || theme === 'dark' ? theme : 'system'

  return (
    <section
      className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[16px]"
      style={{ background: 'var(--kx-panel)', boxShadow: 'var(--kx-hi)' }}
    >
      {/* Settings Titlebar */}
      <div
        className="kx-tbar"
        style={{ borderBottom: '1px solid var(--kx-line)' }}
      >
        <h3 className="text-[14px] font-bold">Settings</h3>
        <div className="ms-auto flex">
          <button
            type="button"
            className="kx-ib kx-x"
            aria-label="Close"
            onClick={() => navigate('/downloads/all')}
          >
            <KaroxIcon name="x" size={16} />
          </button>
        </div>
      </div>

      {/* 2-Pane Settings Body */}
      <div className="flex min-h-0 flex-1">
        {/* Left Navigation Rail (220px) */}
        <nav
          aria-label="Settings sections"
          className="flex w-[220px] shrink-0 flex-col gap-0.5 p-3"
          style={{
            background: 'var(--kx-win)',
            borderInlineEnd: '1px solid var(--kx-line)',
          }}
        >
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn('kx-cat', activeTab === item.id && 'kx-on')}
              onClick={() => setActiveTab(item.id)}
            >
              <KaroxIcon name={item.icon} size={16} />
              <span>{item.label}</span>
            </button>
          ))}
          <div className="flex-1" />
          <button
            type="button"
            className={cn('kx-cat', activeTab === 'about' && 'kx-on')}
            onClick={() => setActiveTab('about')}
          >
            <KaroxIcon name="help" size={16} />
            <span>About Karox</span>
          </button>
        </nav>

        {/* Right Section Content */}
        <div className="min-w-0 flex-1 overflow-auto px-7 py-[22px]">
          <div className="max-w-[640px]">
            {/* GENERAL */}
            {activeTab === 'gen' && (
              <div>
                <h3 className="text-[18px] font-bold">General</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  How Karox starts and where files go
                </p>

                <div className="pt-1 pb-4">
                  <b className="font-semibold">Open Karox on</b>
                  <div
                    className="mt-0.5 mb-3 text-[12px]"
                    style={{ color: 'var(--kx-muted)' }}
                  >
                    You can still switch tabs any time
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className={cn('kx-choice', startTab === 'dl' && 'kx-on')}
                      onClick={() => setStartTab('dl')}
                    >
                      <span className="kx-thumb">
                        <span
                          className="kx-thumb-bar"
                          style={{ width: '24%' }}
                        />
                        <span className="flex flex-1 flex-col gap-[5px]">
                          <span className="kx-thumb-bar h-1.5" />
                          <span className="kx-thumb-bar h-1.5" />
                          <span className="kx-thumb-bar h-1.5" />
                          <span className="kx-thumb-bar h-1.5" />
                          <span
                            className="kx-thumb-bar h-1.5"
                            style={{ width: '70%' }}
                          />
                        </span>
                      </span>
                      <span>
                        <b className="block font-semibold">Downloads list</b>
                        <span
                          className="text-[12px]"
                          style={{ color: 'var(--kx-muted)' }}
                        >
                          Categories and every file in one table
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className={cn(
                        'kx-choice',
                        startTab === 'dash' && 'kx-on'
                      )}
                      onClick={() => setStartTab('dash')}
                    >
                      <span className="kx-thumb flex-col">
                        <span className="flex h-4 gap-[5px]">
                          <span className="kx-thumb-bar flex-1" />
                          <span className="kx-thumb-bar flex-1" />
                          <span className="kx-thumb-bar flex-1" />
                          <span className="kx-thumb-bar flex-1" />
                        </span>
                        <span className="flex flex-1 gap-[5px]">
                          <span className="kx-thumb-bar flex-[2]" />
                          <span className="kx-thumb-bar flex-1" />
                        </span>
                      </span>
                      <span>
                        <b className="block font-semibold">Dashboard</b>
                        <span
                          className="text-[12px]"
                          style={{ color: 'var(--kx-muted)' }}
                        >
                          Speed, active files and queues at a glance
                        </span>
                      </span>
                    </button>
                  </div>
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Default folder</b>
                    <span>Each file type can use its own folder</span>
                  </div>
                  <span
                    className="kx-in kx-mono flex items-center truncate"
                    style={{ width: 200 }}
                    dir="ltr"
                    title={defaultSaveDir}
                  >
                    {defaultSaveDir}
                  </span>
                  <button
                    type="button"
                    className="kx-btn"
                    onClick={() => void handleChangeSaveDir()}
                  >
                    Change
                  </button>
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Ask where to save each file</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={askSaveEach}
                    onChange={(e) => setAskSaveEach(e.target.checked)}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Show the status window when a download starts</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={showStatusOnStart}
                    onChange={(e) => setShowStatusOnStart(e.target.checked)}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Watch the clipboard for download links</b>
                    <span>
                      One link opens Download file info, more links show the
                      badge
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={watchClipboard}
                    onChange={(e) => setWatchClipboard(e.target.checked)}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Start Karox when I sign in</b>
                    <span>Starts quietly in the tray</span>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={openAtLogin}
                    onChange={(e) => {
                      setOpenAtLogin(e.target.checked)
                      void saveSettings({
                        app: { openAtLogin: e.target.checked },
                      })
                    }}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Keep running in the tray when closed</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={minimizeToTray}
                    onChange={(e) => {
                      setMinimizeToTray(e.target.checked)
                      void saveSettings({
                        app: { minimizeToTray: e.target.checked },
                      })
                    }}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Notify me when a download finishes</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={taskNotification}
                    onChange={(e) => {
                      setTaskNotification(e.target.checked)
                      void saveSettings({
                        app: { taskNotification: e.target.checked },
                      })
                    }}
                  />
                </label>
              </div>
            )}

            {/* APPEARANCE */}
            {activeTab === 'look' && (
              <div>
                <h3 className="text-[18px] font-bold">Appearance</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Theme, language and list density
                </p>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Theme</b>
                  </div>
                  <div className="kx-pill kx-s">
                    <button
                      type="button"
                      className={cn(activeTheme === 'light' && 'kx-on')}
                      onClick={() => handleThemeSelect('light')}
                    >
                      Light
                    </button>
                    <button
                      type="button"
                      className={cn(activeTheme === 'dark' && 'kx-on')}
                      onClick={() => handleThemeSelect('dark')}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      className={cn(activeTheme === 'system' && 'kx-on')}
                      onClick={() => handleThemeSelect('system')}
                    >
                      Match system
                    </button>
                  </div>
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Language</b>
                    <span>
                      Persian and Arabic flip the layout right to left
                    </span>
                  </div>
                  <select
                    className="kx-in"
                    style={{ width: 170 }}
                    aria-label="Language"
                    value={locale}
                    onChange={(e) => {
                      setLocale(e.target.value)
                      void saveSettings({ app: { locale: e.target.value } })
                    }}
                  >
                    <option value="en-US">English</option>
                    <option value="fa">فارسی</option>
                    <option value="ar">العربية</option>
                    <option value="de">Deutsch</option>
                    <option value="es">Español</option>
                    <option value="fr">Français</option>
                    <option value="zh-CN">中文 (简体)</option>
                  </select>
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>List density</b>
                    <span>Compact fits about a third more rows</span>
                  </div>
                  <div className="kx-pill kx-s">
                    <button
                      type="button"
                      className={cn(density === 'c' && 'kx-on')}
                      onClick={() => setDensity('c')}
                    >
                      Comfortable
                    </button>
                    <button
                      type="button"
                      className={cn(density === 'k' && 'kx-on')}
                      onClick={() => setDensity('k')}
                    >
                      Compact
                    </button>
                  </div>
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Show speed on the tray icon</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={traySpeedometer}
                    onChange={(e) => {
                      setTraySpeedometer(e.target.checked)
                      void saveSettings({
                        app: { traySpeedometer: e.target.checked },
                      })
                    }}
                  />
                </label>
              </div>
            )}

            {/* DOWNLOADS */}
            {activeTab === 'dls' && (
              <div>
                <h3 className="text-[18px] font-bold">Downloads</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Speed, connections and retries
                </p>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Downloads at the same time</b>
                    <span>Queues can set a lower number</span>
                  </div>
                  <input
                    type="number"
                    className="kx-in kx-num"
                    style={{ width: 84 }}
                    aria-label="Downloads at the same time"
                    value={maxConcurrent}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1)
                      setMaxConcurrent(val)
                      void saveSettings({
                        engine: { maxConcurrentDownloads: val },
                      })
                    }}
                  />
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Connections per file</b>
                    <span>Up to 16</span>
                  </div>
                  <input
                    type="number"
                    className="kx-in kx-num"
                    style={{ width: 84 }}
                    aria-label="Connections per file"
                    value={maxConnPerServer}
                    onChange={(e) => {
                      const val = Math.max(
                        1,
                        Math.min(16, Number(e.target.value) || 1)
                      )
                      setMaxConnPerServer(val)
                      void saveSettings({
                        engine: { maxConnectionPerServer: val },
                      })
                    }}
                  />
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Limited mode</b>
                    <span>Used when you pick Limited in the status bar</span>
                  </div>
                  <input
                    className="kx-in"
                    style={{ width: 120 }}
                    aria-label="Limited download speed"
                    value={limitedDown}
                    onChange={(e) => setLimitedDown(e.target.value)}
                  />
                  <input
                    className="kx-in"
                    style={{ width: 120 }}
                    aria-label="Limited upload speed"
                    value={limitedUp}
                    onChange={(e) => setLimitedUp(e.target.value)}
                  />
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Retry a failed download</b>
                  </div>
                  <input
                    className="kx-in kx-num"
                    style={{ width: 64 }}
                    aria-label="Retry count"
                    value={retryCount}
                    onChange={(e) =>
                      setRetryCount(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                  <span style={{ color: 'var(--kx-muted)' }}>times, every</span>
                  <input
                    className="kx-in"
                    style={{ width: 72 }}
                    aria-label="Retry wait"
                    value={retryWait}
                    onChange={(e) => setRetryWait(e.target.value)}
                  />
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Resume unfinished downloads on start</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={resumeOnStart}
                    onChange={(e) => {
                      setResumeOnStart(e.target.checked)
                      void saveSettings({
                        app: { resumeAllWhenAppLaunched: e.target.checked },
                      })
                    }}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Reserve disk space before downloading</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={reserveDisk}
                    onChange={(e) => setReserveDisk(e.target.checked)}
                  />
                </label>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Temporary download staging</b>
                    <span>
                      Download Data isolates each file in its own temporary
                      subfolder, moves the finished file to your destination,
                      and cleans up temporary data automatically
                    </span>
                  </div>
                  <div className="kx-pill kx-s">
                    <button
                      type="button"
                      className={cn(
                        downloadStagingMode === 'direct' && 'kx-on'
                      )}
                      onClick={() => handleStagingModeChange('direct')}
                    >
                      Direct in folder
                    </button>
                    <button
                      type="button"
                      className={cn(
                        downloadStagingMode === 'temp-folder' && 'kx-on'
                      )}
                      onClick={() => handleStagingModeChange('temp-folder')}
                    >
                      Download Data
                    </button>
                  </div>
                </div>

                {downloadStagingMode === 'temp-folder' && (
                  <div className="kx-frow">
                    <div className="kx-t">
                      <b>Download Data folder</b>
                      <span>
                        Leave automatic to stage inside each destination
                        folder&apos;s Download Data directory
                      </span>
                    </div>
                    <span
                      className="kx-in kx-mono flex items-center truncate"
                      style={{ width: 200 }}
                      dir="ltr"
                      title={
                        tempDownloadDir ||
                        `${defaultSaveDir.replace(/[\\/]+$/, '')}\\Download Data`
                      }
                    >
                      {tempDownloadDir ||
                        `${defaultSaveDir.replace(/[\\/]+$/, '')}\\Download Data`}
                    </span>
                    <button
                      type="button"
                      className="kx-btn"
                      onClick={() => void handleChangeTempDir()}
                    >
                      Change
                    </button>
                    {tempDownloadDir && (
                      <button
                        type="button"
                        className="kx-btn kx-g"
                        onClick={handleResetTempDir}
                      >
                        Auto
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* FILE TYPES */}
            {activeTab === 'types' && (
              <div>
                <h3 className="text-[18px] font-bold">File types</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Each file goes to a category by its extension
                </p>
                <div
                  className="overflow-hidden rounded-[12px]"
                  style={{
                    background: 'var(--kx-win)',
                    boxShadow: 'var(--kx-hi)',
                  }}
                >
                  {FILE_TYPE_ROWS.map(([cat, exts, dir], idx) => (
                    <div
                      key={cat}
                      className="grid gap-3 px-3.5 py-3"
                      style={{
                        gridTemplateColumns:
                          '120px minmax(0, 1fr) minmax(0, 1fr)',
                        borderTop: idx ? '1px solid var(--kx-line)' : undefined,
                      }}
                    >
                      <b className="font-semibold">{cat}</b>
                      <span
                        className="kx-mono"
                        style={{ color: 'var(--kx-muted)' }}
                      >
                        {exts}
                      </span>
                      <span
                        className="kx-mono truncate"
                        style={{ color: 'var(--kx-muted)' }}
                        dir="ltr"
                      >
                        {dir}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="kx-btn mt-3.5"
                  onClick={() =>
                    toast.add({
                      type: 'info',
                      title: 'Custom categories follow defaultSaveDir rules',
                    })
                  }
                >
                  <KaroxIcon name="plus" size={16} />
                  Add category
                </button>
              </div>
            )}

            {/* BROWSER CAPTURE */}
            {activeTab === 'cap' && (
              <div>
                <h3 className="text-[18px] font-bold">Browser capture</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Let Karox take over downloads started in the browser
                </p>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Capture browser downloads</b>
                    <span>
                      Hold Alt while clicking to let the browser handle one
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={captureBrowser}
                    onChange={(e) => setCaptureBrowser(e.target.checked)}
                  />
                </label>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Browser extension</b>
                    <span>Install once per browser</span>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="kx-btn kx-sm">
                      Chrome
                    </button>
                    <button type="button" className="kx-btn kx-sm">
                      Edge
                    </button>
                    <button type="button" className="kx-btn kx-sm">
                      Firefox
                    </button>
                  </div>
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>File types to capture</b>
                  </div>
                  <input
                    className="kx-in kx-mono"
                    style={{ width: 260 }}
                    aria-label="File types to capture"
                    value={captureExts}
                    onChange={(e) => setCaptureExts(e.target.value)}
                  />
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Skip files smaller than</b>
                  </div>
                  <input
                    className="kx-in"
                    style={{ width: 96 }}
                    aria-label="Minimum size"
                    value={captureMinSize}
                    onChange={(e) => setCaptureMinSize(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* BITTORRENT */}
            {activeTab === 'bt' && (
              <div>
                <h3 className="text-[18px] font-bold">BitTorrent</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Peers, seeding and trackers
                </p>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Listening port</b>
                  </div>
                  <input
                    className="kx-in kx-num"
                    style={{ width: 96 }}
                    aria-label="Listening port"
                    value={listenPort}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 51413
                      setListenPort(v)
                      void saveSettings({ engine: { listenPort: v } })
                    }}
                  />
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Find peers with DHT</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={enableDht}
                    onChange={(e) => {
                      setEnableDht(e.target.checked)
                      void saveSettings({
                        engine: { enableDht: e.target.checked },
                      })
                    }}
                  />
                </label>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Seed until the ratio reaches</b>
                  </div>
                  <input
                    className="kx-in kx-num"
                    style={{ width: 72 }}
                    aria-label="Seed ratio"
                    value={seedRatio}
                    onChange={(e) => {
                      setSeedRatio(e.target.value)
                      const n = Number(e.target.value)
                      if (Number.isFinite(n) && n >= 0) {
                        void saveSettings({ engine: { seedRatio: n } })
                      }
                    }}
                  />
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Update the public tracker list daily</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={autoSyncTracker}
                    onChange={(e) => {
                      setAutoSyncTracker(e.target.checked)
                      void saveSettings({
                        app: { autoSyncTracker: e.target.checked },
                      })
                    }}
                  />
                </label>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Show peer countries</b>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={showPeerCountry}
                    onChange={(e) => setShowPeerCountry(e.target.checked)}
                  />
                </label>
              </div>
            )}

            {/* NETWORK */}
            {activeTab === 'net' && (
              <div>
                <h3 className="text-[18px] font-bold">Network</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Proxy and port mapping
                </p>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Proxy</b>
                  </div>
                  <div className="kx-pill kx-s">
                    <button
                      type="button"
                      className={cn(proxyMode === 'n' && 'kx-on')}
                      onClick={() => setProxyMode('n')}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      className={cn(proxyMode === 's' && 'kx-on')}
                      onClick={() => setProxyMode('s')}
                    >
                      System
                    </button>
                    <button
                      type="button"
                      className={cn(proxyMode === 'm' && 'kx-on')}
                      onClick={() => setProxyMode('m')}
                    >
                      Manual
                    </button>
                  </div>
                </div>

                <label className="kx-frow cursor-pointer">
                  <span className="kx-t">
                    <b>Open ports with UPnP or NAT-PMP</b>
                    <span>Helps torrents reach more peers</span>
                  </span>
                  <input
                    type="checkbox"
                    className="kx-sw"
                    checked={enableUpnp}
                    onChange={(e) => {
                      setEnableUpnp(e.target.checked)
                      void saveSettings({
                        engine: { enableUpnp: e.target.checked },
                      })
                    }}
                  />
                </label>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>User agent</b>
                  </div>
                  <select
                    className="kx-in"
                    style={{ width: 190 }}
                    aria-label="User agent"
                    value={userAgent}
                    onChange={(e) => setUserAgent(e.target.value)}
                  >
                    <option>Karox default</option>
                    <option>Chrome on Windows</option>
                    <option>Custom</option>
                  </select>
                </div>
              </div>
            )}

            {/* ADVANCED */}
            {activeTab === 'adv' && (
              <div>
                <h3 className="text-[18px] font-bold">Advanced</h3>
                <p className="mt-0.5 mb-3" style={{ color: 'var(--kx-muted)' }}>
                  Engine and remote control
                </p>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Remote control port</b>
                    <span>Used by the browser extension</span>
                  </div>
                  <input
                    className="kx-in kx-num"
                    style={{ width: 96 }}
                    aria-label="Remote control port"
                    value={rpcPort}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 16800
                      setRpcPort(v)
                      void saveSettings({ engine: { rpcListenPort: v } })
                    }}
                  />
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Engine log</b>
                  </div>
                  <select
                    className="kx-in"
                    style={{ width: 140 }}
                    aria-label="Engine log level"
                    value={logLevel}
                    onChange={(e) => setLogLevel(e.target.value)}
                  >
                    <option>Warnings</option>
                    <option>Info</option>
                    <option>Debug</option>
                  </select>
                </div>

                <div className="kx-frow">
                  <div className="kx-t">
                    <b>Reset all settings</b>
                    <span>Downloads and files stay as they are</span>
                  </div>
                  <button
                    type="button"
                    className="kx-btn"
                    onClick={() => {
                      void saveSettings({
                        app: {
                          openAtLogin: false,
                          minimizeToTray: true,
                          taskNotification: true,
                        },
                        engine: {
                          maxConcurrentDownloads: 5,
                          maxConnectionPerServer: 8,
                        },
                      })
                      toast.add({
                        type: 'success',
                        title: 'Settings reset to defaults',
                      })
                    }}
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}

            {/* ABOUT KAROX (#s-about exact) */}
            {activeTab === 'about' && (
              <div className="max-w-[460px] pt-2">
                <KaroxLogo size={56} />
                <h3
                  className="mt-3.5 text-[26px] font-bold"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  Karox
                </h3>
                <p className="mt-0.5" style={{ color: 'var(--kx-muted)' }}>
                  A download manager that stays out of your way
                </p>

                <div className="mt-5">
                  <div className="kx-kv">
                    <span>Version</span>
                    <span className="flex items-center gap-2">
                      <span className="kx-num">1.0.0</span>
                      <span className="kx-tag kx-t-done">Up to date</span>
                    </span>
                  </div>
                  <div className="kx-kv">
                    <span>Made by</span>
                    <span>
                      Karo,{' '}
                      <a
                        href="https://github.com/Karo-02"
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--kx-accent-ink)' }}
                      >
                        @Karo-02
                      </a>
                    </span>
                  </div>
                  <div className="kx-kv">
                    <span>Source code</span>
                    <a
                      href="https://github.com/Karo-02/KAROX"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--kx-accent-ink)' }}
                    >
                      github.com/Karo-02/KAROX
                    </a>
                  </div>
                  <div className="kx-kv">
                    <span>Engine</span>
                    <span>aria2 1.37.0</span>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="kx-btn"
                    onClick={() => {
                      void transport.invoke(Commands.CheckForUpdates)
                      toast.add({
                        type: 'info',
                        title: 'Checking for updates…',
                      })
                    }}
                  >
                    Check for updates
                  </button>
                  <a
                    className="kx-btn"
                    href="https://github.com/Karo-02/KAROX/issues"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Report a problem
                  </a>
                </div>

                <p
                  className="mt-3.5 text-[12px]"
                  style={{ color: 'var(--kx-muted)' }}
                >
                  Built on the open-source Motrix project
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
