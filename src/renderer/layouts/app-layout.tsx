import { AddTaskDialogHost } from '@renderer/components/add-task-dialog/add-task-dialog-host'
import { KaroxIcon } from '@renderer/components/karox/karox-icon'
import { KaroxLogo } from '@renderer/components/karox/karox-logo'
import { Toaster } from '@renderer/components/ui/toast'
import { TooltipProvider } from '@renderer/components/ui/tooltip'
import { WebConnectionNotice } from '@renderer/components/web-connection-notice'
import { DesktopMenuActions } from '@renderer/features/application-menu/desktop-menu-actions'
import { MenuNavigationFocus } from '@renderer/features/application-menu/navigation-focus'
import { requestEngineDiagnostics } from '@renderer/features/engine-diagnostics/controller'
import { EngineDiagnosticsDialogHost } from '@renderer/features/engine-diagnostics/engine-diagnostics-dialog'
import { useEngineRestartRequiredToast } from '@renderer/hooks/use-engine-restart-required-toast'
import { useGlobalStats } from '@renderer/hooks/use-global-stats'
import { useIpcEvent } from '@renderer/hooks/use-ipc-event'
import { useMenuContextSync } from '@renderer/hooks/use-menu-context-sync'
import { useNotificationToasts } from '@renderer/hooks/use-notification-toasts'
import { usePasteCapture } from '@renderer/hooks/use-paste-capture'
import { useSidebarColor } from '@renderer/hooks/use-sidebar-color'
import { useSpeedLimitState } from '@renderer/hooks/use-speed-limit-state'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { useToastEvents } from '@renderer/hooks/use-toast-events'
import { saveSettings } from '@renderer/lib/settings-save'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { electronServices } from '@renderer/platform/electron-services'
import { PlatformServicesProvider } from '@renderer/platform/services'
import { webServices } from '@renderer/platform/web-services'
import { useEngineDisplayStatus } from '@renderer/routes/dashboard/hooks/use-engine-display-status'
import { RemoveTasksDialogHost } from '@renderer/routes/downloads/inspector/remove-tasks-dialog-host'
import { useDownloadsSelection } from '@renderer/routes/downloads/store'
import { useDownloadsView } from '@renderer/routes/downloads/view-preferences'
import { usePairRequestPrompts } from '@renderer/routes/settings/cards/integration/use-pair-request-prompts'
import { isDownloadsListRoute } from '@shared/lib/task-navigation'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { TaskStatus } from '@shared/types/task'
import { formatSpeed } from '@shared/utils/format-bytes'
import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'

const platformServices =
  __MOTRIX_TARGET__ === 'electron' ? electronServices : webServices

function DesktopMenuContext() {
  useMenuContextSync()
  return <DesktopMenuActions />
}

