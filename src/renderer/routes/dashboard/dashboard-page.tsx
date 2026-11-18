import { KaroxIcon } from '@renderer/components/karox/karox-icon'
import { SegmentedBar } from '@renderer/components/karox/segmented-bar'
import { useGlobalSpeedHistory } from '@renderer/hooks/use-global-speed-history'
import { useGlobalStats } from '@renderer/hooks/use-global-stats'
import { useQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { useTransferStats } from '@renderer/hooks/use-transfer-stats'
import { useKaroxStartTab } from '@renderer/lib/karox-start-tab'
import { cn } from '@renderer/lib/utils'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { TaskStatus } from '@shared/types/task'
import { formatBytes, formatSpeed } from '@shared/utils/format-bytes'
import { useMemo, useState } from 'react'
import { useEngineDisplayStatus } from './hooks/use-engine-display-status'

function formatEta(remainingBytes: number, speed: number): string {
  if (speed <= 0 || remainingBytes <= 0) return ''
  const sec = Math.ceil(remainingBytes / speed)
  if (sec < 60) return `${sec} s left`
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  if (min < 60) return `${min} min ${rem} s left`
  const hr = Math.floor(min / 60)
  const remMin = min % 60
  return `${hr} h ${remMin} min left`
}

export function DashboardPage() {
  const history = useGlobalSpeedHistory()
  const { stats } = useGlobalStats()
  const transfer = useTransferStats()
  const engineStatus = useEngineDisplayStatus()
  const { tasks } = useTaskList()
  const { queues } = useQueues()
  const displayName = useQueueDisplayName()
  const [startTab, setStartTab] = useKaroxStartTab()
  const [range, setRange] = useState<'h' | 'd'>('h')

  const dateHeading = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }).format(new Date())
  }, [])

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status === TaskStatus.Downloading),
    [tasks]
  )
  const waitingCount = useMemo(
    () => tasks.filter((t) => t.status === TaskStatus.Queued).length,
    [tasks]
  )
  const completedCount = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.status === TaskStatus.Completed || t.status === TaskStatus.Seeding
      ).length,
    [tasks]
  )
  const failedCount = useMemo(
    () => tasks.filter((t) => t.status === TaskStatus.Error).length,
    [tasks]
  )

  const todayBytes =
    transfer.status === 'ready' || transfer.status === 'stale'
      ? Number(transfer.snapshot.today.downloadBytes || 0)
      : 0
  const allTimeBytes =
    transfer.status === 'ready' || transfer.status === 'stale'
      ? Number(transfer.snapshot.allTime.downloadBytes || 0)
      : 0

  const speeds = useMemo(() => {
    const raw = history.map((pt) => pt.down / (1024 * 1024))
    if (raw.length >= 2) return raw
    return Array.from({ length: 48 }, () => 0)
  }, [history])

  const peakMbps = useMemo(() => {
    const maxVal = Math.max(0, ...speeds)
    return maxVal
  }, [speeds])

  const avgMbps = useMemo(() => {
    const nonZero = speeds.filter((v) => v > 0)
    if (nonZero.length === 0) return 0
    return nonZero.reduce((a, b) => a + b, 0) / nonZero.length
  }, [speeds])

  const chartMax = Math.max(15, Math.ceil(peakMbps / 5) * 5)

  const { linePath, areaPath } = useMemo(() => {
    const pts = speeds
    const step = 600 / Math.max(1, pts.length - 1)
    const coords = pts.map((v, i) => {
      const x = (i * step).toFixed(1)
      const y = (209 - (Math.min(v, chartMax) / chartMax) * 204).toFixed(1)
      return `${x} ${y}`
    })
    return {
      linePath: `M${coords.join(' L')}`,
      areaPath: `M0 210 L${coords.join(' L')} L600 210 Z`,
    }
  }, [speeds, chartMax])

  const timeTicks = useMemo(() => {
    const now = new Date()
    const fmt = (d: Date) =>
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    const spanMin = range === 'h' ? 60 : 24 * 60
    return [4, 3, 2, 1, 0].map((idx) => ({
      id: `tick-${idx}`,
      label: fmt(new Date(now.getTime() - (idx * spanMin * 60_000) / 4)),
    }))
  }, [range])

  // 26 weeks x 7 days activity matrix driven by task completion timestamps
  const heatmap = useMemo(() => {
    const dayCounts = new Map<string, number>()
    for (const t of tasks) {
      const d = new Date(t.updatedAt || t.createdAt)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      dayCounts.set(
        key,
        (dayCounts.get(key) ?? 0) + (t.totalBytes || 100_000_000)
      )
    }
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const totalDays = 26 * 7
    const weeks: Array<{
      id: string
      cells: Array<{ id: string; lvl: number }>
    }> = []
    for (let w = 0; w < 26; w++) {
      const cells: Array<{ id: string; lvl: number }> = []
      for (let d = 0; d < 7; d++) {
        const offset = totalDays - 1 - (w * 7 + d)
        const dt = new Date(today.getTime() - offset * 86_400_000)
        const key = `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`
        const bytes = dayCounts.get(key) ?? 0
        const gb = bytes / (1024 * 1024 * 1024)
        const lvl = gb <= 0 ? 0 : gb < 1 ? 1 : gb < 5 ? 2 : gb < 20 ? 3 : 4
        cells.push({ id: key, lvl })
      }
      weeks.push({ id: `week-${w}`, cells })
    }
    return weeks
  }, [tasks])

  const engineOnline =
    engineStatus.state !== 'disconnected' && engineStatus.state !== 'failed'

  return (
    <section
      className="flex min-w-0 flex-1 flex-col gap-4 overflow-auto rounded-[16px] p-5"
      style={{ background: 'var(--kx-panel)', boxShadow: 'var(--kx-hi)' }}
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <h3
            style={{
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            {dateHeading}
          </h3>
          <div className="mt-0.5" style={{ color: 'var(--kx-muted)' }}>
            {activeTasks.length} downloading, {waitingCount} waiting in queues
          </div>
        </div>
        <div className="flex-1" />
        <label className="kx-btn cursor-pointer font-semibold">
          <input
            type="checkbox"
            checked={startTab === 'dash'}
            onChange={(e) => setStartTab(e.target.checked ? 'dash' : 'dl')}
            style={{
              accentColor: 'var(--kx-accent)',
              width: 16,
              height: 16,
              margin: 0,
            }}
          />
          Open Karox on this tab
        </label>
      </div>

      {/* 4-Column Stats Bar */}
      <div className="kx-stats">
        <div>
          <div className="font-semibold" style={{ color: 'var(--kx-muted)' }}>
            Downloaded today
          </div>
          <div
            className="kx-num mt-1.5 text-[26px] font-semibold"
            style={{ letterSpacing: '-0.01em' }}
          >
            {formatBytes(todayBytes)}
          </div>
          <div
            className="kx-num text-[12px]"
            style={{ color: 'var(--kx-muted)' }}
          >
            {formatBytes(allTimeBytes)} all time
          </div>
        </div>

        <div>
          <div className="font-semibold" style={{ color: 'var(--kx-muted)' }}>
            Finished
          </div>
          <div
            className="kx-num mt-1.5 text-[26px] font-semibold"
            style={{ letterSpacing: '-0.01em' }}
          >
            {completedCount} {completedCount === 1 ? 'file' : 'files'}
          </div>
          <div className="text-[12px]" style={{ color: 'var(--kx-muted)' }}>
            {failedCount > 0 ? `${failedCount} failed` : 'No failed transfers'}
          </div>
        </div>

        <div>
          <div className="font-semibold" style={{ color: 'var(--kx-muted)' }}>
            Average speed
          </div>
          <div
            className="kx-num mt-1.5 text-[26px] font-semibold"
            style={{ letterSpacing: '-0.01em' }}
          >
            {formatSpeed(avgMbps * 1024 * 1024)}
          </div>
          <div
            className="kx-num text-[12px]"
            style={{ color: 'var(--kx-muted)' }}
          >
            Peak {formatSpeed(peakMbps * 1024 * 1024)}
          </div>
        </div>

        <div>
          <div className="font-semibold" style={{ color: 'var(--kx-muted)' }}>
            Current speed
          </div>
          <div
            className="kx-num mt-1.5 text-[26px] font-semibold"
            style={{ letterSpacing: '-0.01em' }}
          >
            {formatSpeed(stats?.totalDownloadSpeed ?? 0)}
          </div>
          <div className="text-[12px]" style={{ color: 'var(--kx-muted)' }}>
            {activeTasks.length > 0
              ? 'Active transfers running'
              : 'Idle and ready'}
          </div>
        </div>
      </div>

      {/* Row 2: Speed Chart + Active Now */}
      <div className="flex flex-wrap gap-4">
        <div className="kx-box" style={{ flex: '999 1 560px' }}>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-[14px] font-bold">Download speed</h3>
            <span style={{ color: 'var(--kx-muted)' }}>
              {range === 'h' ? 'Last 60 minutes' : 'Last 24 hours'}
            </span>
            <div className="flex-1" />
            <div className="kx-pill kx-s">
              <button
                type="button"
                className={cn(range === 'h' && 'kx-on')}
                onClick={() => setRange('h')}
              >
                1 hour
              </button>
              <button
                type="button"
                className={cn(range === 'd' && 'kx-on')}
                onClick={() => setRange('d')}
              >
                24 hours
              </button>
            </div>
          </div>

          <div className="mt-[18px] flex gap-3">
            <div
              className="kx-num flex h-[210px] w-[52px] flex-col justify-between text-right text-[11px]"
              style={{ color: 'var(--kx-muted)' }}
            >
              <span>{chartMax} MB/s</span>
              <span>{Math.round((chartMax * 2) / 3)} MB/s</span>
              <span>{Math.round(chartMax / 3)} MB/s</span>
              <span>0</span>
            </div>
            <div className="min-w-0 flex-1">
              <svg
                viewBox="0 0 600 210"
                preserveAspectRatio="none"
                width="100%"
                height="210"
                role="img"
                aria-label="Download speed over time"
              >
                <defs>
                  <linearGradient id="kxAreaGrad" x1="0" x2="0" y1="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--kx-accent)"
                      stopOpacity="0.28"
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--kx-accent)"
                      stopOpacity="0"
                    />
                  </linearGradient>
                </defs>
                <path
                  d="M0 .5H600M0 70H600M0 140H600M0 209.5H600"
                  stroke="var(--kx-line2)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                  fill="none"
                />
                <path d={areaPath} fill="url(#kxAreaGrad)" />
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--kx-accent)"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </svg>
              <div
                className="kx-num mt-2 flex justify-between text-[11px]"
                style={{ color: 'var(--kx-muted)' }}
              >
                {timeTicks.map((tk) => (
                  <span key={tk.id}>{tk.label}</span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Active Now Card */}
        <div
          className="kx-box flex flex-col gap-3.5"
          style={{ flex: '1 1 320px' }}
        >
          <h3 className="text-[14px] font-bold">Active now</h3>

          {activeTasks.length === 0 ? (
            <div
              className="py-4 text-[12px]"
              style={{ color: 'var(--kx-muted)' }}
            >
              No active downloads right now.
            </div>
          ) : (
            activeTasks.slice(0, 3).map((t) => {
              const total = t.totalBytes || 0
              const done = t.downloadedBytes || 0
              const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0
              const rem = Math.max(0, total - done)
              return (
                <div key={t.id} className="flex flex-col gap-2">
                  <div className="flex justify-between gap-3">
                    <span className="truncate font-semibold">{t.name}</span>
                    <span
                      className="kx-num shrink-0"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      {formatSpeed(t.downloadSpeed)}
                    </span>
                  </div>
                  <SegmentedBar percent={pct} tone="run" lanes={8} />
                  <div
                    className="kx-num flex justify-between text-[12px]"
                    style={{ color: 'var(--kx-muted)' }}
                  >
                    <span>
                      {formatBytes(done)} of {formatBytes(total)}
                    </span>
                    <span>{formatEta(rem, t.downloadSpeed)}</span>
                  </div>
                </div>
              )
            })
          )}

          <div
            className="mt-auto flex flex-col gap-2 pt-3"
            style={{ borderTop: '1px solid var(--kx-line)' }}
          >
            {queues.slice(0, 3).map((q) => (
              <div key={q.id} className="flex items-center gap-2">
                <KaroxIcon
                  name={q.id === MAIN_QUEUE_ID ? 'bolt' : 'moon'}
                  size={16}
                  style={{
                    color: q.runtime.running
                      ? 'var(--kx-accent)'
                      : 'var(--kx-muted)',
                  }}
                />
                <b className="font-semibold">{displayName(q)}</b>
                <span
                  className="ms-auto text-[12px]"
                  style={{ color: 'var(--kx-muted)' }}
                >
                  {q.runtime.running
                    ? `Running, max ${q.config.maxConcurrent} slots`
                    : 'Stopped'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: Data per day Heatmap + Connection */}
      <div className="flex flex-wrap gap-4">
        <div className="kx-box" style={{ flex: '999 1 560px' }}>
          <div className="flex flex-wrap items-baseline gap-3">
            <h3 className="text-[14px] font-bold">Data per day</h3>
            <span style={{ color: 'var(--kx-muted)' }}>
              Last 26 weeks, {formatBytes(allTimeBytes)} in total
            </span>
          </div>

          <div className="mt-3.5 overflow-x-auto">
            <div className="flex w-max gap-[3px]">
              {heatmap.map((col) => (
                <div key={col.id} className="flex flex-col gap-[3px]">
                  {col.cells.map((cell) => (
                    <span
                      key={cell.id}
                      className="block size-3 rounded-[3px]"
                      style={{ background: `var(--kx-heat${cell.lvl})` }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div
            className="mt-3 flex items-center gap-1 text-[12px]"
            style={{ color: 'var(--kx-muted)' }}
          >
            <span className="me-1">0 GB</span>
            {[0, 1, 2, 3, 4].map((lvl) => (
              <span
                key={`leg-${lvl}`}
                className="block size-3 rounded-[3px]"
                style={{ background: `var(--kx-heat${lvl})` }}
              />
            ))}
            <span className="ms-1">40 GB or more</span>
          </div>
        </div>

        <div className="kx-box" style={{ flex: '1 1 320px' }}>
          <h3 className="mb-1.5 text-[14px] font-bold">Connection</h3>
          <div className="kx-kv">
            <span>Engine</span>
            <span className="flex items-center gap-2">
              <span
                className="inline-block size-1.5 rounded-full"
                style={{
                  background: engineOnline ? 'var(--kx-ok)' : 'var(--kx-err)',
                }}
              />
              {engineOnline ? 'aria2 1.37.0, ready' : 'Engine offline'}
            </span>
          </div>
          <div className="kx-kv">
            <span>Port mapping</span>
            <span>UPnP / NAT-PMP</span>
          </div>
          <div className="kx-kv">
            <span>Active tasks</span>
            <span className="kx-num">{stats?.activeTasks ?? 0}</span>
          </div>
          <div className="kx-kv">
            <span>Upload now</span>
            <span className="kx-num">
              {formatSpeed(stats?.totalUploadSpeed ?? 0)}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