export function AppLayout() {
  useSidebarColor()
  useToastEvents()
  usePairRequestPrompts()
  useEngineRestartRequiredToast()
  useNotificationToasts()
  usePasteCapture()

  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const searchInputRef = useRef<HTMLInputElement>(null)

  const { stats } = useGlobalStats()
  const { tasks } = useTaskList()
  const speedLimit = useSpeedLimitState()
  const engineStatus = useEngineDisplayStatus()

  useIpcEvent(Events.NavigateTo, (...args) => {
    const path = args[0]
    if (typeof path !== 'string' || !path) return
    if (isDownloadsListRoute(path)) {
      useDownloadsView.getState().setInspectorVisible(false)
      useDownloadsSelection.getState().clearSelection()
    }
    navigate(path)
  })

  // Ctrl+F focuses the global search input in the titlebar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const isDownloads = location.pathname.startsWith('/downloads')
  const isDashboard =
    location.pathname === '/' || location.pathname === '/dashboard'
  const isQueues = location.pathname.startsWith('/queues')
  const isSettings = location.pathname.startsWith('/settings')

  const searchValue = isDownloads ? (searchParams.get('q') ?? '') : ''

  const handleSearchChange = (value: string) => {
    if (!isDownloads) {
      navigate(
        value.trim()
          ? `/downloads/all?q=${encodeURIComponent(value)}`
          : '/downloads/all'
      )
      return
    }
    const next = new URLSearchParams(searchParams)
    if (value) next.set('q', value)
    else next.delete('q')
    setSearchParams(next, { replace: true })
  }

  const downloadingCount = tasks.filter(
    (t) => t.status === TaskStatus.Downloading
  ).length
  const waitingCount = tasks.filter(
    (t) => t.status === TaskStatus.Queued
  ).length

  const isLimited = speedLimit.turtle === 'on'
  const limitText =
    speedLimit.effective.download > 0
      ? `Limited ${formatSpeed(speedLimit.effective.download)}`
      : 'Limited 2 MB/s'

  const engineReady =
    engineStatus.state !== 'disconnected' && engineStatus.state !== 'failed'

  return (
    <TooltipProvider>
      <PlatformServicesProvider services={platformServices}>
        <div
          className="kx-root flex h-screen w-screen flex-col overflow-hidden select-none"
          style={{ background: 'var(--kx-win)', color: 'var(--kx-text)' }}
        >
          {/* Top Titlebar (52px, Karox redesign exact) */}
          <header className="kx-tbar app-drag">
            <div className="flex items-center gap-[10px] shrink-0">
              <KaroxLogo size={24} />
              <b
                className="shrink-0"
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: '-0.01em',
                }}
              >
                Karox
              </b>
            </div>

            <div
              className="kx-pill app-no-drag"
              role="tablist"
              aria-label="Views"
            >
              <button
                type="button"
                role="tab"
                aria-selected={isDownloads}
                className={cn(isDownloads && 'kx-on')}
                onClick={() => navigate('/downloads/all')}
              >
                <KaroxIcon name="dl" size={16} />
                <span>Downloads</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isDashboard}
                className={cn(isDashboard && 'kx-on')}
                onClick={() => navigate('/dashboard')}
              >
                <KaroxIcon name="chart" size={16} />
                <span>Dashboard</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isQueues}
                className={cn(isQueues && 'kx-on')}
                onClick={() => navigate('/queues')}
              >
                <KaroxIcon name="queue" size={16} />
                <span>Queues</span>
              </button>
            </div>

            <div className="flex-1 min-w-[8px]" />

            <label className="kx-search app-no-drag">
              <KaroxIcon name="search" size={16} />
              <input
                ref={searchInputRef}
                type="search"
                value={searchValue}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search downloads"
                aria-label="Search downloads"
              />
              <span className="kx-kbd hidden md:inline-block">Ctrl F</span>
            </label>

            <button
              type="button"
              className={cn(
                'kx-ib app-no-drag',
                isSettings && 'bg-[var(--kx-panel2)] text-[var(--kx-text)]'
              )}
              aria-label="Settings"
              title="Settings"
              onClick={() =>
                navigate(isSettings ? '/downloads/all' : '/settings')
              }
            >
              <KaroxIcon name="sliders" size={16} />
            </button>

            {__MOTRIX_TARGET__ === 'electron' && (
              <div className="flex items-center app-no-drag">
                <button
                  type="button"
                  className="kx-ib"
                  aria-label="Minimize"
                  onClick={() =>
                    void transport.invoke(Commands.MinimizeCurrentWindow)
                  }
                >
                  <KaroxIcon name="min" size={16} />
                </button>
                <button
                  type="button"
                  className="kx-ib"
                  aria-label="Maximize"
                  onClick={() =>
                    void transport.invoke(Commands.ToggleMaximizeCurrentWindow)
                  }
                >
                  <KaroxIcon name="max" size={16} />
                </button>
                <button
                  type="button"
                  className="kx-ib kx-x"
                  aria-label="Close"
                  onClick={() =>
                    void transport.invoke(Commands.CloseCurrentWindow)
                  }
                >
                  <KaroxIcon name="x" size={16} />
                </button>
              </div>
            )}
          </header>

          {/* Main Split Surface */}
          <main className="flex min-h-0 flex-1 gap-2 overflow-hidden px-2">
            <Outlet />
          </main>

          <WebConnectionNotice />

          {/* Bottom Status Bar (46px, Karox redesign exact) */}
          <footer
            className="kx-num flex h-[46px] shrink-0 items-center gap-[18px] px-[18px] text-[12px] font-medium"
            style={{ color: 'var(--kx-text2)' }}
          >
            <span className="flex items-center gap-1.5">
              <KaroxIcon name="down" size={14} />
              <span>{formatSpeed(stats?.totalDownloadSpeed ?? 0)}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <KaroxIcon name="up" size={14} />
              <span>{formatSpeed(stats?.totalUploadSpeed ?? 0)}</span>
            </span>
            <span>
              {downloadingCount} downloading, {waitingCount} waiting
            </span>

            <div className="flex-1" />

            <fieldset
              className="kx-pill kx-s border-0"
              aria-label="Speed limit"
            >
              <button
                type="button"
                className={cn(!isLimited && 'kx-on')}
                onClick={() =>
                  void saveSettings({ speedLimit: { turtle: 'off' } })
                }
              >
                Full speed
              </button>
              <button
                type="button"
                className={cn(isLimited && 'kx-on')}
                onClick={() =>
                  void saveSettings({ speedLimit: { turtle: 'on' } })
                }
              >
                {limitText}
              </button>
            </fieldset>

            <button
              type="button"
              onClick={requestEngineDiagnostics}
              className="flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] font-medium"
              style={{ color: 'var(--kx-text2)' }}
            >
              <span
                className="inline-block size-1.5 rounded-full"
                style={{
                  background: engineReady ? 'var(--kx-ok)' : 'var(--kx-err)',
                }}
              />
              <span>{engineReady ? 'Engine ready' : 'Engine offline'}</span>
            </button>
          </footer>
        </div>

        {__MOTRIX_TARGET__ === 'electron' && <DesktopMenuContext />}
        <MenuNavigationFocus />
        <RemoveTasksDialogHost />
        <EngineDiagnosticsDialogHost />
        {__MOTRIX_TARGET__ === 'web' && <AddTaskDialogHost />}
      </PlatformServicesProvider>
      <Toaster />
    </TooltipProvider>
  )
}
